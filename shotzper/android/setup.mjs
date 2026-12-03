// Turns a freshly generated Capacitor android/ project into the Shotzper app:
// launcher icons, landscape lock, fullscreen. Run after `npx cap add android`.
import fs from 'node:fs'; import path from 'node:path';
const res = 'android/app/src/main/res';
const src = 'shotzper/android/res';
fs.rmSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true, force: true });
for (const d of fs.readdirSync(src)) {
  fs.mkdirSync(path.join(res, d), { recursive: true });
  for (const f of fs.readdirSync(path.join(src, d))) fs.copyFileSync(path.join(src, d, f), path.join(res, d, f));
  fs.rmSync(path.join(res, d, 'ic_launcher_foreground.png'), { force: true });
}
const mf = 'android/app/src/main/AndroidManifest.xml';
let m = fs.readFileSync(mf, 'utf8');
if (!m.includes('screenOrientation')) m = m.replace('<activity', '<activity\n            android:screenOrientation="sensorLandscape"');
fs.writeFileSync(mf, m);
const st = path.join(res, 'values/styles.xml');
let s = fs.readFileSync(st, 'utf8');
s = s.replace(/(<style name="AppTheme.NoActionBar"[^>]*>)/, '$1\n        <item name="android:windowFullscreen">true</item>');
fs.writeFileSync(st, s);
console.log('Shotzper android project prepared');
