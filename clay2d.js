/* Clay Roll – a TikTok LIVE scene (1080x1920).
 * Every gift rolls a few clay balls out into the gifter's profile picture.
 * Bigger gift = more clay balls = more colours and a sharper picture.
 * Rolled-out pictures go up on the gallery shelf at the top.
 *
 * URL options:
 *   ?mock=1        fake gifts (automatic when no server is found)
 *   ?server=host   where the server runs (default: same place, or http://localhost:8080 on GitHub Pages etc.)
 *   ?sfx=0.8       sound volume 0..1.5
 *   ?demo=35       seconds of quiet before an example roll (0 = off)
 *   ?dpr=1.5       render sharper
 *   ?clear=1       empty the gallery
 *   ?slow=1.5     how much slower it rolls with an empty queue (it speeds up as the queue grows)
 * Keys: 1-5 = test gift of each size, M = mute.
 */
(() => {
'use strict';
const Q = new URLSearchParams(location.search);
const num = (k, d) => { const v = parseFloat(Q.get(k)); return isFinite(v) ? v : d; };
const W = 1080, H = 1920;
const DPR = Math.max(0.5, Math.min(3, num('dpr', 1)));
const CFG = { sfx: Math.max(0, Math.min(1.5, num('sfx', 0.9))), demo: num('demo', 35), manual: Q.get('manual') === '1', slow: Math.max(0.5, Math.min(3, num('slow', 1.5))) };

// ------------------------------------------------------------ gift sizes
// coins = diamonds x count for one gift (a Rose combo of 10 counts as 10 coins).
// dur = seconds of rolling at normal speed (2 waiting in the queue); it rolls slower when the queue is empty, faster when it is long
const TIERS = [
  { min: 1,   balls: 6,  grid: 24, dur: 4, name: 'Rose' },
  { min: 5,   balls: 12, grid: 32, dur: 5, name: 'Finger Heart' },
  { min: 30,  balls: 20, grid: 48, dur: 6, name: 'Doughnut' },
  { min: 100, balls: 30, grid: 72, dur: 7, name: 'Hand Heart' },
  { min: 500, balls: 48, grid: 96, dur: 8, name: 'Money Gun' },
];
const tierFor = coins => { let t = 0; TIERS.forEach((x, i) => { if (coins >= x.min) t = i; }); return t; };
// speed: empty queue = slow (?slow, default 1.5x the time), then faster for every gift waiting, down to 0.45x
const speedFor = waiting => Math.max(0.45, CFG.slow - waiting * 0.17);

// ------------------------------------------------------------ server
const SERVER = (() => {
  const s = (Q.get('server') || '').trim();
  if (s) return (/^https?:\/\//i.test(s) ? s : 'http://' + s).replace(/\/+$/, '');
  if (/\.(github\.io|pages\.dev|netlify\.app|vercel\.app)$/i.test(location.hostname)) return 'http://localhost:8080';
  return '';
})();
const HOSTED = !!SERVER;
const STATE = { server: false, mock: Q.get('mock') === '1', noMock: Q.get('mock') === '0', muted: false };

// ------------------------------------------------------------ helpers
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeBack = t => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const rand = (a, b) => a + Math.random() * (b - a);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const INK = '#6b587a', INK_SOFT = '#9c8aa9';
const font = (w, s) => `${w} ${s}px Fredoka, system-ui, sans-serif`;
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
function fitText(g, text, max) { if (g.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }

// ------------------------------------------------------------ canvas
const cv = document.getElementById('stage');
cv.width = W * DPR; cv.height = H * DPR;
const g = cv.getContext('2d');

// layout
const SHEET = { x: 245, y: 578, s: 590 };            // where the clay gets rolled out
const MAT = { x: 50, y: 500, w: 980, h: 710 };
const GAL = { y: 262, size: 150, gap: 20, n: 6 };
GAL.x0 = (W - (GAL.n * GAL.size + (GAL.n - 1) * GAL.gap)) / 2;
const slotX = i => GAL.x0 + i * (GAL.size + GAL.gap);

// ------------------------------------------------------------ sound (Web Audio synth, no files)
const SFX = (() => {
  let ac = null, master = null, noiseBuf = null, brownBuf = null, roll = null;
  function init() {
    if (ac) return ac;
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    master = ac.createGain(); master.gain.value = CFG.sfx;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ac.destination);
    const len = ac.sampleRate * 2;
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    brownBuf = ac.createBuffer(1, len, ac.sampleRate);
    const n = noiseBuf.getChannelData(0), b = brownBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { n[i] = Math.random() * 2 - 1; last = (last + 0.02 * n[i]) / 1.02; b[i] = last * 3.5; }
    return ac;
  }
  const ok = () => { if (!ac) init(); if (ac && ac.state === 'suspended') ac.resume(); return ac && !STATE.muted; };
  function env(gain, t, a, peak, d) { gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(peak, t + a); gain.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function noise(buf = noiseBuf) { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; return s; }
  function tone(type, f0, f1, t, a, peak, d, out = master) {
    const o = ac.createOscillator(), gn = ac.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    env(gn, t, a, peak, d); o.connect(gn); gn.connect(out); o.start(t); o.stop(t + a + d + 0.05);
  }
  return {
    unlock() { init(); if (ac && ac.state === 'suspended') ac.resume(); },
    // soft bubbly "pop" when a clay ball lands on the table
    pop(i, n) {
      if (!ok()) return; const t = ac.currentTime + 0.005, v = n > 12 ? 0.10 : 0.16;
      const f = 300 + (i / Math.max(1, n - 1)) * 260;
      tone('sine', f * 1.6, f, t, 0.004, v, 0.09);
      const s = noise(), bp = ac.createBiquadFilter(), gn = ac.createGain();
      bp.type = 'lowpass'; bp.frequency.value = 500; env(gn, t, 0.003, v * 0.8, 0.06);
      s.connect(bp); bp.connect(gn); gn.connect(master); s.start(t, Math.random()); s.stop(t + 0.1);
    },
    // wooden "tok" when the rolling pin lands
    tok() {
      if (!ok()) return; const t = ac.currentTime + 0.005;
      tone('triangle', 240, 170, t, 0.003, 0.35, 0.16); tone('sine', 520, 470, t, 0.002, 0.12, 0.07);
      const s = noise(), bp = ac.createBiquadFilter(), gn = ac.createGain();
      bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 2; env(gn, t, 0.002, 0.18, 0.04);
      s.connect(bp); bp.connect(gn); gn.connect(master); s.start(t, Math.random()); s.stop(t + 0.08);
    },
    // the satisfying part: a soft wet squish + low thump + sticky little clicks
    squish(strength = 1) {
      if (!ok()) return; const t = ac.currentTime + 0.005, v = clamp(strength, 0.3, 1.3);
      const s = noise(), bp = ac.createBiquadFilter(), gn = ac.createGain();
      bp.type = 'bandpass'; bp.Q.value = 1.1; bp.frequency.setValueAtTime(1300, t); bp.frequency.exponentialRampToValueAtTime(260, t + 0.24);
      env(gn, t, 0.012, 0.55 * v, 0.26); s.connect(bp); bp.connect(gn); gn.connect(master); s.start(t, Math.random()); s.stop(t + 0.32);
      const s2 = noise(brownBuf), lp = ac.createBiquadFilter(), g2 = ac.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 170; env(g2, t, 0.008, 0.9 * v, 0.17);
      s2.connect(lp); lp.connect(g2); g2.connect(master); s2.start(t, Math.random()); s2.stop(t + 0.25);
      tone('sine', 120, 68, t, 0.006, 0.22 * v, 0.14);
      for (let k = 0; k < 3; k++) { // tiny sticky "tack" sounds as the clay lets go of the pin
        const tk = t + 0.05 + Math.random() * 0.16, c = noise(), hp = ac.createBiquadFilter(), gk = ac.createGain();
        hp.type = 'bandpass'; hp.frequency.value = 2600 + Math.random() * 1800; hp.Q.value = 4; env(gk, tk, 0.001, 0.07 * v, 0.018);
        c.connect(hp); hp.connect(gk); gk.connect(master); c.start(tk, Math.random()); c.stop(tk + 0.04);
      }
    },
    // continuous soft rumble while the pin rolls
    rollStart() {
      if (!ok() || roll) return; const t = ac.currentTime;
      const s = noise(brownBuf), lp = ac.createBiquadFilter(), gn = ac.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 260; gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.32, t + 0.2);
      const s2 = noise(), bp = ac.createBiquadFilter(), g2 = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
      bp.type = 'bandpass'; bp.frequency.value = 720; bp.Q.value = 2.5; g2.gain.value = 0.035;
      lfo.frequency.value = 7.3; lg.gain.value = 0.03; lfo.connect(lg); lg.connect(g2.gain);
      s.connect(lp); lp.connect(gn); gn.connect(master); s2.connect(bp); bp.connect(g2); g2.connect(master);
      s.start(t, Math.random()); s2.start(t, Math.random()); lfo.start(t);
      roll = { s, s2, lfo, gn, g2 };
    },
    rollStop() {
      if (!roll || !ac) return; const t = ac.currentTime, r = roll; roll = null;
      r.gn.gain.cancelScheduledValues(t); r.gn.gain.setValueAtTime(Math.max(0.0001, r.gn.gain.value), t); r.gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      r.g2.gain.cancelScheduledValues(t); r.g2.gain.setValueAtTime(0.0001, t + 0.01);
      for (const n of [r.s, r.s2, r.lfo]) n.stop(t + 0.3);
    },
    // the "done!" pling – a soft glassy bell, richer for bigger gifts
    pling(tier = 0) {
      if (!ok()) return; const t = ac.currentTime + 0.01;
      const bell = (f, at, v) => [[1, 1, 1.7], [2.01, 0.32, 1.0], [3.0, 0.14, 0.55], [4.17, 0.07, 0.35]]
        .forEach(([r, a, d]) => tone('sine', f * r, f * r, at, 0.004, v * a, d));
      const notes = tier >= 3 ? [659.3, 830.6, 987.8, 1318.5] : tier >= 2 ? [830.6, 987.8, 1318.5] : tier >= 1 ? [987.8, 1318.5] : [1318.5];
      notes.forEach((f, i) => bell(f, t + i * 0.085, i === notes.length - 1 ? 0.3 : 0.16));
      for (let k = 0; k < 5 + tier * 2; k++) tone('sine', rand(3200, 5200), rand(3200, 5200), t + 0.1 + k * 0.045, 0.002, 0.025, 0.25);
    },
    whoosh() {
      if (!ok()) return; const t = ac.currentTime + 0.005;
      const s = noise(), bp = ac.createBiquadFilter(), gn = ac.createGain();
      bp.type = 'bandpass'; bp.Q.value = 1.4; bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2400, t + 0.45);
      env(gn, t, 0.18, 0.12, 0.35); s.connect(bp); bp.connect(gn); gn.connect(master); s.start(t, Math.random()); s.stop(t + 0.6);
    },
    suspended() { return !ac || ac.state !== 'running'; },
    setVolume(v) { CFG.sfx = v; if (master) master.gain.value = v; },
  };
})();
addEventListener('pointerdown', () => SFX.unlock());
addEventListener('keydown', () => SFX.unlock());
SFX.unlock(); // Streamlabs/OBS allow sound without a click

// ------------------------------------------------------------ pictures
function fakeAvatar(name) {
  let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = () => { h = (h * 1664525 + 1013904223) >>> 0; return h / 4294967296; };
  const c = mk(256, 256), x = c.getContext('2d');
  const bgs = [['#ffd6e7', '#c9e4ff'], ['#d7f9e9', '#ffe7c2'], ['#e8dcff', '#ffd1dc'], ['#c8f0ff', '#fff3b0'], ['#ffe0cc', '#d4c1ff']];
  const [b1, b2] = bgs[Math.floor(r() * bgs.length)];
  const lg = x.createLinearGradient(0, 0, 256, 256); lg.addColorStop(0, b1); lg.addColorStop(1, b2); x.fillStyle = lg; x.fillRect(0, 0, 256, 256);
  const skins = ['#f6d3b8', '#e8b48f', '#c98d63', '#8d5a3b', '#f2c7a5'], hairs = ['#3b2a20', '#c47b3a', '#f0d27a', '#1d1d1d', '#d9667e', '#6b4fa0'], shirts = ['#ff7aa8', '#4fa3ff', '#ffd23f', '#3ecf8e', '#9b6bff', '#ff8a3d'];
  const skin = skins[Math.floor(r() * skins.length)], hair = hairs[Math.floor(r() * hairs.length)];
  x.fillStyle = shirts[Math.floor(r() * shirts.length)]; x.beginPath(); x.ellipse(128, 270, 110, 80, 0, 0, 7); x.fill();
  x.fillStyle = hair; x.beginPath(); x.ellipse(128, 120, 78, 84, 0, 0, 7); x.fill();
  if (r() > 0.5) { x.fillRect(50, 120, 156, 90); }
  x.fillStyle = skin; x.beginPath(); x.ellipse(128, 132, 58, 66, 0, 0, 7); x.fill();
  x.fillStyle = hair; x.beginPath(); x.ellipse(128, 78, 66, 34, 0, Math.PI, 2 * Math.PI); x.fill(); x.fillRect(62, 72, 132, 18);
  x.fillStyle = '#2a1d1d'; x.beginPath(); x.arc(106, 132, 7, 0, 7); x.arc(150, 132, 7, 0, 7); x.fill();
  x.strokeStyle = '#a2475a'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.arc(128, 152, 18, 0.25, Math.PI - 0.25); x.stroke();
  x.fillStyle = 'rgba(255,120,140,.35)'; x.beginPath(); x.arc(92, 154, 10, 0, 7); x.arc(164, 154, 10, 0, 7); x.fill();
  return c;
}
function loadAvatar(user) {
  return new Promise(res => {
    if (!user.avatar) return res(fakeAvatar(user.name));
    const img = new Image(); let done = false;
    const fin = v => { if (!done) { done = true; res(v); } };
    img.onload = () => fin(img); img.onerror = () => fin(fakeAvatar(user.name));
    img.crossOrigin = 'anonymous'; // so we can read the colours
    img.src = user.avatar.startsWith('/') ? SERVER + user.avatar : user.avatar;
    setTimeout(() => fin(fakeAvatar(user.name)), 5000);
  });
}
// read pixels (falls back to a made-up picture if the browser blocks it)
function pixels(img, n, name) {
  const c = mk(n, n), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, s = Math.min(iw, ih);
  try { x.drawImage(img, (iw - s) / 2, (ih - s) / 2, s, s, 0, 0, n, n); return x.getImageData(0, 0, n, n).data; }
  catch { return pixels(fakeAvatar(name), n, name); }
}

// k-means: the k clay colours that best paint this picture
function palette(img, k, name) {
  const d = pixels(img, 48, name), P = [];
  for (let i = 0; i < d.length; i += 4) P.push([d[i], d[i + 1], d[i + 2]]);
  const C = [P[(P.length / 2 + 24) | 0].slice()];
  while (C.length < k) { // k-means++ style, but deterministic: take the point furthest from all centres
    let best = 0, bi = 0;
    for (let i = 0; i < P.length; i += 3) { let m = 1e9; for (const c of C) { const dd = (P[i][0] - c[0]) ** 2 + (P[i][1] - c[1]) ** 2 + (P[i][2] - c[2]) ** 2; if (dd < m) m = dd; } if (m > best) { best = m; bi = i; } }
    C.push(P[bi].slice());
  }
  const lab = new Int16Array(P.length);
  for (let it = 0; it < 10; it++) {
    const S = C.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < P.length; i++) { let m = 1e9, mi = 0; for (let j = 0; j < k; j++) { const c = C[j], dd = (P[i][0] - c[0]) ** 2 + (P[i][1] - c[1]) ** 2 + (P[i][2] - c[2]) ** 2; if (dd < m) { m = dd; mi = j; } } lab[i] = mi; const s = S[mi]; s[0] += P[i][0]; s[1] += P[i][1]; s[2] += P[i][2]; s[3]++; }
    S.forEach((s, j) => { if (s[3]) C[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  // pastel: lift towards white a little, keep enough contrast to recognise the face
  return C.map(c => { const l = (c[0] + c[1] + c[2]) / 3; return mix(mix(c, [l, l, l], 0.18), [255, 255, 255], 0.22 + (l < 60 ? 0.06 : 0)); });
}

// render the rolled-out clay sheet: posterised, soft blobby regions, bevels, fingerprints & roller marks
const RES = 360, PAD = 26;
function buildSheet(img, pal, grid, name) {
  const d = pixels(img, grid, name), G = grid, K = pal.length;
  // nearest clay colour per grid cell
  const cell = new Uint8Array(G * G);
  for (let i = 0; i < G * G; i++) { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]; let m = 1e9, mi = 0; for (let j = 0; j < K; j++) { const p = pal[j], dd = (r - p[0]) ** 2 + (gg - p[1]) ** 2 + (b - p[2]) ** 2; if (dd < m) { m = dd; mi = j; } } cell[i] = mi; }
  // upscale with rounded region borders (blend corners, snap back to one of their colours)
  const lab = new Uint8Array(RES * RES);
  for (let y = 0; y < RES; y++) for (let x = 0; x < RES; x++) {
    const u = clamp((x + 0.5) / RES * G - 0.5, 0, G - 1), v = clamp((y + 0.5) / RES * G - 0.5, 0, G - 1);
    const x0 = u | 0, y0 = v | 0, x1 = Math.min(G - 1, x0 + 1), y1 = Math.min(G - 1, y0 + 1), fx = u - x0, fy = v - y0;
    const a = cell[y0 * G + x0], b = cell[y0 * G + x1], c = cell[y1 * G + x0], e = cell[y1 * G + x1];
    if (a === b && a === c && a === e) { lab[y * RES + x] = a; continue; }
    const w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], ids = [a, b, c, e];
    let R = 0, Gc = 0, B = 0; for (let q = 0; q < 4; q++) { const p = pal[ids[q]]; R += p[0] * w[q]; Gc += p[1] * w[q]; B += p[2] * w[q]; }
    let m = 1e9, mi = a; for (const id of ids) { const p = pal[id], dd = (R - p[0]) ** 2 + (Gc - p[1]) ** 2 + (B - p[2]) ** 2; if (dd < m) { m = dd; mi = id; } }
    lab[y * RES + x] = mi;
  }
  // grooves where two clay colours meet, softened
  let E = new Float32Array(RES * RES);
  for (let y = 0; y < RES - 1; y++) for (let x = 0; x < RES - 1; x++) { const i = y * RES + x; if (lab[i] !== lab[i + 1] || lab[i] !== lab[i + RES]) E[i] = 1; }
  const blur = (A, r) => { const B2 = new Float32Array(A.length), n = 2 * r + 1;
    for (let y = 0; y < RES; y++) { let s = 0; for (let x = -r; x <= r; x++) s += A[y * RES + clamp(x, 0, RES - 1)]; for (let x = 0; x < RES; x++) { B2[y * RES + x] = s / n; s += A[y * RES + clamp(x + r + 1, 0, RES - 1)] - A[y * RES + clamp(x - r, 0, RES - 1)]; } }
    const C2 = new Float32Array(A.length);
    for (let x = 0; x < RES; x++) { let s = 0; for (let y = -r; y <= r; y++) s += B2[clamp(y, 0, RES - 1) * RES + x]; for (let y = 0; y < RES; y++) { C2[y * RES + x] = s / n; s += B2[clamp(y + r + 1, 0, RES - 1) * RES + x] - B2[clamp(y - r, 0, RES - 1) * RES + x]; } }
    return C2; };
  E = blur(blur(E, 2), 1);
  // wobbly rounded-square outline of the rolled sheet
  const seed = Math.random() * 100, rad = 34;
  const inside = (x, y) => {
    // signed distance to a rounded square (positive = inside), with a gentle hand-made wobble
    const h = RES / 2 - 2, qx = Math.abs(x + 0.5 - RES / 2) - (h - rad), qy = Math.abs(y + 0.5 - RES / 2) - (h - rad);
    const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
    const wob = 2.2 * Math.sin(x * 0.045 + seed) + 1.6 * Math.sin(y * 0.06 + seed * 2) + 1.2 * Math.sin((x + y) * 0.11 + seed);
    return -dist - 4 + wob;
  };
  const S = RES + PAD * 2, out = mk(S, S), ox = out.getContext('2d'), id = ox.createImageData(S, S), o = id.data;
  for (let y = 0; y < RES; y++) for (let x = 0; x < RES; x++) {
    const i = y * RES + x, edge = inside(x, y);
    if (edge < 0) continue;
    const p = pal[lab[i]];
    const e = E[i], ex = E[Math.min(i + 1, i - x + RES - 1)] - E[Math.max(i - 1, i - x)], ey = E[Math.min(i + RES, RES * RES - 1)] - E[Math.max(i - RES, 0)];
    let sh = 1 - e * 0.3 + (ex + ey) * 0.6;                                  // groove + bevel lit from top-left
    sh += 0.012 * Math.sin(y * 0.42 + Math.sin(x * 0.03) * 1.5) + (Math.random() - 0.5) * 0.045; // roller marks + clay grain
    const rim = clamp(edge / 7, 0, 1); sh *= 0.8 + 0.2 * rim; sh += (1 - rim) * 0.07 * (y < RES / 2 ? 1 : -0.5);
    const j = ((y + PAD) * S + x + PAD) * 4;
    o[j] = clamp(p[0] * sh, 0, 255); o[j + 1] = clamp(p[1] * sh, 0, 255); o[j + 2] = clamp(p[2] * sh, 0, 255); o[j + 3] = Math.round(255 * clamp(edge, 0, 1));
  }
  const top = mk(S, S); top.getContext('2d').putImageData(id, 0, 0);
  // thickness: a darker copy shifted down, then soft shadow
  const side = mk(S, S), sx = side.getContext('2d');
  sx.drawImage(top, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = 'rgba(150,120,150,1)'; sx.fillRect(0, 0, S, S);
  ox.save(); ox.filter = 'blur(6px)'; ox.globalAlpha = 0.28; ox.drawImage(side, 4, 12); ox.restore();
  ox.globalAlpha = 0.85; ox.drawImage(side, 0, 5); ox.globalAlpha = 1; ox.drawImage(top, 0, 0);
  return out;
}

// ------------------------------------------------------------ background
const BG = mk(W, H);
(() => {
  const x = BG.getContext('2d');
  const lg = x.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, '#efe3fb'); lg.addColorStop(0.5, '#fbe6ee'); lg.addColorStop(1, '#e3f1fb');
  x.fillStyle = lg; x.fillRect(0, 0, W, H);
  // gallery shelf
  x.fillStyle = 'rgba(255,255,255,.45)'; rr(x, 22, 240, W - 44, 252, 34); x.fill();
  const sh = x.createLinearGradient(0, 452, 0, 478); sh.addColorStop(0, '#f6cfd9'); sh.addColorStop(1, '#e9b3c3');
  x.fillStyle = 'rgba(160,110,140,.18)'; rr(x, 40, 464, W - 80, 22, 11); x.fill();
  x.fillStyle = sh; rr(x, 34, 452, W - 68, 22, 11); x.fill();
  // clay mat (cutting-mat grid)
  x.save(); x.shadowColor = 'rgba(120,90,140,.22)'; x.shadowBlur = 30; x.shadowOffsetY = 12;
  x.fillStyle = '#d6f2ea'; rr(x, MAT.x, MAT.y, MAT.w, MAT.h, 40); x.fill(); x.restore();
  x.save(); rr(x, MAT.x, MAT.y, MAT.w, MAT.h, 40); x.clip();
  x.strokeStyle = 'rgba(120,190,170,.28)'; x.lineWidth = 2;
  for (let gx = MAT.x + 20; gx < MAT.x + MAT.w; gx += 40) { x.beginPath(); x.moveTo(gx, MAT.y); x.lineTo(gx, MAT.y + MAT.h); x.stroke(); }
  for (let gy = MAT.y + 25; gy < MAT.y + MAT.h; gy += 40) { x.beginPath(); x.moveTo(MAT.x, gy); x.lineTo(MAT.x + MAT.w, gy); x.stroke(); }
  x.restore();
  x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 4; rr(x, MAT.x + 2, MAT.y + 2, MAT.w - 4, MAT.h - 4, 38); x.stroke();
})();
const DOTS = Array.from({ length: 34 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(5, 16), v: rand(6, 18), p: rand(0, 6), c: ['#ffc8dd', '#bde0fe', '#cdb4db', '#caffbf', '#ffd6a5', '#fdffb6'][Math.floor(rand(0, 6))] }));

// ------------------------------------------------------------ scene state
const IDLE_PAL = [[255, 200, 221], [189, 224, 254], [205, 180, 219], [202, 255, 191], [255, 214, 165], [255, 175, 204]];
const queue = [];          // waiting gifts: { user, tier }
let job = null;            // the one being rolled now
let gallery = [];          // [{ canvas, name }], newest first
let galShift = 0;          // 0..1 while the shelf slides right
let lastActivity = 0, T = 0;
const crumbs = [], sparks = [];

function gridFor(n) {
  const c = Math.ceil(Math.sqrt(n * 1.25)), r = Math.ceil(n / c);
  return { c, r };
}
function layBalls(pal, n) {
  const { c, r } = gridFor(n), cw = SHEET.s / c, ch = SHEET.s / r, rad = Math.min(cw, ch) * 0.34;
  const balls = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / c), inRow = Math.min(c, n - row * c), col = i % c;
    const off = (c - inRow) * cw / 2;
    balls.push({ x: SHEET.x + off + (col + 0.5) * cw + rand(-0.08, 0.08) * cw, y: SHEET.y + (row + 0.5) * ch + rand(-0.08, 0.08) * ch,
      r: rad * rand(0.92, 1.06), col: pal[i % pal.length], p: 0, hit: false, row, wob: rand(0, 6) });
  }
  return balls;
}
const idleBalls = (() => { const b = layBalls(IDLE_PAL, 6); b.forEach(o => { o.y = SHEET.y + 330 + (o.row) * 150; o.r = 62; }); return b; })();

// ------------------------------------------------------------ gifts in
function addGift(user, coins, demo = false) {
  const tier = tierFor(Math.max(1, coins | 0));
  if (queue.length >= 40) return;
  const it = { user: { id: user.id || user.name, name: String(user.name || 'friend').slice(0, 40), avatar: user.avatar || '' }, tier, demo, ready: null };
  it.ready = prepare(it);
  queue.push(it);
}
async function prepare(it) {
  const img = await loadAvatar(it.user), t = TIERS[it.tier];
  const pal = palette(img, t.balls, it.user.name);
  // sort ball colours light→dark for a pretty row
  pal.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]));
  const sheet = buildSheet(img, pal, t.grid, it.user.name);
  const av = mk(96, 96), ax = av.getContext('2d'); ax.beginPath(); ax.arc(48, 48, 48, 0, 7); ax.clip();
  try { const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, s = Math.min(iw, ih); ax.drawImage(img, (iw - s) / 2, (ih - s) / 2, s, s, 0, 0, 96, 96); } catch { /* */ }
  Object.assign(it, { pal, sheet, av });
  return it;
}
function startNext() {
  if (job || !queue.length) return;
  const it = queue[0];
  if (!it.sheet) return; // still loading
  queue.shift();
  const t = TIERS[it.tier];
  const f = speedFor(queue.filter(q => !q.demo).length), fast = Math.min(1, f);
  const hold = (queue.length > 3 ? 0.9 : 1.9) * fast;
  job = { ...it, t0: T, dur: t.dur * f, speed: f, intro: 0.75 * fast, hold, fly: 0.8 * fast, balls: layBalls(it.pal, t.balls), rolling: false, pinDown: false, pinged: false };
  lastActivity = T;
}

// ------------------------------------------------------------ drawing pieces
function drawBall(b, sc = 1, yc = -1e9, alpha = 1) {
  const p = b.p, r = b.r * sc;
  if (r < 1) return;
  const rx = r * (1 + 0.75 * p), ry = r * (1 + 0.4 * p), cy = b.y + r * 0.35 * p;
  g.save();
  if (yc > -1e8) { g.beginPath(); g.rect(0, yc, W, H); g.clip(); }
  g.globalAlpha = alpha;
  // shadow
  const sg = g.createRadialGradient(b.x + 8, cy + ry * 0.55, 0, b.x + 8, cy + ry * 0.55, rx * 1.15);
  sg.addColorStop(0, `rgba(110,80,120,${0.22 * (1 - p * 0.6)})`); sg.addColorStop(1, 'rgba(110,80,120,0)');
  g.fillStyle = sg; g.beginPath(); g.ellipse(b.x + 8, cy + ry * 0.55, rx * 1.15, ry * 0.75, 0, 0, 7); g.fill();
  // body
  const c = b.col, dark = mix(c, [90, 60, 100], 0.28), lite = mix(c, [255, 255, 255], 0.55);
  const bg = g.createRadialGradient(b.x - rx * 0.35, cy - ry * 0.42, r * 0.1, b.x, cy, Math.max(rx, ry) * 1.05);
  bg.addColorStop(0, rgb(mix(lite, c, p))); bg.addColorStop(0.55, rgb(c)); bg.addColorStop(1, rgb(mix(dark, c, p * 0.7)));
  g.fillStyle = bg; g.beginPath(); g.ellipse(b.x, cy, rx, ry, 0, 0, 7); g.fill();
  // glossy highlight + fingerprint dents
  g.globalAlpha = alpha * 0.55 * (1 - p);
  g.fillStyle = '#fff'; g.beginPath(); g.ellipse(b.x - rx * 0.33, cy - ry * 0.45, rx * 0.22, ry * 0.12, -0.5, 0, 7); g.fill();
  g.globalAlpha = alpha * 0.1 * (1 - p); g.strokeStyle = rgb(dark); g.lineWidth = Math.max(1, r * 0.03);
  for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(b.x + rx * 0.2, cy + ry * 0.15, r * (0.18 + k * 0.08), 3.6, 5.2); g.stroke(); }
  g.restore();
}
function drawPin(yc, lift, alpha, roll) {
  const PR = 32, y = yc - PR - lift, x0 = 140, x1 = 940;
  g.save(); g.globalAlpha = alpha;
  // shadow on the clay/mat
  g.fillStyle = 'rgba(100,70,110,.18)'; rr(g, x0 + 40, yc - 6 + lift * 0.3, x1 - x0 - 20, 22, 11); g.fill();
  // handles
  for (const hx of [x0 - 78, x1 + 8]) {
    const hg = g.createLinearGradient(0, y - 18, 0, y + 18); hg.addColorStop(0, '#ffd9e6'); hg.addColorStop(0.45, '#f7a8c4'); hg.addColorStop(1, '#d97fa3');
    g.fillStyle = hg; rr(g, hx, y - 17, 70, 34, 17); g.fill();
  }
  // barrel
  const bg = g.createLinearGradient(0, y - PR, 0, y + PR);
  bg.addColorStop(0, '#fff1df'); bg.addColorStop(0.35, '#f6dcbc'); bg.addColorStop(0.8, '#e2bb93'); bg.addColorStop(1, '#c99d78');
  g.fillStyle = bg; rr(g, x0, y - PR, x1 - x0, PR * 2, 18); g.fill();
  // grain lines that travel round as it rolls
  g.save(); rr(g, x0, y - PR, x1 - x0, PR * 2, 18); g.clip();
  g.strokeStyle = 'rgba(170,120,90,.22)'; g.lineWidth = 2;
  for (let k = 0; k < 6; k++) {
    const a = ((k / 6) * Math.PI * 2 + roll / PR) % (Math.PI * 2);
    if (Math.cos(a) <= 0.05) continue;
    const ly = y - Math.sin(a) * PR;
    g.globalAlpha = alpha * Math.cos(a);
    g.beginPath(); g.moveTo(x0 + 10, ly); for (let xx = x0 + 10; xx < x1 - 10; xx += 40) g.lineTo(xx, ly + Math.sin(xx * 0.03 + k) * 1.5); g.stroke();
  }
  g.restore();
  g.globalAlpha = alpha * 0.6; g.fillStyle = '#fff'; rr(g, x0 + 20, y - PR + 7, x1 - x0 - 40, 7, 4); g.fill();
  g.restore();
}
function drawSheet(sheet, x, y, s, clipY = 1e9, extra = null) {
  const sc = s / RES, S = sheet.width * sc;
  g.save();
  if (clipY < 1e8) { g.beginPath(); g.rect(0, 0, W, clipY); g.clip(); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(sheet, x - PAD * sc, y - PAD * sc, S, S);
  if (extra) extra();
  g.restore();
}
function drawAvatarTag(av, name, sub, x, y, alpha = 1) {
  g.save(); g.globalAlpha = alpha; g.font = font(700, 38);
  const label = fitText(g, name, 520), w = Math.max(g.measureText(label).width, 120) + 140;
  const bx = x - w / 2;
  g.fillStyle = 'rgba(255,255,255,.88)'; rr(g, bx, y - 34, w, 68, 34); g.fill();
  if (av) { g.save(); g.beginPath(); g.arc(bx + 38, y, 26, 0, 7); g.clip(); g.drawImage(av, bx + 12, y - 26, 52, 52); g.restore(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(bx + 38, y, 26, 0, 7); g.stroke(); }
  g.fillStyle = INK; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, bx + 78, y - (sub ? 7 : 0));
  if (sub) { g.font = font(600, 20); g.fillStyle = INK_SOFT; g.fillText(sub, bx + 80, y + 20); }
  g.restore();
}
function drawGallery() {
  const k = easeOut(galShift);
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < GAL.n; i++) {
    const x = slotX(i), y = GAL.y;
    g.fillStyle = 'rgba(255,255,255,.55)'; rr(g, x, y, GAL.size, GAL.size, 22); g.fill();
    g.strokeStyle = 'rgba(205,180,219,.6)'; g.lineWidth = 3; g.setLineDash([8, 8]); rr(g, x + 6, y + 6, GAL.size - 12, GAL.size - 12, 18); g.stroke(); g.setLineDash([]);
  }
  gallery.forEach((it, i) => {
    const pos = i + k; if (pos > GAL.n - 0.02) return;
    const x = lerp(slotX(Math.floor(pos)), slotX(Math.min(GAL.n - 1, Math.floor(pos) + 1)), pos - Math.floor(pos));
    const fade = clamp(GAL.n - pos, 0, 1);
    g.globalAlpha = fade;
    g.save(); g.shadowColor = 'rgba(120,80,130,.25)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
    g.fillStyle = '#fff'; rr(g, x - 6, GAL.y - 6, GAL.size + 12, GAL.size + 12, 24); g.fill(); g.restore();
    g.drawImage(it.canvas, x, GAL.y, GAL.size, GAL.size);
    g.font = font(600, 21); g.fillStyle = INK; g.fillText(fitText(g, it.name, GAL.size + 10), x + GAL.size / 2, GAL.y + GAL.size + 24);
    g.globalAlpha = 1;
  });
  if (!gallery.length) { g.font = font(600, 26); g.fillStyle = INK_SOFT; g.fillText('Rolled-out pictures land here ✨', W / 2, GAL.y + GAL.size / 2); }
  g.restore();
}
// own simple drawings of the gifts (not TikTok's art)
function drawGiftIcon(i, cx, cy, k) {
  g.save(); g.translate(cx, cy); g.scale(k, k); g.lineJoin = 'round'; g.lineCap = 'round';
  const heart = (x, y, r) => { g.beginPath(); g.moveTo(x, y + r * 0.9); g.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.3, x, y - r * 0.45); g.bezierCurveTo(x + r * 0.7, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r * 0.9); };
  if (i === 0) { // rose
    g.strokeStyle = '#7cc68d'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 6); g.quadraticCurveTo(3, 20, -2, 32); g.stroke();
    g.fillStyle = '#9ad7a6'; g.beginPath(); g.ellipse(8, 20, 9, 4.5, -0.5, 0, 7); g.fill();
    g.fillStyle = '#ff8fab'; g.beginPath(); g.arc(0, -6, 16, 0, 7); g.fill();
    g.strokeStyle = '#e0607e'; g.lineWidth = 3; g.beginPath(); g.arc(0, -6, 10, 0.5, 5.4); g.stroke(); g.beginPath(); g.arc(1, -6, 4.5, 2, 7.5); g.stroke();
  } else if (i === 1) { // finger heart
    g.fillStyle = '#f6cba9'; rr(g, -14, -2, 22, 30, 9); g.fill(); g.save(); g.rotate(-0.35); rr(g, -6, -26, 11, 30, 6); g.fill(); g.restore(); g.save(); g.rotate(0.3); rr(g, -2, -24, 11, 26, 6); g.fill(); g.restore();
    g.fillStyle = '#ff7aa2'; heart(16, -18, 9); g.fill();
  } else if (i === 2) { // doughnut
    g.fillStyle = '#f2c38f'; g.beginPath(); g.arc(0, 2, 24, 0, 7); g.fill();
    g.fillStyle = '#ffa8cc'; g.beginPath(); for (let a = 0; a <= 24; a++) { const t = a / 24 * Math.PI * 2, r = 20 + Math.sin(t * 7) * 2.2; g.lineTo(Math.cos(t) * r, Math.sin(t) * r); } g.fill();
    g.fillStyle = '#efe4f7'; g.beginPath(); g.arc(0, 1, 8, 0, 7); g.fill();
    ['#8ecbff', '#fff3a0', '#a6e8b5', '#ffffff'].forEach((c, n) => { g.strokeStyle = c; g.lineWidth = 3; for (let m = 0; m < 2; m++) { const a = n * 1.6 + m * 3.1; g.beginPath(); g.moveTo(Math.cos(a) * 14, Math.sin(a) * 14); g.lineTo(Math.cos(a) * 14 + 3, Math.sin(a) * 14 + 2); g.stroke(); } });
  } else if (i === 3) { // hand heart
    g.strokeStyle = '#f6cba9'; g.lineWidth = 11; heart(0, 0, 21); g.stroke();
    g.fillStyle = '#ff7aa2'; heart(0, 0, 11); g.fill();
  } else { // money gun
    g.fillStyle = '#b9eacb'; g.save(); g.rotate(-0.12); rr(g, -26, -14, 46, 20, 8); g.fill(); rr(g, -22, 0, 14, 24, 6); g.fill(); g.restore();
    g.fillStyle = '#7fcf9c'; g.beginPath(); g.arc(-4, -4, 5, 0, 7); g.fill();
    ['#c8f2c2', '#a8e6b0', '#d9f7d2'].forEach((c, n) => { g.save(); g.translate(24 + n * 4, -22 + n * 12); g.rotate(0.5 - n * 0.4); g.fillStyle = c; rr(g, -10, -6, 20, 12, 2); g.fill(); g.restore(); });
  }
  g.restore();
}
const GIFTS = { y: 1440, w: 186, h: 158, gap: 12 };
function drawGifts(active) {
  const n = TIERS.length, x0 = (W - (n * GIFTS.w + (n - 1) * GIFTS.gap)) / 2, y = GIFTS.y;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
  TIERS.forEach((t, i) => {
    const x = x0 + i * (GIFTS.w + GIFTS.gap), on = active === i, pop = on ? 1 + Math.sin(T * 6) * 0.03 : 1;
    g.save(); g.translate(x + GIFTS.w / 2, y + GIFTS.h / 2); g.scale(pop, pop); g.translate(-(x + GIFTS.w / 2), -(y + GIFTS.h / 2));
    g.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,.78)'; rr(g, x, y, GIFTS.w, GIFTS.h, 26); g.fill();
    g.strokeStyle = on ? '#f48fb1' : 'rgba(205,180,219,.9)'; g.lineWidth = on ? 6 : 3; rr(g, x, y, GIFTS.w, GIFTS.h, 26); g.stroke();
    drawGiftIcon(i, x + GIFTS.w / 2, y + 40, 1.05);
    g.fillStyle = INK; g.font = font(700, 22); g.fillText(fitText(g, t.name, GIFTS.w - 16), x + GIFTS.w / 2, y + 86);
    g.fillStyle = INK_SOFT; g.font = font(600, 18); g.fillText(`${t.min} coin${t.min > 1 ? 's' : ''}`, x + GIFTS.w / 2, y + 110);
    g.fillStyle = '#f7a8c4'; rr(g, x + 22, y + 124, GIFTS.w - 44, 26, 13); g.fill();
    g.fillStyle = '#fff'; g.font = font(700, 18); g.fillText(`${t.balls} balls`, x + GIFTS.w / 2, y + 138);
    g.restore();
  });
  g.restore();
}
// "12 SQUISHES / 1,024 PIXELS" counter under the mat
const COUNT = { sq: 0, px: 0, bump: 0 };
function drawCounter() {
  const pop = 1 + COUNT.bump * 0.08;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = font(700, 34); g.lineWidth = 8; g.strokeStyle = '#fff'; const a = `${COUNT.sq} SQUISH${COUNT.sq === 1 ? '' : 'ES'}`;
  g.strokeText(a, W / 2, 1248); g.fillStyle = INK_SOFT; g.fillText(a, W / 2, 1248);
  g.translate(W / 2, 1310); g.scale(pop, pop);
  g.font = font(700, 86); const b = `${Math.round(COUNT.px).toLocaleString('en-US')} PIXELS`;
  g.lineWidth = 14; g.strokeStyle = '#fff'; g.strokeText(b, 0, 0); g.fillStyle = INK; g.fillText(b, 0, 0);
  g.restore();
}
function drawNext() {
  const y = 1392; const list = queue.filter(q => !q.demo);
  if (!list.length) return;
  g.save(); g.textBaseline = 'middle'; g.font = font(700, 26); g.fillStyle = INK; g.textAlign = 'left';
  let x = 70; g.fillText('Next:', x, y); x += 84;
  list.slice(0, 14).forEach(q => {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 22, y, 24, 0, 7); g.fill();
    if (q.av) { g.save(); g.beginPath(); g.arc(x + 22, y, 21, 0, 7); g.clip(); g.drawImage(q.av, x + 1, y - 21, 42, 42); g.restore(); }
    else { g.fillStyle = rgb(IDLE_PAL[q.tier]); g.beginPath(); g.arc(x + 22, y, 21, 0, 7); g.fill(); }
    x += 54;
  });
  if (list.length > 14) { g.fillStyle = INK_SOFT; g.fillText(`+${list.length - 14}`, x + 4, y); }
  g.restore();
}
function drawIdle(t) {
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,255,255,.5)'; rr(g, SHEET.x - 10, SHEET.y - 10, SHEET.s + 20, SHEET.s + 20, 40); g.fill();
  g.strokeStyle = 'rgba(205,180,219,.8)'; g.lineWidth = 4; g.setLineDash([14, 12]); rr(g, SHEET.x - 10, SHEET.y - 10, SHEET.s + 20, SHEET.s + 20, 40); g.stroke(); g.setLineDash([]);
  const bob = Math.sin(t * 2) * 4;
  g.fillStyle = INK; g.font = font(700, 56); g.fillText('Send a Rose 🌹', W / 2, SHEET.y + 110 + bob);
  g.font = font(600, 32); g.fillStyle = INK_SOFT; g.fillText('to roll out YOUR profile picture', W / 2, SHEET.y + 168 + bob);
  g.fillText('in clay ✨', W / 2, SHEET.y + 210 + bob);
  g.restore();
  idleBalls.forEach((b, i) => { const s = 1 + Math.sin(t * 2.4 + b.wob) * 0.03; const y0 = b.y; b.y = y0 + Math.sin(t * 1.7 + i) * 3; drawBall(b, s); b.y = y0; });
}

// ------------------------------------------------------------ the roll
function updateJob(t, dt) {
  const j = job, e = t - j.t0, S = SHEET;
  const rollT0 = j.intro + 0.3, rollT1 = j.intro + j.dur - 0.75;
  const tEnd = j.intro + j.dur, tHold = tEnd + j.hold, tFly = tHold + j.fly;
  const yStart = S.y - 26, yEnd = S.y + S.s + 34;
  // where the pin presses the clay right now
  let yc = yStart;
  if (e >= rollT0) yc = lerp(yStart, yEnd, ease(clamp((e - rollT0) / (rollT1 - rollT0), 0, 1)));
  j.yc = yc;
  if (e < 0.05) { COUNT.sq = 0; COUNT.px = 0; }
  const G2 = TIERS[j.tier].grid ** 2, fr = e >= rollT1 ? 1 : clamp((yc - S.y) / S.s, 0, 1);
  COUNT.px = Math.max(COUNT.px, Math.round(fr * G2));
  COUNT.bump = Math.max(0, COUNT.bump - dt * 4);
  // balls pop in
  j.balls.forEach((b, i) => { const d = (i / j.balls.length) * 0.55; if (!b.in && e >= d) { b.in = true; SFX.pop(i, j.balls.length); } });
  if (!j.pinDown && e >= j.intro) { j.pinDown = true; SFX.tok(); }
  if (!j.rolling && e >= rollT0 && e < rollT1) { j.rolling = true; SFX.rollStart(); }
  if (j.rolling && e >= rollT1) { j.rolling = false; SFX.rollStop(); }
  // squash
  j.balls.forEach(b => {
    const p = clamp((yc - (b.y - b.r)) / (b.r * 2.2), 0, 1);
    b.p = p;
    if (p > 0.6 && !b.counted) { b.counted = true; COUNT.sq++; COUNT.bump = 1; }
    if (p > 0.04 && !b.hit) {
      b.hit = true;
      if (t - (j.lastSquish || -1) > 0.04) { j.lastSquish = t; SFX.squish(j.balls.length > 12 ? 0.6 : 0.85); }
      for (let k = 0; k < 5; k++) crumbs.push({ x: b.x + rand(-b.r, b.r), y: b.y + rand(-4, b.r * 0.6), vx: rand(-160, 160), vy: rand(40, 220), r: rand(3, 7), c: b.col, life: rand(0.4, 0.8), age: 0 });
    }
  });
  if (!j.pinged && e >= tEnd) {
    j.pinged = true; SFX.pling(j.tier);
    for (let k = 0; k < 26 + j.tier * 10; k++) sparks.push({ x: rand(S.x, S.x + S.s), y: rand(S.y, S.y + S.s), vy: rand(-90, -30), r: rand(5, 12), life: rand(0.7, 1.3), age: 0, c: ['#fff', '#ffe3ef', '#e6f4ff', '#fff6c9'][Math.floor(rand(0, 4))] });
  }
  if (!j.whooshed && e >= tHold) { j.whooshed = true; SFX.whoosh(); }
  if (e >= tHold && !j.demo) galShift = clamp((e - tHold) / j.fly, 0, 1);
  if (e >= tFly) {
    if (!j.demo) {
      const thumb = mk(GAL.size * 2, GAL.size * 2), tx = thumb.getContext('2d'); tx.imageSmoothingQuality = 'high';
      const sc = (GAL.size * 2) / RES; tx.drawImage(j.sheet, -PAD * sc, -PAD * sc, j.sheet.width * sc, j.sheet.height * sc);
      gallery.unshift({ canvas: thumb, name: j.user.name }); gallery = gallery.slice(0, GAL.n); saveGallery();
    }
    galShift = 0; job = null; lastActivity = t;
  }
}
function drawJob(t) {
  const j = job, e = t - j.t0, S = SHEET;
  const rollT0 = j.intro + 0.3, rollT1 = j.intro + j.dur - 0.75, tEnd = j.intro + j.dur, tHold = tEnd + j.hold;
  const yc = j.yc ?? S.y - 26;
  const rolledOut = e >= rollT1;
  // fly to the gallery
  if (e >= tHold) {
    const k = ease(clamp((e - tHold) / j.fly, 0, 1));
    const x = lerp(S.x, slotX(0), k), y = lerp(S.y, GAL.y, k), s = lerp(S.s, GAL.size, k);
    if (j.demo) { g.save(); g.globalAlpha = 1 - k; drawSheet(j.sheet, S.x, S.y - k * 60, S.s); g.restore(); }
    else drawSheet(j.sheet, x, y, s);
    return;
  }
  // rolled part (above the pin)
  const settle = e > rollT1 ? Math.sin(clamp((e - rollT1) / 0.5, 0, 1) * Math.PI) * 0.012 : 0;
  const s = S.s * (1 + settle), off = (s - S.s) / 2;
  drawSheet(j.sheet, S.x - off, S.y - off, s, rolledOut ? 1e9 : yc, () => {
    // ridge of pushed clay just behind the pin
    if (!rolledOut && yc > S.y) { const rg = g.createLinearGradient(0, yc - 22, 0, yc); rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(1, 'rgba(255,255,255,.28)'); g.globalCompositeOperation = 'source-atop'; g.fillStyle = rg; g.fillRect(S.x - 30, yc - 22, S.s + 60, 22); }
    // shine sweep when done
    const sw = (e - rollT1) / 0.9;
    if (sw > 0 && sw < 1) { const x = lerp(S.x - 300, S.x + S.s + 300, sw); const lg = g.createLinearGradient(x - 120, 0, x + 120, 0); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.5, 'rgba(255,255,255,.35)'); lg.addColorStop(1, 'rgba(255,255,255,0)'); g.globalCompositeOperation = 'source-atop'; g.fillStyle = lg; g.fillRect(S.x - 40, S.y - 40, S.s + 80, S.s + 80); }
  });
  // balls not yet flattened
  j.balls.forEach((b, i) => {
    if (b.p >= 1) return;
    const d = (i / j.balls.length) * 0.55, k = clamp((e - d) / 0.35, 0, 1);
    if (k <= 0) return;
    const sc = easeBack(k), y0 = b.y; b.y = y0 - (1 - k) * 40;
    drawBall(b, sc, e >= rollT0 ? yc : -1e9);
    b.y = y0;
  });
  // the rolling pin
  const pinIn = clamp((e - j.intro + 0.25) / 0.3, 0, 1), pinOut = clamp((e - rollT1) / 0.4, 0, 1);
  if (pinIn > 0 && pinOut < 1) {
    let lift = (1 - easeOut(pinIn)) * 160;
    j.balls.forEach(b => { if (b.p > 0 && b.p < 1) lift = Math.max(lift, Math.sin(b.p * Math.PI) * 7); });
    lift += pinOut * 60;
    drawPin(yc + pinOut * 40, lift, (1 - pinOut) * Math.min(1, pinIn * 2), yc);
  }
  // name tag
  const tagA = clamp(e / 0.3, 0, 1);
  drawAvatarTag(j.av, j.demo ? 'Example roll' : j.user.name, j.demo ? 'send a Rose to roll yours!' : `${TIERS[j.tier].name} · ${TIERS[j.tier].balls} clay balls`, W / 2, 538, tagA);
  if (e >= tEnd) {
    const k = clamp((e - tEnd) / 0.35, 0, 1);
    g.save(); g.globalAlpha = k; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(700, 44);
    g.fillStyle = '#fff'; rr(g, W / 2 - 200, S.y + S.s - 30 + (1 - k) * 20, 400, 64, 32); g.fill();
    g.fillStyle = INK; g.fillText('All rolled out! ✨', W / 2, S.y + S.s + 2 + (1 - k) * 20); g.restore();
  }
}

// ------------------------------------------------------------ particles
function updateParticles(dt) {
  for (const c of crumbs) { c.age += dt; c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= 0.9; c.vy *= 0.9; }
  for (const s of sparks) { s.age += dt; s.y += s.vy * dt; }
  for (const L of [crumbs, sparks]) for (let i = L.length - 1; i >= 0; i--) if (L[i].age > L[i].life) L.splice(i, 1);
}
function drawParticles() {
  g.save();
  for (const c of crumbs) { g.globalAlpha = 1 - c.age / c.life; g.fillStyle = rgb(c.c); g.beginPath(); g.arc(c.x, c.y, c.r, 0, 7); g.fill(); }
  for (const s of sparks) {
    const a = Math.sin((s.age / s.life) * Math.PI); g.globalAlpha = a; g.fillStyle = s.c;
    const r = s.r * (0.6 + a * 0.6); g.beginPath();
    for (let k = 0; k < 8; k++) { const ang = k * Math.PI / 4, rr2 = k % 2 ? r * 0.35 : r; g.lineTo(s.x + Math.cos(ang) * rr2, s.y + Math.sin(ang) * rr2); }
    g.fill();
  }
  g.restore();
}

// ------------------------------------------------------------ main loop
function render(t) {
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.drawImage(BG, 0, 0);
  // floating pastel dots
  for (const d of DOTS) {
    const y = ((d.y - t * d.v) % (H + 40) + H + 40) % (H + 40) - 20, x = d.x + Math.sin(t * 0.5 + d.p) * 12;
    if (y > MAT.y - 10 && y < MAT.y + MAT.h + 10 && x > MAT.x && x < MAT.x + MAT.w) continue;
    g.globalAlpha = 0.5; g.fillStyle = d.c; g.beginPath(); g.arc(x, y, d.r, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  drawGallery();
  drawGifts(job ? job.tier : -1);
  drawCounter();
  if (job) drawJob(t); else drawIdle(t);
  drawParticles();
  drawNext();
  if (SFX.suspended()) { g.font = font(600, 26); g.fillStyle = INK_SOFT; g.textAlign = 'center'; g.fillText('🔊 Click / tap for sound', W / 2, 1660); }
  if (HOSTED && !STATE.server && !STATE.mock) { g.font = font(600, 24); g.fillStyle = INK_SOFT; g.textAlign = 'center'; g.fillText('Looking for the server on this computer…', W / 2, 1880); }
}
function step(dt) {
  T += dt;
  if (!job) startNext();
  if (job) updateJob(T, dt);
  updateParticles(dt);
  if (!job && !queue.length && CFG.demo > 0 && T - lastActivity > CFG.demo) { lastActivity = T; addGift({ name: 'Example', id: 'demo' }, 1, true); }
  render(T);
}
let last = performance.now();
function frame(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(dt); requestAnimationFrame(frame); }

// ------------------------------------------------------------ gallery memory (survives a reload)
function saveGallery() {
  try { localStorage.setItem('clay-gallery', JSON.stringify(gallery.map(it => ({ name: it.name, src: it.canvas.toDataURL('image/jpeg', 0.85) })))); } catch { /* */ }
}
function loadGallery() {
  if (Q.get('clear') === '1') { try { localStorage.removeItem('clay-gallery'); } catch { /* */ } return; }
  let arr = []; try { arr = JSON.parse(localStorage.getItem('clay-gallery') || '[]'); } catch { /* */ }
  arr.slice(0, GAL.n).forEach((it, i) => {
    const c = mk(GAL.size * 2, GAL.size * 2), img = new Image();
    img.onload = () => c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    img.src = it.src; gallery[i] = { canvas: c, name: String(it.name || '') };
  });
}

// ------------------------------------------------------------ events
function onEvent(ev) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'gift' && ev.user) addGift(ev.user, (Number(ev.diamonds) || 1) * (Number(ev.count) || 1));
}
function connectWS() {
  const ws = new WebSocket(SERVER ? SERVER.replace(/^http/i, 'ws') + '/ws' : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { STATE.server = true; };
  ws.onmessage = m => { try { onEvent(JSON.parse(m.data)); } catch { /* */ } };
  ws.onclose = () => { STATE.server = false; setTimeout(connectWS, 3000); };
}
async function detectServer() {
  if (location.protocol === 'file:' && !SERVER) return false;
  try { const r = await fetch(SERVER + '/api/status', { cache: 'no-store' }); return r.ok; } catch { return false; }
}
const MOCK_NAMES = ['lunabug', 'sam.k', 'peachy_mo', 'noahrolls', 'mila🌸', 'jonas_22', 'cloudy.day', 'ellie', 'kiki_clay', 'theo'];
function mockGift() {
  const r = Math.random(), coins = r < 0.6 ? 1 : r < 0.8 ? 5 : r < 0.92 ? 30 : r < 0.98 ? 100 : 500;
  const name = MOCK_NAMES[Math.floor(Math.random() * MOCK_NAMES.length)];
  onEvent({ type: 'gift', user: { id: name, name, avatar: '' }, diamonds: coins, count: 1 });
}
addEventListener('keydown', e => {
  const i = '12345'.indexOf(e.key);
  if (i >= 0) { const name = MOCK_NAMES[Math.floor(Math.random() * MOCK_NAMES.length)]; onEvent({ type: 'gift', user: { id: name, name }, diamonds: TIERS[i].min, count: 1 }); }
  if (e.key === 'm' || e.key === 'M') STATE.muted = !STATE.muted;
});

window.CLAY = { onEvent, step, TIERS, queue, get job() { return job; }, gallery: () => gallery, SFX, CFG };
loadGallery();
render(0);
(async () => {
  if (!STATE.mock) {
    if (await detectServer()) connectWS();
    else if (!HOSTED && !STATE.noMock) STATE.mock = true;          // preview / no server: show fake gifts
    else setInterval(async () => { if (!STATE.server && await detectServer()) location.reload(); }, 5000);
  }
  if (STATE.mock) { const loop = () => { mockGift(); setTimeout(loop, rand(7000, 13000)); }; setTimeout(loop, 1500); }
  if (!CFG.manual) requestAnimationFrame(frame);
})();
})();
