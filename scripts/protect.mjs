// Passwortschutz für die veröffentlichte App (GitHub Pages kann selbst keinen Zugriff beschränken).
//
// Nach `npm run build` aufrufen: verschlüsselt Programm und Styles aus dist/ mit dem Passwort aus der
// Umgebungsvariable SITE_PASSWORD (AES-256-GCM, Schlüssel per PBKDF2-SHA-256) und ersetzt dist/index.html
// durch eine Seite, die das Passwort abfragt und die App im Browser entschlüsselt.
//
// Grenzen: Geschützt ist nur die veröffentlichte Kopie. Der Quelltext im Repository bleibt lesbar, und wer
// die verschlüsselte Datei lädt, kann Passwörter ohne Bremse durchprobieren – deshalb mindestens 12 Zeichen.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const MIN_LENGTH = 12;
const ITERATIONS = 600000;
// Fester Salt: ein auf dem Gerät gemerkter Schlüssel bleibt so auch nach einer neuen Veröffentlichung gültig.
const SALT = 'laserstudio-pages-v1';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

const password = process.env.SITE_PASSWORD ?? '';
if (password.length < MIN_LENGTH) {
  console.error(
    `SITE_PASSWORD fehlt oder ist kürzer als ${MIN_LENGTH} Zeichen. Es wird nichts veröffentlicht.\n` +
      'Auf GitHub: Settings → Secrets and variables → Actions → New repository secret, Name SITE_PASSWORD.',
  );
  process.exit(1);
}

// Dieselben Funktionen laufen im Browser (Sperrseite) und hier zur Gegenprobe.
const CORE = `
async function deriveKey(password, salt, iterations) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations }, base, 256);
  return new Uint8Array(bits);
}
async function decryptPayload(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}
`;
const { deriveKey, decryptPayload } = new Function('crypto', `${CORE}; return { deriveKey, decryptPayload };`)(webcrypto);

const indexPath = `${dist}index.html`;
if (!existsSync(indexPath)) {
  console.error('dist/index.html fehlt – zuerst `npm run build` ausführen.');
  process.exit(1);
}
const html = readFileSync(indexPath, 'utf8');
const scriptTag = /<script type="module"[^>]*\ssrc="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>\s*/.exec(html);
const styleTag = /<link rel="stylesheet"[^>]*\shref="\.\/(assets\/[^"]+\.css)"[^>]*>\s*/.exec(html);
if (!scriptTag || !styleTag) {
  console.error('dist/index.html hat nicht den erwarteten Aufbau (ein Modul-Skript, ein Stylesheet). Ist die Seite schon geschützt?');
  process.exit(1);
}
const payload = { js: readFileSync(dist + scriptTag[1], 'utf8'), css: readFileSync(dist + styleTag[1], 'utf8') };

const keyBytes = await deriveKey(password, SALT, ITERATIONS);
const iv = webcrypto.getRandomValues(new Uint8Array(12));
const key = await webcrypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
const cipher = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload))));
const data = new Uint8Array(12 + cipher.length);
data.set(iv, 0);
data.set(cipher, 12);

// Gegenprobe mit dem Code der Sperrseite: richtiges Passwort öffnet, falsches nicht.
const back = await decryptPayload(await deriveKey(password, SALT, ITERATIONS), data);
if (back.js !== payload.js || back.css !== payload.css) throw new Error('Gegenprobe fehlgeschlagen: Entschlüsselung liefert anderen Inhalt.');
const wrong = await decryptPayload(await deriveKey(`${password}x`, SALT, ITERATIONS), data).then(
  () => true,
  () => false,
);
if (wrong) throw new Error('Gegenprobe fehlgeschlagen: falsches Passwort wurde angenommen.');

const gate = `
    <style>
      html, body { margin: 0; height: 100%; background: #121417; color: #e8eaed; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      #gate { min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }
      #gate form { width: 100%; max-width: 340px; display: flex; flex-direction: column; gap: 12px; }
      #gate h1 { font-size: 1.4rem; margin: 0 0 4px; }
      #gate label { font-size: 0.9rem; color: #9aa3ad; display: flex; flex-direction: column; gap: 6px; }
      #gate input[type="password"] { font-size: 1rem; padding: 12px; border-radius: 10px; border: 1px solid #3a414b; background: #1b1f25; color: inherit; }
      #gate .remember { flex-direction: row; align-items: center; gap: 8px; }
      #gate button { font-size: 1rem; font-weight: 600; padding: 12px; border-radius: 10px; border: 0; background: #ffb020; color: #1a1305; cursor: pointer; }
      #gate button:disabled { opacity: 0.6; cursor: default; }
      #gate-msg { min-height: 1.3em; margin: 0; font-size: 0.9rem; color: #ff6b6b; }
    </style>`;

const lock = `
    <div id="gate">
      <form id="gate-form" autocomplete="on">
        <h1>LaserStudio</h1>
        <label>Passwort
          <input id="gate-pw" type="password" name="password" autocomplete="current-password" required autofocus />
        </label>
        <label class="remember"><input id="gate-keep" type="checkbox" checked /> Auf diesem Gerät merken</label>
        <button id="gate-go" type="submit">Öffnen</button>
        <p id="gate-msg" role="alert"></p>
      </form>
    </div>
    <script>
      (function () {
        ${CORE}
        var SALT = ${JSON.stringify(SALT)}, ITERATIONS = ${ITERATIONS}, STORE = 'laserstudio.sitekey.v1';
        var form = document.getElementById('gate-form'), msg = document.getElementById('gate-msg'), go = document.getElementById('gate-go');
        var toB64 = function (b) { return btoa(String.fromCharCode.apply(null, b)); };
        var fromB64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
        var dataPromise = null;
        function load() {
          if (!dataPromise) {
            dataPromise = fetch('./app.bin', { cache: 'no-cache' }).then(function (r) {
              if (!r.ok) throw new Error('load');
              return r.arrayBuffer();
            }).then(function (b) { return new Uint8Array(b); });
            dataPromise.catch(function () { dataPromise = null; });
          }
          return dataPromise;
        }
        function open(app) {
          var style = document.createElement('style');
          style.textContent = app.css;
          document.head.appendChild(style);
          document.getElementById('gate').remove();
          var s = document.createElement('script');
          s.type = 'module';
          s.src = URL.createObjectURL(new Blob([app.js], { type: 'text/javascript' }));
          document.body.appendChild(s);
        }
        async function unlock(keyBytes, keep) {
          var data;
          try { data = await load(); } catch (e) { msg.textContent = 'Die App konnte nicht geladen werden. Verbindung prüfen und neu laden.'; return false; }
          var app;
          try { app = await decryptPayload(keyBytes, data); } catch (e) { return false; }
          try { if (keep) localStorage.setItem(STORE, toB64(keyBytes)); } catch (e) { /* Speichern gesperrt: dann eben jedes Mal eingeben */ }
          open(app);
          return true;
        }
        if (!window.crypto || !crypto.subtle) {
          msg.textContent = 'Dieser Browser kann die App hier nicht entschlüsseln (https nötig).';
          go.disabled = true;
          return;
        }
        var stored = null;
        try { stored = localStorage.getItem(STORE); } catch (e) { stored = null; }
        if (stored) {
          unlock(fromB64(stored), false).then(function (ok) {
            if (!ok) { try { localStorage.removeItem(STORE); } catch (e) { /* egal */ } }
          });
        }
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          msg.textContent = '';
          go.disabled = true;
          go.textContent = 'Prüfe …';
          var keyBytes = await deriveKey(document.getElementById('gate-pw').value, SALT, ITERATIONS);
          var ok = await unlock(keyBytes, document.getElementById('gate-keep').checked);
          if (!ok) {
            if (!msg.textContent) msg.textContent = 'Falsches Passwort.';
            go.disabled = false;
            go.textContent = 'Öffnen';
          }
        });
      })();
    </script>`;

const out = html
  .replace(scriptTag[0], '')
  .replace(styleTag[0], '')
  .replace('</head>', `${gate}\n  </head>`)
  .replace('<div id="root"></div>', `<div id="root"></div>${lock}`);
if (!out.includes('id="gate-form"')) throw new Error('Die Sperrseite konnte nicht in dist/index.html eingesetzt werden.');

writeFileSync(`${dist}app.bin`, data);
writeFileSync(indexPath, out);
// Die unverschlüsselten Dateien dürfen nicht mit veröffentlicht werden.
rmSync(dist + scriptTag[1]);
rmSync(dist + styleTag[1]);
console.log(`Geschützt: dist/app.bin (${data.length} Bytes), unverschlüsseltes Programm und Styles entfernt.`);
