-- Mostrador: lo que el negocio afirma. Catálogo con precios y stock, zonas de envío, horario
-- y la base de conocimiento (preguntas frecuentes).
--
-- El asistente lee todo esto con las funciones de abajo y nunca lo cambia. Los precios son
-- enteros en guaraníes: no hay decimales que redondear.

create table public.categorias (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios on delete cascade,
  nombre     text not null check (length(btrim(nombre)) between 2 and 40),
  orden      int not null default 0,
  unique (negocio_id, nombre),
  unique (negocio_id, id)
);

create table public.productos (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios on delete cascade,
  categoria_id  uuid not null,
  codigo        text not null check (codigo ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  nombre        text not null check (length(btrim(nombre)) between 2 and 80),
  descripcion   text not null default '' check (length(descripcion) <= 400),
  -- Otras formas en que la gente lo pide: «coca», «arabe», «cable de 2,5».
  alias         text[] not null default '{}',
  precio        bigint not null check (precio > 0 and precio < 100000000),
  unidad        text not null default 'unidad'
                check (unidad in ('unidad', 'metro', 'kilo', 'litro', 'bolsa', 'caja', 'rollo', 'barra', 'par')),
  -- Se vende por fracción (metros de cable, kilos de clavos).
  fraccionable  boolean not null default false,
  -- Sin control de stock (la comida) va en null.
  stock         numeric(12, 3) check (stock >= 0),
  activo        boolean not null default true,
  busqueda      tsvector generated always as (
                  setweight(to_tsvector('public.es', nombre), 'A')
                  || setweight(to_tsvector('public.es', public.unir(alias)), 'A')
                  || setweight(to_tsvector('public.es', descripcion), 'C')) stored,
  plano         text generated always as (public.plano(nombre || ' ' || public.unir(alias))) stored,
  creado_en     timestamptz not null default now(),
  modificado_en timestamptz not null default now(),
  unique (negocio_id, codigo),
  unique (negocio_id, id),
  foreign key (negocio_id, categoria_id) references public.categorias (negocio_id, id)
);
create index productos_negocio on public.productos (negocio_id, categoria_id);
create index productos_busqueda on public.productos using gin (busqueda);
create index productos_trigramas on public.productos using gin (plano extensions.gin_trgm_ops);

create table public.zonas_envio (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios on delete cascade,
  nombre     text not null check (length(btrim(nombre)) between 2 and 40),
  -- Barrios o ciudades que cubre la zona, como los escribe la gente.
  lugares    text[] not null check (cardinality(lugares) > 0),
  costo      bigint not null check (costo >= 0),
  minutos    int not null check (minutos between 10 and 1440),
  activa     boolean not null default true,
  unique (negocio_id, nombre),
  unique (negocio_id, id)
);

-- Un tramo de atención por fila. Si cierra antes de la hora en que abre, cierra después de
-- medianoche (una lomitería de 18:30 a 00:30). dia: 0 domingo … 6 sábado.
create table public.horarios (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios on delete cascade,
  dia        smallint not null check (dia between 0 and 6),
  abre       time not null,
  cierra     time not null check (cierra <> abre),
  unique (negocio_id, dia, abre)
);

create table public.conocimiento (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios on delete cascade,
  tema          text not null check (length(btrim(tema)) between 2 and 80),
  respuesta     text not null check (length(btrim(respuesta)) between 2 and 800),
  etiquetas     text[] not null default '{}',
  activo        boolean not null default true,
  busqueda      tsvector generated always as (
                  setweight(to_tsvector('public.es', tema), 'A')
                  || setweight(to_tsvector('public.es', public.unir(etiquetas)), 'A')
                  || setweight(to_tsvector('public.es', respuesta), 'B')) stored,
  plano         text generated always as (public.plano(tema || ' ' || public.unir(etiquetas))) stored,
  creado_en     timestamptz not null default now(),
  modificado_en timestamptz not null default now(),
  unique (negocio_id, tema),
  unique (negocio_id, id)
);
create index conocimiento_busqueda on public.conocimiento using gin (busqueda);

create trigger categorias_no_se_mudan   before update on public.categorias   for each row execute function public.fila_no_se_muda();
create trigger productos_no_se_mudan    before update on public.productos    for each row execute function public.fila_no_se_muda();
create trigger zonas_no_se_mudan        before update on public.zonas_envio  for each row execute function public.fila_no_se_muda();
create trigger horarios_no_se_mudan     before update on public.horarios     for each row execute function public.fila_no_se_muda();
create trigger conocimiento_no_se_muda  before update on public.conocimiento for each row execute function public.fila_no_se_muda();

-- ── Lo que consulta el asistente ─────────────────────────────────────────────
-- Las llama el servidor con la clave secreta (el asistente no es un usuario con sesión).
-- Cada una recibe el negocio y no mira nada fuera de él.

/**
 * Productos activos que coinciden con lo que escribió el cliente: búsqueda en español sin
 * tildes (con raíces: «lomitos» es «lomito») y, para los errores de tipeo, trigramas. Se queda
 * con los que andan cerca del mejor: buscar «lomito árabe» no trae todos los lomitos.
 */
create function public.buscar_productos(p_negocio uuid, p_texto text, p_limite int default 6)
returns table (id uuid, codigo text, nombre text, precio bigint, unidad text, fraccionable boolean,
               stock numeric, categoria text, puntaje real)
language sql stable set search_path = '' as $$
  with q as (
    select public.plano(btrim(p_texto)) as plano,
           websearch_to_tsquery('public.es', p_texto) as consulta
  ), r as (
    select p.id, p.codigo, p.nombre, p.precio, p.unidad, p.fraccionable, p.stock, c.nombre as categoria,
           greatest(ts_rank(p.busqueda, q.consulta) * 2, extensions.word_similarity(q.plano, p.plano))::real as puntaje
    from public.productos p
    join public.categorias c on c.negocio_id = p.negocio_id and c.id = p.categoria_id
    cross join q
    where p.negocio_id = p_negocio and p.activo and length(q.plano) > 0
      and (p.busqueda @@ q.consulta or extensions.word_similarity(q.plano, p.plano) >= 0.45)
  )
  select s.id, s.codigo, s.nombre, s.precio, s.unidad, s.fraccionable, s.stock, s.categoria, s.puntaje
  from (select r.*, max(r.puntaje) over () as mejor from r) s
  where s.puntaje >= s.mejor * 0.6
  order by s.puntaje desc, s.precio, s.nombre
  limit least(greatest(coalesce(p_limite, 6), 1), 12);
$$;

/** La zona de envío que cubre el lugar que nombró el cliente, o ninguna fila. */
create function public.cotizar_envio(p_negocio uuid, p_lugar text)
returns table (zona_id uuid, zona text, lugar text, costo bigint, minutos int, parecido real)
language sql stable set search_path = '' as $$
  select z.id, z.nombre, l.lugar, z.costo, z.minutos,
         extensions.similarity(public.plano(btrim(p_lugar)), public.plano(l.lugar))::real
  from public.zonas_envio z
  cross join lateral unnest(z.lugares) as l(lugar)
  where z.negocio_id = p_negocio and z.activa and length(btrim(coalesce(p_lugar, ''))) > 1
    and (public.plano(l.lugar) = public.plano(btrim(p_lugar))
         or extensions.similarity(public.plano(btrim(p_lugar)), public.plano(l.lugar)) >= 0.5
         or extensions.word_similarity(public.plano(l.lugar), public.plano(btrim(p_lugar))) >= 0.8)
  order by 6 desc, z.costo
  limit 1;
$$;

/** Respuestas de la base de conocimiento para lo que preguntó el cliente. */
create function public.consultar_conocimiento(p_negocio uuid, p_texto text)
returns table (id uuid, tema text, respuesta text, puntaje real)
language sql stable set search_path = '' as $$
  with q as (
    select public.plano(btrim(p_texto)) as plano,
           websearch_to_tsquery('public.es', p_texto) as estricta,
           -- Una pregunta suelta («hacen factura?») rara vez repite todas las palabras del tema:
           -- la búsqueda amplia acepta cualquiera de ellas.
           nullif(replace(plainto_tsquery('public.es', p_texto)::text, ' & ', ' | '), '')::tsquery as amplia
  )
  select k.id, k.tema, k.respuesta,
         greatest(ts_rank(k.busqueda, coalesce(q.amplia, q.estricta)), extensions.word_similarity(q.plano, k.plano))::real
  from public.conocimiento k cross join q
  where k.negocio_id = p_negocio and k.activo and length(q.plano) > 0
    and (k.busqueda @@ q.estricta
         or (q.amplia is not null and k.busqueda @@ q.amplia)
         or extensions.word_similarity(q.plano, k.plano) >= 0.5)
  order by 4 desc
  limit 3;
$$;

/**
 * Si el negocio está abierto en un momento dado, hasta qué hora, y cuándo vuelve a abrir.
 * Entiende los tramos que pasan la medianoche.
 */
create function public.estado_horario(p_negocio uuid, p_en timestamptz default now())
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_zona   text;
  v_local  timestamp;
  v_dia    int;
  v_hora   time;
  v_hasta  timestamp;
  v_prox   timestamp;
  v_hoy    jsonb;
  d        int;
  h        record;
begin
  select n.zona_horaria into v_zona from public.negocios n where n.id = p_negocio;
  if v_zona is null then return null; end if;
  v_local := p_en at time zone v_zona;
  v_dia := extract(dow from v_local)::int;
  v_hora := v_local::time;

  -- ¿Está adentro de un tramo de hoy, o de uno de ayer que pasó la medianoche?
  for h in
    select t.dia, t.abre, t.cierra from public.horarios t
    where t.negocio_id = p_negocio and t.dia in (v_dia, (v_dia + 6) % 7)
  loop
    if h.dia = v_dia and h.abre <= v_hora and (h.cierra > v_hora or h.cierra < h.abre) then
      v_hasta := case when h.cierra > h.abre then v_local::date + h.cierra else v_local::date + 1 + h.cierra end;
    elsif h.dia = (v_dia + 6) % 7 and h.cierra < h.abre and v_hora < h.cierra then
      v_hasta := v_local::date + h.cierra;
    end if;
  end loop;

  -- Próxima apertura: el primer tramo que empieza después de ahora, en los siete días que vienen.
  for d in 0..7 loop
    select min(v_local::date + d + t.abre) into v_prox
    from public.horarios t
    where t.negocio_id = p_negocio and t.dia = (v_dia + d) % 7 and v_local::date + d + t.abre > v_local;
    exit when v_prox is not null;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('abre', to_char(t.abre, 'HH24:MI'), 'cierra', to_char(t.cierra, 'HH24:MI'))
                            order by t.abre), '[]')
  into v_hoy from public.horarios t where t.negocio_id = p_negocio and t.dia = v_dia;

  return jsonb_build_object(
    'abierto', v_hasta is not null,
    'cierra_a', to_char(v_hasta, 'HH24:MI'),
    'abre_proximo', to_char(v_prox, 'YYYY-MM-DD"T"HH24:MI'),
    'dia_proximo', (array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[extract(dow from v_prox)::int + 1],
    'hora_proxima', to_char(v_prox, 'HH24:MI'),
    'hoy', v_hoy
  );
end $$;

revoke execute on function public.buscar_productos(uuid, text, int), public.cotizar_envio(uuid, text),
  public.consultar_conocimiento(uuid, text), public.estado_horario(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.buscar_productos(uuid, text, int), public.cotizar_envio(uuid, text),
  public.consultar_conocimiento(uuid, text), public.estado_horario(uuid, timestamptz)
  to service_role;
revoke execute on function public.plano(text), public.unir(text[]) from anon;

-- ── Permisos y RLS ───────────────────────────────────────────────────────────
-- Los miembros leen el catálogo de su negocio. Editarlo llega en la fase 3.

revoke all on table public.categorias, public.productos, public.zonas_envio, public.horarios, public.conocimiento
  from anon, authenticated;
grant select on table public.categorias, public.productos, public.zonas_envio, public.horarios, public.conocimiento
  to authenticated;

alter table public.categorias   enable row level security;
alter table public.productos    enable row level security;
alter table public.zonas_envio  enable row level security;
alter table public.horarios     enable row level security;
alter table public.conocimiento enable row level security;

create policy categorias_lectura   on public.categorias   for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy productos_lectura    on public.productos    for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy zonas_lectura        on public.zonas_envio  for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy horarios_lectura     on public.horarios     for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy conocimiento_lectura on public.conocimiento for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
