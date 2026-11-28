---
name: Mostrador
description: El panel y el teléfono de un asistente de WhatsApp, con la forma de un tablero de letras de mostrador.
colors:
  fieltro: "#141516"
  fieltro-2: "#1d1e20"
  ranura: "#1a1b1d"
  marco: "#34363a"
  letra: "#f2efe6"
  vivo: "#f4503a"
  aparato: "#050505"
typography:
  display:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "48px"
    fontWeight: 700
    lineHeight: "48px"
    letterSpacing: "0.01em"
  headline:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "32px"
    letterSpacing: "0.02em"
  body:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "24px"
    letterSpacing: "0"
    fontFeature: "'tnum', 'lnum'"
  control:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "24px"
    letterSpacing: "0.08em"
  label:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: "16px"
    letterSpacing: "0.08em"
rounded:
  ninguno: "0px"
  aparato: "36px"
spacing:
  ranura: "8px"
  renglon: "24px"
  gutter: "16px"
  gutter-ancho: "24px"
components:
  palabra:
    textColor: "{colors.letra}"
    typography: "{typography.control}"
    rounded: "{rounded.ninguno}"
  palabra-hover:
    textColor: "{colors.vivo}"
  clave:
    textColor: "{colors.letra}"
    typography: "{typography.label}"
    rounded: "{rounded.ninguno}"
    padding: "3px 8px 1px"
  clave-fallida:
    textColor: "{colors.vivo}"
  campo:
    backgroundColor: "{colors.fieltro-2}"
    textColor: "{colors.letra}"
    typography: "{typography.body}"
    rounded: "{rounded.ninguno}"
    padding: "8px 12px"
  renglon-elegido:
    backgroundColor: "{colors.fieltro-2}"
---

# Design System: Mostrador

## Overview

**Creative North Star: "El tablero de letras"**

Mostrador toma su sistema del tablero de fieltro con letras blancas a presión que cuelga detrás del mostrador de una lomitería o de un copetín: una superficie negra recorrida por ranuras, donde el dueño calza a mano cada letra y cada precio. En la interfaz, lo que el negocio afirma (precios, stock, importes, totales, estados, números de pedido) está calzado en esas ranuras por la base de datos; lo que el asistente conversa corre aparte, en letra de lectura. La pantalla tiene que dejar ver esa diferencia sin explicarla.

Del tablero se toma el sistema, no la textura: el fieltro es un color plano, las ranuras son líneas de 1 px a paso fijo que ordenan los renglones, y no hay grano, brillo ni sombras de adorno. La densidad es la de un tablero de precios: renglones parejos, puntos guía entre el nombre y la cifra, mayúsculas condensadas para todo lo que es rótulo o cifra. Los controles son palabras del mismo tablero, no botones con relleno.

Se descartó explícitamente la bandeja de chat genérica (barra lateral, burbujas, tarjetas blancas) y cualquier cosa que imite a WhatsApp: es un asistente *para* WhatsApp, no WhatsApp.

**Key Characteristics:**
- Fieltro negro plano con ranuras cada 8 px; renglones de 24 px.
- Letra blanca como única tinta; un solo color vivo, el rojo de letra.
- Cuatro juegos de tamaño fijos (13, 16, 24 y 48 px), como los juegos de letras de un tablero.
- Controles que son palabras subrayadas; sin esquinas redondeadas.
- El calce: las cifras que fija la base entran en la ranura dígito por dígito.

## Colors

Una superficie oscura y una tinta clara, con un rojo de letra reservado para lo que pide atención.

### Primary
- **Rojo de letra** (vivo): lo que pide atención ahora: la conversación que espera a una persona, el motivo por el que el asistente la pasó, un error, la clave del riel que falló, el foco del teclado, la palabra bajo el puntero y la que marca dónde estás. Contraste 5,3:1 sobre el fieltro.

### Neutral
- **Fieltro** (fieltro): el fondo de todo. Negro neutro, ni azulado ni cálido.
- **Fieltro levantado** (fieltro-2): el renglón elegido, el campo donde se escribe y los mensajes del negocio en el teléfono.
- **Ranura** (ranura): las líneas del fieltro, cada 8 px. Apenas se ven: dan estructura, no textura.
- **Marco** (marco): los filetes que separan columnas y renglones de lista.
- **Letra** (letra): toda la tinta. Blanco de plástico, apenas cálido. 16:1 sobre el fieltro.
- **Aparato** (aparato): solo el borde del teléfono simulado en pantallas anchas.

### Named Rules
**The Un Solo Color Vivo Rule.** El rojo es el único color que no es fieltro ni letra, y solo marca lo que pide atención o lo activo. Nada de verdes de «confirmado» ni azules de enlace.

**The Sin Grises Rule.** Lo secundario va en un juego más chico, nunca en una letra más clara. La única excepción es el texto de ejemplo de los campos (72 % de la letra), para que no se confunda con lo escrito.

## Typography

**Display Font:** Barlow Condensed (con Barlow y la sans del sistema de respaldo)
**Body Font:** Barlow (con la sans del sistema de respaldo)

**Character:** una sola familia con el trazo parejo y la punta apenas redonda de una letra de plástico moldeada: condensada y en mayúsculas para rótulos, cifras y nombres; normal y en minúsculas para lo que se lee. Las dos se sirven desde el propio sitio (next/font). Cifras tabulares y de altura de mayúscula en todo el producto.

### Hierarchy
- **Display, juego enorme** (700, 48px, 48px): el nombre del negocio en la cabecera del panel y el total del pedido. Nada más.
- **Headline, juego grande** (600, 24px, 32px, mayúsculas): el nombre de la conversación, los renglones de la lista de precios, los títulos de columna, la acción principal. En el celular también el nombre del negocio.
- **Body, juego mediano** (400, 16px, 24px): los mensajes, las explicaciones, los datos de entrega. Hasta 60 caracteres por línea fuera de las columnas.
- **Control** (600, 16px, 24px, 0,08em, mayúsculas): las palabras que son controles; del mismo tamaño que el juego mediano.
- **Label, juego chico** (600, 13px, 16px, 0,08em, mayúsculas): rótulos, horas, estados, quién habla, las claves del riel.

### Named Rules
**The Cuatro Juegos Rule.** Solo existen 13, 16, 24 y 48 px. La jerarquía la da el tamaño (y la posición), no el peso ni el color. Un quinto tamaño es un error.

## Layout

Todo se apoya en la ranura de 8 px: renglones de 24 px, rótulos de 16 px, separaciones múltiplos de 8. El contenido del panel vive en un tablero de hasta 1440 px de ancho, con márgenes de 16 px (24 px desde 640 px).

En escritorio (desde 1024 px) el panel es un tablero de pantalla completa: un renglón de cabecera fijo y tres columnas en proporción 3 · 5 · 4 (conversaciones, conversación, pedido), cada una con su propio desplazamiento y separadas por filetes de 1 px. Por debajo de 1024 px se ve una columna por vez, con tres palabras arriba para cambiar de vista; el total del pedido queda al pie de la conversación.

El teléfono de prueba es un aparato de 400 px de ancho en pantallas anchas, con las sugerencias al costado; en el celular ocupa la pantalla entera, sin marco.

### Named Rules
**The Ranura Rule.** Ninguna medida vertical fuera de la ranura de 8 px: si algo no cae en la grilla, se corrige el componente, no la grilla.

## Elevation & Depth

Plano. La profundidad la dan el fieltro levantado (fieltro-2) y los filetes, nunca las sombras. La única sombra es la del teléfono simulado en pantallas anchas, porque es un objeto apoyado sobre el tablero (`0 24px 60px -20px rgba(0,0,0,0.8)`).

### Named Rules
**The Plano Rule.** Nada de texturas de fieltro, granos, brillos, biseles ni relieves: el tablero se toma como sistema, no como disfraz.

## Shapes

Rectángulos rectos en todo: renglones, claves, campos, mensajes del teléfono. Los bordes son de 1 px. La única curva es la del aparato del teléfono (36 px), porque es un objeto físico.

## Components

### Buttons
- **Shape:** no hay botones con relleno: un control es una palabra del tablero, en mayúsculas condensadas, subrayada con 1 px y un desplazamiento de 0,35 em.
- **Primary:** la acción principal de una pantalla («Tomar la conversación», «Mandar», «Entrar») es la misma palabra en el juego grande (24 px).
- **Hover / Focus:** la palabra pasa a rojo en 120 ms; al apretarla baja 1 px. El foco de teclado es un contorno rojo de 2 px separado 2 px. Deshabilitada, el subrayado pasa a punteado.
- **Renglón que entra:** en la tabla de cuentas de la demo, el renglón entero es el control; al pasar, el fieltro se levanta y el nombre pasa a rojo.

### Chips
- **Style:** las claves del riel: rectángulo con borde de 1 px de letra, juego chico, relleno de 3 · 8 · 1 px.
- **State:** una acción que la base rechazó (stock, código inexistente, una cifra frenada) va en rojo, borde y letra.

### Inputs / Fields
- **Style:** una ranura abierta: fieltro levantado, línea de letra de 1 px abajo, sin esquinas, 16 px de texto.
- **Focus:** contorno rojo de 2 px pegado al campo.
- **Error:** el mensaje va debajo, en juego chico y rojo, con role="alert".

### Navigation
- **Style:** palabras del tablero en fila; la página actual en rojo. En el celular, las tres vistas de la bandeja (conversaciones, conversación, pedido) son palabras arriba del contenido.

### El riel
Entre lo que dijo el cliente y lo que contestó el asistente, un renglón rotulado «Hizo» con una clave por cada herramienta que el asistente le pidió a la base, en orden: «buscó «lomito árabe» · 2 resultados», «agregó 2 × Lomito árabe», «mostró el total · Gs. 78.000». Es la constancia visible de que las cifras salieron de la base.

### La lista de precios
El pedido se escribe como un tablero de precios: cada renglón en el juego grande, cantidad × producto, puntos guía y el importe a la derecha; la nota del renglón debajo, en juego chico. El total, en el juego enorme, separado por un filete.

### El calce
Las cifras que fija la base (importes, envío, total, número de pedido) entran en la ranura dígito por dígito: cada uno baja 0,32 em, pasa 0,05 em de largo y se asienta, en 260 ms con 32 ms entre uno y otro. Solo cuando la cifra es nueva para lo que ya estaba a la vista; al abrir un pedido, todo está quieto. Con movimiento reducido no se mueve nada.

### Renglón de conversación
Nombre (o número) en juego chico a la izquierda y la hora a la derecha; el último mensaje en una línea; el estado debajo, en rojo si espera a una persona. Elegido: fieltro levantado y nombre en rojo. Las que esperan a una persona van primero.

### El teléfono simulado
El lado del cliente, en el mismo tablero: lo que escribe el cliente va a la derecha, en letra oscura sobre un rectángulo de letra; lo que contesta el negocio, a la izquierda, sobre fieltro levantado. Sin burbujas redondeadas, sin verde, sin fondo de chat. Mientras el asistente trabaja, la cabecera dice «Escribiendo…».

## Do's and Don'ts

### Do:
- **Do** calzar con el calce toda cifra que fija la base, y solo esas.
- **Do** escribir los controles como palabras del tablero (16 px, mayúsculas condensadas, subrayadas) y la acción principal en el juego grande.
- **Do** reservar el rojo (#f4503a) para lo que pide atención o lo activo.
- **Do** apoyar cada medida vertical en la ranura de 8 px y los renglones en 24 px.
- **Do** mostrar la constancia: cada cosa que hizo el asistente va en el riel, también lo que falló.

### Don't:
- **Don't** usar grises para jerarquía: lo secundario va más chico, no más claro.
- **Don't** agregar un quinto tamaño de letra, pesos para jerarquía ni texto en negrita dentro del cuerpo.
- **Don't** dibujar texturas de fieltro, granos, brillos o relieves: el tablero es plano.
- **Don't** redondear esquinas, salvo el aparato del teléfono.
- **Don't** imitar a WhatsApp: ni su verde, ni sus burbujas, ni su fondo de chat, ni su logo.
- **Don't** usar botones con relleno, íconos de glifo o emojis como controles.
