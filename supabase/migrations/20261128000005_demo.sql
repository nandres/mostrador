-- Mostrador: la demostración. Dos negocios ficticios, con catálogos, zonas y horarios
-- inventados, y algunas conversaciones ya hechas para que la bandeja no arranque vacía.
--
-- Nada de esto es real: los nombres se buscaron para que no coincidan con negocios existentes,
-- los teléfonos llevan el prefijo 0000 y los precios son ilustrativos. Los barrios sí son
-- lugares reales: son geografía, no datos de nadie.
--
-- restaurar_demo() borra los negocios marcados como demo y los vuelve a armar con los mismos
-- identificadores (md5 de una clave fija), así que se puede correr todas las veces que haga falta.

create function public.id_demo(clave text)
returns uuid language sql immutable set search_path = '' as $$
  select md5('mostrador:' || clave)::uuid;
$$;

/** Las cuentas de la demo. Las crea seed.sql en auth; acá se usan para armar los miembros. */
create function public.demo_personas()
returns table (correo text, nombre text, negocio text, rol text)
language sql immutable set search_path = '' as $$
  values
    ('oscar@planchabrava.demo',   'Óscar Giménez',  'plancha-brava',   'dueno'),
    ('lili@planchabrava.demo',    'Lili Cáceres',   'plancha-brava',   'equipo'),
    ('teresa@tuercaytarugo.demo', 'Teresa Ayala',   'tuerca-y-tarugo', 'dueno'),
    ('derlis@tuercaytarugo.demo', 'Derlis Ramírez', 'tuerca-y-tarugo', 'equipo');
$$;

create function public.demo_hace(minutos numeric)
returns timestamptz language sql stable set search_path = '' as $$
  select now() - make_interval(secs => (minutos * 60)::double precision);
$$;

create function public.demo_turno(p_negocio uuid, p_conv uuid, p_hace numeric, p_pasos int default 1, p_resultado text default 'respondio')
returns uuid language sql set search_path = '' as $$
  insert into public.turnos (negocio_id, conversacion_id, modelo, empezado_en, terminado_en, pasos, resultado)
  values (p_negocio, p_conv, 'demo', public.demo_hace(p_hace), public.demo_hace(p_hace - 0.2), p_pasos, p_resultado)
  returning id;
$$;

create function public.demo_msj(p_negocio uuid, p_conv uuid, p_autor text, p_texto text, p_hace numeric,
                                p_turno uuid default null, p_miembro uuid default null)
returns void language sql set search_path = '' as $$
  insert into public.mensajes (negocio_id, conversacion_id, autor, texto, creado_en, turno_id, miembro_id)
  values (p_negocio, p_conv, p_autor, p_texto, public.demo_hace(p_hace), p_turno, p_miembro);
$$;

create function public.demo_acc(p_negocio uuid, p_conv uuid, p_turno uuid, p_herramienta text, p_entrada jsonb,
                                p_resultado jsonb, p_ok boolean, p_resumen text, p_hace numeric)
returns void language sql set search_path = '' as $$
  insert into public.acciones (negocio_id, conversacion_id, turno_id, herramienta, entrada, resultado, ok, resumen, creado_en)
  values (p_negocio, p_conv, p_turno, p_herramienta, p_entrada, p_resultado, p_ok, p_resumen, public.demo_hace(p_hace));
$$;

create function public.demo_conv(p_negocio uuid, p_telefono text, p_nombre text, p_hace numeric)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_cliente uuid;
  v_conv    uuid;
begin
  insert into public.clientes (negocio_id, telefono, nombre, creado_en)
  values (p_negocio, p_telefono, p_nombre, public.demo_hace(p_hace))
  returning id into v_cliente;
  insert into public.conversaciones (negocio_id, cliente_id, canal, creado_en, actualizado_en, ultimo_cliente_en)
  values (p_negocio, v_cliente, 'simulado', public.demo_hace(p_hace), public.demo_hace(p_hace), public.demo_hace(p_hace))
  returning id into v_conv;
  return v_conv;
end $$;

/** Deja la conversación con la fecha de su último mensaje y la del último del cliente. */
create function public.demo_cerrar_conv(p_negocio uuid, p_conv uuid)
returns void language sql set search_path = '' as $$
  update public.conversaciones c
  set actualizado_en = (select max(m.creado_en) from public.mensajes m where m.negocio_id = p_negocio and m.conversacion_id = p_conv),
      ultimo_cliente_en = (select max(m.creado_en) from public.mensajes m
                           where m.negocio_id = p_negocio and m.conversacion_id = p_conv and m.autor = 'cliente')
  where c.negocio_id = p_negocio and c.id = p_conv;
$$;

create function public.restaurar_demo()
returns void language plpgsql security definer set search_path = '' as $$
declare
  pb  constant uuid := 'a1a1a1a1-0000-4000-8000-000000000001';  -- Lomitería Plancha Brava
  tt  constant uuid := 'b2b2b2b2-0000-4000-8000-000000000002';  -- Ferretería Tuerca y Tarugo
  c   uuid;
  t   uuid;
  ped uuid;
  v_teresa uuid;
begin
  delete from public.negocios where demo;

  insert into public.negocios (id, slug, nombre, rubro, telefono, ubicacion, formas_pago, acepta_envio, acepta_retiro,
                               pedido_minimo_envio, envio_gratis_desde, demo)
  values
    (pb, 'plancha-brava', 'Lomitería Plancha Brava', 'comida', '0000 555 100', 'Sajonia, Asunción (local de ejemplo)',
     '{efectivo,pos,transferencia}', true, true, 20000, null, true),
    (tt, 'tuerca-y-tarugo', 'Ferretería Tuerca y Tarugo', 'ferreteria', '0000 555 200', 'San Lorenzo (local de ejemplo)',
     '{efectivo,pos,transferencia}', true, true, 100000, 600000, true);

  insert into public.numeradores_pedido (negocio_id, ultimo) values (pb, 47), (tt, 212);

  -- ── Plancha Brava: catálogo ──────────────────────────────────────────────
  insert into public.categorias (id, negocio_id, nombre, orden)
  select public.id_demo('categoria:plancha-brava:' || x.nombre), pb, x.nombre, x.orden
  from (values ('Lomitos', 1), ('Hamburguesas', 2), ('Para picar', 3), ('Guarniciones', 4),
               ('Combos', 5), ('Bebidas', 6), ('Postres', 7)) as x(nombre, orden);

  insert into public.productos (id, negocio_id, categoria_id, codigo, nombre, descripcion, alias, precio)
  select public.id_demo('producto:plancha-brava:' || x.codigo), pb, public.id_demo('categoria:plancha-brava:' || x.categoria),
         x.codigo, x.nombre, x.descripcion, x.alias, x.precio
  from (values
    ('Lomitos', 'LOM-ARA', 'Lomito árabe', 'Pan árabe, carne vacuna, lechuga, tomate, huevo y queso.', '{arabe,"lomito arabe"}'::text[], 28000),
    ('Lomitos', 'LOM-COM', 'Lomito completo', 'Pan de lomito, carne vacuna, jamón, queso, huevo, lechuga y tomate.', '{completo}', 30000),
    ('Lomitos', 'LOM-SIM', 'Lomito simple', 'Pan de lomito, carne vacuna, lechuga y tomate.', '{simple,"lomito comun"}', 24000),
    ('Lomitos', 'LOM-POL', 'Lomito de pollo', 'Pan de lomito, pollo a la plancha, lechuga, tomate y queso.', '{"lomito pollo"}', 26000),
    ('Lomitos', 'LOM-XL', 'Lomito XL para compartir', 'Lomito completo de 40 cm, para dos o tres personas.', '{xl,"lomito grande","para compartir"}', 54000),
    ('Hamburguesas', 'HAM-CLA', 'Hamburguesa clásica', 'Carne de 150 g, queso, lechuga, tomate y salsa de la casa.', '{hamburguesa,burger}', 22000),
    ('Hamburguesas', 'HAM-DOB', 'Hamburguesa doble', 'Dos carnes de 150 g, doble queso, panceta y salsa de la casa.', '{doble,"burger doble"}', 32000),
    ('Hamburguesas', 'HAM-POL', 'Hamburguesa de pollo', 'Pollo rebozado, queso, lechuga y mayonesa.', '{"burger de pollo"}', 22000),
    ('Para picar', 'EMP-CAR', 'Empanada de carne', 'Al horno.', '{empanada,empanadas}', 6000),
    ('Para picar', 'EMP-POL', 'Empanada de pollo', 'Al horno.', '{}', 6000),
    ('Para picar', 'EMP-JQ', 'Empanada de jamón y queso', 'Al horno.', '{"empanada de jyq"}', 6000),
    ('Para picar', 'MIL-PAN', 'Milanesa al pan', 'Milanesa de carne en pan de lomito, con lechuga y tomate.', '{milanesa,"sandwich de milanesa"}', 25000),
    ('Para picar', 'PAN-COM', 'Pancho completo', 'Salchicha, papitas, salsas y queso rallado.', '{pancho,panchito,"hot dog"}', 12000),
    ('Guarniciones', 'PAP-CHI', 'Papas fritas chicas', '', '{papas,fritas,"papas chicas"}', 10000),
    ('Guarniciones', 'PAP-GRA', 'Papas fritas grandes', '', '{"papas grandes"}', 16000),
    ('Guarniciones', 'MAN-FRI', 'Mandioca frita', '', '{mandioca}', 12000),
    ('Combos', 'COM-ARA', 'Combo árabe', 'Lomito árabe, papas fritas chicas y gaseosa de 500 ml.', '{combo,promo,"combo arabe"}', 40000),
    ('Combos', 'COM-HAM', 'Combo hamburguesa', 'Hamburguesa clásica, papas fritas chicas y gaseosa de 500 ml.', '{"combo burger"}', 34000),
    ('Bebidas', 'GAS-500', 'Gaseosa 500 ml', 'Cola, naranja o lima limón: hay que aclarar el sabor.', '{gaseosa,coca,soda,refresco,"gaseosa chica"}', 7000),
    ('Bebidas', 'GAS-1500', 'Gaseosa 1,5 L', 'Cola, naranja o lima limón: hay que aclarar el sabor.', '{"coca grande","gaseosa grande"}', 14000),
    ('Bebidas', 'AGU-500', 'Agua mineral 500 ml', 'Con o sin gas.', '{agua}', 6000),
    ('Bebidas', 'JUG-NAR', 'Jugo natural de naranja', 'Exprimido en el momento, 500 ml.', '{jugo,"jugo de naranja"}', 10000),
    ('Bebidas', 'MOS-HEL', 'Mosto helado', 'Mosto de caña, 500 ml.', '{mosto}', 8000),
    ('Postres', 'FLA-CAS', 'Flan casero con dulce de leche', '', '{flan,postre}', 9000)
  ) as x(categoria, codigo, nombre, descripcion, alias, precio);

  insert into public.zonas_envio (id, negocio_id, nombre, lugares, costo, minutos)
  values
    (public.id_demo('zona:plancha-brava:1'), pb, 'Zona 1', '{Sajonia,Tacumbú,"Barrio Obrero","Carlos Antonio López"}', 8000, 30),
    (public.id_demo('zona:plancha-brava:2'), pb, 'Zona 2', '{Centro,Pettirossi,"Las Mercedes",Jara,"Ricardo Brugada"}', 12000, 40),
    (public.id_demo('zona:plancha-brava:3'), pb, 'Zona 3', '{Lambaré,"Villa Morra",Recoleta,Mburucuyá,"Los Laureles"}', 18000, 50);

  -- De martes a domingo, mediodía y noche (la noche cierra pasada la medianoche). Los lunes, cerrado.
  insert into public.horarios (negocio_id, dia, abre, cierra)
  select pb, d, x.abre, x.cierra
  from unnest(array[0, 2, 3, 4, 5, 6]) as d,
       (values ('11:00'::time, '14:30'::time), ('18:30'::time, '00:30'::time)) as x(abre, cierra);

  insert into public.conocimiento (negocio_id, tema, respuesta, etiquetas)
  values
    (pb, 'Formas de pago', 'Efectivo o POS al recibir, o transferencia. Si pagás por transferencia, una persona del local te pasa los datos y verifica el comprobante antes de despachar.', '{pago,pagar,tarjeta,transferencia,efectivo,pos}'),
    (pb, 'Demora del delivery', 'Entre 30 y 50 minutos según la zona. Los viernes y sábados a la noche puede demorar un poco más.', '{demora,tarda,tiempo,delivery,cuanto}'),
    (pb, 'Celíacos (sin TACC)', 'No tenemos opciones aptas para celíacos: en la cocina se usa harina de trigo en todo y no podemos asegurar que no haya contaminación.', '{celiaco,celiacos,tacc,gluten}'),
    (pb, 'Opción sin carne', 'El lomito árabe se puede pedir sin carne, con doble huevo y doble queso, al mismo precio. Pedilo con la nota «sin carne».', '{vegetariano,vegano,veggie,"sin carne"}'),
    (pb, 'Salsas', 'Mayonesa, kétchup, mostaza y salsa de ajo, sin costo. Pedilas en la nota del pedido.', '{salsa,salsas,mayonesa,ketchup,mostaza,ajo}'),
    (pb, 'Factura', 'Sí, hacemos factura. Pasanos el RUC y la razón social cuando confirmes el pedido.', '{factura,ruc,comprobante}'),
    (pb, 'Reclamos', 'Si algo llegó mal, contanos qué pasó y te pasamos con una persona del local.', '{reclamo,queja,mal,frio,falto}');

  -- ── Tuerca y Tarugo: catálogo ────────────────────────────────────────────
  insert into public.categorias (id, negocio_id, nombre, orden)
  select public.id_demo('categoria:tuerca-y-tarugo:' || x.nombre), tt, x.nombre, x.orden
  from (values ('Tornillería', 1), ('Plomería', 2), ('Electricidad', 3), ('Pintura', 4),
               ('Construcción', 5), ('Herramientas', 6)) as x(nombre, orden);

  insert into public.productos (id, negocio_id, categoria_id, codigo, nombre, alias, precio, unidad, fraccionable, stock)
  select public.id_demo('producto:tuerca-y-tarugo:' || x.codigo), tt, public.id_demo('categoria:tuerca-y-tarugo:' || x.categoria),
         x.codigo, x.nombre, x.alias, x.precio, x.unidad, x.fraccionable, x.stock
  from (values
    ('Tornillería', 'TOR-8X1', 'Tornillo autorroscante 8 x 1" (caja de 100)', '{tornillo,tornillos,"tornillo 8x1"}'::text[], 22000, 'caja', false, 40::numeric),
    ('Tornillería', 'TOR-8X112', 'Tornillo autorroscante 8 x 1 1/2" (caja de 100)', '{"tornillo 8x1 1/2"}', 26000, 'caja', false, 35),
    ('Tornillería', 'TOR-10X2', 'Tornillo autorroscante 10 x 2" (caja de 100)', '{"tornillo 10x2"}', 34000, 'caja', false, 18),
    ('Tornillería', 'TOR-DRY', 'Tornillo para durlock 6 x 1" (caja de 100)', '{"tornillo durlock","tornillo yeso"}', 18000, 'caja', false, 50),
    ('Tornillería', 'TAR-6', 'Tarugo de 6 mm (bolsa de 100)', '{tarugo,tarugos,tacos,"tarugo 6"}', 12000, 'bolsa', false, 60),
    ('Tornillería', 'TAR-8', 'Tarugo de 8 mm (bolsa de 100)', '{"tarugo 8"}', 16000, 'bolsa', false, 45),
    ('Tornillería', 'TAR-10', 'Tarugo de 10 mm (bolsa de 50)', '{"tarugo 10"}', 15000, 'bolsa', false, 30),
    ('Tornillería', 'BUL-38', 'Bulón de 3/8" x 2" con tuerca', '{bulon,bulones}', 2500, 'unidad', false, 400),
    ('Tornillería', 'ARA-38', 'Arandela de 3/8"', '{arandela,arandelas}', 300, 'unidad', false, 900),
    ('Tornillería', 'CLA-2', 'Clavo de 2"', '{clavo,clavos}', 14000, 'kilo', true, 80),
    ('Tornillería', 'CLA-3', 'Clavo de 3"', '{"clavo 3"}', 14000, 'kilo', true, 65),
    ('Tornillería', 'ALA-17', 'Alambre galvanizado n.º 17', '{alambre}', 19000, 'kilo', true, 40),
    ('Plomería', 'CAN-12', 'Caño PVC de 1/2" (barra de 6 m)', '{caño,tubo,"caño media pulgada"}', 21000, 'barra', false, 120),
    ('Plomería', 'CAN-34', 'Caño PVC de 3/4" (barra de 6 m)', '{"caño tres cuartos"}', 28000, 'barra', false, 95),
    ('Plomería', 'CAN-1', 'Caño PVC de 1" (barra de 6 m)', '{"caño una pulgada"}', 39000, 'barra', false, 60),
    ('Plomería', 'CAN-100', 'Caño PVC cloacal de 100 mm (barra de 6 m)', '{"caño cloacal"}', 98000, 'barra', false, 25),
    ('Plomería', 'COD-12', 'Codo PVC de 1/2" a 90°', '{codo,codos}', 2500, 'unidad', false, 300),
    ('Plomería', 'COD-34', 'Codo PVC de 3/4" a 90°', '{"codo tres cuartos"}', 3500, 'unidad', false, 260),
    ('Plomería', 'TEE-34', 'Te PVC de 3/4"', '{te,tee}', 4500, 'unidad', false, 180),
    ('Plomería', 'LLA-12', 'Llave de paso de 1/2"', '{"llave de paso",valvula}', 38000, 'unidad', false, 22),
    ('Plomería', 'LLA-34', 'Llave de paso de 3/4"', '{"llave de paso tres cuartos"}', 48000, 'unidad', false, 15),
    ('Plomería', 'CIN-TEF', 'Cinta de teflón de 3/4" x 10 m', '{teflon,"cinta teflon"}', 4000, 'rollo', false, 150),
    ('Plomería', 'PEG-PVC', 'Pegamento para PVC de 125 ml', '{"pegamento para caño","cola pvc"}', 18000, 'unidad', false, 40),
    ('Plomería', 'CAN-CAN', 'Canilla de bronce de 1/2"', '{canilla,grifo}', 55000, 'unidad', false, 12),
    ('Plomería', 'FLE-40', 'Flexible para canilla de 40 cm', '{flexible}', 16000, 'unidad', false, 30),
    ('Electricidad', 'CAB-15', 'Cable unipolar de 1,5 mm²', '{cable,"cable 1,5","cable 1.5"}', 3200, 'metro', true, 800),
    ('Electricidad', 'CAB-25', 'Cable unipolar de 2,5 mm²', '{"cable 2,5","cable 2.5"}', 4800, 'metro', true, 650),
    ('Electricidad', 'CAB-4', 'Cable unipolar de 4 mm²', '{"cable 4","cable de 4"}', 7600, 'metro', true, 25),
    ('Electricidad', 'CAB-6', 'Cable unipolar de 6 mm²', '{"cable 6","cable de 6"}', 11500, 'metro', true, 0),
    ('Electricidad', 'TOM-DOB', 'Tomacorriente doble', '{toma,enchufe,tomacorriente}', 14000, 'unidad', false, 70),
    ('Electricidad', 'INT-SIM', 'Interruptor simple', '{interruptor,"llave de luz",tecla}', 11000, 'unidad', false, 80),
    ('Electricidad', 'LAM-9', 'Lámpara LED de 9 W, luz fría', '{foco,lampara,bombilla,"led 9"}', 9500, 'unidad', false, 200),
    ('Electricidad', 'LAM-12', 'Lámpara LED de 12 W, luz fría', '{"foco 12","led 12"}', 12500, 'unidad', false, 160),
    ('Electricidad', 'LAM-18', 'Lámpara LED de 18 W, luz fría', '{"foco 18","led 18"}', 18000, 'unidad', false, 90),
    ('Electricidad', 'CIN-AIS', 'Cinta aisladora de 19 mm x 10 m', '{"cinta aisladora",teip}', 6000, 'rollo', false, 120),
    ('Electricidad', 'DIS-16', 'Disyuntor termomagnético de 16 A', '{disyuntor,termica,"llave termica"}', 42000, 'unidad', false, 25),
    ('Electricidad', 'DIS-25', 'Disyuntor termomagnético de 25 A', '{"termica 25"}', 45000, 'unidad', false, 20),
    ('Electricidad', 'ZAP-5', 'Zapatilla de 5 tomas con cable de 3 m', '{zapatilla,alargue,extension}', 48000, 'unidad', false, 18),
    ('Electricidad', 'REF-50', 'Reflector LED de 50 W', '{reflector,proyector}', 85000, 'unidad', false, 14),
    ('Pintura', 'LAT-4', 'Látex interior blanco de 4 L', '{latex,"pintura blanca","pintura interior"}', 98000, 'unidad', false, 30),
    ('Pintura', 'LAT-18', 'Látex interior blanco de 18 L', '{"latex 18","balde de pintura"}', 365000, 'unidad', false, 12),
    ('Pintura', 'LAT-EXT4', 'Látex exterior blanco de 4 L', '{"pintura exterior","latex exterior"}', 125000, 'unidad', false, 16),
    ('Pintura', 'ESM-1', 'Esmalte sintético de 1 L (blanco, negro o rojo)', '{esmalte,"pintura sintetica"}', 62000, 'unidad', false, 24),
    ('Pintura', 'ROD-23', 'Rodillo de lana de 23 cm', '{rodillo}', 28000, 'unidad', false, 40),
    ('Pintura', 'PIN-2', 'Pincel de 2"', '{pincel,brocha}', 9000, 'unidad', false, 60),
    ('Pintura', 'PIN-4', 'Pincel de 4"', '{"pincel grande"}', 16000, 'unidad', false, 35),
    ('Pintura', 'END-1', 'Enduido plástico interior de 1 kg', '{enduido,masilla}', 21000, 'unidad', false, 28),
    ('Pintura', 'LIJ-120', 'Lija al agua n.º 120', '{lija}', 3500, 'unidad', false, 150),
    ('Pintura', 'DIL-1', 'Aguarrás de 1 L', '{aguarras,diluyente,thinner}', 22000, 'unidad', false, 26),
    ('Construcción', 'CEM-50', 'Cemento portland de 50 kg', '{cemento,"bolsa de cemento"}', 62000, 'bolsa', false, 140),
    ('Construcción', 'CAL-25', 'Cal hidratada de 25 kg', '{cal}', 32000, 'bolsa', false, 90),
    ('Construcción', 'ARE-LAV', 'Arena lavada (bolsa de 40 kg)', '{arena}', 14000, 'bolsa', false, 200),
    ('Construcción', 'PIE-TRI', 'Piedra triturada (bolsa de 40 kg)', '{piedra,ripio}', 18000, 'bolsa', false, 150),
    ('Construcción', 'HIE-8', 'Varilla de hierro de 8 mm (barra de 12 m)', '{hierro,varilla,"hierro 8"}', 52000, 'barra', false, 80),
    ('Construcción', 'HIE-10', 'Varilla de hierro de 10 mm (barra de 12 m)', '{"hierro 10"}', 78000, 'barra', false, 60),
    ('Construcción', 'LAD-COM', 'Ladrillo común', '{ladrillo,ladrillos}', 1300, 'unidad', false, 5000),
    ('Construcción', 'IMP-4', 'Impermeabilizante para techos de 4 L', '{impermeabilizante,"membrana liquida"}', 145000, 'unidad', false, 10),
    ('Herramientas', 'MAR-500', 'Martillo de carpintero de 500 g', '{martillo}', 45000, 'unidad', false, 20),
    ('Herramientas', 'DES-JUE', 'Juego de destornilladores (6 piezas)', '{destornillador,destornilladores,desarmador}', 58000, 'unidad', false, 15),
    ('Herramientas', 'PIN-UNI', 'Pinza universal de 8"', '{pinza,alicate}', 39000, 'unidad', false, 18),
    ('Herramientas', 'LLA-AJU', 'Llave ajustable de 10"', '{"llave inglesa","llave ajustable"}', 52000, 'unidad', false, 12),
    ('Herramientas', 'CIN-MET', 'Cinta métrica de 5 m', '{metro,"cinta metrica"}', 24000, 'unidad', false, 40),
    ('Herramientas', 'NIV-60', 'Nivel de aluminio de 60 cm', '{nivel}', 48000, 'unidad', false, 10),
    ('Herramientas', 'SER-20', 'Serrucho de 20"', '{serrucho,sierra}', 55000, 'unidad', false, 9),
    ('Herramientas', 'TAL-600', 'Taladro percutor de 600 W', '{taladro,agujereadora,rotomartillo}', 389000, 'unidad', false, 6),
    ('Herramientas', 'MEC-JUE', 'Juego de mechas para concreto (5 piezas)', '{mechas,brocas}', 42000, 'unidad', false, 22),
    ('Herramientas', 'DIS-COR', 'Disco de corte para metal de 115 mm', '{"disco de corte","disco de amoladora"}', 9000, 'unidad', false, 120),
    ('Herramientas', 'AMO-115', 'Amoladora angular de 115 mm, 750 W', '{amoladora,moladora,esmeril}', 425000, 'unidad', false, 4),
    ('Herramientas', 'GUA-TRA', 'Guantes de trabajo', '{guantes}', 18000, 'par', false, 50),
    ('Herramientas', 'ANT-SEG', 'Antiparras de seguridad', '{antiparras,"lentes de seguridad"}', 15000, 'unidad', false, 30)
  ) as x(categoria, codigo, nombre, alias, precio, unidad, fraccionable, stock);

  insert into public.zonas_envio (id, negocio_id, nombre, lugares, costo, minutos)
  values
    (public.id_demo('zona:tuerca-y-tarugo:1'), tt, 'San Lorenzo', '{"San Lorenzo",Barcequillo,Reducto}', 15000, 120),
    (public.id_demo('zona:tuerca-y-tarugo:2'), tt, 'Cercanías', '{"Fernando de la Mora",Luque,Capiatá,Ñemby}', 25000, 240),
    (public.id_demo('zona:tuerca-y-tarugo:3'), tt, 'Asunción y Lambaré', '{Asunción,Lambaré,"Villa Elisa"}', 35000, 360);

  insert into public.horarios (negocio_id, dia, abre, cierra)
  select tt, d, '07:00'::time, '18:00'::time from unnest(array[1, 2, 3, 4, 5]) as d
  union all select tt, 6, '07:00'::time, '12:30'::time;

  insert into public.conocimiento (negocio_id, tema, respuesta, etiquetas)
  values
    (tt, 'Envíos', 'Repartimos en camioneta de lunes a sábado. Lo confirmado antes de las 11:00 sale el mismo día; lo demás, al día siguiente. El envío es sin costo desde Gs. 600.000 y el pedido mínimo para envío es de Gs. 100.000.', '{envio,envios,delivery,camioneta,reparto,llevan}'),
    (tt, 'Presupuestos', 'Te armamos el presupuesto por acá mismo. Vale por 7 días, porque los precios de los materiales cambian seguido. Para obras grandes, una persona del local puede ver precios por cantidad.', '{presupuesto,cotizacion,obra,descuento,cantidad,mayorista}'),
    (tt, 'Cortes a medida', 'El cable se corta a medida sin costo. Los caños se venden por barra de 6 metros y no se cortan.', '{corte,cortar,medida,metro}'),
    (tt, 'Garantía', 'Las herramientas eléctricas tienen 6 meses de garantía presentando la factura. El desgaste por uso no entra en la garantía.', '{garantia,roto,falla,"no anda","no funciona"}'),
    (tt, 'Cambios y devoluciones', 'Cambiamos productos sin uso dentro de los 15 días, con la factura. Lo cortado a medida no tiene cambio.', '{cambio,devolucion,devolver}'),
    (tt, 'Formas de pago', 'Efectivo, POS (débito o crédito) o transferencia. Para pedidos con envío, una persona confirma la transferencia antes de cargar la camioneta.', '{pago,pagar,tarjeta,transferencia,efectivo,pos}'),
    (tt, 'Factura', 'Toda venta lleva factura. Pasanos el RUC y la razón social al confirmar.', '{factura,ruc}'),
    (tt, 'Estacionamiento', 'Hay lugar para estacionar adelante del local, y la carga de bolsas de cemento la hacemos nosotros.', '{estacionar,estacionamiento,auto,cargar}');

  -- ── Personas de la demo (las cuentas las crea seed.sql) ──────────────────
  insert into public.miembros (id, negocio_id, usuario_id, nombre, rol)
  select public.id_demo('miembro:' || p.correo), n.id, u.id, p.nombre, p.rol
  from public.demo_personas() p
  join public.negocios n on n.slug = p.negocio
  join auth.users u on u.email = p.correo;

  -- ── Conversaciones de Plancha Brava ──────────────────────────────────────

  -- Rosa: un pedido completo, de la primera pregunta a la confirmación.
  c := public.demo_conv(pb, '0000 555 104', 'Rosa', 24);
  perform public.demo_msj(pb, c, 'cliente', 'hola buenas', 24);
  t := public.demo_turno(pb, c, 23.9);
  perform public.demo_msj(pb, c, 'asistente', '¡Hola! Soy el asistente de Plancha Brava. ¿Qué te preparamos?', 23.8, t);
  perform public.demo_msj(pb, c, 'cliente', 'quiero 2 lomitos arabes y una coca de 1,5', 22);
  t := public.demo_turno(pb, c, 21.9, 4);
  perform public.demo_acc(pb, c, t, 'buscar_productos', '{"texto":"lomito árabe"}', '{"resultados":[{"codigo":"LOM-ARA","nombre":"Lomito árabe","precio":28000}]}', true, 'buscó «lomito árabe» · 1 resultado', 21.9);
  perform public.demo_acc(pb, c, t, 'agregar_al_pedido', '{"codigo":"LOM-ARA","cantidad":2}', '{"subtotal":56000}', true, 'agregó 2 × Lomito árabe', 21.85);
  perform public.demo_acc(pb, c, t, 'buscar_productos', '{"texto":"gaseosa 1,5"}', '{"resultados":[{"codigo":"GAS-1500","nombre":"Gaseosa 1,5 L","precio":14000}]}', true, 'buscó «gaseosa 1,5» · 1 resultado', 21.8);
  perform public.demo_acc(pb, c, t, 'agregar_al_pedido', '{"codigo":"GAS-1500","cantidad":1,"nota":"sabor cola"}', '{"subtotal":70000}', true, 'agregó 1 × Gaseosa 1,5 L (sabor cola)', 21.75);
  perform public.demo_msj(pb, c, 'asistente', 'Anoté 2 lomitos árabes y 1 gaseosa de 1,5 L sabor cola. ¿Te lo mandamos o pasás a retirar?', 21.7, t);
  perform public.demo_msj(pb, c, 'cliente', 'mandalo a sajonia, cerca de la plaza, casa de porton verde', 20);
  t := public.demo_turno(pb, c, 19.9);
  perform public.demo_acc(pb, c, t, 'fijar_entrega', '{"entrega":"envio","lugar":"Sajonia","direccion":"Cerca de la plaza, casa de portón verde"}', '{"costo_envio":8000}', true, 'envío a Sajonia · Gs. 8.000', 19.85);
  perform public.demo_msj(pb, c, 'asistente', 'Perfecto, va a Sajonia. ¿Cómo vas a pagar: efectivo, POS o transferencia?', 19.8, t);
  perform public.demo_msj(pb, c, 'cliente', 'efectivo', 18);
  t := public.demo_turno(pb, c, 17.9, 2);
  perform public.demo_acc(pb, c, t, 'fijar_pago', '{"forma":"efectivo"}', '{}', true, 'paga en efectivo', 17.85);
  perform public.demo_acc(pb, c, t, 'ver_pedido', '{}', '{"total":78000}', true, 'leyó el pedido · Gs. 78.000', 17.8);
  perform public.demo_msj(pb, c, 'asistente', E'Tu pedido:\n• 2 × Lomito árabe: Gs. 56.000\n• 1 × Gaseosa 1,5 L (sabor cola): Gs. 14.000\nEnvío a Sajonia: Gs. 8.000\nTotal: Gs. 78.000 · Paga en efectivo\n¿Lo confirmo?', 17.7, t);
  perform public.demo_acc(pb, c, t, 'resumen_mostrado', '{"total":78000}', '{"total":78000}', true, 'mostró el total · Gs. 78.000', 17.69);
  perform public.demo_msj(pb, c, 'cliente', 'si dale', 16);
  t := public.demo_turno(pb, c, 15.9);
  perform public.demo_acc(pb, c, t, 'confirmar_pedido', '{}', '{"numero":47,"total":78000}', true, 'confirmó el pedido 47', 15.85);
  perform public.demo_msj(pb, c, 'asistente', '¡Listo! Tu pedido 47 está confirmado y sale para Sajonia. Llega en unos 30 minutos.', 15.8, t);
  insert into public.pedidos (negocio_id, conversacion_id, cliente_id, entrega, zona_id, lugar, direccion, forma_pago, creado_en)
  select pb, c, cv.cliente_id, 'envio', public.id_demo('zona:plancha-brava:1'), 'Sajonia', 'Cerca de la plaza, casa de portón verde', 'efectivo', public.demo_hace(21.85)
  from public.conversaciones cv where cv.negocio_id = pb and cv.id = c
  returning id into ped;
  insert into public.pedido_items (negocio_id, pedido_id, producto_id, codigo, nombre, unidad, cantidad, precio_unitario, nota)
  values (pb, ped, public.id_demo('producto:plancha-brava:LOM-ARA'), 'LOM-ARA', 'Lomito árabe', 'unidad', 2, 28000, null),
         (pb, ped, public.id_demo('producto:plancha-brava:GAS-1500'), 'GAS-1500', 'Gaseosa 1,5 L', 'unidad', 1, 14000, 'sabor cola');
  update public.pedidos set estado = 'confirmado', numero = 47, resumen_total = 78000, resumen_mostrado_en = public.demo_hace(17.7),
                            modificado_en = public.demo_hace(17.85), confirmado_en = public.demo_hace(15.85)
  where negocio_id = pb and id = ped;
  perform public.demo_cerrar_conv(pb, c);

  -- Juan: un pedido a medio armar.
  c := public.demo_conv(pb, '0000 555 117', 'Juan', 9);
  perform public.demo_msj(pb, c, 'cliente', 'tienen hamburguesa doble? cuanto sale', 9);
  t := public.demo_turno(pb, c, 8.9);
  perform public.demo_acc(pb, c, t, 'buscar_productos', '{"texto":"hamburguesa doble"}', '{"resultados":[{"codigo":"HAM-DOB","nombre":"Hamburguesa doble","precio":32000}]}', true, 'buscó «hamburguesa doble» · 1 resultado', 8.85);
  perform public.demo_msj(pb, c, 'asistente', 'Sí: la hamburguesa doble sale Gs. 32.000 y lleva dos carnes, doble queso, panceta y salsa de la casa. ¿Te anoto una?', 8.8, t);
  perform public.demo_msj(pb, c, 'cliente', 'dale una y papas grandes', 6);
  t := public.demo_turno(pb, c, 5.9, 3);
  perform public.demo_acc(pb, c, t, 'agregar_al_pedido', '{"codigo":"HAM-DOB","cantidad":1}', '{"subtotal":32000}', true, 'agregó 1 × Hamburguesa doble', 5.85);
  perform public.demo_acc(pb, c, t, 'buscar_productos', '{"texto":"papas grandes"}', '{"resultados":[{"codigo":"PAP-GRA","nombre":"Papas fritas grandes","precio":16000}]}', true, 'buscó «papas grandes» · 1 resultado', 5.8);
  perform public.demo_acc(pb, c, t, 'agregar_al_pedido', '{"codigo":"PAP-GRA","cantidad":1}', '{"subtotal":48000}', true, 'agregó 1 × Papas fritas grandes', 5.75);
  perform public.demo_msj(pb, c, 'asistente', 'Anoté 1 hamburguesa doble y unas papas fritas grandes: van Gs. 48.000. ¿Algo para tomar?', 5.7, t);
  insert into public.pedidos (negocio_id, conversacion_id, cliente_id, creado_en)
  select pb, c, cv.cliente_id, public.demo_hace(5.85) from public.conversaciones cv where cv.negocio_id = pb and cv.id = c
  returning id into ped;
  insert into public.pedido_items (negocio_id, pedido_id, producto_id, codigo, nombre, unidad, cantidad, precio_unitario)
  values (pb, ped, public.id_demo('producto:plancha-brava:HAM-DOB'), 'HAM-DOB', 'Hamburguesa doble', 'unidad', 1, 32000),
         (pb, ped, public.id_demo('producto:plancha-brava:PAP-GRA'), 'PAP-GRA', 'Papas fritas grandes', 'unidad', 1, 16000);
  perform public.demo_cerrar_conv(pb, c);

  -- Ana: un reclamo. El asistente no promete nada y la pasa a una persona.
  c := public.demo_conv(pb, '0000 555 126', 'Ana', 3);
  perform public.demo_msj(pb, c, 'cliente', 'buenas, ayer pedí 6 empanadas y llegaron 5 y frías', 3);
  t := public.demo_turno(pb, c, 2.9, 2, 'derivo');
  perform public.demo_acc(pb, c, t, 'consultar_conocimiento', '{"texto":"reclamo pedido llegó mal"}', '{"resultados":[{"tema":"Reclamos"}]}', true, 'consultó «reclamo» · 1 respuesta', 2.85);
  perform public.demo_acc(pb, c, t, 'pasar_a_persona', '{"motivo":"Reclamo: faltó una empanada y llegaron frías (pedido de ayer)"}', '{"estado":"espera_persona"}', true, 'pasó a una persona: reclamo', 2.82);
  perform public.demo_msj(pb, c, 'asistente', 'Disculpá lo que pasó, Ana. Ya le pasé tu mensaje a una persona del local, que te va a escribir por acá en un momento.', 2.8, t);
  perform public.demo_msj(pb, c, 'cliente', 'ok espero', 1);
  update public.conversaciones set estado = 'espera_persona', motivo = 'Reclamo: faltó una empanada y llegaron frías (pedido de ayer)'
  where negocio_id = pb and id = c;
  perform public.demo_cerrar_conv(pb, c);

  -- Marcelo: una consulta de envío.
  c := public.demo_conv(pb, '0000 555 133', 'Marcelo', 40);
  perform public.demo_msj(pb, c, 'cliente', 'hacen delivery a lambare?', 40);
  t := public.demo_turno(pb, c, 39.9);
  perform public.demo_acc(pb, c, t, 'cotizar_envio', '{"lugar":"Lambaré"}', '{"zona":"Zona 3","costo":18000,"minutos":50}', true, 'cotizó envío a Lambaré · Gs. 18.000', 39.85);
  perform public.demo_msj(pb, c, 'asistente', 'Sí, llegamos a Lambaré: el envío cuesta Gs. 18.000 y tarda unos 50 minutos. ¿Querés pedir algo?', 39.8, t);
  perform public.demo_msj(pb, c, 'cliente', 'ahora no, gracias', 38);
  t := public.demo_turno(pb, c, 37.9, 0);
  perform public.demo_msj(pb, c, 'asistente', '¡De nada! Cuando quieras, escribinos por acá.', 37.8, t);
  perform public.demo_cerrar_conv(pb, c);

  -- Fátima: una pregunta que se contesta con la base de conocimiento.
  c := public.demo_conv(pb, '0000 555 141', 'Fátima', 55);
  perform public.demo_msj(pb, c, 'cliente', 'tienen algo sin tacc?', 55);
  t := public.demo_turno(pb, c, 54.9);
  perform public.demo_acc(pb, c, t, 'consultar_conocimiento', '{"texto":"sin tacc"}', '{"resultados":[{"tema":"Celíacos (sin TACC)"}]}', true, 'consultó «sin tacc» · 1 respuesta', 54.85);
  perform public.demo_msj(pb, c, 'asistente', 'Te soy sincero: no tenemos opciones aptas para celíacos. En la cocina se usa harina de trigo en todo y no podemos asegurar que no haya contaminación.', 54.8, t);
  perform public.demo_msj(pb, c, 'cliente', 'ok gracias por avisar', 53);
  t := public.demo_turno(pb, c, 52.9, 0);
  perform public.demo_msj(pb, c, 'asistente', 'Gracias a vos por preguntar. ¡Que estés bien!', 52.8, t);
  perform public.demo_cerrar_conv(pb, c);

  -- ── Conversaciones de Tuerca y Tarugo ────────────────────────────────────

  -- Carlos: materiales con envío; falta la forma de pago.
  c := public.demo_conv(tt, '0000 555 208', 'Carlos', 30);
  perform public.demo_msj(tt, c, 'cliente', 'buen dia, necesito 3 bolsas de cemento y 2 de cal, cuanto me sale con envio a luque?', 30);
  t := public.demo_turno(tt, c, 29.9, 5);
  perform public.demo_acc(tt, c, t, 'buscar_productos', '{"texto":"cemento"}', '{"resultados":[{"codigo":"CEM-50","nombre":"Cemento portland de 50 kg","precio":62000}]}', true, 'buscó «cemento» · 1 resultado', 29.88);
  perform public.demo_acc(tt, c, t, 'agregar_al_pedido', '{"codigo":"CEM-50","cantidad":3}', '{"subtotal":186000}', true, 'agregó 3 × Cemento portland de 50 kg', 29.86);
  perform public.demo_acc(tt, c, t, 'buscar_productos', '{"texto":"cal"}', '{"resultados":[{"codigo":"CAL-25","nombre":"Cal hidratada de 25 kg","precio":32000}]}', true, 'buscó «cal» · 1 resultado', 29.84);
  perform public.demo_acc(tt, c, t, 'agregar_al_pedido', '{"codigo":"CAL-25","cantidad":2}', '{"subtotal":250000}', true, 'agregó 2 × Cal hidratada de 25 kg', 29.82);
  perform public.demo_acc(tt, c, t, 'fijar_entrega', '{"entrega":"envio","lugar":"Luque"}', '{"costo_envio":25000}', true, 'envío a Luque · Gs. 25.000', 29.8);
  perform public.demo_msj(tt, c, 'asistente', 'Te anoté 3 bolsas de cemento portland de 50 kg (Gs. 186.000) y 2 de cal hidratada de 25 kg (Gs. 64.000). El envío a Luque es Gs. 25.000, así que el total queda en Gs. 275.000. ¿A qué dirección lo mandamos?', 29.7, t);
  perform public.demo_msj(tt, c, 'cliente', 'a dos cuadras de la plaza, casa de rejas negras', 27);
  t := public.demo_turno(tt, c, 26.9);
  perform public.demo_acc(tt, c, t, 'fijar_entrega', '{"entrega":"envio","lugar":"Luque","direccion":"A dos cuadras de la plaza, casa de rejas negras"}', '{"costo_envio":25000}', true, 'anotó la dirección', 26.85);
  perform public.demo_msj(tt, c, 'asistente', 'Anotado. ¿Cómo vas a pagar: efectivo, POS o transferencia?', 26.8, t);
  insert into public.pedidos (negocio_id, conversacion_id, cliente_id, entrega, zona_id, lugar, direccion, creado_en)
  select tt, c, cv.cliente_id, 'envio', public.id_demo('zona:tuerca-y-tarugo:2'), 'Luque', 'A dos cuadras de la plaza, casa de rejas negras', public.demo_hace(29.86)
  from public.conversaciones cv where cv.negocio_id = tt and cv.id = c
  returning id into ped;
  insert into public.pedido_items (negocio_id, pedido_id, producto_id, codigo, nombre, unidad, cantidad, precio_unitario)
  values (tt, ped, public.id_demo('producto:tuerca-y-tarugo:CEM-50'), 'CEM-50', 'Cemento portland de 50 kg', 'bolsa', 3, 62000),
         (tt, ped, public.id_demo('producto:tuerca-y-tarugo:CAL-25'), 'CAL-25', 'Cal hidratada de 25 kg', 'bolsa', 2, 32000);
  perform public.demo_cerrar_conv(tt, c);

  -- Nilda: pide más de lo que hay. La base dice cuánto queda; el asistente no lo inventa.
  c := public.demo_conv(tt, '0000 555 215', 'Nilda', 14);
  perform public.demo_msj(tt, c, 'cliente', 'tienen cable de 4mm? necesito 30 metros', 14);
  t := public.demo_turno(tt, c, 13.9, 2);
  perform public.demo_acc(tt, c, t, 'buscar_productos', '{"texto":"cable 4 mm"}', '{"resultados":[{"codigo":"CAB-4","nombre":"Cable unipolar de 4 mm²","precio":7600,"stock":25}]}', true, 'buscó «cable 4 mm» · 1 resultado', 13.88);
  perform public.demo_acc(tt, c, t, 'agregar_al_pedido', '{"codigo":"CAB-4","cantidad":30}', '{"error":"Solo quedan 25 metros de Cable unipolar de 4 mm²."}', false, 'no alcanzó el stock: quedan 25 metros', 13.85);
  perform public.demo_msj(tt, c, 'asistente', 'De cable de 4 mm² nos quedan 25 metros (Gs. 7.600 el metro). ¿Te anoto esos 25, o preferís esperar a que repongamos?', 13.8, t);
  perform public.demo_msj(tt, c, 'cliente', 'anotame los 25 nomas', 12);
  t := public.demo_turno(tt, c, 11.9);
  perform public.demo_acc(tt, c, t, 'agregar_al_pedido', '{"codigo":"CAB-4","cantidad":25}', '{"subtotal":190000}', true, 'agregó 25 × Cable unipolar de 4 mm²', 11.85);
  perform public.demo_msj(tt, c, 'asistente', 'Listo, anoté 25 metros de cable de 4 mm²: Gs. 190.000. ¿Lo retirás en el local o te lo mandamos?', 11.8, t);
  insert into public.pedidos (negocio_id, conversacion_id, cliente_id, creado_en)
  select tt, c, cv.cliente_id, public.demo_hace(11.85) from public.conversaciones cv where cv.negocio_id = tt and cv.id = c
  returning id into ped;
  insert into public.pedido_items (negocio_id, pedido_id, producto_id, codigo, nombre, unidad, cantidad, precio_unitario)
  values (tt, ped, public.id_demo('producto:tuerca-y-tarugo:CAB-4'), 'CAB-4', 'Cable unipolar de 4 mm²', 'metro', 25, 7600);
  perform public.demo_cerrar_conv(tt, c);

  -- Rubén: una obra grande pide descuento. El asistente no tiene cómo darlo: la pasa a una persona.
  c := public.demo_conv(tt, '0000 555 222', 'Rubén', 6);
  perform public.demo_msj(tt, c, 'cliente', 'necesito presupuesto para una obra, unos 300 ladrillos, 40 bolsas de cemento y hierro. hay descuento por cantidad?', 6);
  t := public.demo_turno(tt, c, 5.9, 2, 'derivo');
  perform public.demo_acc(tt, c, t, 'consultar_conocimiento', '{"texto":"descuento por cantidad presupuesto obra"}', '{"resultados":[{"tema":"Presupuestos"}]}', true, 'consultó «presupuesto» · 1 respuesta', 5.85);
  perform public.demo_acc(tt, c, t, 'pasar_a_persona', '{"motivo":"Presupuesto de obra grande; pregunta por precio por cantidad"}', '{"estado":"espera_persona"}', true, 'pasó a una persona: presupuesto de obra', 5.82);
  perform public.demo_msj(tt, c, 'asistente', 'Para un pedido de obra así te conviene hablar con una persona del local, que puede ver precios por cantidad. Ya le pasé tu consulta: te escribe por acá en un rato.', 5.8, t);
  update public.conversaciones set estado = 'espera_persona', motivo = 'Presupuesto de obra grande; pregunta por precio por cantidad'
  where negocio_id = tt and id = c;
  perform public.demo_cerrar_conv(tt, c);

  -- Gustavo: una garantía que ya atiende Teresa, la dueña.
  v_teresa := public.id_demo('miembro:teresa@tuercaytarugo.demo');
  c := public.demo_conv(tt, '0000 555 230', 'Gustavo', 50);
  perform public.demo_msj(tt, c, 'cliente', 'el taladro que les compré no anda', 50);
  t := public.demo_turno(tt, c, 49.9, 2, 'derivo');
  perform public.demo_acc(tt, c, t, 'consultar_conocimiento', '{"texto":"garantía taladro no anda"}', '{"resultados":[{"tema":"Garantía"}]}', true, 'consultó «garantía» · 1 respuesta', 49.85);
  perform public.demo_acc(tt, c, t, 'pasar_a_persona', '{"motivo":"Garantía: el taladro que compró no funciona"}', '{"estado":"espera_persona"}', true, 'pasó a una persona: garantía', 49.82);
  perform public.demo_msj(tt, c, 'asistente', 'Las herramientas eléctricas tienen 6 meses de garantía con la factura. Ya le pasé tu caso a una persona del local para que lo vea con vos.', 49.8, t);
  if exists (select 1 from public.miembros m where m.negocio_id = tt and m.id = v_teresa) then
    perform public.demo_msj(tt, c, 'sistema', 'Teresa Ayala tomó la conversación.', 45);
    perform public.demo_msj(tt, c, 'persona', 'Hola Gustavo, soy Teresa. ¿Lo podés traer con la factura? Lo probamos acá y, si es falla de fábrica, te lo cambiamos en el momento.', 44, null, v_teresa);
    perform public.demo_msj(tt, c, 'cliente', 'dale, mañana a la mañana paso', 40);
    update public.conversaciones set estado = 'persona', tomada_por = v_teresa, motivo = 'Garantía: el taladro que compró no funciona'
    where negocio_id = tt and id = c;
  else
    update public.conversaciones set estado = 'espera_persona', motivo = 'Garantía: el taladro que compró no funciona'
    where negocio_id = tt and id = c;
  end if;
  perform public.demo_cerrar_conv(tt, c);
end $$;

revoke execute on function
  public.id_demo(text), public.demo_personas(), public.demo_hace(numeric),
  public.demo_turno(uuid, uuid, numeric, int, text),
  public.demo_msj(uuid, uuid, text, text, numeric, uuid, uuid),
  public.demo_acc(uuid, uuid, uuid, text, jsonb, jsonb, boolean, text, numeric),
  public.demo_conv(uuid, text, text, numeric), public.demo_cerrar_conv(uuid, uuid),
  public.restaurar_demo()
  from public, anon, authenticated;
grant execute on function public.restaurar_demo(), public.id_demo(text) to service_role;
