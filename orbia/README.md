# ORBIA

Sandbox de supervivencia en un **planeta esférico real**, pensado para teléfonos (horizontal, táctil) y también jugable en PC.
Juego original: TypeScript + Three.js (WebGL2), todo generado por código (terreno, vegetación, texturas, sonido).

## Jugar

```bash
cd orbia
npm install
npm run dev        # navegador
npm run build:html # un solo archivo: dist/orbia.html (ábrelo en el teléfono)
```

## Qué tiene

- **Planeta redondo de 700 m de radio** con gravedad hacia el centro: camina en línea recta y das la vuelta al mundo.
  Día y noche reales según dónde estés (al otro lado del planeta es de noche), polos fríos y ecuador cálido.
- **Terreno liso y realista** (campo de densidad + *surface nets*), no bloques: colinas, cordilleras con nieve,
  acantilados de roca, cuevas, vetas de carbón, hierro, oro y diamante, océano con olas, espuma y transparencia.
- **Biomas**: pradera, bosque, bosque de abedules, taiga, tundra, desierto, sabana, selva, pantano, playa,
  montañas, picos nevados, océano (normal, profundo y helado).
- **Vegetación**: robles, abedules, abetos (también nevados), palmeras, ceibas, acacias, sauces, cactus,
  arbustos de bayas, rocas, hierba y flores que se mueven con el viento.
- **Excavar y construir esculpiendo** esferas de material (tierra, roca, arena, nieve, madera, ladrillo, cristal,
  piedra luminosa…), antorchas con luz dinámica.
- **Supervivencia**: vida, hambre, oxígeno bajo el agua, daño por caída, herramientas con durabilidad
  (madera → piedra → hierro → diamante), fabricación, horno, comida, animales (Lanudo, Jabalí) y Sombras nocturnas.
- **Creativo**: todo ilimitado, vuelo (doble toque en saltar) y **MOD MENU** (solo en creativo): vuelo ultra rápido
  hasta el espacio, atravesar paredes, velocidad, súper salto, gravedad, pincel gigante, explosiones, cráteres,
  colinas, visión nocturna, control de la hora, teletransporte a biomas, polos, antípoda y órbita.
- **Personaje**: cambia tu nombre y usa tus propias **skins** (PNG 64×64 estándar, también 64×32); galería de skins,
  cámara en primera persona, tercera persona y vista frontal.
- Guardado automático de mundos en el dispositivo.

## Teléfono, partida local y países
- **Chats** (estilo app de mensajería): grupo de la partida, mensajes privados y Orbi, el asistente del juego.
- **Teléfono**: llamadas de voz y videollamadas (ves lo que ve tu amigo en su juego) entre jugadores de la partida local.
- **Partida local**: Pausa → 👥 Partida local → Invitar. Tu amigo, en la misma Wi-Fi, abre *Unirse a partida local*, pega el código y te devuelve su respuesta. Conexión directa entre teléfonos (WebRTC), sin servidores.
- **Países**: dibuja fronteras en el mapa, ponles nombre, capital, color y escudo. Se ven en el mapa y en el mundo, y el HUD avisa al cruzarlas.
- **Nombre del planeta**: al crear el mundo (🎲 sugiere uno) o en la app Países → Renombrar.
