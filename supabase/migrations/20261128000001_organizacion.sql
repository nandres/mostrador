-- Mostrador: los negocios y las personas que los atienden.
--
-- Cada fila de cada tabla lleva negocio_id, y las relaciones entre tablas usan claves foráneas
-- compuestas (negocio_id, id): la base rechaza cualquier cruce entre negocios aunque la
-- aplicación, el motor del asistente o una política se equivoquen.
--
-- Errores con código propio (la aplicación los traduce):
--   MOS01 el negocio se quedaría sin dueño activo
--   MOS02 una fila no se muda de negocio

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Búsqueda en español sin tildes: «arabe» encuentra «árabe» y «lomitos» encuentra «lomito».
create text search configuration public.es (copy = pg_catalog.spanish);
alter text search configuration public.es
  alter mapping for hword, hword_part, word with extensions.unaccent, pg_catalog.spanish_stem;

-- unaccent no se declara inmutable; con el diccionario fijo lo es, y hace falta para las
-- columnas generadas y los índices de trigramas.
create function public.plano(t text)
returns text language sql immutable parallel safe strict set search_path = '' as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, t));
$$;

create function public.unir(partes text[])
returns text language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_to_string(partes, ' '), '');
$$;

create table public.negocios (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 40),
  nombre              text not null check (length(btrim(nombre)) between 2 and 80),
  rubro               text not null check (rubro in ('comida', 'ferreteria')),
  zona_horaria        text not null default 'America/Asuncion',
  -- El número de WhatsApp del negocio. En la demo lleva el prefijo 0000: no es de nadie.
  telefono            text not null check (telefono ~ '^\+?[0-9 ]{6,20}$'),
  ubicacion           text not null default '' check (length(ubicacion) <= 160),
  formas_pago         text[] not null default '{efectivo}'
                      check (formas_pago <@ array['efectivo', 'pos', 'transferencia'] and cardinality(formas_pago) > 0),
  acepta_envio        boolean not null default true,
  acepta_retiro       boolean not null default true,
  pedido_minimo_envio bigint not null default 0 check (pedido_minimo_envio >= 0),
  envio_gratis_desde  bigint check (envio_gratis_desde > 0),
  -- El dueño puede apagar el asistente: los mensajes entran igual y esperan a una persona.
  asistente_activo    boolean not null default true,
  demo                boolean not null default false,
  creado_en           timestamptz not null default now(),
  check (acepta_envio or acepta_retiro),
  check (not demo or telefono like '0000 %')
);

-- Roles: el dueño administra el negocio; el equipo atiende conversaciones y pedidos.
create table public.miembros (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios on delete cascade,
  usuario_id uuid not null references auth.users on delete cascade,
  nombre     text not null check (length(btrim(nombre)) between 2 and 80),
  rol        text not null check (rol in ('dueno', 'equipo')),
  activo     boolean not null default true,
  creado_en  timestamptz not null default now(),
  unique (negocio_id, usuario_id),
  unique (negocio_id, id)
);
create index miembros_usuario on public.miembros (usuario_id);

-- ── Reglas que valen para cualquiera, también para el servidor ───────────────

create function public.fila_no_se_muda()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.negocio_id is distinct from old.negocio_id then
    raise exception using errcode = 'MOS02', message = 'Una fila no puede pasar a otro negocio.';
  end if;
  return new;
end $$;

create trigger miembros_no_se_mudan before update on public.miembros
  for each row execute function public.fila_no_se_muda();

create function public.cuidar_dueno()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.usuario_id is distinct from old.usuario_id then
    raise exception using errcode = 'MOS02', message = 'Una membresía no cambia de usuario.';
  end if;

  if old.rol = 'dueno' and old.activo and (tg_op = 'DELETE' or new.rol <> 'dueno' or not new.activo) then
    -- Bloquea el negocio para que dos dueños no se den de baja entre sí a la vez.
    perform 1 from public.negocios n where n.id = old.negocio_id for update;
    if found and not exists (
      select 1 from public.miembros m
      where m.negocio_id = old.negocio_id and m.id <> old.id and m.rol = 'dueno' and m.activo
    ) then
      raise exception using errcode = 'MOS01', message = 'El negocio no puede quedarse sin un dueño activo.';
    end if;
    -- Si el negocio ya no existe es porque se está borrando entero: se deja pasar.
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger miembros_cuidar_dueno before update or delete on public.miembros
  for each row execute function public.cuidar_dueno();

-- ── Ayudantes de permisos ────────────────────────────────────────────────────
-- Corren como dueño de la base (security definer) para leer miembros sin caer en la RLS de
-- la propia tabla. Un miembro desactivado no tiene rol.

create function public.rol_en(p_negocio uuid)
returns text language sql stable security definer set search_path = '' as $$
  select m.rol from public.miembros m
  where m.negocio_id = p_negocio and m.usuario_id = (select auth.uid()) and m.activo;
$$;

create function public.es_miembro(p_negocio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.rol_en(p_negocio) is not null;
$$;

create function public.es_dueno(p_negocio uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.rol_en(p_negocio) = 'dueno', false);
$$;

/** Los negocios donde la persona de la sesión es miembro activo (para políticas con índice). */
create function public.mis_negocios()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.negocio_id), '{}') from public.miembros m
  where m.usuario_id = (select auth.uid()) and m.activo;
$$;

create function public.miembro_actual(p_negocio uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.miembros m
  where m.negocio_id = p_negocio and m.usuario_id = (select auth.uid()) and m.activo;
$$;

-- Supabase da EXECUTE a anon y authenticated sobre las funciones nuevas de public;
-- "revoke ... from public" solo no alcanza. Se deja explícito quién llama cada una.
revoke execute on function public.rol_en(uuid), public.es_miembro(uuid), public.es_dueno(uuid),
  public.mis_negocios(), public.miembro_actual(uuid) from public, anon;
grant execute on function public.rol_en(uuid), public.es_miembro(uuid), public.es_dueno(uuid),
  public.mis_negocios(), public.miembro_actual(uuid) to authenticated;
revoke execute on function public.fila_no_se_muda(), public.cuidar_dueno() from public, anon, authenticated;

-- ── Permisos y RLS ───────────────────────────────────────────────────────────
-- Sin sesión no se ve nada. El teléfono simulado de la demo no entra por acá: lo atiende el
-- servidor, que sabe qué conversación es de cada visitante.

revoke all on table public.negocios, public.miembros from anon, authenticated;
grant select on table public.negocios, public.miembros to authenticated;
grant update (nombre, ubicacion, formas_pago, acepta_envio, acepta_retiro, pedido_minimo_envio,
              envio_gratis_desde, asistente_activo) on public.negocios to authenticated;

alter table public.negocios enable row level security;
alter table public.miembros enable row level security;

create policy negocios_lectura on public.negocios for select to authenticated
  using (array[id] <@ (select public.mis_negocios()));
create policy negocios_dueno on public.negocios for update to authenticated
  using (public.es_dueno(id)) with check (public.es_dueno(id));

create policy miembros_lectura on public.miembros for select to authenticated
  using (array[negocio_id] <@ (select public.mis_negocios()));
