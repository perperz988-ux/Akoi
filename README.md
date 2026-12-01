# ISLA BRAVA

Juego de mundo abierto tropical para **Android (APK)**: crimen, lanchas, islas y un golpe final a un superyate.
Hecho con **Three.js (WebGL2)** y empaquetado con **Capacitor**. Toda la historia, misiones, personajes y lugares son originales.

## Descargar el APK

Cada push compila el APK en GitHub Actions y lo publica en **Releases**:
`https://github.com/perperz988-ux/Akoi/releases/latest` → descarga `isla-brava.apk` en el móvil → ábrelo →
permite *instalar apps de origen desconocido*. (Sustituye a la app anterior "Port Solano", usa el mismo id de paquete.)

## El juego

**Cayos de Bravura**: 4 islas y varios bancos de arena (2,6 km × 2,6 km).
* **Cayo Dante**: la villa moderna del protagonista (planta abierta con cristaleras, piscina infinita, tarima, dormitorio
  para dormir/guardar, muelle privado con su lancha).
* **Isla Brava**: pueblo art‑déco en tonos pastel con calles, farolas, palmeras, hotel, tienda, taller, comisaría,
  puerto deportivo con pantalanes y lanchas, colinas y la playa este con el bar **La Ola**.
* **Cayo Hueso Negro**: almacén y contenedores de la banda *Los Tiburones*.
* **Cayo Perla**: club de playa, con el superyate **Reina del Mar** fondeado al lado. **Cayo Tortuga**: faro con haz giratorio.

**Historia (7 misiones)** — Dante Reyes vuelve a los cayos tras ocho años:
1. *Volver a casa* — de la villa al puerto en lancha y al bar La Ola.
2. *Las llaves de Tito* — robar un deportivo, despistar a la policía y entregarlo en el taller.
3. *La tienda de la esquina* — atraco a punta de pistola y huida con 2 estrellas.
4. *Persecución en el agua* — persecución de lanchas con tiroteo hasta Hueso Negro.
5. *Contrabando en el arrecife* — recoger 4 paquetes flotantes contrarreloj mientras te cazan lanchas.
6. *Hueso Negro* — asalto al almacén de la banda (sigilo posible) y robar el libro de cuentas.
7. *La Reina del Mar* — de noche: abordar el yate por la popa, neutralizar 7 guardias, abrir la caja fuerte y escapar de la Guardia Costera.

Después, mundo libre.

**Sistemas**: humano realista (avatar con ropa, barba y sombrero) con animaciones de captura de movimiento retargeteadas
más poses procedurales (apuntar, timón, nadar, caer); NPCs civiles/pandilleros/guardias/policía con variaciones de ropa y piel;
coches con pintura clearcoat, suspensión sobre el terreno y daños; lanchas con casco modelado, flotación sobre el oleaje,
cabeceo al planear y estela de espuma; disparos con asistencia de apuntado táctil, trazadoras, explosiones; nivel de búsqueda
de 5 estrellas (patrullas en coche y lanchas, detención, despiste); ciclo día/noche; flamencos y loros animados; guardado.

**Shaders**: océano propio (oleaje Gerstner compartido con la física de los barcos, normales animadas, color por profundidad
real → lagunas turquesa y azul profundo, fresnel, brillos del sol y la luna, espuma en la orilla y crestas, transparencia en la orilla),
cielo físico (Preetham) con IBL horneado para los reflejos PBR, terreno con detalle procedural y arena mojada, palmeras y arbustos
con viento en el vertex shader, sombras suaves, bloom HDR y gradación de color cinematográfica (viñeta, grano, contraste).

## Controles
* **Táctil**: joystick a la izquierda, arrastrar a la derecha para mirar; botones DISPARO, APUNTAR, SALTAR, CORRER,
  coche (subir/bajar), USAR (misiones/dormir/mantener), ARMA, FRENO, MAPA, pausa.
* **Teclado/ratón**: WASD, ratón, clic izq. disparar, clic dcho. apuntar, F subir/bajar, E usar, Espacio saltar/freno,
  Shift correr, Q arma, M mapa, Esc pausa. Mando compatible.
* Gráficos BAJA / MEDIA / ALTA en el menú.

## Desarrollo
```bash
npm install
npm run dev            # navegador
npm run build          # bundle web en dist/
npm run android:sync   # build + copiar a android/ (luego abrir en Android Studio)
```
Código en `src/`: `terrain.js` (islas), `water.js` (océano), `sky.js`, `world.js` (pueblo, villa, puerto, yate…),
`character.js` (avatar + retargeting), `player.js`, `vehicles.js`, `npcs.js` (IA y policía), `missions.js`, `hud.js`, `input.js`, `audio.js`, `main.js`.

## Créditos de recursos
Modelos de ejemplo del repositorio de three.js (licencia MIT del repositorio): avatar *Ready Player Me* (`Man.glb`),
animaciones Mixamo del modelo *Soldier* (solo se usan sus animaciones), *Michelle* (bailarina del bar), *Flamingo* y *Parrot*
(mirada.com / ro.me), `waternormals.jpg`. Todo lo demás (geometría, texturas, sonido) se genera por código.
