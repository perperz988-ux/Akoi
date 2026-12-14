// Compila el juego y lo deja en un solo archivo: vida-millonaria.html (funciona sin internet).
import { build } from 'vite';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
await build({ configFile: path.join(here, 'vite.config.js'), logLevel: 'warn' });
const d = path.join(here, 'dist');
let html = fs.readFileSync(path.join(d, 'index.html'), 'utf8');
html = html.replace(/<script type="module"[^>]*src="\.?\/?([^"]+)"[^>]*><\/script>/g, (_, f) => `<script type="module">${fs.readFileSync(path.join(d, f), 'utf8').replace(/<\/script/g, '<\\/script')}</script>`);
html = html.replace(/<link rel="modulepreload"[^>]*>/g, '');
fs.writeFileSync(path.join(here, 'vida-millonaria.html'), html);
console.log('vida-millonaria.html', (html.length / 1024).toFixed(0) + ' KB');
