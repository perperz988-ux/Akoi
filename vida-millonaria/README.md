# Vida Millonaria

Un simulador 3D en el navegador: eres multimillonario (empiezas con **$1.000.000.000**), viajas en jet privado a cualquiera de los **195 países del mundo** y te compras todo.

## Cómo jugarlo

- **Android (APK):** descárgalo de la página de *Releases* del repo, versión **"Vida Millonaria (APK)"**, archivo `vida-millonaria.apk`. Ábrelo en el móvil y permite "instalar apps de origen desconocido" si te lo pide. Se juega en horizontal y a pantalla completa.
- **Navegador:** abre **`vida-millonaria.html`** en el móvil o en el ordenador. Es un solo archivo y funciona sin internet.

El APK se compila solo en GitHub (`.github/workflows/vida-millonaria-apk.yml`) cada vez que cambia algo en `vida-millonaria/`.

### Gráficos

Hay tres niveles, que se eligen en la pantalla de inicio o en ❓:

- **Ultra realista** (por defecto en ordenador): cielo físico con atmósfera real, reflejos del cielo en coches, cristales y edificios, océano con olas y reflejos de la ciudad, oclusión ambiental (sombras de contacto), brillo de luces de noche, antialiasing y sombras de 4096 px.
- **Alta** (por defecto en móvil): todo lo anterior salvo el océano con reflejos y la oclusión ambiental.
- **Normal**: para móviles más lentos.

### Controles

- **Ordenador:** WASD o flechas para moverte, Shift para correr, arrastra con el ratón para girar la cámara, rueda = zoom, **E** para interactuar, **F** para subir o bajar del coche, Espacio = freno de mano.
- **Móvil:** joystick a la izquierda, arrastra la pantalla para girar la cámara, ✋ para interactuar, 🚗 para subir o bajar del coche, ⚡ para correr y 🛑 para frenar.

## Qué puedes hacer

- **Viajar** en jet privado a cualquier país (🌍 o el avión de la plaza). Cada país tiene su propia ciudad con el estilo de su región, gente caminando, tráfico, palmeras o árboles, montañas y mar si es costero.
- **Monumentos a escala real**: Burj Khalifa (828 m) en Dubái, Torre Eiffel, Pirámides de Guiza, Coliseo, Big Ben, Torre de Tokio, Cristo Redentor, Ópera de Sídney, Taj Mahal, Estatua de la Libertad, Torre Perla, Torres Petronas y Torre del Reloj de La Meca.
- **Vivir en el Burj Khalifa**: en Dubái compra el penthouse del piso 148, a 540 m de altura, con paredes de cristal, jacuzzi, piano y cama. Cada vez que vuelvas a Dubái apareces en tu casa.
- **Concesionario** 🏎️: superdeportivos, hiperdeportivos (uno bañado en oro), SUV, motos y monoplazas de **Fórmula 1** que puedes conducir por la ciudad, a más de 300 km/h.
- **Centro comercial** 🛍️: trajes, vestidos de gala, chándal de diseñador, mono de piloto, gafas, cadena de oro, reloj con diamantes, corona, bolso y zapatillas. Todo se ve en tu personaje.
- **Inmobiliaria** 🏠: apartamentos, villas, mansiones y palacios con helipuerto en cada país. Aparecen en la ciudad, puedes dormir en ellos (guarda la partida) y hacer fiestas en la piscina.
- **Conciertos** 🎤: entradas VIP en primera fila o un concierto privado en un estadio solo para ti, con luces y música.
- **Tours exclusivos** 🚁: helicóptero sobre la ciudad, tour VIP de los monumentos, atardecer en mega-yate y un día de carreras en Fórmula 1.
- La gente de la calle reacciona cuando pasas con joyas o con tu coche. Tus inversiones te pagan $250.000 cada 10 segundos. Ciclo de día y noche (botón 🌙), con las ventanas de los edificios que se iluminan.

La partida se guarda sola en el navegador.

## Notas

- Todos los modelos (personas, coches, edificios, monumentos) se generan con código en tu dispositivo. No hay descargas de modelos externos, así que el estilo es realista pero no fotográfico.
- Las marcas de coches son inventadas (inspiradas en superdeportivos reales) para no usar marcas registradas.
- Las ciudades miden más de 1,2 km × 1,2 km y todo está a escala real en metros. No son copias exactas de cada ciudad: se generan según la región del país.

## Compilar

El código está en `src/` (Three.js). Desde la raíz del repo:

```bash
npm install
node vida-millonaria/build.mjs   # genera vida-millonaria/vida-millonaria.html
```
