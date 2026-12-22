'use strict';
const $ = id => document.getElementById(id);

/* ---------- small helpers ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('tp.' + k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem('tp.' + k, JSON.stringify(v)); return true; } catch { return false; } };
const clock = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const countWords = t => (t.match(/\S+/g) || []).length;
const mb = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB';
let toastTimer;
function toast(msg) { $('toast').textContent = msg; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4500); }
// Delete buttons need two taps, so a slip never loses a take.
function twoTap(btn, fn) {
  let t; const label = btn.textContent;
  btn.reset = () => { clearTimeout(t); t = null; btn.textContent = label; };
  btn.onclick = () => { if (t) { btn.reset(); fn(); } else { btn.textContent = 'Tap again to delete'; t = setTimeout(btn.reset, 3000); } };
}

/* ---------- scripts and settings (kept in this browser) ---------- */
const SAMPLE = {
  id: 'sample', title: 'Read this first', text:
`Hi, this is your teleprompter.

Keep your eyes next to the yellow arrow. That line sits closest to the camera, so you look like you're talking to people and not reading.

Tap these words to start or stop them moving. Drag them to jump back.

Too fast? Press minus. Too slow? Press plus.

When you're ready, hit the red button and talk.

Your video stays on this phone until you decide to share it.` };
let scripts = load('scripts', [SAMPLE]);
const saved = load('settings', {});
if (!saved.lines) { delete saved.size; delete saved.width; }   // older versions used wide text that pulled the eyes away from the camera
let set = Object.assign({ wpm: 140, size: 28, width: 70, lines: 3, hush: true, dim: 45, delay: 3, facing: 'user', mic: '', clean: false, pauseSide: 'left' }, saved);
let current = null;
const saveScripts = () => { if (!store('scripts', scripts)) toast("Couldn't save the script. Your browser storage may be full."); };
const saveSet = () => store('settings', set);

/* ---------- takes (kept in this browser's on-device database) ---------- */
let dbp;
const db = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('triton-prompt', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('takes', { keyPath: 'id' }); r.result.createObjectStore('chunks'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); };
});
async function tx(name, mode, fn) {
  const t = (await db()).transaction(name, mode), req = fn(t.objectStore(name));
  return new Promise((ok, no) => { t.oncomplete = () => ok(req && req.result); t.onabort = t.onerror = () => no(t.error || (req && req.error)); });
}
const range = id => IDBKeyRange.bound([id, 0], [id, Infinity]);
const putTake = t => tx('takes', 'readwrite', s => s.put(t));
const getTakes = async () => (await tx('takes', 'readonly', s => s.getAll())).sort((a, b) => b.id - a.id);
const dropTake = async id => { await tx('chunks', 'readwrite', s => s.delete(range(id))); await tx('takes', 'readwrite', s => s.delete(id)); };

/* ---------- moving between screens ---------- */
let view;
function go(name) {
  if (view === 'camera' && name !== 'camera') closeCamera();
  if (view === 'review' && name !== 'review') closeReview();
  view = name;
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== name);
  store('place', { view: name, script: current && current.id, take: take && take.id });
  scrollTo(0, 0);
  if (name === 'home') drawHome();
  if (name === 'editor') { $('delScript').reset(); $('title').value = current.title; $('text').value = current.text; readTime(); }
  if (name === 'camera') openCamera();
}
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

/* ---------- home ---------- */
function item(title, sub, fn) {
  const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), s = document.createElement('span');
  n.textContent = title; s.textContent = sub; b.append(n, s); b.onclick = fn; li.append(b); return li;
}
const describe = t => [new Date(t.id).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  t.done ? clock(t.duration) : 'Recovered', mb(t.size), t.shared ? 'Saved' : 'Not saved yet'].join(', ');
async function drawHome() {
  $('scriptList').replaceChildren(...scripts.map(s => {
    const w = countWords(s.text);
    return item(s.title || 'Untitled script', w ? `${w} words, about ${clock(w / set.wpm * 60)}` : 'Empty', () => { current = s; go('editor'); });
  }));
  let takes = [];
  try { takes = await getTakes(); } catch { $('takesNote').textContent = "This browser won't let the app keep takes. Turn off Private Browsing to use them."; return; }
  for (const t of takes.filter(t => !t.size)) dropTake(t.id).catch(() => {});   // cut off before anything was filmed
  takes = takes.filter(t => t.size);
  $('takeList').replaceChildren(...takes.map(t => item(t.title, describe(t), () => openTake(t))));
  $('takeList').hidden = !takes.length;
  $('takesNote').textContent = takes.length ? 'Save the good ones to Photos. The browser can clear takes left here.' : 'Your recordings show up here. They stay on this phone.';
}
$('newScript').onclick = () => { current = { id: Date.now(), title: '', text: '' }; scripts.unshift(current); saveScripts(); go('editor'); $('text').focus(); };

/* ---------- editor ---------- */
function readTime() { const w = countWords(current.text); $('readTime').textContent = w ? `${w} words, about ${clock(w / set.wpm * 60)}` : ''; $('openCam').disabled = !w; }
$('title').oninput = e => { current.title = e.target.value; saveScripts(); };
$('text').oninput = e => { current.text = e.target.value; saveScripts(); readTime(); };
twoTap($('delScript'), () => { scripts = scripts.filter(s => s !== current); saveScripts(); current = null; go('home'); });
$('openCam').onclick = () => go('camera');

/* ---------- scrolling words ---------- */
let pos = 0, rolling = false, last = 0, perSec = 0, maxPos = 0;
// Held sideways, which side of the screen is the front camera on?
function camSide() {
  const a = typeof window.orientation === 'number' ? window.orientation : screen.orientation ? screen.orientation.angle : 0;
  return a === -90 || a === 270 ? 'right' : 'left';
}
function look() {
  const r = $('camera').style;
  r.setProperty('--fs', set.size + 'px'); r.setProperty('--tw', set.width + '%'); r.setProperty('--dim', set.dim / 100);
  $('wpm').textContent = set.wpm + ' words/min';
  r.setProperty('--lines', set.lines); $('camera').classList.toggle('hush', set.hush);
  $('camera').classList.toggle('cam-right', camSide() === 'right');
  $('camera').classList.toggle('pause-right', set.pauseSide === 'right');
  measure();
}
function measure() {
  if (view !== 'camera') return;
  const h = $('words').offsetHeight, frac = maxPos ? pos / maxPos : 0;
  maxPos = h; pos = frac * h;            // keep your place when the text size changes
  perSec = h / Math.max(1, countWords(current.text)) * set.wpm / 60;
  place();
}
const place = () => { $('words').style.transform = `translate3d(0,${-pos}px,0)`; };
function frame(t) {
  if (!rolling) return;
  pos += perSec * Math.min(.1, (t - last) / 1000); last = t;
  if (pos >= maxPos) { pos = maxPos; rolling = false; }
  place(); status(); requestAnimationFrame(frame);
}
const tapWords = () => { if (pausedAt) togglePause(); else if (!counting) roll(!rolling); };
function roll(on) {
  if (on === rolling) return;
  if (on && pos >= maxPos) pos = 0;
  rolling = on; if (on) { last = performance.now(); requestAnimationFrame(frame); }
  status();
}
{
  let y0, p0, moved, was;
  const p = $('prompt');
  p.onpointerdown = e => { if (y0 != null) return; y0 = e.clientY; p0 = pos; moved = false; was = rolling; p.setPointerCapture(e.pointerId); };
  p.onpointermove = e => {
    if (y0 == null) return;
    if (!moved && Math.abs(e.clientY - y0) < 8) return;
    if (!moved) { moved = true; roll(false); y0 = e.clientY; p0 = pos; }
    pos = Math.min(maxPos, Math.max(0, p0 + y0 - e.clientY)); place();
  };
  p.onpointerup = () => { if (y0 == null) return; y0 = null; if (moved) { if (was) roll(true); } else tapWords(); };
  p.onpointercancel = () => { y0 = null; };
  p.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); tapWords(); } };
}
const speed = d => { set.wpm = Math.min(300, Math.max(60, set.wpm + d)); saveSet(); look(); };
$('slower').onclick = () => speed(-10); $('faster').onclick = () => speed(10);
addEventListener('resize', () => look()); addEventListener('orientationchange', () => look());

/* ---------- camera ---------- */
let stream = null, camTicket = 0, wake = null;
const stopStream = () => { if (stream) { stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; } $('preview').srcObject = null; };
async function keepAwake() { try { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.onrelease = () => wake = null; } } catch {} }
function openCamera() {
  $('words').textContent = current.text.trim(); pos = 0; maxPos = 0; rolling = false; $('settings').hidden = true;
  look(); startStream(); keepAwake(); status();
}
function closeCamera() { camTicket++; cancelCount(); rolling = false; stopStream(); if (wake) { wake.release().catch(() => {}); wake = null; } }
// Android's share menu often has no way to save a video, so there the file goes straight to Downloads.
const ANDROID = /Android/i.test(navigator.userAgent);
async function startStream() {
  const ticket = ++camTicket; stopStream(); $('camError').hidden = true; $('rec').disabled = true;
  if (!navigator.mediaDevices || !window.MediaRecorder) return camFail("This browser can't record video. " + (ANDROID ? 'Open this page in Chrome.' : 'On iPhone, open this page in Safari.'));
  const ask = mic => navigator.mediaDevices.getUserMedia({
    video: { facingMode: set.facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    audio: { ...(mic ? { deviceId: { exact: mic } } : {}), echoCancellation: set.clean, noiseSuppression: set.clean, autoGainControl: set.clean }
  });
  let s;
  try {
    try { s = await ask(set.mic); }
    catch (e) { if (!set.mic || !/Overconstrained|NotFound/.test(e.name)) throw e; toast('That microphone is unplugged. Using the phone mic.'); set.mic = ''; saveSet(); s = await ask(''); }
  } catch (e) {
    if (ticket !== camTicket) return;
    return camFail(e.name === 'NotAllowedError' ? 'The camera and microphone are blocked.\n\n' + (ANDROID ? 'If you opened this from Messenger, Facebook or another app, open it in Chrome instead.\n\nIn Chrome: tap the icon to the left of the web address, then Permissions. Allow Camera and Microphone, then try again.' : 'On iPhone: open Settings, then Apps, then Safari. Set Camera and Microphone to Ask or Allow. Come back here and try again.')
      : e.name === 'NotReadableError' ? 'Another app is using the camera. Close it, then try again.' : "The camera didn't start. Close other camera apps, then try again.");
  }
  if (ticket !== camTicket) return s.getTracks().forEach(t => t.stop());   // left the screen while waiting
  stream = s;
  s.getTracks().forEach(t => t.onended = () => { if (recorder) stopRec('The camera or mic was interrupted. Your take up to that point is safe.'); else camFail('The camera or mic was interrupted.'); });
  $('preview').srcObject = s; $('preview').classList.toggle('mirror', set.facing === 'user');
  $('preview').play().catch(() => {}); $('rec').disabled = false;
  listMics();
}
function camFail(msg) { stopStream(); $('camError').firstElementChild.textContent = msg; $('camError').hidden = false; $('rec').disabled = true; }
$('retryCam').onclick = startStream;
async function listMics() {
  try {
    const mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default');
    $('mic').replaceChildren(new Option('Automatic', ''), ...mics.map((m, i) => new Option(m.label || 'Microphone ' + (i + 1), m.deviceId)));
    $('mic').value = mics.some(m => m.deviceId === set.mic) ? set.mic : '';
  } catch {}
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => view === 'camera' && listMics());
$('preview').onresize = () => { const v = $('preview'); if (v.videoWidth) $('camInfo').textContent = `Recording at ${v.videoWidth} × ${v.videoHeight}.`; };

$('camBack').onclick = () => go('editor');
$('openSet').onclick = () => { $('settings').hidden = false; };
$('closeSet').onclick = () => { $('settings').hidden = true; };
for (const k of ['size', 'width', 'dim', 'delay', 'facing', 'mic', 'clean', 'pauseSide', 'lines', 'hush']) {
  const el = $(k), box = el.type === 'checkbox';
  if (box) el.checked = set[k]; else if (k !== 'mic') el.value = set[k];
  el.oninput = () => {
    set[k] = box ? el.checked : ['facing', 'mic', 'pauseSide'].includes(k) ? el.value : +el.value; saveSet();
    if (['facing', 'mic', 'clean'].includes(k)) startStream(); else look();
  };
}

/* ---------- recording ---------- */
let recorder = null, counting = null, began = 0, held = 0, pausedAt = 0, wasRolling = false, take = null, stopNote = '';
const elapsed = () => ((pausedAt || performance.now()) - began - held) / 1000;   // filmed time, without the pauses
function status() {
  if (view !== 'camera') return;
  const left = maxPos ? Math.max(0, (maxPos - pos) / perSec) : 0;
  $('status').textContent = recorder ? (pausedAt ? 'Paused at ' : 'Recording ') + clock(elapsed())
    : counting ? 'Get ready' : rolling ? clock(left) + ' of script left' : pos ? 'Tap the words to continue' : 'Tap the words to rehearse';
}
setInterval(() => recorder && status(), 500);
function cancelCount() { if (counting) { clearInterval(counting); counting = null; $('count').textContent = ''; $('camera').classList.remove('live'); } }
$('rec').onclick = () => {
  if (recorder) return stopRec();
  if (counting) { cancelCount(); return status(); }
  if (!stream) return;
  $('settings').hidden = true; roll(false); pos = 0; place(); keepAwake();
  let n = set.delay; if (!n) return startRec();
  $('camera').classList.add('live'); $('count').textContent = n;
  counting = setInterval(() => { if (--n) $('count').textContent = n; else { cancelCount(); startRec(); } }, 1000); status();
};
function startRec() {
  const mime = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  let r;
  try { r = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 10e6, audioBitsPerSecond: 192e3, videoKeyFrameIntervalDuration: 2000 }); }
  catch { return toast("Recording didn't start. Close and reopen the camera."); }
  const t = { id: Date.now(), title: current.title || 'Untitled script', script: current.id, mime: 'video/mp4', size: 0, duration: 0, shared: false, done: false };
  // Video goes to the phone's storage every few seconds as it is filmed, so a crash can't take the whole recording.
  let n = 0; const spare = new Map();
  let queue = putTake(t).catch(() => {});
  r.ondataavailable = e => {
    if (!e.data.size) return;
    const i = n++; t.size += e.data.size; if (!i) t.mime = (e.data.type || r.mimeType || 'video/mp4').split(';')[0];
    const snap = { ...t };
    queue = queue.then(() => tx('chunks', 'readwrite', s => s.put(e.data, [t.id, i]))).then(() => putTake(snap)).catch(err => {
      spare.set(i, e.data);
      if (err && err.name === 'QuotaExceededError') stopRec('Your phone is almost out of space, so recording stopped. Save this take now.');
    });
  };
  r.onstop = async () => {
    const note = stopNote; t.duration = elapsed(); t.done = true;
    $('rec').disabled = true; recorder = null; pausedAt = 0; roll(false); $('camera').classList.remove('live', 'paused'); $('pause').disabled = true; $('pause').textContent = 'Pause';
    await queue; await putTake(t).catch(() => {});
    if (!t.size) { await dropTake(t.id).catch(() => {}); $('rec').disabled = false; status(); return toast('Nothing was recorded. Try again.'); }
    openTake(t, spare);
    if (note || spare.size) toast(note || "This take isn't stored in the app. Save it before you leave this screen.");
  };
  r.onerror = () => stopRec('Recording stopped early. Your take up to that point is safe.');
  stopNote = ''; began = performance.now(); held = 0; pausedAt = 0; $('pause').textContent = 'Pause';
  try { r.start(1000); } catch { dropTake(t.id).catch(() => {}); return toast("Recording didn't start. Close and reopen the camera."); }
  recorder = r; $('pause').disabled = !r.pause; $('camera').classList.add('live'); $('rec').setAttribute('aria-label', 'Stop recording'); status(); roll(true);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
// Pause holds the video and the words together; Resume carries on in the same take.
function togglePause() {
  if (!recorder || recorder.state === 'inactive') return;
  if (pausedAt) { recorder.resume(); held += performance.now() - pausedAt; pausedAt = 0; if (wasRolling) roll(true); }
  else { recorder.pause(); pausedAt = performance.now(); wasRolling = rolling; roll(false); }
  $('pause').textContent = pausedAt ? 'Resume' : 'Pause'; $('camera').classList.toggle('paused', !!pausedAt); status();
}
$('pause').onclick = togglePause;
function stopRec(note) { if (!recorder) return; stopNote = note || ''; $('rec').setAttribute('aria-label', 'Record'); if (recorder.state !== 'inactive') recorder.stop(); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelCount(); roll(false); stopRec('Recording stopped because you left the app. Your take is safe.'); status(); }
  else if (view === 'camera') { keepAwake(); if (!stream || stream.getTracks().some(t => t.readyState === 'ended')) startStream(); }
});

/* ---------- review and save ---------- */
let file = null, url = null;
async function openTake(t, spare = new Map()) {
  take = t; file = null; go('review'); $('delTake').reset();
  $('takeInfo').textContent = `${t.title}. ${describe(t)}`; $('save').disabled = true; $('saveHelp').textContent = '';
  $('again').hidden = !scripts.some(s => s.id === t.script);
  let parts = [], keys = [];
  try { keys = await tx('chunks', 'readonly', s => s.getAllKeys(range(t.id))); parts = await tx('chunks', 'readonly', s => s.getAll(range(t.id))); } catch {}
  if (take !== t || view !== 'review') return;
  const all = [...keys.map((k, i) => [k[1], parts[i]]), ...spare].sort((a, b) => a[0] - b[0]).map(p => p[1]);
  if (!all.length) { $('saveHelp').textContent = 'The browser cleared this take, so it can no longer be played.'; return; }
  const name = (t.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'take') + ' ' + new Date(t.id).toISOString().slice(0, 19).replace(/[T:]/g, '-');
  // The file is ready before you tap Save: iPhones only open the share menu straight from a tap.
  file = new File(all, name + (t.mime.includes('mp4') ? '.mp4' : '.webm'), { type: t.mime });
  url = URL.createObjectURL(file); $('playback').src = url; $('save').disabled = false;
  $('saveHelp').textContent = canShare() ? 'Then choose Save Video to put it in Photos.' : ANDROID ? 'It goes to Downloads. Look in your Files or Gallery app. If nothing saves, open this page in Chrome.' : 'It goes to your Downloads folder.';
}
const canShare = () => { try { return !ANDROID && !!navigator.canShare && navigator.canShare({ files: [file] }); } catch { return false; } };
function closeReview() { $('playback').pause(); $('playback').removeAttribute('src'); $('playback').load(); if (url) { const u = url; url = null; setTimeout(() => URL.revokeObjectURL(u), 60000); } file = null; take = null; }
$('save').onclick = async () => {
  const t = take; if (!file) return;
  if (canShare()) {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== 'AbortError') toast("The share menu didn't open. Tap Save again."); return; }
  } else { const a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); if (ANDROID) toast('Saving to Downloads.'); }
  t.shared = true; await putTake(t).catch(() => {});
  if (take === t) $('takeInfo').textContent = `${t.title}. ${describe(t)}`;
};
$('again').onclick = () => { current = scripts.find(s => s.id === take.script); go('camera'); };
twoTap($('delTake'), async () => { const id = take.id; try { await dropTake(id); } catch { return toast("Couldn't delete that take. Try again."); } go('home'); });

/* ---------- start: return to where you were ---------- */
(async () => {
  const p = load('place', {}); current = scripts.find(s => s.id === p.script) || null;
  if (p.view === 'review') { const t = (await getTakes().catch(() => [])).find(t => t.id === p.take); if (t) return openTake(t); }
  go(current && (p.view === 'editor' || p.view === 'camera') ? p.view : 'home');
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
