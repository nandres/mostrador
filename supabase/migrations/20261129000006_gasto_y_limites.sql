-- Mostrador: lo que cuesta el asistente y los límites de la demo.
--
--  · Cada turno guarda el modelo que respondió, los tokens (también los del caché) y lo que
--    costó en dólares. El motor mira el gasto del mes antes de cada turno: si llegó al tope,
--    atiende sin IA y lo dice.
--  · El teléfono de prueba es público: cada visitante (por su número de prueba y por una huella
--    de su conexión, nunca la IP tal cual) tiene un tope de mensajes por minuto y por día, y la
--    demo entera tiene un tope diario de turnos con IA.
--
-- Errores:
--   MOS40 el visitante pasó su límite de mensajes

alter table public.turnos
  add column tokens_cache_lectura  int not null default 0 check (tokens_cache_lectura >= 0),
  add column tokens_cache_escritura int not null default 0 check (tokens_cache_escritura >= 0),
  add column costo_usd numeric(12, 6) not null default 0 check (costo_usd >= 0);

create index turnos_mes on public.turnos (empezado_en) where costo_usd > 0;

-- Cierra el turno con el uso y el costo. Reemplaza a la versión de la migración 3.
drop function public.cerrar_turno(uuid, uuid, text, int, int, int);
create function public.cerrar_turno(
  p_negocio uuid, p_turno uuid, p_resultado text, p_pasos int default 0, p_tokens_entrada int default 0,
  p_tokens_salida int default 0, p_cache_lectura int default 0, p_cache_escritura int default 0,
  p_costo_usd numeric default 0, p_modelo text default null)
returns void language plpgsql set search_path = '' as $$
begin
  update public.turnos
  set terminado_en = coalesce(terminado_en, clock_timestamp()), resultado = coalesce(resultado, p_resultado),
      pasos = greatest(pasos, coalesce(p_pasos, 0)),
      tokens_entrada = greatest(tokens_entrada, coalesce(p_tokens_entrada, 0)),
      tokens_salida = greatest(tokens_salida, coalesce(p_tokens_salida, 0)),
      tokens_cache_lectura = greatest(tokens_cache_lectura, coalesce(p_cache_lectura, 0)),
      tokens_cache_escritura = greatest(tokens_cache_escritura, coalesce(p_cache_escritura, 0)),
      costo_usd = greatest(costo_usd, coalesce(p_costo_usd, 0)),
      modelo = coalesce(left(nullif(btrim(p_modelo), ''), 80), modelo)
  where negocio_id = p_negocio and id = p_turno;
  update public.conversaciones set turno_actual = null, procesando_hasta = null
  where negocio_id = p_negocio and turno_actual = p_turno;
end $$;

/** Lo gastado en IA en el mes calendario (UTC) que corre, de todos los negocios. */
create function public.gasto_del_mes()
returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(t.costo_usd), 0) from public.turnos t
  where t.empezado_en >= date_trunc('month', now() at time zone 'utc') at time zone 'utc' and t.costo_usd > 0;
$$;

-- ── Límites del teléfono de prueba ───────────────────────────────────────────

create table public.limites (
  clave     text not null check (length(clave) between 8 and 120),
  ventana   timestamptz not null,
  cuenta    int not null default 0 check (cuenta >= 0),
  primary key (clave, ventana)
);
-- Solo el servidor: sin políticas, nadie con sesión la ve.
alter table public.limites enable row level security;
revoke all on table public.limites from anon, authenticated;

/**
 * Cuenta un uso y dice si se pasó del tope. La clave dice de quién (visitante, conexión, demo);
 * la ventana se corta por minuto o por día. Devuelve cuántos lleva en la ventana.
 */
create function public.contar_uso(p_clave text, p_por text, p_tope int)
returns int language plpgsql set search_path = '' as $$
declare
  v_ventana timestamptz := date_trunc(case when p_por = 'minuto' then 'minute' else 'day' end, now());
  v_cuenta  int;
begin
  insert into public.limites (clave, ventana, cuenta) values (p_clave, v_ventana, 1)
  on conflict (clave, ventana) do update set cuenta = public.limites.cuenta + 1
  returning cuenta into v_cuenta;
  if v_cuenta > p_tope then
    raise exception using errcode = 'MOS40',
      message = case when p_por = 'minuto' then 'Estás escribiendo muy rápido: esperá un minuto.'
                     else 'Llegaste al límite de mensajes de prueba por hoy.' end;
  end if;
  return v_cuenta;
end $$;

/** Cuántos usos lleva una clave en la ventana de ahora, sin contar uno más. */
create function public.uso_actual(p_clave text, p_por text)
returns int language sql stable set search_path = '' as $$
  select coalesce((select l.cuenta from public.limites l
                   where l.clave = p_clave
                     and l.ventana = date_trunc(case when p_por = 'minuto' then 'minute' else 'day' end, now())), 0);
$$;

/** Borra las ventanas viejas (las corre la restauración diaria). */
create function public.limpiar_limites()
returns void language sql set search_path = '' as $$
  delete from public.limites where ventana < now() - interval '2 days';
$$;

revoke execute on function
  public.cerrar_turno(uuid, uuid, text, int, int, int, int, int, numeric, text),
  public.gasto_del_mes(), public.contar_uso(text, text, int), public.uso_actual(text, text), public.limpiar_limites()
  from public, anon, authenticated;
grant execute on function
  public.cerrar_turno(uuid, uuid, text, int, int, int, int, int, numeric, text),
  public.gasto_del_mes(), public.contar_uso(text, text, int), public.uso_actual(text, text), public.limpiar_limites()
  to service_role;
