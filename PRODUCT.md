# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js 16, React 19, Tailwind 4, Supabase (Postgres, Auth y Realtime) y Vercel, el mismo stack de Talón y Foja (elegido por Marcos el 28-11-2026).

IA (elegida el 28-11-2026): en producción, Claude Haiku 5.5 por el AI Gateway de Vercel, con un tope de gasto fijo; cuando el tope se agota, el asistente sigue atendiendo sin IA y lo dice. En la PC de Marcos, Ollama con el modelo que ya está instalado. Las pruebas automáticas usan un modelo de guion, sin red.

Pendiente para la publicación: el plan gratis de Supabase admite dos proyectos activos y hoy los ocupan Talón y Foja. Hay que pausar uno o elegir otra base antes de publicar.

## Users

- **Dueño o encargado de una pyme de barrio que vende por WhatsApp.** Atiende el mostrador y el celular a la vez, contesta las mismas preguntas todo el día (horario, precio, si hay stock, si llegan a tal barrio), copia los pedidos a mano y pierde mensajes en las horas pico. Mira el panel en la computadora del local o en el celular.
- **Equipo del local** (caja, cocina, mostrador): ve entrar los pedidos, los avanza de estado y toma una conversación cuando el asistente se la pasa.
- **Cliente final:** escribe desde el celular, en mensajes cortos y en ráfagas («hola», «quiero», «2 lomitos»), en español de Paraguay y a veces con palabras en guaraní.

Audiencia secundaria: quien abre la demo desde el portafolio de Marcos (un posible cliente de Fiverr o Workana, o un evaluador técnico).

## Product Purpose

Un asistente con IA que atiende el WhatsApp de una pyme: responde consultas con la información real del negocio, toma pedidos dentro del chat y pasa la conversación a una persona cuando hace falta. El dueño ve todo en un panel en vivo: conversaciones, pedidos y lo que el asistente no supo contestar.

Es un proyecto de portafolio de Marcos Arellano: tiene que funcionar de verdad, con una demo pública donde se puede chatear en vivo desde un teléfono simulado y ver caer el pedido en el panel, y con código publicable. También es la base de un gig de «asistente de WhatsApp con IA para negocios».

## Positioning

La IA conversa, pero no decide nada que cueste plata. Precios, stock, costo de envío y totales los pone la base de datos: el modelo solo puede pedir acciones con herramientas que la base valida, así que ningún mensaje del cliente consigue un precio inventado ni un descuento. Cuando no sabe algo, lo dice y pasa a una persona. Y el comportamiento está medido: un conjunto de conversaciones de prueba con resultado esperado (pedido correcto, total correcto, derivó cuando debía, no inventó, no cedió a la manipulación) se corre contra el modelo real, y el porcentaje que sale es el que se publica.

## Operating Context

- Dos negocios ficticios en la demo (elegidos el 28-11-2026): una **lomitería con delivery** (pedidos con envío por zona, horario de atención y picos al mediodía y a la noche) y una **ferretería** (catálogo grande, consultas de stock y presupuestos).
- Varios negocios en una sola base, cada uno aislado de los demás, como en Talón.
- La plata va en guaraníes, sin decimales y con punto de miles (Gs. 45.000).
- Formas de pago de la demo: efectivo o POS al recibir, y transferencia con comprobante. El asistente nunca pide ni guarda datos de tarjetas.
- El canal real es la API oficial de WhatsApp Business (Cloud API), con sus reglas: ventana de atención de 24 horas, plantillas aprobadas fuera de esa ventana y reintentos del webhook que pueden repetir un mensaje.
- En la demo el canal es simulado: no sale ningún mensaje de WhatsApp real.
- Vocabulario: conversación, pedido, catálogo, consulta, pasar a una persona, tomar y soltar la conversación.

## Capabilities and Constraints

Hecho (fase 1, 28-11-2026): negocios, personas y roles con aislamiento por negocio en la base; catálogo con búsqueda en español tolerante a tildes, plurales y errores de tipeo; zonas de envío, horario con tramos que pasan la medianoche y base de conocimiento; conversaciones, mensajes y el riel de acciones como constancia que no se edita; pedidos cuyas cifras pone la base (precio del catálogo, importes, envío por zona, envío gratis, mínimo, stock que se descuenta al confirmar, número correlativo) y que no se confirman sin que el cliente haya visto el total y contestado; pedidos confirmados con el local cerrado quedan para cuando abre. Motor del asistente con 12 herramientas, turnos que no se pisan, ráfagas agrupadas y controles de la respuesta (montos sin respaldo, decir que anotó o confirmó sin haberlo hecho, números de pedido inventados): si el modelo no corrige, responde la base o pasa a una persona. Modelo local con Ollama (qwen3.5:9b) y modelo de guion para las pruebas. Teléfono simulado con un número 0000 por visitante; bandeja del panel con tomar, escribir y devolver la conversación; entrada con cuentas de demo. 34 pruebas automáticas.

Hecho (fase 2, 29-11-2026, salvo el afinado con Haiku): Claude Haiku 5.5 por el AI Gateway de Vercel con el SDK oficial de Anthropic (instrucciones fijas en caché, el estado del turno aparte, el razonamiento devuelto sin tocar dentro del turno y el aviso de corrección como mensaje de sistema); clave propia del gateway con tope de US$ 2 por mes; cada turno guarda modelo, tokens (también los del caché) y costo; al 90 % del tope del mes, o pasado el tope diario de turnos con IA de la demo, el asistente sigue en modo sin IA, igual que si el gateway o Ollama no responden. El modo sin IA atiende con reglas y las mismas herramientas (pedidos con cantidad, envío o retiro, pago, confirmación, horario, zonas, base de conocimiento con relevancia alta, y a una persona lo que no entiende), y cada respuesta avisa que es automática. Límites del teléfono de prueba por visitante (6 por minuto, 60 por día) y por conexión (150 por día, con una huella con sal, nunca la IP). 12 conversaciones de prueba con resultado esperado (`scripts/guiones.ts`). 48 pruebas automáticas.

Falta de la fase 2: el gateway pide una tarjeta cargada en la cuenta de Vercel (eso desbloquea los créditos gratis); con eso se afinan las instrucciones con Haiku y se mide contra los 12 guiones.

Planeado:

3. Panel en vivo: actualizaciones en vivo (hoy la bandeja se relee cada 4 segundos), pedidos con estados que se le avisan al cliente, catálogo y conocimiento editables, apagar el asistente, y la lista de preguntas sin respuesta para convertirlas en conocimiento.
4. Canal real y medición: adaptador de la Cloud API (webhook firmado, mensajes sin duplicar, ventana de 24 horas, plantillas, estados de entrega) probado con mensajes grabados, y la medición con conversaciones de prueba.
5. Métricas, demo y publicación: métricas del negocio, demo con el teléfono y el panel lado a lado, restauración diaria de la demo, README, CI y Vercel.

Ideas para después, no comprometidas: leer la foto del comprobante de transferencia y marcar el pedido para que una persona verifique el pago; reservar turnos en Talón desde el chat.

Restricciones:

- Todo el texto de la interfaz va en español, con tildes y signos correctos.
- Los datos de demo son ficticios y tienen que seguir siéndolo: sin teléfonos, RUC, empresas ni personas reales. Los teléfonos de la demo llevan el prefijo 0000 y la interfaz no enlaza a wa.me (en Talón, un número inventado con formato válido resultó ser de un negocio real).
- La demo no conecta un número de WhatsApp real ni envía mensajes reales.
- Los envíos al canal real llevan clave de idempotencia: reintentar un envío fallido no puede duplicar el mensaje.

## Brand Commitments

- Nombre: Mostrador (confirmado por Marcos el 28-11-2026).
- Es un asistente *para* WhatsApp, no WhatsApp: nada que imite su marca (logo, su verde, su fondo de chat ni su interfaz calcada).

## Evidence on Hand

Nada todavía: no hay clientes, testimonios ni mediciones. La medición de la fase 4 es la única fuente válida para cualquier porcentaje de aciertos; hasta entonces no se publica ninguna cifra.

## Product Principles

1. Lo que cuesta plata lo calcula el código, nunca el modelo.
2. Si no sabe, lo dice y pasa a una persona. Nunca inventa.
3. La persona manda: puede tomar cualquier conversación, y el asistente se calla hasta que la suelte.
4. Se mide antes de prometer.
5. Barato de operar: tope de gasto y un modo sin IA que sigue atendiendo.

## Accessibility & Inclusion

El panel se usa en la computadora del local y en el celular: tiene que funcionar entero en las dos. Contraste AA como mínimo, y el teléfono simulado se maneja también con el teclado.
