# Libro troll interactivo

Un libro digital en el navegador: eliges un PDF de tu dispositivo y lo lees página a página, con una animación de pasar hoja al deslizar a la izquierda. Sobre cada página puedes escribir, dibujar y mancharla.

## Qué hace

- Pasa las páginas deslizando (izquierda = siguiente, derecha = anterior), con flechas o con el teclado.
- Recorta solo los bordes blancos del PDF para que cada página quede del tamaño del libro.
- Herramientas: lápiz, texto, mancha de tinta, aro de café, spray y borrador, con 10 colores y grosor.
- Deshacer, limpiar la página y **Borrar libro**, que borra todo lo que hiciste en ese libro.
- Guarda solo, en el navegador: el PDF, los dibujos de cada página y la página donde te quedaste.
- **Libro en blanco**, con 40 páginas vacías para garabatear sin PDF.
- **Borrar datos guardados** en la portada, para dejarlo todo como nuevo.

## Cómo usarlo

Abre `index.html` en el navegador y toca **Elegir PDF de mi teléfono**. El repo no trae ningún PDF: cada quien usa el suyo, y nunca sale de su dispositivo.

## Publicarlo con GitHub Pages

Settings → Pages → Source: **Deploy from a branch** → rama `main`, carpeta `/ (root)` → Save. A los pocos minutos queda en `https://TU-USUARIO.github.io/NOMBRE-DEL-REPO/`.

## Hecho con

Un solo archivo HTML, sin instalar nada. Usa [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 desde cdnjs para leer el PDF, y Google Fonts (Bangers, Gochi Hand, Nunito).
