---
version: 1
slug: "app-panel-negocio-page-tsx"
primary_target: "app/panel/[negocio]/page.tsx"
related_targets: ["app/demo/page.tsx"]
---

# Bandeja del panel

Alcance: `/panel/[negocio]` (bandeja: conversaciones, la conversación elegida y su pedido) y el teléfono simulado de la demo, que vive en el mismo mundo. Modo: Operate.

Audiencia y tarea: el dueño o el equipo del local miran qué está atendiendo el asistente, qué pedido se está armando y qué conversación necesita a una persona, muchas veces por hora, en la computadora del mostrador o en el celular. Quien llega desde el portafolio tiene que ver en segundos que el asistente atiende de verdad y que los números los pone la base. Contenido: los datos de la demo (lomitería y ferretería ficticias). Restricción: nada que imite la marca de WhatsApp; sin textura de adorno.

Préstamos de las cartas descartadas (cada uno es una regla, no un adorno):
- Del mapa del zoológico: color plano, sin grano ni brillo; el fieltro es un color y las ranuras son la única textura, y son estructura.
- Del atlas de estrellas: la jerarquía es el tamaño de letra, en cuatro juegos fijos, nunca el peso ni el color.
- De Ikeda: sin grises; lo secundario va en un juego más chico, no más claro.
- De Metro: sin cromo de botones; las palabras son la interfaz, y un solo color de letra es dueño de todo lo que está vivo.
- Del riel de claves: entre lo que dijo el cliente y lo que contestó el asistente corre un riel con cada acción que el asistente le pidió a la base.

En el celular: una columna por vez (conversaciones, conversación, pedido), con el renglón de cabecera fijo; el total del pedido queda siempre a la vista al pie de la conversación.

Sin decidir: la página pública de la demo con el teléfono y el panel lado a lado (fase 5) y la edición del catálogo y del conocimiento (fase 3).

## Direction contract

THESIS: Mostrador es el tablero de letras del local: lo que el negocio afirma (precios, stock, totales, estados) está calzado en ranuras por la base de datos, y lo que el asistente conversa corre aparte. Rechaza la bandeja de chat con barra lateral y burbujas.

OWN-WORLD: Fieltro negro plano, sin textura, recorrido por ranuras horizontales a paso fijo que son la grilla de renglones. Letras blancas como única tinta y un solo color vivo, rojo de letra, para lo que pide atención (espera a una persona, pedido nuevo, foco). Sin grises: lo secundario va en un juego más chico. Cuatro juegos de tamaño fijos. Sin cromo de botones ni esquinas redondeadas: las palabras son los controles, lo activo pasa a rojo y lo vencido se tacha. Cifras tabulares a la derecha con puntos guía, como una lista de precios. Riel de claves entre cliente y asistente.

STORY: Quien llega entiende que el asistente atiende de verdad, cree que no puede inventar un precio porque ve que los números los calza la base y no la conversación, y toma con un clic la conversación que lo necesita.

FIRST VIEWPORT: `/panel/[negocio]` en escritorio, el tablero a toda pantalla. Renglón de cabecera: el nombre del negocio en el juego grande a la izquierda; a la derecha, el estado del asistente y las conversaciones en curso. Debajo, tres columnas por ranuras: conversaciones (3/12) como renglones, la que espera a una persona primero y en rojo; la conversación elegida (5/12), cliente y asistente en renglones con el riel de claves entre medio; el pedido (4/12) como lista de precios con puntos guía y el total en el juego grande. La acción primaria, «Tomar la conversación», es una palabra en el renglón del pie de la conversación.

FORM: El tablero de letras, candidato 3 de la lista propia (el asignado), elegido por Marcos el 28-11-2026. Interacción firma: el calce; cuando la base fija un número (precio, subtotal, total, número de pedido), sus cifras entran en la ranura una por una con un golpe corto, y el texto del asistente nunca se calza. Semilla 7b2df4f1. Construcción guiada por código.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
