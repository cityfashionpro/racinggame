// Copies the web game (one folder up) into www/ for the Android app.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const src = new URL('../', import.meta.url);
const out = new URL('./www/', import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ['index.html', 'style.css', 'src', 'vendor', 'terms.html', 'privacy.html', 'delete-account.html', 'icon.svg', 'icon-180.png', 'icon-192.png', 'voice']) cpSync(new URL(f, src), new URL(f, out), { recursive: true });
mkdirSync(new URL('fonts/', out), { recursive: true });
cpSync(new URL('../fonts/NotoSansBengali-Bold.ttf', src), new URL('fonts/NotoSansBengali-Bold.ttf', out));
const css = new URL('style.css', out);
writeFileSync(css, readFileSync(css, 'utf8').replace("url('../fonts/", "url('fonts/"));
console.log('web files copied to www/');
