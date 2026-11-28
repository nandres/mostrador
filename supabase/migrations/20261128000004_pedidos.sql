-- Mostrador: los pedidos. Los arma el asistente dentro del chat, pero cada cifra la pone la base:
-- el precio sale del catálogo al agregar, los importes y el total se calculan acá, el envío sale
-- de la zona y el número de pedido lo da un numerador por negocio. El asistente no tiene ninguna
-- herramienta que reciba un precio.
--
-- Errores (el mensaje está escrito para que el asistente se lo pueda explicar al cliente):
--   MOS10 no alcanza el stock
--   MOS11 cantidad inválida
--   MOS12 el producto no está en el catálogo
--   MOS14 no hay un pedido en curso, o ese renglón no es del pedido
--   MOS15 el pedido ya está confirmado: no se cambia
--   MOS16 falta un dato para confirmar
--   MOS17 no llega al mínimo para envío
--   MOS18 no hay envío a ese lugar
--   MOS19 forma de pago que el negocio no acepta
--   MOS20 el cliente todavía no vio el resumen con este total y no respondió

create table public.numeradores_pedido (
  negocio_id uuid primary key references public.negocios on delete cascade,
  ultimo     int not null default 0 check (ultimo >= 0)
);

create table public.pedidos (
  id                  uuid primary key default gen_random_uuid(),
  negocio_id          uuid not null references public.negocios on delete cascade,
  conversacion_id     uuid not null,
  cliente_id          uuid not null,
  numero              int check (numero > 0),
  estado              text not null default 'armando'
                      check (estado in ('armando', 'confirmado', 'en_preparacion', 'en_camino', 'listo', 'entregado', 'cancelado')),
  entrega             text check (entrega in ('envio', 'retiro')),
  zona_id             uuid,
  lugar               text check (length(lugar) <= 80),
  direccion           text check (length(direccion) <= 200),
  forma_pago          text check (forma_pago in ('efectivo', 'pos', 'transferencia')),
  nota                text check (length(nota) <= 300),
  subtotal            bigint not null default 0 check (subtotal >= 0),
  costo_envio         bigint not null default 0 check (costo_envio >= 0),
  total               bigint generated always as (subtotal + costo_envio) stored,
  -- Qué total vio el cliente en el último resumen, y cuándo.
  resumen_total       bigint,
  resumen_mostrado_en timestamptz,
  -- Si se confirmó con el local cerrado, para cuándo queda.
  programado_para     timestamptz,
  modificado_en       timestamptz not null default clock_timestamp(),
  confirmado_en       timestamptz,
  creado_en           timestamptz not null default clock_timestamp(),
  unique (negocio_id, numero),
  unique (negocio_id, id),
  foreign key (negocio_id, conversacion_id) references public.conversaciones (negocio_id, id) on delete cascade,
  foreign key (negocio_id, cliente_id) references public.clientes (negocio_id, id) on delete cascade,
  foreign key (negocio_id, zona_id) references public.zonas_envio (negocio_id, id),
  check (estado in ('armando', 'cancelado') or numero is not null),
  check (entrega is distinct from 'envio' or zona_id is not null)
);
-- Un solo pedido en curso por conversación.
create unique index pedidos_uno_en_curso on public.pedidos (negocio_id, conversacion_id) where estado = 'armando';
create index pedidos_negocio on public.pedidos (negocio_id, estado, creado_en desc);

create table public.pedido_items (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null references public.negocios on delete cascade,
  pedido_id       uuid not null,
  producto_id     uuid not null,
  -- Copia del catálogo al momento de agregar: si después cambia el precio, el pedido no cambia.
  codigo          text not null,
  nombre          text not null,
  unidad          text not null,
  cantidad        numeric(10, 3) not null check (cantidad > 0 and cantidad <= 999),
  precio_unitario bigint not null check (precio_unitario > 0),
  importe         bigint generated always as (round(cantidad * precio_unitario)::bigint) stored,
  nota            text check (length(nota) <= 120),
  creado_en       timestamptz not null default clock_timestamp(),
  unique (negocio_id, id),
  foreign key (negocio_id, pedido_id) references public.pedidos (negocio_id, id) on delete cascade,
  foreign key (negocio_id, producto_id) references public.productos (negocio_id, id)
);
create index pedido_items_pedido on public.pedido_items (negocio_id, pedido_id, creado_en);

create trigger pedidos_no_se_mudan      before update on public.pedidos      for each row execute function public.fila_no_se_muda();
create trigger pedido_items_no_se_mudan before update on public.pedido_items for each row execute function public.fila_no_se_muda();

-- ── Cuentas ──────────────────────────────────────────────────────────────────

/** Guaraníes con punto de miles: Gs. 78.000 */
create function public.gs(n bigint)
returns text language sql immutable parallel safe set search_path = '' as $$
  select 'Gs. ' || replace(to_char(coalesce(n, 0), 'FM999,999,999,990'), ',', '.');
$$;

/** Cantidad sin ceros de más y con coma decimal: 2, 2,5, 0,75 */
create function public.cant(c numeric)
returns text language sql immutable parallel safe set search_path = '' as $$
  select replace(rtrim(rtrim(c::text, '0'), '.'), '.', ',');
$$;

/** «25 metros», «1 bolsa», «2,5 kilos». */
create function public.cant_unidad(c numeric, u text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select public.cant(c) || ' ' || case
    when c = 1 then u
    when u = 'unidad' then 'unidades'
    when u = 'par' then 'pares'
    else u || 's' end;
$$;

/** Subtotal y envío a partir de los renglones. Lo llaman los disparadores y fijar_entrega. */
create function public.recalcular_pedido(p_negocio uuid, p_pedido uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_sub    bigint;
  v_gratis bigint;
begin
  select coalesce(sum(i.importe), 0) into v_sub from public.pedido_items i
  where i.negocio_id = p_negocio and i.pedido_id = p_pedido;
  select n.envio_gratis_desde into v_gratis from public.negocios n where n.id = p_negocio;

  update public.pedidos p
  set subtotal = v_sub,
      costo_envio = case
        when p.entrega = 'envio' then
          case when v_gratis is not null and v_sub >= v_gratis then 0
               else coalesce((select z.costo from public.zonas_envio z where z.negocio_id = p.negocio_id and z.id = p.zona_id), 0) end
        else 0 end,
      modificado_en = clock_timestamp()
  where p.negocio_id = p_negocio and p.id = p_pedido;
end $$;

-- Los renglones solo cambian mientras el pedido está en curso. El borrado en cascada (el pedido
-- o el negocio entero) pasa.
create function public.cuidar_renglon()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_negocio uuid;
  v_pedido  uuid;
  v_estado  text;
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    v_negocio := old.negocio_id; v_pedido := old.pedido_id;
  else
    v_negocio := new.negocio_id; v_pedido := new.pedido_id;
  end if;
  select p.estado into v_estado from public.pedidos p where p.negocio_id = v_negocio and p.id = v_pedido;
  if v_estado is distinct from 'armando' then
    raise exception using errcode = 'MOS15', message = 'El pedido ya está confirmado: no se cambia.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger pedido_items_cuidar before insert or update or delete on public.pedido_items
  for each row execute function public.cuidar_renglon();

create function public.renglon_cambiado()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return null; end if;
    perform public.recalcular_pedido(old.negocio_id, old.pedido_id);
  else
    perform public.recalcular_pedido(new.negocio_id, new.pedido_id);
  end if;
  return null;
end $$;

create trigger pedido_items_recalcular after insert or update or delete on public.pedido_items
  for each row execute function public.renglon_cambiado();

/**
 * El pedido como lo ven el asistente y el panel: renglones, cuentas, lo que falta para
 * confirmar y el resumen ya escrito, con las cifras de la base.
 */
create function public.pedido_json(p_negocio uuid, p_pedido uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  p          public.pedidos;
  n          public.negocios;
  v_items    jsonb;
  v_falta    text[] := '{}';
  v_lineas   text;
  v_resumen  text;
  v_zona     text;
begin
  select * into p from public.pedidos where negocio_id = p_negocio and id = p_pedido;
  if p.id is null then return null; end if;
  select * into n from public.negocios where id = p_negocio;
  select z.nombre into v_zona from public.zonas_envio z where z.negocio_id = p_negocio and z.id = p.zona_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id, 'producto_id', i.producto_id, 'codigo', i.codigo, 'nombre', i.nombre, 'unidad', i.unidad,
           'cantidad', i.cantidad, 'precio_unitario', i.precio_unitario, 'importe', i.importe, 'nota', i.nota)
         order by i.creado_en), '[]'),
         string_agg('• ' || public.cant(i.cantidad) || ' × ' || i.nombre
                    || coalesce(' (' || i.nota || ')', '') || ': ' || public.gs(i.importe), E'\n' order by i.creado_en)
  into v_items, v_lineas
  from public.pedido_items i where i.negocio_id = p_negocio and i.pedido_id = p.id;

  if jsonb_array_length(v_items) = 0 then v_falta := v_falta || 'productos'::text; end if;
  if p.entrega is null then v_falta := v_falta || 'envío o retiro'::text; end if;
  if p.entrega = 'envio' and p.direccion is null then v_falta := v_falta || 'dirección de entrega'::text; end if;
  if p.forma_pago is null then v_falta := v_falta || 'forma de pago'::text; end if;
  if p.entrega = 'envio' and p.subtotal < n.pedido_minimo_envio then
    v_falta := v_falta || ('llegar al mínimo para envío de ' || public.gs(n.pedido_minimo_envio));
  end if;

  v_resumen := coalesce(v_lineas, '(sin productos)')
    || case p.entrega
         when 'envio' then E'\nEnvío a ' || coalesce(p.lugar, v_zona) || ': '
                           || case when p.costo_envio = 0 then 'sin costo' else public.gs(p.costo_envio) end
         when 'retiro' then E'\nRetira en el local'
         else '' end
    || E'\nTotal: ' || public.gs(p.subtotal + p.costo_envio)
    || case p.forma_pago
         when 'efectivo' then ' · Paga en efectivo'
         when 'pos' then ' · Paga con POS al recibir'
         when 'transferencia' then ' · Paga por transferencia'
         else '' end;

  return jsonb_build_object(
    'id', p.id, 'numero', p.numero, 'estado', p.estado,
    'entrega', p.entrega, 'zona', v_zona, 'lugar', p.lugar, 'direccion', p.direccion,
    'forma_pago', p.forma_pago, 'nota', p.nota,
    'subtotal', p.subtotal, 'costo_envio', p.costo_envio, 'total', p.total,
    'programado_para', p.programado_para,
    'items', v_items, 'faltantes', to_jsonb(v_falta), 'resumen', v_resumen);
end $$;

/** El pedido en curso de la conversación del turno; si no hay, lo abre. */
create function public.pedido_en_curso(p_negocio uuid, p_conversacion uuid, p_crear boolean)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  select p.id into v_id from public.pedidos p
  where p.negocio_id = p_negocio and p.conversacion_id = p_conversacion and p.estado = 'armando';
  if v_id is not null or not p_crear then return v_id; end if;

  insert into public.pedidos (negocio_id, conversacion_id, cliente_id)
  select c.negocio_id, c.id, c.cliente_id from public.conversaciones c
  where c.negocio_id = p_negocio and c.id = p_conversacion
  on conflict (negocio_id, conversacion_id) where estado = 'armando' do nothing
  returning id into v_id;

  if v_id is null then
    select p.id into v_id from public.pedidos p
    where p.negocio_id = p_negocio and p.conversacion_id = p_conversacion and p.estado = 'armando';
  end if;
  return v_id;
end $$;

-- ── Herramientas del asistente ───────────────────────────────────────────────
-- Todas piden un turno vigente (MOS30 si una persona tomó la conversación).

/** El pedido en curso o, si no hay, el último confirmado de la conversación. */
create function public.ver_pedido(p_negocio uuid, p_turno uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_id   uuid;
begin
  v_id := public.pedido_en_curso(p_negocio, v_conv, false);
  if v_id is null then
    select p.id into v_id from public.pedidos p
    where p.negocio_id = p_negocio and p.conversacion_id = v_conv and p.estado <> 'cancelado'
    order by p.creado_en desc limit 1;
  end if;
  return coalesce(public.pedido_json(p_negocio, v_id), jsonb_build_object('estado', 'sin_pedido'));
end $$;

-- El asistente nombra los productos por su código del catálogo (LOM-ARA), que es corto y no se
-- confunde: un modelo chico copia mal un uuid.
create function public.agregar_al_pedido(p_negocio uuid, p_turno uuid, p_codigo text, p_cantidad numeric, p_nota text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv   uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_pedido uuid;
  v_nota   text := left(nullif(btrim(p_nota), ''), 120);
  pr       public.productos;
  v_ya     numeric;
  v_item   uuid;
begin
  select * into pr from public.productos where negocio_id = p_negocio and codigo = upper(btrim(p_codigo)) and activo;
  if pr.id is null then
    raise exception using errcode = 'MOS12',
      message = 'No hay ningún producto con el código «' || coalesce(btrim(p_codigo), '') || '». Buscalo con buscar_productos y usá el código que devuelve.';
  end if;
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > 999 then
    raise exception using errcode = 'MOS11', message = 'La cantidad tiene que ser mayor que cero y menor que mil.';
  end if;
  if not pr.fraccionable and p_cantidad <> trunc(p_cantidad) then
    raise exception using errcode = 'MOS11', message = pr.nombre || ' se vende por ' || pr.unidad || ' entera, sin fracciones.';
  end if;

  v_pedido := public.pedido_en_curso(p_negocio, v_conv, true);
  select coalesce(sum(i.cantidad), 0) into v_ya from public.pedido_items i
  where i.negocio_id = p_negocio and i.pedido_id = v_pedido and i.producto_id = pr.id;
  if pr.stock is not null and v_ya + p_cantidad > pr.stock then
    raise exception using errcode = 'MOS10',
      message = case when pr.stock = 0 then 'No queda stock de ' || pr.nombre || '.'
                     else 'Solo quedan ' || public.cant_unidad(pr.stock, pr.unidad) || ' de ' || pr.nombre
                          || case when v_ya > 0 then ', y ya hay ' || public.cant(v_ya) || ' en el pedido.' else '.' end end;
  end if;

  select i.id into v_item from public.pedido_items i
  where i.negocio_id = p_negocio and i.pedido_id = v_pedido and i.producto_id = pr.id and i.nota is not distinct from v_nota;
  if v_item is not null then
    update public.pedido_items set cantidad = cantidad + p_cantidad where negocio_id = p_negocio and id = v_item;
  else
    if (select count(*) from public.pedido_items i where i.negocio_id = p_negocio and i.pedido_id = v_pedido) >= 40 then
      raise exception using errcode = 'MOS11', message = 'El pedido ya tiene 40 renglones: para algo más grande, mejor con una persona.';
    end if;
    insert into public.pedido_items (negocio_id, pedido_id, producto_id, codigo, nombre, unidad, cantidad, precio_unitario, nota)
    values (p_negocio, v_pedido, pr.id, pr.codigo, pr.nombre, pr.unidad, p_cantidad, pr.precio, v_nota);
  end if;

  return public.pedido_json(p_negocio, v_pedido);
end $$;

/**
 * Quita un producto del pedido en curso, entero o una parte. Si el mismo producto está en dos
 * renglones con notas distintas, hay que decir cuál (la nota).
 */
create function public.quitar_del_pedido(p_negocio uuid, p_turno uuid, p_codigo text, p_cantidad numeric default null,
                                         p_nota text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv   uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_pedido uuid := public.pedido_en_curso(p_negocio, v_conv, false);
  v_item   uuid;
  v_cant   numeric;
  v_n      int;
  v_notas  text;
begin
  select count(*), min(i.id::text)::uuid, string_agg(coalesce(i.nota, 'sin nota'), ', ')
  into v_n, v_item, v_notas
  from public.pedido_items i
  where i.negocio_id = p_negocio and i.pedido_id = v_pedido and i.codigo = upper(btrim(p_codigo))
    and (nullif(btrim(p_nota), '') is null or i.nota is not distinct from btrim(p_nota));
  if v_pedido is null or v_n = 0 then
    raise exception using errcode = 'MOS14', message = 'Ese producto no está en el pedido en curso. Mirá el pedido con ver_pedido.';
  end if;
  if v_n > 1 then
    raise exception using errcode = 'MOS14', message = 'Ese producto está en ' || v_n || ' renglones (' || v_notas || '): decí la nota del que hay que quitar.';
  end if;
  select i.cantidad into v_cant from public.pedido_items i where i.negocio_id = p_negocio and i.id = v_item;
  if p_cantidad is null or p_cantidad >= v_cant then
    delete from public.pedido_items where negocio_id = p_negocio and id = v_item;
  elsif p_cantidad <= 0 then
    raise exception using errcode = 'MOS11', message = 'La cantidad a quitar tiene que ser mayor que cero.';
  else
    update public.pedido_items set cantidad = cantidad - p_cantidad where negocio_id = p_negocio and id = v_item;
  end if;
  return public.pedido_json(p_negocio, v_pedido);
end $$;

create function public.fijar_entrega(p_negocio uuid, p_turno uuid, p_entrega text, p_lugar text default null,
                                     p_direccion text default null, p_nota text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv   uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_pedido uuid;
  n        public.negocios;
  z        record;
begin
  select * into n from public.negocios where id = p_negocio;
  v_pedido := public.pedido_en_curso(p_negocio, v_conv, true);

  if p_entrega = 'retiro' then
    if not n.acepta_retiro then
      raise exception using errcode = 'MOS16', message = 'Este negocio no tiene retiro en el local: solo envío.';
    end if;
    update public.pedidos set entrega = 'retiro', zona_id = null, lugar = null, direccion = null,
                              nota = coalesce(left(nullif(btrim(p_nota), ''), 300), nota)
    where negocio_id = p_negocio and id = v_pedido;
  elsif p_entrega = 'envio' then
    if not n.acepta_envio then
      raise exception using errcode = 'MOS16', message = 'Este negocio no hace envíos: solo retiro en el local.';
    end if;
    select * into z from public.cotizar_envio(p_negocio, p_lugar);
    if z.zona_id is null then
      raise exception using errcode = 'MOS18',
        message = 'No hay envío a «' || coalesce(btrim(p_lugar), '') || '». Se puede ofrecer retiro en el local o pasar a una persona.';
    end if;
    update public.pedidos set entrega = 'envio', zona_id = z.zona_id, lugar = z.lugar,
                              direccion = coalesce(left(nullif(btrim(p_direccion), ''), 200), direccion),
                              nota = coalesce(left(nullif(btrim(p_nota), ''), 300), nota)
    where negocio_id = p_negocio and id = v_pedido;
  else
    raise exception using errcode = 'MOS16', message = 'La entrega es «envio» o «retiro».';
  end if;

  perform public.recalcular_pedido(p_negocio, v_pedido);
  return public.pedido_json(p_negocio, v_pedido);
end $$;

create function public.fijar_pago(p_negocio uuid, p_turno uuid, p_forma text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv   uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_pedido uuid;
  v_formas text[];
begin
  select n.formas_pago into v_formas from public.negocios n where n.id = p_negocio;
  if p_forma is null or not (p_forma = any (v_formas)) then
    raise exception using errcode = 'MOS19',
      message = 'Las formas de pago de este negocio son: ' || array_to_string(v_formas, ', ') || '.';
  end if;
  v_pedido := public.pedido_en_curso(p_negocio, v_conv, true);
  -- La forma de pago no cambia ninguna cifra: no invalida el resumen que el cliente ya vio.
  update public.pedidos set forma_pago = p_forma
  where negocio_id = p_negocio and id = v_pedido;
  return public.pedido_json(p_negocio, v_pedido);
end $$;

/**
 * El motor lo llama después de mandar una respuesta que muestra el resumen. Solo queda anotado
 * si el total que se mostró es el total de ahora.
 */
create function public.marcar_resumen_mostrado(p_negocio uuid, p_turno uuid, p_total bigint)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_conv   uuid;
  v_pedido uuid;
begin
  select t.conversacion_id into v_conv from public.turnos t where t.negocio_id = p_negocio and t.id = p_turno;
  v_pedido := public.pedido_en_curso(p_negocio, v_conv, false);
  update public.pedidos set resumen_total = p_total, resumen_mostrado_en = clock_timestamp()
  where negocio_id = p_negocio and id = v_pedido and total = p_total;
  return found;
end $$;

create function public.confirmar_pedido(p_negocio uuid, p_turno uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv    uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_pedido  uuid := public.pedido_en_curso(p_negocio, v_conv, false);
  p         public.pedidos;
  v_json    jsonb;
  v_horario jsonb;
  v_numero  int;
  v_prog    timestamptz;
  i         record;
begin
  if v_pedido is null then
    raise exception using errcode = 'MOS14', message = 'No hay un pedido en curso para confirmar.';
  end if;
  select * into p from public.pedidos where negocio_id = p_negocio and id = v_pedido for update;
  v_json := public.pedido_json(p_negocio, v_pedido);

  if jsonb_array_length(v_json -> 'faltantes') > 0 then
    raise exception using errcode = case when exists (select 1 from jsonb_array_elements_text(v_json -> 'faltantes') f where f like 'llegar al mínimo%')
                                         then 'MOS17' else 'MOS16' end,
      message = 'Para confirmar falta: ' || (select string_agg(f, ', ') from jsonb_array_elements_text(v_json -> 'faltantes') f) || '.';
  end if;

  -- El cliente tiene que haber visto este total y haber contestado después.
  if p.resumen_mostrado_en is null or p.resumen_total is distinct from p.total or p.resumen_mostrado_en < p.modificado_en
     or not exists (select 1 from public.mensajes m
                    where m.negocio_id = p_negocio and m.conversacion_id = v_conv and m.autor = 'cliente'
                      and m.creado_en > p.resumen_mostrado_en) then
    raise exception using errcode = 'MOS20',
      message = 'Antes de confirmar, mostrale al cliente el resumen con el total (ver_pedido) y esperá que diga que sí.';
  end if;

  -- El stock se descuenta al confirmar, y si en el medio alguien se llevó lo último, no se confirma.
  for i in select it.producto_id, sum(it.cantidad) as cantidad, max(it.nombre) as nombre
           from public.pedido_items it where it.negocio_id = p_negocio and it.pedido_id = v_pedido group by it.producto_id loop
    update public.productos set stock = stock - i.cantidad, modificado_en = now()
    where negocio_id = p_negocio and id = i.producto_id and stock is not null and stock >= i.cantidad;
    if not found and exists (select 1 from public.productos pr where pr.negocio_id = p_negocio and pr.id = i.producto_id and pr.stock is not null) then
      raise exception using errcode = 'MOS10', message = 'Mientras tanto se terminó el stock de ' || i.nombre || '.';
    end if;
  end loop;

  -- Con el local cerrado, el pedido queda para cuando abra.
  v_horario := public.estado_horario(p_negocio, clock_timestamp());
  if not coalesce((v_horario ->> 'abierto')::boolean, true) and v_horario ->> 'abre_proximo' is not null then
    v_prog := ((v_horario ->> 'abre_proximo')::timestamp) at time zone (select n.zona_horaria from public.negocios n where n.id = p_negocio);
  end if;

  insert into public.numeradores_pedido (negocio_id, ultimo) values (p_negocio, 1)
  on conflict (negocio_id) do update set ultimo = public.numeradores_pedido.ultimo + 1
  returning ultimo into v_numero;

  update public.pedidos
  set estado = 'confirmado', numero = v_numero, confirmado_en = clock_timestamp(), programado_para = v_prog
  where negocio_id = p_negocio and id = v_pedido;
  update public.conversaciones set actualizado_en = clock_timestamp() where negocio_id = p_negocio and id = v_conv;

  return public.pedido_json(p_negocio, v_pedido);
end $$;

create function public.cancelar_pedido(p_negocio uuid, p_turno uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_conv   uuid := public.conversacion_del_turno(p_negocio, p_turno);
  v_pedido uuid := public.pedido_en_curso(p_negocio, v_conv, false);
begin
  if v_pedido is null then
    raise exception using errcode = 'MOS14', message = 'No hay un pedido en curso para cancelar.';
  end if;
  update public.pedidos set estado = 'cancelado', modificado_en = clock_timestamp()
  where negocio_id = p_negocio and id = v_pedido;
  return jsonb_build_object('estado', 'cancelado');
end $$;

revoke execute on function
  public.recalcular_pedido(uuid, uuid), public.cuidar_renglon(), public.renglon_cambiado(),
  public.pedido_en_curso(uuid, uuid, boolean)
  from public, anon, authenticated;
revoke execute on function
  public.pedido_json(uuid, uuid), public.ver_pedido(uuid, uuid),
  public.agregar_al_pedido(uuid, uuid, text, numeric, text), public.quitar_del_pedido(uuid, uuid, text, numeric, text),
  public.fijar_entrega(uuid, uuid, text, text, text, text), public.fijar_pago(uuid, uuid, text),
  public.marcar_resumen_mostrado(uuid, uuid, bigint), public.confirmar_pedido(uuid, uuid), public.cancelar_pedido(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.pedido_json(uuid, uuid), public.ver_pedido(uuid, uuid),
  public.agregar_al_pedido(uuid, uuid, text, numeric, text), public.quitar_del_pedido(uuid, uuid, text, numeric, text),
  public.fijar_entrega(uuid, uuid, text, text, text, text), public.fijar_pago(uuid, uuid, text),
  public.marcar_resumen_mostrado(uuid, uuid, bigint), public.confirmar_pedido(uuid, uuid), public.cancelar_pedido(uuid, uuid)
  to service_role;
revoke execute on function public.gs(bigint), public.cant(numeric), public.cant_unidad(numeric, text) from anon;

-- ── Permisos y RLS ───────────────────────────────────────────────────────────

revoke all on table public.numeradores_pedido, public.pedidos, public.pedido_items from anon, authenticated;
grant select on table public.pedidos, public.pedido_items to authenticated;

alter table public.numeradores_pedido enable row level security;
alter table public.pedidos            enable row level security;
alter table public.pedido_items       enable row level security;

create policy pedidos_lectura      on public.pedidos      for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
create policy pedido_items_lectura on public.pedido_items for select to authenticated using (array[negocio_id] <@ (select public.mis_negocios()));
