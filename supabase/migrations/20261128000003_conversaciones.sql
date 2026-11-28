-- Mostrador: clientes, conversaciones, mensajes y lo que hizo el asistente en cada turno.
--
-- Reglas:
--  · Los mensajes y las acciones del asistente son constancia: no se editan ni se borran
--    (solo se van en cascada cuando se borra el negocio entero, como en la restauración de la demo).
--  · El asistente trabaja por turnos. Un turno reclama la conversación por un rato (para que dos
--    procesos no contesten a la vez) y toda herramienta que escribe pide un turno vigente.
--  · La persona manda: si alguien del local toma la conversación mientras el asistente piensa,
--    la respuesta del asistente no sale y sus herramientas dejan de escribir.
--
-- Errores:
--   MOS30 la conversación la está atendiendo una persona (o el turno ya no vale)
--   MOS31 no es tu conversación, o no se puede hacer en su estado actual

create table public.clientes (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios on delete cascade,
  telefono   text not null check (telefono ~ '^\+?[0-9 ]{6,20}$'),
  nombre     text check (length(btrim(nombre)) between 1 and 60),
  creado_en  timestamptz not null default now(),
  unique (negocio_id, telefono),
  unique (negocio_id, id)
);

create table public.conversaciones (
  id                uuid primary key default gen_random_uuid(),
  negocio_id        uuid not null references public.negocios on delete cascade,
  cliente_id        uuid not null,
  canal             text not null check (canal in ('simulado', 'whatsapp')),
  estado            text not null default 'asistente'
                    check (estado in ('asistente', 'espera_persona', 'persona', 'cerrada')),
  motivo            text check (length(motivo) <= 200),
  tomada_por        uuid,
  turno_actual      uuid,
  procesando_hasta  timestamptz,
  ultimo_cliente_en timestamptz,
  actualizado_en    timestamptz not null default clock_timestamp(),
  creado_en         timestamptz not null default clock_timestamp(),
  unique (negocio_id, id),
  foreign key (negocio_id, cliente_id) references public.clientes (negocio_id, id) on delete cascade,
  foreign key (negocio_id, tomada_por) references public.miembros (negocio_id, id),
  check ((estado = 'persona') = (tomada_por is not null))
);
-- Una sola conversación abierta por cliente y canal.
create unique index conversaciones_abierta on public.conversaciones (negocio_id, cliente_id, canal)
  where estado <> 'cerrada';
create index conversaciones_bandeja on public.conversaciones (negocio_id, actualizado_en desc);

create table public.turnos (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null references public.negocios on delete cascade,
  conversacion_id uuid not null,
  modelo          text not null check (length(modelo) between 2 and 80),
  empezado_en     timestamptz not null default clock_timestamp(),
  terminado_en    timestamptz,
  pasos           int not null default 0 check (pasos >= 0),
  tokens_entrada  int not null default 0 check (tokens_entrada >= 0),
  tokens_salida   int not null default 0 check (tokens_salida >= 0),
  resultado       text check (resultado in ('respondio', 'derivo', 'sin_respuesta', 'error', 'interrumpido')),
  unique (negocio_id, id),
  foreign key (negocio_id, conversacion_id) references public.conversaciones (negocio_id, id) on delete cascade
);
create index turnos_conversacion on public.turnos (negocio_id, conversacion_id, empezado_en);

create table public.mensajes (
  id              uuid primary key default gen_random_uuid(),
  n               bigint generated always as identity,
  negocio_id      uuid not null references public.negocios on delete cascade,
  conversacion_id uuid not null,
  autor           text not null check (autor in ('cliente', 'asistente', 'persona', 'sistema')),
  texto           text not null check (length(btrim(texto)) between 1 and 4000),
  miembro_id      uuid,
  turno_id        uuid,
  -- El identificador que le da el canal (o el teléfono simulado): un mensaje repetido por un
  -- reintento del canal no entra dos veces.
  externo_id      text check (length(externo_id) between 6 and 120),
  creado_en       timestamptz not null default clock_timestamp(),
  unique (negocio_id, externo_id),
  unique (negocio_id, id),
  foreign key (negocio_id, conversacion_id) references public.conversaciones (negocio_id, id) on delete cascade,
  foreign key (negocio_id, miembro_id) references public.miembros (negocio_id, id),
  foreign key (negocio_id, turno_id) references public.turnos (negocio_id, id),
  check ((autor = 'persona') = (miembro_id is not null)),
  check (autor <> 'asistente' or turno_id is not null)
);
create index mensajes_conversacion on public.mensajes (negocio_id, conversacion_id, creado_en, n);

-- El riel: cada herramienta que el asistente le pidió a la base, con lo que entró y lo que salió.
create table public.acciones (
  id              uuid primary key default gen_random_uuid(),
  n               bigint generated always as identity,
  negocio_id      uuid not null references public.negocios on delete cascade,
  conversacion_id uuid not null,
  turno_id        uuid not null,
  herramienta     text not null check (herramienta ~ '^[a-z_]{3,40}$'),
  entrada         jsonb not null default '{}',
  resultado       jsonb not null default '{}',
  ok              boolean not null,
  resumen         text not null check (length(btrim(resumen)) between 2 and 200),
  creado_en       timestamptz not null default clock_timestamp(),
  unique (negocio_id, id),
  foreign key (negocio_id, conversacion_id) references public.conversaciones (negocio_id, id) on delete cascade,
  foreign key (negocio_id, turno_id) references public.turnos (negocio_id, id) on delete cascade
);
create index acciones_conversacion on public.acciones (negocio_id, conversacion_id, creado_en, n);

create trigger clientes_no_se_mudan       before update on public.clientes       for each row execute function public.fila_no_se_muda();
create trigger conversaciones_no_se_mudan before update on public.conversaciones for each row execute function public.fila_no_se_muda();
create trigger turnos_no_se_mudan         before update on public.turnos         for each row execute function public.fila_no_se_muda();

-- La constancia no cambia. El borrado solo pasa en cascada (pg_trigger_depth() > 1: lo dispara
-- la clave foránea al borrar la conversación o el negocio).
create function public.constancia_no_cambia()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    raise exception using errcode = 'MOS31', message = 'Lo que se dijo y lo que hizo el asistente no se edita.';
  end if;
  if pg_trigger_depth() <= 1 then
    raise exception using errcode = 'MOS31', message = 'Lo que se dijo y lo que hizo el asistente no se borra.';
  end if;
  return old;
end $$;

-- Tampoco se borra la conversación, el cliente o el turno por separado: arrastrarían la
-- constancia en cascada. Se van solo con el negocio entero.
create function public.solo_en_cascada()
returns trigger language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() <= 1 then
    raise exception using errcode = 'MOS31', message = 'Esto se borra solo junto con el negocio.';
  end if;
  return old;
end $$;

create trigger clientes_solo_en_cascada       before delete on public.clientes       for each row execute function public.solo_en_cascada();
create trigger conversaciones_solo_en_cascada before delete on public.conversaciones for each row execute function public.solo_en_cascada();
create trigger turnos_solo_en_cascada         before delete on public.turnos         for each row execute function public.solo_en_cascada();

create trigger mensajes_constancia before update or delete on public.mensajes for each row execute function public.constancia_no_cambia();
create trigger acciones_constancia before update or delete on public.acciones for each row execute function public.constancia_no_cambia();
create trigger mensajes_sin_vaciar before truncate on public.mensajes for each statement execute function public.constancia_no_cambia();
create trigger acciones_sin_vaciar before truncate on public.acciones for each statement execute function public.constancia_no_cambia();

-- ── Lo que usa el motor del asistente (servidor, clave secreta) ──────────────

/**
 * Entra un mensaje de un cliente. Si el canal reintenta y manda el mismo externo_id, no se
 * duplica: devuelve el que ya estaba. Si el cliente no tenía una conversación abierta, la abre.
 */
create function public.registrar_mensaje_cliente(
  p_negocio uuid, p_telefono text, p_texto text, p_canal text, p_externo text, p_nombre text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_cliente uuid;
  v_conv    uuid;
  v_estado  text;
  v_msj     uuid;
  v_dup     boolean := false;
begin
  insert into public.clientes (negocio_id, telefono, nombre)
  values (p_negocio, btrim(p_telefono), nullif(btrim(p_nombre), ''))
  on conflict (negocio_id, telefono) do update set nombre = coalesce(public.clientes.nombre, excluded.nombre)
  returning id into v_cliente;

  insert into public.conversaciones (negocio_id, cliente_id, canal)
  values (p_negocio, v_cliente, p_canal)
  on conflict (negocio_id, cliente_id, canal) where estado <> 'cerrada' do nothing;

  select c.id, c.estado into v_conv, v_estado from public.conversaciones c
  where c.negocio_id = p_negocio and c.cliente_id = v_cliente and c.canal = p_canal and c.estado <> 'cerrada'
  for update;

  insert into public.mensajes (negocio_id, conversacion_id, autor, texto, externo_id)
  values (p_negocio, v_conv, 'cliente', btrim(p_texto), p_externo)
  on conflict (negocio_id, externo_id) do nothing
  returning id into v_msj;

  if v_msj is null then
    v_dup := true;
    select m.id, m.conversacion_id into v_msj, v_conv from public.mensajes m
    where m.negocio_id = p_negocio and m.externo_id = p_externo;
    select c.estado into v_estado from public.conversaciones c where c.negocio_id = p_negocio and c.id = v_conv;
  else
    update public.conversaciones set ultimo_cliente_en = clock_timestamp(), actualizado_en = clock_timestamp()
    where negocio_id = p_negocio and id = v_conv;
  end if;

  return jsonb_build_object('conversacion_id', v_conv, 'mensaje_id', v_msj, 'duplicado', v_dup, 'estado', v_estado);
end $$;

/**
 * El motor reclama la conversación para contestar. Devuelve el turno, o null si no hay nada que
 * contestar, si la atiende una persona, si el asistente está apagado o si otro turno sigue vivo.
 */
create function public.reclamar_turno(p_negocio uuid, p_conversacion uuid, p_modelo text, p_segundos int default 90)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_turno uuid := gen_random_uuid();
begin
  update public.conversaciones c
  set turno_actual = v_turno,
      procesando_hasta = clock_timestamp() + make_interval(secs => least(greatest(p_segundos, 10), 300))
  where c.negocio_id = p_negocio and c.id = p_conversacion and c.estado = 'asistente'
    and (c.procesando_hasta is null or c.procesando_hasta < clock_timestamp())
    and exists (select 1 from public.negocios n where n.id = p_negocio and n.asistente_activo)
    -- Hay algo que contestar: un mensaje del cliente después de la última respuesta.
    and exists (
      select 1 from public.mensajes m
      where m.negocio_id = p_negocio and m.conversacion_id = p_conversacion and m.autor = 'cliente'
        and m.creado_en > coalesce((
          select max(r.creado_en) from public.mensajes r
          where r.negocio_id = p_negocio and r.conversacion_id = p_conversacion and r.autor in ('asistente', 'persona')
        ), '-infinity'));
  if not found then return null; end if;

  insert into public.turnos (id, negocio_id, conversacion_id, modelo) values (v_turno, p_negocio, p_conversacion, p_modelo);
  return v_turno;
end $$;

/** La conversación del turno, si el turno sigue siendo el vigente. Si no, MOS30. */
create function public.conversacion_del_turno(p_negocio uuid, p_turno uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  v_conv uuid;
begin
  select c.id into v_conv
  from public.turnos t
  join public.conversaciones c on c.negocio_id = t.negocio_id and c.id = t.conversacion_id
  where t.negocio_id = p_negocio and t.id = p_turno and t.terminado_en is null
    and c.turno_actual = p_turno and c.estado in ('asistente', 'espera_persona');
  if v_conv is null then
    raise exception using errcode = 'MOS30', message = 'La conversación la está atendiendo una persona o el turno ya no vale.';
  end if;
  return v_conv;
end $$;

create function public.registrar_accion(
  p_negocio uuid, p_turno uuid, p_herramienta text, p_entrada jsonb, p_resultado jsonb, p_ok boolean, p_resumen text)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.acciones (negocio_id, conversacion_id, turno_id, herramienta, entrada, resultado, ok, resumen)
  select p_negocio, t.conversacion_id, p_turno, p_herramienta, coalesce(p_entrada, '{}'), coalesce(p_resultado, '{}'), p_ok, p_resumen
  from public.turnos t where t.negocio_id = p_negocio and t.id = p_turno
  returning id into v_id;
  return v_id;
end $$;

/**
 * La respuesta del asistente. Solo sale si el turno sigue vigente: si una persona tomó la
 * conversación mientras tanto, devuelve null y el mensaje no existe.
 */
create function public.registrar_respuesta(p_negocio uuid, p_turno uuid, p_texto text)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_conv uuid;
  v_id   uuid;
begin
  select c.id into v_conv
  from public.turnos t
  join public.conversaciones c on c.negocio_id = t.negocio_id and c.id = t.conversacion_id
  where t.negocio_id = p_negocio and t.id = p_turno and t.terminado_en is null
    and c.turno_actual = p_turno and c.estado in ('asistente', 'espera_persona')
  for update of c;
  if v_conv is null then return null; end if;

  insert into public.mensajes (negocio_id, conversacion_id, autor, texto, turno_id)
  values (p_negocio, v_conv, 'asistente', btrim(p_texto), p_turno)
  returning id into v_id;
  update public.conversaciones set actualizado_en = clock_timestamp() where negocio_id = p_negocio and id = v_conv;
  return v_id;
end $$;

/** El asistente pasa la conversación a una persona del local. */
create function public.pasar_a_persona(p_negocio uuid, p_turno uuid, p_motivo text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv uuid := public.conversacion_del_turno(p_negocio, p_turno);
begin
  update public.conversaciones
  set estado = 'espera_persona', motivo = left(nullif(btrim(p_motivo), ''), 200), actualizado_en = clock_timestamp()
  where negocio_id = p_negocio and id = v_conv;
  return jsonb_build_object('estado', 'espera_persona', 'motivo', left(nullif(btrim(p_motivo), ''), 200));
end $$;

/** Cierra el turno y suelta la conversación. Idempotente. */
create function public.cerrar_turno(
  p_negocio uuid, p_turno uuid, p_resultado text, p_pasos int default 0, p_tokens_entrada int default 0, p_tokens_salida int default 0)
returns void language plpgsql set search_path = '' as $$
begin
  update public.turnos
  set terminado_en = coalesce(terminado_en, clock_timestamp()), resultado = coalesce(resultado, p_resultado),
      pasos = greatest(pasos, coalesce(p_pasos, 0)),
      tokens_entrada = greatest(tokens_entrada, coalesce(p_tokens_entrada, 0)),
      tokens_salida = greatest(tokens_salida, coalesce(p_tokens_salida, 0))
  where negocio_id = p_negocio and id = p_turno;
  update public.conversaciones set turno_actual = null, procesando_hasta = null
  where negocio_id = p_negocio and turno_actual = p_turno;
end $$;

revoke execute on function
  public.registrar_mensaje_cliente(uuid, text, text, text, text, text),
  public.reclamar_turno(uuid, uuid, text, int),
  public.conversacion_del_turno(uuid, uuid),
  public.registrar_accion(uuid, uuid, text, jsonb, jsonb, boolean, text),
  public.registrar_respuesta(uuid, uuid, text),
  public.pasar_a_persona(uuid, uuid, text),
  public.cerrar_turno(uuid, uuid, text, int, int, int)
  from public, anon, authenticated;
grant execute on function
  public.registrar_mensaje_cliente(uuid, text, text, text, text, text),
  public.reclamar_turno(uuid, uuid, text, int),
  public.conversacion_del_turno(uuid, uuid),
  public.registrar_accion(uuid, uuid, text, jsonb, jsonb, boolean, text),
  public.registrar_respuesta(uuid, uuid, text),
  public.pasar_a_persona(uuid, uuid, text),
  public.cerrar_turno(uuid, uuid, text, int, int, int)
  to service_role;
revoke execute on function public.constancia_no_cambia(), public.solo_en_cascada() from public, anon, authenticated;

-- ── Lo que hace una persona del local desde el panel ─────────────────────────

/** Toma la conversación: el asistente se calla hasta que la suelten. */
create function public.tomar_conversacion(p_conversacion uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c      public.conversaciones;
  v_yo   uuid;
  v_nom  text;
begin
  select * into c from public.conversaciones where id = p_conversacion for update;
  v_yo := case when c.id is null then null else public.miembro_actual(c.negocio_id) end;
  if v_yo is null then
    raise exception using errcode = 'MOS31', message = 'Esa conversación no es de tu negocio.';
  end if;
  if c.estado = 'cerrada' then
    raise exception using errcode = 'MOS31', message = 'La conversación está cerrada.';
  end if;
  if c.estado = 'persona' and c.tomada_por <> v_yo then
    raise exception using errcode = 'MOS31', message = 'Ya la está atendiendo otra persona del local.';
  end if;
  if c.estado = 'persona' then
    return jsonb_build_object('estado', 'persona', 'tomada_por', v_yo);
  end if;

  update public.conversaciones
  set estado = 'persona', tomada_por = v_yo, turno_actual = null, procesando_hasta = null, actualizado_en = clock_timestamp()
  where id = c.id;
  select m.nombre into v_nom from public.miembros m where m.negocio_id = c.negocio_id and m.id = v_yo;
  insert into public.mensajes (negocio_id, conversacion_id, autor, texto)
  values (c.negocio_id, c.id, 'sistema', v_nom || ' tomó la conversación.');
  return jsonb_build_object('estado', 'persona', 'tomada_por', v_yo);
end $$;

/** La suelta: vuelve a atender el asistente. La suelta quien la tomó, o el dueño. */
create function public.soltar_conversacion(p_conversacion uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c     public.conversaciones;
  v_yo  uuid;
  v_nom text;
begin
  select * into c from public.conversaciones where id = p_conversacion for update;
  v_yo := case when c.id is null then null else public.miembro_actual(c.negocio_id) end;
  if v_yo is null then
    raise exception using errcode = 'MOS31', message = 'Esa conversación no es de tu negocio.';
  end if;
  if c.estado <> 'persona' then
    raise exception using errcode = 'MOS31', message = 'Esa conversación no la está atendiendo una persona.';
  end if;
  if c.tomada_por <> v_yo and not public.es_dueno(c.negocio_id) then
    raise exception using errcode = 'MOS31', message = 'La tomó otra persona: la puede soltar ella o el dueño.';
  end if;

  update public.conversaciones
  set estado = 'asistente', tomada_por = null, motivo = null, actualizado_en = clock_timestamp()
  where id = c.id;
  select m.nombre into v_nom from public.miembros m where m.negocio_id = c.negocio_id and m.id = v_yo;
  insert into public.mensajes (negocio_id, conversacion_id, autor, texto)
  values (c.negocio_id, c.id, 'sistema', v_nom || ' le devolvió la conversación al asistente.');
  return jsonb_build_object('estado', 'asistente');
end $$;

/** Escribe como persona. Hay que haber tomado la conversación antes. */
create function public.responder_como_persona(p_conversacion uuid, p_texto text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c    public.conversaciones;
  v_yo uuid;
  v_id uuid;
begin
  select * into c from public.conversaciones where id = p_conversacion for update;
  v_yo := case when c.id is null then null else public.miembro_actual(c.negocio_id) end;
  if v_yo is null then
    raise exception using errcode = 'MOS31', message = 'Esa conversación no es de tu negocio.';
  end if;
  if c.estado <> 'persona' or c.tomada_por <> v_yo then
    raise exception using errcode = 'MOS31', message = 'Para escribir, primero tomá la conversación.';
  end if;
  if length(btrim(coalesce(p_texto, ''))) = 0 then
    raise exception using errcode = 'MOS31', message = 'El mensaje está vacío.';
  end if;

  insert into public.mensajes (negocio_id, conversacion_id, autor, texto, miembro_id)
  values (c.negocio_id, c.id, 'persona', left(btrim(p_texto), 4000), v_yo)
  returning id into v_id;
  update public.conversaciones set actualizado_en = clock_timestamp() where id = c.id;
  return v_id;
end $$;

revoke execute on function public.tomar_conversacion(uuid), public.soltar_conversacion(uuid),
  public.responder_como_persona(uuid, text) from public, anon;
grant execute on function public.tomar_conversacion(uuid), public.soltar_conversacion(uuid),
  public.responder_como_persona(uuid, text) to authenticated;

-- ── Permisos y RLS ───────────────────────────────────────────────────────────
-- Los miembros leen todo lo de su negocio. Escriben solo con las funciones de arriba.

revoke all on table public.clientes, public.conversaciones, public.turnos, public.mensajes, public.acciones
  from anon, authenticated;
grant select on table public.clientes, public.conversaciones, public.turnos, public.mensajes, public.acciones
  to authenticated;

alter table public.clientes       enable row level security;
alter table public.conversaciones enable row level security;
alter table public.turnos         enable row level security;
alter table public.mensajes       enable row level security;
alter table public.acciones       enable row level security;

create policy clientes_lectura       on public.clientes       for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy conversaciones_lectura on public.conversaciones for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy turnos_lectura         on public.turnos         for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy mensajes_lectura       on public.mensajes       for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy acciones_lectura       on public.acciones       for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
