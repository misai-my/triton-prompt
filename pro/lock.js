'use strict';
// The app is stored encrypted (AES-GCM). The passcode is turned into the key on this phone and is never sent anywhere.
(async () => {
  const $ = id => document.getElementById(id), bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const keys = mode => new Promise((ok, no) => {
    const r = indexedDB.open('triton-prompt-pro-lock', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
    r.onsuccess = () => ok(r.result.transaction('k', mode).objectStore('k'));
  });
  const saved = async () => { try { const s = await keys('readonly'); return await new Promise(ok => { const q = s.get('key'); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch { return null; } };
  const show = msg => { $('lock').hidden = false; if (msg) $('msg').textContent = msg; };
  let box;
  try { box = await (await fetch('payload.json')).json(); } catch { $('form').hidden = true; show(); $('lock').append("The app didn't load. Check your internet, then reload."); return; }
  async function open(key) {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data));
    const app = JSON.parse(new TextDecoder().decode(plain));
    const css = new CSSStyleSheet(); css.replaceSync(app.css);
    document.querySelector('link[rel=stylesheet]').remove(); document.adoptedStyleSheets = [css];
    document.body.innerHTML = app.body;
    const s = document.createElement('script'); s.src = URL.createObjectURL(new Blob([app.js], { type: 'text/javascript' }));
    s.onload = () => URL.revokeObjectURL(s.src); document.body.append(s);
  }
  const old = await saved();
  if (old) { try { return await open(old); } catch {} }
  show(old ? 'The passcode was changed. Enter the new one.' : '');
  $('form').onsubmit = async e => {
    e.preventDefault(); $('open').disabled = true; $('msg').textContent = 'Opening...';
    try {
      const code = $('code').value.toLowerCase().replace(/[^a-z0-9]/g, '');
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(box.salt), iterations: box.rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      await open(key);
      try { (await keys('readwrite')).put(key, 'key'); } catch {}
    } catch { $('open').disabled = false; $('msg').textContent = "That passcode didn't work. Check it and try again."; }
  };
})();
