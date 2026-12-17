// Maestro Mjaus Atelier – scenen
// Tegner alt på ett 1080x1920-lerret. Ingen eksterne biblioteker.
(() => {
'use strict';

// ================================================================ oppsett
const W = 1080, H = 1920;
const Q = new URLSearchParams(location.search);
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
// Skarphet: tegn med skjermens pikseltetthet (Retina/HiDPI), alltid minst 1080x1920.
// ?dpr=1 tvinger vanlig oppløsning, ?dpr=2 tvinger dobbel (maks 3).
const DPR = Math.min(3, Math.max(1, Number(Q.get('dpr')) || window.devicePixelRatio || 1));
canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
ctx.imageSmoothingQuality = 'high';

const CFG = {
  mock: Q.has('mock'),
  panel: Q.has('panel'),
  tts: Q.get('tts'),            // overstyr: none | browser | server
  idleAfter: Number(Q.get('idle') || 2),   // sekunder uten chat før dødtid-motoren tar over
  gap: Number(Q.get('gap') || 700),        // ms pause mellom replikker (lavere = mer prat)
  paint: Number(Q.get('paint') || 4.5),
  again: Number(Q.get('again') || 2),
  ask: Q.has('ask') ? Math.max(0, Number(Q.get('ask')) || 0) : 1,  // nevn gaver minst så ofte (minutter, 0 = av)      // minutter før samme seer males igjen uten å be om det    // sekunder katten bruker på ett maleri (lavere = raskere)
  talk: Q.has('talk') ? clampCuh(Number(Q.get('talk'))) : 0.35, // hvor mye de prater mens de maler (0 = nesten aldri, 1 = mye)
  volume: Number(Q.get('vol') || 1),
  cuh: Q.has('cuh') ? Math.max(0, Math.min(8, Number(Q.get('cuh')) || 0)) : 1,  // «cuh» (standard 1 = i hver replikk): 0–1 = sjanse for én per replikk, 2–8 = så mange i hver replikk
};
function clampCuh(v) { return isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.7; }
const STATE = { server: false, ai: false, tts: 'none', tiktok: 'av' };
// Hvor serveren (på Mac-en) er. Kjøres siden fra serveren selv (http://localhost:8080) er det samme sted ('').
// Ligger siden på nett (GitHub Pages o.l.), kobler den seg til http://localhost:8080 – eller til ?server=adresse.
const SERVER = (() => {
  const s = (Q.get('server') || '').trim();
  if (s) return (/^https?:\/\//i.test(s) ? s : 'http://' + s).replace(/\/+$/, '');
  if (/\.(github\.io|pages\.dev|netlify\.app|vercel\.app)$/i.test(location.hostname)) return 'http://localhost:8080';
  return '';
})();
const HOSTED = !!SERVER; // true = siden og serveren ligger på hvert sitt sted

// ================================================================ hjelpere
const rand = (a, b) => a + Math.random() * (b - a);
const irand = (a, b) => Math.floor(rand(a, b + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOutBack = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const now = () => performance.now();
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? v[k] : ''));
// «cuh» – katten og hunden sier det hele tiden. Legges til på de fleste replikker (også AI- og faste replikker).
const CUH_END = [', cuh', ', cuh!', ' cuh', ', cuhhh'];
const CUH_START = ['Cuh, ', 'Cuh! ', 'Ayo cuh, ', 'Nah cuh, ', 'Listen cuh, '];
const cuhCount = t => (String(t).match(/\bcuh+\b/gi) || []).length;
// Hvor mange «cuh» denne replikken skal ha. ?cuh=0.7 → 70 % sjanse for én. ?cuh=2 → to i hver. ?cuh=2.5 → to eller tre.
function cuhTarget() {
  const v = CFG.cuh; if (!v) return 0;
  if (v <= 1) return Math.random() < v ? 1 : 0;
  return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0);
}
function cuhAdd(text, slot) {
  if (slot === 'start') {
    const st = pick(CUH_START);
    return st + (st.endsWith('! ') || /^(I\b|Barkley|Meow|Maestro|Judge|OK)/.test(text) ? text : (/^[A-Z]{2}/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)));
  }
  if (slot === 'mid') {
    // Del etter første komma/punktum som ikke er rett ved et annet «cuh», og bare hvis det er minst to ord igjen
    const re = /[,.!?]\s+/g; let m;
    while ((m = re.exec(text))) {
      const a = text.slice(0, m.index + 1), b = text.slice(re.lastIndex);
      if (a.length < 6 || /cuh+[,.!?]$/i.test(a) || /^cuh/i.test(b) || b.split(/\s+/).length < 2) continue;
      return a.replace(/[,.]$/, '') + (/[!?]$/.test(a) ? ' Cuh. ' : ', cuh. ') + b.charAt(0).toUpperCase() + b.slice(1);
    }
  }
  const m = text.match(/^(.*?)([.!?…]*)$/); // bak: før siste tegnsetting
  const end = pick(CUH_END); const p = m[2] || '.';
  return m[1] + (end.endsWith('!') ? end : end + p);
}
function cuhify(text) {
  const want = Math.min(8, cuhTarget()) - cuhCount(text);
  if (want <= 0) return text;
  // Første tre går på hver sin plass (foran, midt i, bak) i tilfeldig rekkefølge; resten hoper seg opp bak («cuh, cuh, cuh»).
  const slots = ['start', 'mid', 'end'].sort(() => Math.random() - 0.5);
  for (let i = 0; i < want; i++) {
    const slot = slots[i] || 'end';
    if (slot === 'start' && /^(cuh|ayo|nah|listen)\b/i.test(text)) { text = cuhAdd(text, 'end'); continue; }
    text = cuhAdd(text, slot);
  }
  return text;
}
const shortName = n => { n = String(n || 'Anonymous'); return n.length > 18 ? n.slice(0, 17) + '…' : n; };

// «Pose» uten gjentakelse: plukker alle linjene før noen gjentas
const bags = new Map();
function line(path, vars) {
  const parts = path.split('.');
  let arr = window.LINES; for (const p of parts) arr = arr?.[p];
  if (!arr || !arr.length) return '';
  let bag = bags.get(path);
  if (!bag || !bag.length) { bag = arr.map((_, i) => i).sort(() => Math.random() - 0.5); bags.set(path, bag); }
  return fill(arr[bag.pop()], vars);
}

// Enkle tweens
const tweens = [];
function tween(obj, props, dur, fn = ease) {
  return new Promise(res => {
    const from = {}; for (const k in props) from[k] = obj[k];
    tweens.push({ obj, from, props, dur, t0: now(), fn, res });
  });
}
function runTweens(t) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const p = clamp((t - tw.t0) / tw.dur, 0, 1), e = tw.fn(p);
    for (const k in tw.props) tw.obj[k] = lerp(tw.from[k], tw.props[k], e);
    if (p >= 1) { tweens.splice(i, 1); tw.res(); }
  }
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function wrap(c, text, maxW) {
  const words = String(text).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (c.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
function outlinedText(c, txt, x, y, fillStyle = '#fff', stroke = '#2b1a10', lw = 10) {
  c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = stroke; c.strokeText(txt, x, y); c.fillStyle = fillStyle; c.fillText(txt, x, y);
}
const FONT = '"Fredoka", "Baloo 2", "Segoe UI", system-ui, sans-serif';
const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

// ================================================================ server / AI
async function api(pathname, body, timeoutMs = 7000) {
  if (!STATE.server) return null;
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(SERVER + pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (r.status !== 200) return null;
    return r;
  } catch { return null; } finally { clearTimeout(to); }
}
async function ai(task, data, timeoutMs = 6500) {
  if (!STATE.ai) return null;
  const r = await api('/api/brain', { task, data, cuh: CFG.cuh }, timeoutMs);
  if (!r) return null;
  try { return await r.json(); } catch { return null; }
}

// ================================================================ stemmer / tale
// Én kø for all tale. TTS hentes på forhånd mens forrige replikk spilles, så det blir lite dødtid.
const Voice = {
  queue: [], busy: false, browserVoices: [],
  provider() { return CFG.tts || STATE.tts || 'none'; },
  init() {
    if ('speechSynthesis' in window) {
      const load = () => { this.browserVoices = speechSynthesis.getVoices(); };
      load(); speechSynthesis.onvoiceschanged = load;
    }
  },
  // prio: 3 = gave, 2 = følger/deling, 1 = svar på chat, 0 = småprat/manus.
  // Kommer noe viktigere, kastes ventende småprat, og småprat som pågår blir avbrutt.
  cur: null,
  say(who, text, { urgent = false, prio = urgent ? 1 : 0, maxWait = 0 } = {}) {
    text = String(text || '').trim(); if (!text) return Promise.resolve();
    text = cuhify(text);
    return new Promise(done => {
      const item = { who, text, done, audio: null, prio };
      const p = this.provider();
      if (p === 'server' || p === 'piper' || p === 'elevenlabs' || p === 'mac') item.audio = this.fetchAudio(who, text);
      if (prio > 0) {
        for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].prio === 0) this.queue.splice(i, 1)[0].done();
        if (this.cur && this.cur.prio === 0) this.cur.cut?.();
      }
      // sorteres etter prioritet, ellers først til mølla
      const at = this.queue.findIndex(x => x.prio < prio);
      if (at < 0) this.queue.push(item); else this.queue.splice(at, 0, item);
      // maxWait: hvis replikken ikke har startet innen så mange ms, droppes den (brukes for maleri-kommentarer, så de aldri havner på feil maleri)
      if (maxWait) setTimeout(() => { const i = this.queue.indexOf(item); if (i >= 0) { this.queue.splice(i, 1); item.done(); } }, maxWait);
      // Ikke la køen vokse seg lang – kast det minst viktige (eldste av de minst viktige)
      while (this.queue.length > 4) {
        const low = Math.min(...this.queue.map(x => x.prio)); const i = this.queue.findIndex(x => x.prio === low);
        this.queue.splice(i, 1)[0].done();
      }
      this.pump();
    });
  },
  // true hvis noe viktig (chat/gave/følger) står i kø eller snakker nå
  get busyLive() { return (this.cur && this.cur.prio > 0) || this.queue.some(x => x.prio > 0); },
  async fetchAudio(who, text) {
    const r = await api('/api/tts', { who, text }, 12000);
    if (!r) return null;
    try { return URL.createObjectURL(await r.blob()); } catch { return null; }
  },
  async pump() {
    if (this.busy) return; this.busy = true;
    while (this.queue.length) {
      const it = this.queue.shift();
      const ch = it.who === 'dog' ? dog : cat;
      let cutRes; const cutP = new Promise(r => (cutRes = r));
      it.cut = () => { it.wasCut = true; try { this.curAudio?.pause(); } catch {} try { if (this.provider() === 'browser' || this.provider() === 'mac') speechSynthesis.cancel(); } catch {} cutRes(); };
      this.cur = it;
      ch.say(it.text);
      const minRead = clamp(it.text.length * 62, 1500, 7000);
      const t0 = now();
      let spoke = false;
      try {
        const p = this.provider();
        const talk = (async () => {
          if (it.audio) { const url = await it.audio; if (it.wasCut) return; if (url) { await this.playUrl(url, it.who); spoke = true; } else if (p === 'mac') spoke = await this.browserSpeak(it.who, it.text); }
          else if (p === 'browser') spoke = await this.browserSpeak(it.who, it.text);
        })();
        await Promise.race([talk, cutP]);
      } catch { /* tale feilet, vi viser bare boblen */ }
      const elapsed = now() - t0;
      if (!spoke && !it.wasCut && elapsed < minRead) await Promise.race([wait(minRead - elapsed), cutP]);
      this.cur = null;
      ch.talking = false;
      if (it.wasCut) ch.text = '';
      await wait(it.wasCut ? 80 : 220);
      it.done();
      await wait(it.wasCut || this.queue[0]?.prio > 0 ? 120 : CFG.gap * 0.5);
    }
    this.busy = false;
  },
  playUrl(url, who) {
    return new Promise(res => {
      const a = new Audio(url); this.curAudio = a;
      a.volume = clamp(CFG.volume, 0, 1);
      // Samme stemme? Juster tonehøyde så katten blir lys og hunden mørk (bare for Piper)
      if (STATE.tts === 'piper') { a.preservesPitch = false; a.playbackRate = who === 'dog' ? 0.86 : 1.14; }
      if (STATE.tts === 'mac') { a.preservesPitch = false; a.playbackRate = who === 'dog' ? 0.94 : 1.06; }
      const end = () => { if (this.curAudio === a) this.curAudio = null; URL.revokeObjectURL(url); res(); };
      a.onended = end; a.onerror = end; a.onpause = end;
      a.play().catch(end);
      setTimeout(end, 20000);
    });
  },
  browserSpeak(who, text) {
    return new Promise(res => {
      if (!('speechSynthesis' in window) || !this.browserVoices.length) return res(false);
      const u = new SpeechSynthesisUtterance(text);
      const v = this.browserVoices;
      const nb = v.filter(x => /^en/i.test(x.lang));
      u.voice = (nb.length ? nb : v)[who === 'dog' ? Math.min(1, (nb.length || 1) - 1) : 0] || null;
      u.lang = u.voice?.lang || 'en-US';
      u.pitch = who === 'dog' ? 0.55 : 1.7;
      u.rate = who === 'dog' ? 0.95 : 1.15;
      u.volume = clamp(CFG.volume, 0, 1);
      let fin = false; const end = ok => { if (!fin) { fin = true; res(ok); } };
      u.onend = () => end(true); u.onerror = () => end(false);
      speechSynthesis.speak(u);
      setTimeout(() => end(true), clamp(text.length * 95, 2500, 14000)); // noen nettlesere glemmer onend
    });
  },
  get idle() { return !this.busy && !this.queue.length; },
};
const say = (who, text, o) => Voice.say(who, text, o);
const sayGift = (who, text) => Voice.say(who, text, { prio: 3 });   // gaver først
const sayFan = (who, text) => Voice.say(who, text, { prio: 2 });    // følgere og delinger
const sayChat = (who, text) => Voice.say(who, text, { prio: 1 });   // svar på kommentarer
const sayLines = async lines => { for (const l of lines) await say(l[0] || l.who, l[1] || l.text); };

// ================================================================ partikler
const particles = [];
function burst(x, y, { n = 30, emoji = null, colors = ['#ff4d6d', '#ffd23f', '#3ec1d3', '#7bd389', '#b388eb'], speed = 14, up = 8, size = 18, life = 2.2, gravity = 0.45, spin = true } = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(speed * 0.3, speed);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - up, g: gravity, life, age: 0, emoji: emoji ? (Array.isArray(emoji) ? pick(emoji) : emoji) : null, color: pick(colors), size: rand(size * 0.7, size * 1.3), rot: rand(0, 6), vr: spin ? rand(-0.3, 0.3) : 0 });
  }
}
function rain(emoji, n = 40, opts = {}) {
  for (let i = 0; i < n; i++) particles.push({ x: rand(0, W), y: rand(-600, -40), vx: rand(-1, 1), vy: rand(4, 9), g: 0.12, life: 6, age: 0, emoji: Array.isArray(emoji) ? pick(emoji) : emoji, color: '#fff', size: rand(40, 80), rot: rand(-0.4, 0.4), vr: rand(-0.04, 0.04), ...opts });
}
function floatUp(x, y, emoji, n = 6) {
  for (let i = 0; i < n; i++) particles.push({ x: x + rand(-40, 40), y: y + rand(-20, 20), vx: rand(-1.2, 1.2), vy: rand(-7, -4), g: -0.02, life: 2.6, age: 0, emoji, color: '#fff', size: rand(36, 64), rot: rand(-0.3, 0.3), vr: 0, wobble: rand(0, 6) });
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.age += dt;
    if (p.age > p.life || p.y > H + 200) { particles.splice(i, 1); continue; }
    p.vy += p.g; p.x += p.vx + (p.wobble != null ? Math.sin(p.age * 5 + p.wobble) * 1.5 : 0); p.y += p.vy; p.rot += p.vr;
  }
  if (particles.length > 900) particles.splice(0, particles.length - 900);
}
function drawParticles() {
  for (const p of particles) {
    const a = clamp(1 - (p.age - p.life * 0.7) / (p.life * 0.3), 0, 1);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    if (p.emoji) { ctx.font = `${p.size}px ${EMOJI_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.emoji, 0, 0); }
    else { ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
    ctx.restore();
  }
}

// ================================================================ bannere
const banners = [];
let banner = null;
function showBanner(title, sub = '', color = '#ff4d6d', ms = 3200, icon = '') { banners.push({ title, sub, color, ms, icon }); }
function updateBanner(t) {
  if (!banner && banners.length) { banner = { ...banners.shift(), t0: t }; }
  if (banner && t - banner.t0 > banner.ms) banner = null;
}
function drawBanner(t) {
  if (!banner) return;
  const p = (t - banner.t0) / banner.ms;
  const inT = clamp((t - banner.t0) / 350, 0, 1), outT = clamp((banner.t0 + banner.ms - t) / 300, 0, 1);
  const s = easeOutBack(inT) * outT;
  ctx.save(); ctx.translate(W / 2, 760); ctx.scale(s, s); ctx.rotate(Math.sin(t / 180) * 0.02);
  const w = 900, h = banner.sub ? 230 : 160;
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
  roundRect(ctx, -w / 2, -h / 2, w, h, 40); ctx.fillStyle = banner.color; ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.lineWidth = 10; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold 76px ${FONT}`; outlinedText(ctx, (banner.icon ? banner.icon + ' ' : '') + banner.title, 0, banner.sub ? -42 : 0, '#fff', '#2b1a10', 12);
  if (banner.sub) { ctx.font = `bold 56px ${FONT}`; outlinedText(ctx, shortName(banner.sub), 0, 52, '#fff6c2', '#2b1a10', 10); }
  ctx.restore();
  void p;
}

// ================================================================ avatarer
// Lager et morsomt «profilbilde» når vi ikke har et ekte (testmodus eller manglende bilde)
function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function seeded(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function fakeAvatar(name) {
  const r = seeded(hashStr(name)); const c = mk(256, 256), g = c.getContext('2d');
  const hues = [r() * 360, r() * 360];
  g.fillStyle = `hsl(${hues[0]},70%,62%)`; g.fillRect(0, 0, 256, 256);
  g.fillStyle = `hsl(${hues[0]},70%,72%)`; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(r() * 256, r() * 256, 20 + r() * 50, 0, 7); g.fill(); }
  const skin = pick(['#f6d1b1', '#e7b58f', '#c98e63', '#8d5a3b', '#f2c6a0']);
  g.fillStyle = `hsl(${hues[1]},60%,45%)`; g.beginPath(); g.ellipse(128, 300, 120, 110, 0, 0, 7); g.fill(); // skuldre
  g.fillStyle = skin; g.beginPath(); g.ellipse(128, 128, 70, 82, 0, 0, 7); g.fill();
  g.fillStyle = pick(['#2b1a10', '#6b3e1f', '#e8c15a', '#c2452d', '#111', '#7a4bd6']);
  const hair = Math.floor(r() * 4);
  if (hair === 0) { g.beginPath(); g.ellipse(128, 70, 78, 45, 0, Math.PI, 0); g.fill(); }
  if (hair === 1) { for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(70 + i * 15, 62 + Math.sin(i) * 6, 20, 0, 7); g.fill(); } }
  if (hair === 2) { g.fillRect(56, 50, 144, 34); g.beginPath(); g.ellipse(128, 52, 72, 24, 0, 0, 7); g.fill(); }
  if (hair === 3) { g.beginPath(); g.moveTo(60, 90); g.lineTo(128, 20); g.lineTo(196, 90); g.fill(); }
  g.fillStyle = '#1b1b1b'; g.beginPath(); g.arc(104, 128, 8, 0, 7); g.arc(152, 128, 8, 0, 7); g.fill();
  if (r() > 0.6) { g.strokeStyle = '#1b1b1b'; g.lineWidth = 5; g.beginPath(); g.arc(104, 128, 20, 0, 7); g.stroke(); g.beginPath(); g.arc(152, 128, 20, 0, 7); g.stroke(); g.beginPath(); g.moveTo(124, 128); g.lineTo(132, 128); g.stroke(); }
  g.strokeStyle = '#7a2a2a'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.arc(128, 150, 26, 0.2, Math.PI - 0.2); g.stroke();
  g.fillStyle = 'rgba(255,120,120,.35)'; g.beginPath(); g.arc(88, 158, 13, 0, 7); g.arc(168, 158, 13, 0, 7); g.fill();
  return c;
}
function loadAvatar(user) {
  return new Promise(res => {
    if (!user.avatar) return res(fakeAvatar(user.name));
    const img = new Image(); let done = false;
    const fin = v => { if (!done) { done = true; res(v); } };
    img.onload = () => fin(img); img.onerror = () => fin(fakeAvatar(user.name));
    if (HOSTED) img.crossOrigin = 'anonymous'; // så maleriet kan lese fargene fra bildet
    img.src = user.avatar.startsWith('/') ? SERVER + user.avatar : user.avatar; setTimeout(() => fin(fakeAvatar(user.name)), 5000);
  });
}

// ================================================================ malestiler
const S = 512;
function drawCover(g, img, x = 0, y = 0, w = S, h = S) {
  const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
  const sc = Math.max(w / iw, h / ih); const dw = iw * sc, dh = ih * sc;
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function readable(c) { try { c.getContext('2d').getImageData(0, 0, 1, 1); return true; } catch { return false; } }
const STYLES = {
  'oil painting': img => {
    const c = mk(S, S), g = c.getContext('2d');
    g.filter = 'saturate(1.35) contrast(1.1) sepia(0.25)'; drawCover(g, img); g.filter = 'none';
    g.globalAlpha = 0.12; for (let i = 0; i < 260; i++) { g.strokeStyle = pick(['#fff', '#000', '#f2c46b']); g.lineWidth = rand(2, 6); g.beginPath(); const x = rand(0, S), y = rand(0, S); g.moveTo(x, y); g.lineTo(x + rand(-30, 30), y + rand(-12, 12)); g.stroke(); }
    g.globalAlpha = 1; const v = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(40,20,0,.55)'); g.fillStyle = v; g.fillRect(0, 0, S, S);
    return c;
  },
  'pop art': img => {
    const c = mk(S, S), g = c.getContext('2d'); const hs = [0, 90, 180, 270].sort(() => Math.random() - 0.5);
    for (let i = 0; i < 4; i++) { const x = (i % 2) * S / 2, y = Math.floor(i / 2) * S / 2; g.save(); g.beginPath(); g.rect(x, y, S / 2, S / 2); g.clip(); g.filter = `saturate(4) contrast(1.7) hue-rotate(${hs[i]}deg)`; drawCover(g, img, x, y, S / 2, S / 2); g.restore(); }
    g.filter = 'none'; g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(4, 4, S - 8, S - 8); g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
    return c;
  },
  'charcoal sketch': img => {
    const c = mk(S, S), g = c.getContext('2d'); g.fillStyle = '#f4efe4'; g.fillRect(0, 0, S, S);
    g.filter = 'grayscale(1) contrast(2.1) brightness(1.15)'; g.globalAlpha = 0.95; drawCover(g, img); g.filter = 'none'; g.globalAlpha = 0.18; g.strokeStyle = '#222'; g.lineWidth = 1.5;
    for (let i = -S; i < S; i += 9) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + S, S); g.stroke(); }
    g.globalAlpha = 1; return c;
  },
  'pixel art': img => {
    const t = mk(22, 22), tg = t.getContext('2d'); tg.filter = 'saturate(1.6) contrast(1.2)'; drawCover(tg, img, 0, 0, 22, 22);
    const c = mk(S, S), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, S, S);
    g.strokeStyle = 'rgba(0,0,0,.15)'; for (let i = 0; i <= 22; i++) { const p = i * S / 22; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.moveTo(0, p); g.lineTo(S, p); g.stroke(); }
    return c;
  },
  'cubism': img => {
    const c = mk(S, S), g = c.getContext('2d'); g.fillStyle = '#d9b26f'; g.fillRect(0, 0, S, S);
    const pts = []; for (let i = 0; i < 9; i++) pts.push([rand(0, S), rand(0, S)]);
    const cells = 14;
    for (let i = 0; i < cells; i++) {
      g.save(); g.beginPath(); const cx = rand(0, S), cy = rand(0, S), r = rand(90, 220), k = irand(3, 5), a0 = rand(0, 6);
      for (let j = 0; j < k; j++) { const a = a0 + j * Math.PI * 2 / k + rand(-0.3, 0.3); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      g.closePath(); g.clip(); g.translate(rand(-25, 25), rand(-25, 25)); g.rotate(rand(-0.12, 0.12)); g.filter = `hue-rotate(${rand(-40, 40)}deg) saturate(${rand(1, 2.2)}) contrast(1.3)`; drawCover(g, img); g.restore();
      g.lineWidth = 6; g.strokeStyle = '#2b1a10'; g.stroke();
    }
    void pts; return c;
  },
  'impressionism': img => {
    const base = mk(S, S), bg = base.getContext('2d'); bg.filter = 'saturate(1.5)'; drawCover(bg, img);
    const c = mk(S, S), g = c.getContext('2d');
    if (!readable(base)) { g.filter = 'blur(3px) saturate(1.6)'; g.drawImage(base, 0, 0); return c; }
    const d = bg.getImageData(0, 0, S, S).data; g.fillStyle = '#e9e2cf'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 4200; i++) {
      const x = Math.floor(rand(0, S)), y = Math.floor(rand(0, S)); const o = (y * S + x) * 4;
      g.fillStyle = `rgb(${d[o]},${d[o + 1]},${d[o + 2]})`; g.beginPath(); g.ellipse(x, y, rand(4, 10), rand(2, 5), rand(0, 3), 0, 7); g.fill();
    }
    return c;
  },
  'kid drawing': img => {
    const c = mk(S, S), g = c.getContext('2d'); g.fillStyle = '#fffdf5'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(440, 70, 45, 0, 7); g.fill(); g.strokeStyle = '#ffb703'; g.lineWidth = 6;
    for (let i = 0; i < 10; i++) { const a = i * 0.63; g.beginPath(); g.moveTo(440 + Math.cos(a) * 55, 70 + Math.sin(a) * 55); g.lineTo(440 + Math.cos(a) * 80, 70 + Math.sin(a) * 80); g.stroke(); }
    g.fillStyle = '#7bd389'; g.fillRect(0, 440, S, 72);
    g.save(); g.beginPath(); g.arc(256, 170, 105, 0, 7); g.clip(); g.filter = 'saturate(2)'; drawCover(g, img, 151, 65, 210, 210); g.restore(); g.filter = 'none';
    g.strokeStyle = '#222'; g.lineWidth = 9; g.lineCap = 'round';
    const wob = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo((x1 + x2) / 2 + rand(-12, 12), (y1 + y2) / 2 + rand(-12, 12), x2, y2); g.stroke(); };
    g.beginPath(); g.arc(256, 170, 106, 0, 7); g.stroke();
    wob(256, 276, 256, 400); wob(256, 310, 160, 260); wob(256, 310, 352, 250); wob(256, 400, 190, 480); wob(256, 400, 322, 480);
    g.fillStyle = '#ff4d6d'; g.font = `bold 40px ${FONT}`; g.fillText('♥', 360, 230);
    return c;
  },
};
const STYLE_NAMES = Object.keys(STYLES);

// Motiver katten maler selv i dødtid
const SUBJECTS = {
  'a sunset over the fjord': g => { const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, '#ff7e5f'); gr.addColorStop(0.55, '#feb47b'); gr.addColorStop(0.56, '#2b5876'); gr.addColorStop(1, '#4e4376'); g.fillStyle = gr; g.fillRect(0, 0, S, S); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(256, 280, 70, Math.PI, 0); g.fill(); g.fillStyle = '#3d2c5e'; g.beginPath(); g.moveTo(0, 290); g.lineTo(120, 150); g.lineTo(230, 290); g.lineTo(330, 190); g.lineTo(S, 290); g.fill(); g.strokeStyle = 'rgba(255,210,63,.6)'; g.lineWidth = 6; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(200 + i * 4, 320 + i * 28); g.lineTo(312 - i * 4, 320 + i * 28); g.stroke(); } },
  'Barkley as a superhero': g => { g.fillStyle = '#3ec1d3'; g.fillRect(0, 0, S, S); g.fillStyle = '#e63946'; g.beginPath(); g.moveTo(140, 250); g.lineTo(60, 500); g.lineTo(450, 500); g.lineTo(370, 250); g.fill(); drawDogFace(g, 256, 220, 1.25); g.fillStyle = '#ffd23f'; g.font = `bold 90px ${FONT}`; g.textAlign = 'center'; g.fillText('B', 256, 450); },
  'a fish in a suit': g => { g.fillStyle = '#a2d2ff'; g.fillRect(0, 0, S, S); g.fillStyle = '#ff9f1c'; g.beginPath(); g.ellipse(240, 260, 170, 110, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(400, 260); g.lineTo(490, 170); g.lineTo(490, 350); g.fill(); g.fillStyle = '#222'; g.beginPath(); g.moveTo(200, 160); g.lineTo(300, 160); g.lineTo(330, 360); g.lineTo(170, 360); g.fill(); g.fillStyle = '#e63946'; g.beginPath(); g.moveTo(250, 170); g.lineTo(270, 200); g.lineTo(250, 300); g.lineTo(230, 200); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(130, 230, 26, 0, 7); g.fill(); g.fillStyle = '#000'; g.beginPath(); g.arc(124, 230, 12, 0, 7); g.fill(); },
  'a self-portrait (very flattering)': g => { const gr = g.createRadialGradient(256, 256, 30, 256, 256, 360); gr.addColorStop(0, '#fff6c2'); gr.addColorStop(1, '#f4a261'); g.fillStyle = gr; g.fillRect(0, 0, S, S); drawCatFace(g, 256, 290, 1.4); g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(170, 130); g.lineTo(190, 60); g.lineTo(225, 110); g.lineTo(256, 40); g.lineTo(287, 110); g.lineTo(322, 60); g.lineTo(342, 130); g.fill(); },
  'a house on the moon': g => { g.fillStyle = '#0b1026'; g.fillRect(0, 0, S, S); g.fillStyle = '#fff'; for (let i = 0; i < 60; i++) g.fillRect(rand(0, S), rand(0, 300), 3, 3); g.fillStyle = '#bfc0c0'; g.beginPath(); g.arc(256, 640, 380, 0, 7); g.fill(); g.fillStyle = '#e63946'; g.fillRect(190, 210, 140, 110); g.fillStyle = '#8d0801'; g.beginPath(); g.moveTo(170, 215); g.lineTo(260, 140); g.lineTo(350, 215); g.fill(); g.fillStyle = '#ffd23f'; g.fillRect(220, 240, 34, 34); g.fillStyle = '#5c3d2e'; g.fillRect(272, 260, 34, 60); },
  'a hot dog with feelings': g => { g.fillStyle = '#ffe8d6'; g.fillRect(0, 0, S, S); g.fillStyle = '#c1121f'; g.beginPath(); g.ellipse(256, 270, 200, 75, -0.2, 0, 7); g.fill(); g.strokeStyle = '#ffd23f'; g.lineWidth = 10; g.beginPath(); g.moveTo(90, 300); for (let i = 0; i < 8; i++) g.lineTo(110 + i * 40, 250 + (i % 2) * 30); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(210, 250, 18, 0, 7); g.arc(290, 235, 18, 0, 7); g.fill(); g.fillStyle = '#000'; g.beginPath(); g.arc(212, 254, 8, 0, 7); g.arc(292, 239, 8, 0, 7); g.fill(); g.fillStyle = '#3ec1d3'; g.beginPath(); g.ellipse(200, 290, 7, 14, 0, 0, 7); g.fill(); },
  'the squirrel Barkley keeps seeing': g => { g.fillStyle = '#90be6d'; g.fillRect(0, 0, S, S); g.fillStyle = '#6d4c41'; g.fillRect(60, 0, 90, S); g.fillStyle = '#d4782f'; g.beginPath(); g.ellipse(330, 330, 80, 110, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(410, 220, 70, 150, 0.4, 0, 7); g.fill(); g.beginPath(); g.arc(300, 200, 60, 0, 7); g.fill(); g.fillStyle = '#000'; g.beginPath(); g.arc(285, 190, 9, 0, 7); g.fill(); g.fillStyle = '#ffd23f'; g.font = `bold 60px ${FONT}`; g.fillText('!!!', 220, 110); },
};

// ================================================================ maleren (penselstrøk-avsløring)
// Idle-malerier av TikTok-gaver (Jan 2026-12-16): katten maler gavene selv, i sin egen stil (ikke TikToks bilder).
function gStars(g, n, col = '#fff') { g.fillStyle = col; for (let i = 0; i < n; i++) { const x = rand(0, S), y = rand(0, S), r = rand(1, 3.5); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } }
function gHeart(g, x, y, s, col) { g.fillStyle = col; g.beginPath(); g.moveTo(x, y + s * 0.9); g.bezierCurveTo(x - s * 1.7, y - s * 0.3, x - s * 0.7, y - s * 1.4, x, y - s * 0.45); g.bezierCurveTo(x + s * 0.7, y - s * 1.4, x + s * 1.7, y - s * 0.3, x, y + s * 0.9); g.fill(); }
function gBill(g, x, y, rot) { g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = '#7bd389'; g.fillRect(-46, -24, 92, 48); g.strokeStyle = '#2d6a4f'; g.lineWidth = 4; g.strokeRect(-40, -18, 80, 36); g.fillStyle = '#2d6a4f'; g.font = `bold 30px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, 2); g.restore(); }
function gGlow(g, x, y, r, col) { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
const GIFT_SUBJECTS = {
  'the Money Gun gift': g => {
    const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#ffd6ec'); gr.addColorStop(1, '#ffb3c6'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 14; i++) gBill(g, rand(250, 500), rand(30, 330), rand(-0.8, 0.8));
    g.save(); g.translate(170, 330); g.rotate(-0.35);
    g.fillStyle = '#ff4fa3'; g.fillRect(-130, -50, 230, 90); g.fillStyle = '#ffd23f'; g.fillRect(100, -40, 40, 70); g.fillRect(-140, -40, 20, 70);
    g.fillStyle = '#c9184a'; g.fillRect(-90, 40, 60, 120); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(-10, 0, 22, 0, 7); g.fill();
    g.strokeStyle = '#2b1a10'; g.lineWidth = 8; g.strokeRect(-130, -50, 230, 90); g.strokeRect(-90, 40, 60, 120);
    g.restore(); gGlow(g, 330, 220, 120, 'rgba(255,255,255,.5)');
  },
  'the Galaxy gift': g => {
    g.fillStyle = '#0b0420'; g.fillRect(0, 0, S, S); gStars(g, 120);
    g.save(); g.translate(256, 256);
    for (let i = 0; i < 900; i++) { const a = i * 0.07, r = 4 + i * 0.22, arm = i % 2 ? Math.PI : 0; g.fillStyle = `hsla(${260 + i % 80},90%,${60 + (i % 3) * 10}%,.8)`; g.beginPath(); g.arc(Math.cos(a + arm) * r, Math.sin(a + arm) * r * 0.6, rand(1.5, 4.5), 0, 7); g.fill(); }
    g.restore(); gGlow(g, 256, 256, 90, 'rgba(255,230,255,.9)');
  },
  'the Rose gift': g => {
    g.fillStyle = '#fff0f3'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#2d6a4f'; g.lineWidth = 16; g.beginPath(); g.moveTo(256, 250); g.quadraticCurveTo(230, 380, 260, 500); g.stroke();
    g.fillStyle = '#52b788'; g.beginPath(); g.ellipse(210, 380, 50, 22, -0.6, 0, 7); g.fill(); g.beginPath(); g.ellipse(300, 420, 50, 22, 0.6, 0, 7); g.fill();
    for (const [r, c] of [[120, '#c9184a'], [95, '#e63946'], [70, '#ff4d6d'], [42, '#c9184a']]) { g.fillStyle = c; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + r; g.ellipse(256 + Math.cos(a) * r * 0.35, 190 + Math.sin(a) * r * 0.3, r * 0.55, r * 0.45, a, 0, 7); } g.fill(); }
  },
  'the Lion gift': g => {
    const gr = g.createRadialGradient(256, 256, 40, 256, 256, 360); gr.addColorStop(0, '#ffd23f'); gr.addColorStop(1, '#e85d04'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = '#9c4a1a'; for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2; g.beginPath(); g.ellipse(256 + Math.cos(a) * 140, 280 + Math.sin(a) * 140, 70, 40, a, 0, 7); g.fill(); }
    g.fillStyle = '#f4a261'; g.beginPath(); g.arc(256, 280, 140, 0, 7); g.fill();
    g.fillStyle = '#2b1a10'; g.beginPath(); g.arc(205, 250, 16, 0, 7); g.arc(307, 250, 16, 0, 7); g.fill();
    g.fillStyle = '#6d2e0f'; g.beginPath(); g.moveTo(230, 300); g.lineTo(282, 300); g.lineTo(256, 330); g.fill();
    g.strokeStyle = '#2b1a10'; g.lineWidth = 6; g.beginPath(); g.arc(236, 340, 20, 0.2, Math.PI - 0.2); g.arc(276, 340, 20, 0.2, Math.PI - 0.2); g.stroke();
    g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(180, 130); g.lineTo(195, 60); g.lineTo(225, 105); g.lineTo(256, 45); g.lineTo(287, 105); g.lineTo(317, 60); g.lineTo(332, 130); g.fill(); g.strokeStyle = '#9c4a1a'; g.lineWidth = 5; g.stroke();
  },
  'the Donut gift': g => {
    g.fillStyle = '#bde0fe'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#d4a373'; g.beginPath(); g.arc(256, 270, 180, 0, 7); g.fill();
    g.fillStyle = '#ff8fab'; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * Math.PI * 2, r = 150 + Math.sin(k * 2.3) * 14; g.lineTo(256 + Math.cos(a) * r, 262 + Math.sin(a) * r); } g.fill();
    g.fillStyle = '#bde0fe'; g.beginPath(); g.arc(256, 270, 60, 0, 7); g.fill();
    const cols = ['#fff', '#ffd23f', '#3ec1d3', '#7bd389', '#b388eb']; for (let i = 0; i < 60; i++) { const a = rand(0, 7), r = rand(75, 150); g.save(); g.translate(256 + Math.cos(a) * r, 262 + Math.sin(a) * r); g.rotate(rand(0, 3)); g.fillStyle = pick(cols); g.fillRect(-9, -3, 18, 6); g.restore(); }
  },
  'the Finger Heart gift': g => {
    g.fillStyle = '#ffe5ec'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 12; i++) gHeart(g, rand(30, 480), rand(30, 480), rand(10, 22), 'rgba(255,77,109,.35)');
    gHeart(g, 256, 250, 120, '#ff4d6d'); gGlow(g, 210, 180, 70, 'rgba(255,255,255,.6)');
    g.fillStyle = '#f4a261'; g.save(); g.translate(256, 420); g.rotate(-0.3); g.fillRect(-40, -80, 34, 110); g.restore(); g.save(); g.translate(270, 420); g.rotate(0.3); g.fillRect(-6, -80, 34, 110); g.restore();
  },
  'the Ice Cream gift': g => {
    g.fillStyle = '#caf0f8'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#e9c46a'; g.beginPath(); g.moveTo(170, 250); g.lineTo(342, 250); g.lineTo(256, 490); g.fill();
    g.save(); g.clip(); g.strokeStyle = '#b5838d'; g.lineWidth = 4; for (let k = -6; k <= 6; k++) { g.beginPath(); g.moveTo(256 + k * 26, 250); g.lineTo(256 + k * 26 + 120, 490); g.moveTo(256 + k * 26, 250); g.lineTo(256 + k * 26 - 120, 490); g.stroke(); } g.restore();
    for (const [x, y, c] of [[256, 140, '#ff8fab'], [205, 215, '#fff3e0'], [307, 215, '#b388eb']]) { g.fillStyle = c; g.beginPath(); g.arc(x, y, 80, 0, 7); g.fill(); }
    g.fillStyle = '#e63946'; g.beginPath(); g.arc(256, 62, 20, 0, 7); g.fill();
  },
  'the Perfume gift': g => {
    const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, '#e0aaff'); gr.addColorStop(1, '#ffc8dd'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = 'rgba(255,255,255,.75)'; roundRect(g, 156, 200, 200, 260, 40); g.fill(); g.strokeStyle = '#7b2cbf'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#c77dff'; roundRect(g, 176, 300, 160, 140, 28); g.fill();
    g.fillStyle = '#ffd23f'; g.fillRect(226, 150, 60, 52); g.fillStyle = '#7b2cbf'; g.beginPath(); g.arc(256, 120, 40, 0, 7); g.fill();
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(330 + i * 16, 110 - i * 9 + rand(-8, 8), rand(4, 9), 0, 7); g.fill(); }
  },
  'the Sports Car gift': g => {
    g.fillStyle = '#ffd166'; g.fillRect(0, 0, S, S); g.fillStyle = '#6c757d'; g.fillRect(0, 380, S, 132);
    g.fillStyle = '#fff'; for (let x = 0; x < S; x += 90) g.fillRect(x, 440, 50, 10);
    g.fillStyle = '#e63946'; g.beginPath(); g.moveTo(50, 380); g.lineTo(70, 310); g.lineTo(180, 290); g.lineTo(250, 230); g.lineTo(360, 230); g.lineTo(440, 300); g.lineTo(470, 380); g.fill();
    g.fillStyle = '#a2d2ff'; g.beginPath(); g.moveTo(205, 290); g.lineTo(260, 245); g.lineTo(350, 245); g.lineTo(400, 290); g.fill();
    for (const x of [140, 380]) { g.fillStyle = '#2b1a10'; g.beginPath(); g.arc(x, 385, 48, 0, 7); g.fill(); g.fillStyle = '#adb5bd'; g.beginPath(); g.arc(x, 385, 20, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 6; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, 270 + i * 30); g.lineTo(40, 270 + i * 30); g.stroke(); }
  },
  'the Universe gift': g => {
    g.fillStyle = '#03071e'; g.fillRect(0, 0, S, S); gStars(g, 160);
    gGlow(g, 256, 256, 200, 'rgba(123,44,191,.55)');
    for (const [x, y, r, c, ring] of [[256, 256, 80, '#ffd23f', 0], [110, 120, 40, '#3ec1d3', 1], [400, 150, 30, '#ff4d6d', 0], [380, 400, 55, '#7bd389', 1], [120, 400, 26, '#f4a261', 0]]) {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (ring) { g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 6; g.beginPath(); g.ellipse(x, y, r * 1.7, r * 0.45, -0.3, 0, 7); g.stroke(); }
    }
  },
};
Object.assign(SUBJECTS, GIFT_SUBJECTS);
const GIFT_SUBJECT_NAMES = Object.keys(GIFT_SUBJECTS);

const Painter = {
  out: mk(S, S), mask: mk(S, S), src: null, strokes: [], total: 0, drawnLen: 0, dur: 7000, t0: 0, active: false, done: true,
  tip: { x: 0, y: 0 }, color: '#e63946', frame: 'wood', reveal: 0, readable: false,
  start(src, dur = 7000) {
    this.src = src; this.dur = dur; this.t0 = now(); this.active = true; this.done = false; this.drawnLen = 0; this.reveal = 0;
    this.readable = readable(src);
    const mg = this.mask.getContext('2d'); mg.clearRect(0, 0, S, S);
    this.out.getContext('2d').clearRect(0, 0, S, S);
    // Lag sikk-sakk-strøk over hele lerretet + noen frie strøk til slutt
    const rows = 9, pts = [];
    for (let r = 0; r < rows; r++) {
      const y = (r + 0.5) * S / rows, dir = r % 2 ? -1 : 1;
      for (let i = 0; i <= 12; i++) { const x = dir > 0 ? -30 + i * (S + 60) / 12 : S + 30 - i * (S + 60) / 12; pts.push([x, y + Math.sin(i * 1.3 + r) * 18]); }
    }
    for (let i = 0; i < 6; i++) pts.push([rand(40, S - 40), rand(40, S - 40)]);
    this.strokes = pts; this.segLens = []; this.total = 0;
    for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); this.segLens.push(d); this.total += d; }
  },
  pointAt(len) {
    let acc = 0;
    for (let i = 0; i < this.segLens.length; i++) {
      if (acc + this.segLens[i] >= len) { const t = (len - acc) / this.segLens[i]; const a = this.strokes[i], b = this.strokes[i + 1]; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]; }
      acc += this.segLens[i];
    }
    return this.strokes[this.strokes.length - 1];
  },
  update(t) {
    if (!this.active) return;
    const p = clamp((t - this.t0) / this.dur, 0, 1);
    const target = this.total * (p < 1 ? Math.pow(p, 0.9) : 1);
    const mg = this.mask.getContext('2d'); mg.lineCap = 'round'; mg.lineJoin = 'round'; mg.strokeStyle = '#000'; mg.lineWidth = S / 9 * 1.55;
    mg.beginPath(); const st = this.pointAt(this.drawnLen); mg.moveTo(st[0], st[1]);
    for (let L = this.drawnLen; L <= target; L += 12) { const q = this.pointAt(L); mg.lineTo(q[0], q[1]); }
    const end = this.pointAt(target); mg.lineTo(end[0], end[1]); mg.stroke();
    this.drawnLen = target; this.tip.x = end[0]; this.tip.y = end[1];
    if (this.readable && Math.random() < 0.3) { try { const d = this.src.getContext('2d').getImageData(clamp(end[0] | 0, 0, S - 1), clamp(end[1] | 0, 0, S - 1), 1, 1).data; this.color = `rgb(${d[0]},${d[1]},${d[2]})`; } catch { /* */ } }
    const og = this.out.getContext('2d'); og.globalCompositeOperation = 'source-over'; og.clearRect(0, 0, S, S); og.drawImage(this.src, 0, 0);
    og.globalCompositeOperation = 'destination-in'; og.drawImage(this.mask, 0, 0); og.globalCompositeOperation = 'source-over';
    if (p >= 1) { this.active = false; og.clearRect(0, 0, S, S); og.drawImage(this.src, 0, 0); this.resolve?.(); }
  },
  run(src, dur) { return new Promise(r => { this.resolve = r; this.start(src, dur); }); },
  clear() { this.src = null; this.active = false; this.done = true; this.out.getContext('2d').clearRect(0, 0, S, S); },
};

// ================================================================ figurer
// Felles ansiktstegning (brukes også i selvportretter)
function drawCatFace(g, x, y, s = 1, o = {}) {
  g.save(); g.translate(x, y); g.scale(s, s);
  g.fillStyle = '#f0913a';
  g.beginPath(); g.moveTo(-95, -40); g.lineTo(-80, -150); g.lineTo(-20, -95); g.fill();
  g.beginPath(); g.moveTo(95, -40); g.lineTo(80, -150); g.lineTo(20, -95); g.fill();
  g.fillStyle = '#ffb4a2'; g.beginPath(); g.moveTo(-82, -60); g.lineTo(-75, -125); g.lineTo(-38, -92); g.fill(); g.beginPath(); g.moveTo(82, -60); g.lineTo(75, -125); g.lineTo(38, -92); g.fill();
  g.fillStyle = '#f0913a'; g.beginPath(); g.ellipse(0, 0, 118, 102, 0, 0, 7); g.fill();
  g.fillStyle = '#d9731f'; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * 70, -55, 12, 30, sx * 0.4, 0, 7); g.fill(); }
  g.beginPath(); g.ellipse(0, -80, 10, 20, 0, 0, 7); g.fill();
  g.fillStyle = '#fff3e0'; g.beginPath(); g.ellipse(0, 45, 70, 48, 0, 0, 7); g.fill();
  const mood = o.mood || 'idle', lx = o.look || 0, blink = o.blink || 0;
  for (const sx of [-1, 1]) {
    const ex = sx * 44, ey = -12;
    if (mood === 'happy' || mood === 'dance' || blink > 0.5 || mood === 'sleep') {
      g.strokeStyle = '#2b1a10'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath();
      if (mood === 'sleep' || blink > 0.5) { g.moveTo(ex - 18, ey); g.lineTo(ex + 18, ey); } else g.arc(ex, ey + 8, 18, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    } else if (mood === 'love') {
      g.fillStyle = '#ff4d6d'; g.font = `60px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('❤', ex, ey);
    } else {
      const big = mood === 'shock' ? 1.25 : 1;
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(ex, ey, 26 * big, 30 * big, 0, 0, 7); g.fill();
      g.fillStyle = '#3b7d2f'; g.beginPath(); g.ellipse(ex + lx * 8, ey + 2, 15, mood === 'shock' ? 8 : 22, 0, 0, 7); g.fill();
      g.fillStyle = '#111'; g.beginPath(); g.ellipse(ex + lx * 9, ey + 2, mood === 'shock' ? 4 : 6, mood === 'shock' ? 6 : 17, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + lx * 8 - 6, ey - 8, 5, 0, 7); g.fill();
      if (mood === 'angry') { g.strokeStyle = '#2b1a10'; g.lineWidth = 8; g.beginPath(); g.moveTo(ex - 26 * sx * -1 - 0, ey - 44); g.lineTo(ex + 22 * sx, ey - 30); g.stroke(); }
    }
  }
  g.fillStyle = '#ff6f91'; g.beginPath(); g.moveTo(-12, 22); g.lineTo(12, 22); g.lineTo(0, 36); g.fill();
  // munn
  g.strokeStyle = '#2b1a10'; g.lineWidth = 5; g.lineCap = 'round';
  const open = o.mouth || 0;
  if (open > 0.05) { g.fillStyle = '#7a1f2b'; g.beginPath(); g.ellipse(0, 58, 22, 8 + open * 22, 0, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#ff8fa3'; g.beginPath(); g.ellipse(0, 66 + open * 10, 12, 6 * open + 2, 0, 0, 7); g.fill(); }
  else if (mood === 'shock') { g.fillStyle = '#7a1f2b'; g.beginPath(); g.ellipse(0, 62, 14, 18, 0, 0, 7); g.fill(); }
  else if (mood === 'angry' || mood === 'sad') { g.beginPath(); g.arc(0, 70, 16, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
  else { g.beginPath(); g.arc(-12, 40, 12, 0.1, Math.PI - 0.3); g.stroke(); g.beginPath(); g.arc(12, 40, 12, 0.3, Math.PI - 0.1); g.stroke(); }
  // værhår
  g.strokeStyle = '#2b1a10'; g.lineWidth = 3;
  for (const sx of [-1, 1]) for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(sx * 50, 35 + i * 10); g.lineTo(sx * 130, 25 + i * 18); g.stroke(); }
  g.restore();
}
function drawDogFace(g, x, y, s = 1, o = {}) {
  g.save(); g.translate(x, y); g.scale(s, s);
  const ear = o.ear || 0;
  g.fillStyle = '#6b3e1f';
  g.save(); g.translate(-95, -50); g.rotate(0.25 + ear); g.beginPath(); g.ellipse(0, 60, 38, 90, 0, 0, 7); g.fill(); g.restore();
  g.save(); g.translate(95, -50); g.rotate(-0.25 - ear); g.beginPath(); g.ellipse(0, 60, 38, 90, 0, 0, 7); g.fill(); g.restore();
  g.fillStyle = '#b07a45'; g.beginPath(); g.ellipse(0, 0, 112, 108, 0, 0, 7); g.fill();
  g.fillStyle = '#fff8ee'; g.beginPath(); g.ellipse(0, -30, 26, 80, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(0, 50, 72, 54, 0, 0, 7); g.fill();
  g.fillStyle = '#6b3e1f'; g.beginPath(); g.ellipse(48, -18, 36, 30, 0.3, 0, 7); g.fill(); // flekk
  const mood = o.mood || 'idle', blink = o.blink || 0, lx = o.look || 0;
  for (const sx of [-1, 1]) {
    const ex = sx * 42, ey = -18;
    if (mood === 'happy' || mood === 'dance' || blink > 0.5 || mood === 'sleep') { g.strokeStyle = '#2b1a10'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); if (mood === 'sleep' || blink > 0.5) { g.moveTo(ex - 15, ey); g.lineTo(ex + 15, ey); } else g.arc(ex, ey + 8, 15, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    else if (mood === 'love') { g.font = `52px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('❤', ex, ey); }
    else { const big = mood === 'shock' ? 1.3 : 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(ex, ey, 20 * big, 0, 7); g.fill(); g.fillStyle = '#2b1a10'; g.beginPath(); g.arc(ex + lx * 6, ey + 2, mood === 'shock' ? 6 : 11, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + lx * 6 - 4, ey - 3, 4, 0, 7); g.fill(); }
  }
  if (mood === 'angry') { g.strokeStyle = '#2b1a10'; g.lineWidth = 8; g.beginPath(); g.moveTo(-62, -58); g.lineTo(-22, -44); g.moveTo(62, -58); g.lineTo(22, -44); g.stroke(); }
  g.fillStyle = '#1b1b1b'; g.beginPath(); g.ellipse(0, 22, 26, 18, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(-8, 16, 8, 4, 0, 0, 7); g.fill();
  g.strokeStyle = '#2b1a10'; g.lineWidth = 5; g.lineCap = 'round';
  const open = o.mouth || 0;
  g.beginPath(); g.moveTo(0, 40); g.lineTo(0, 55); g.stroke();
  if (open > 0.05) { g.fillStyle = '#7a1f2b'; g.beginPath(); g.ellipse(0, 70, 28, 6 + open * 24, 0, 0, 7); g.fill(); g.stroke(); }
  else { g.beginPath(); g.arc(-18, 55, 18, 0.2, Math.PI - 0.2); g.stroke(); g.beginPath(); g.arc(18, 55, 18, 0.2, Math.PI - 0.2); g.stroke(); }
  if (o.tongue || mood === 'happy' || mood === 'dance') { g.fillStyle = '#ff6f91'; g.beginPath(); g.ellipse(6, 82 + open * 14, 15, 24, 0.1, 0, 7); g.fill(); g.strokeStyle = '#d6456b'; g.lineWidth = 3; g.beginPath(); g.moveTo(6, 66 + open * 14); g.lineTo(6, 94 + open * 14); g.stroke(); }
  g.restore();
}

class Character {
  constructor(kind, x, y) {
    this.kind = kind; this.x = x; this.y = y; this.baseX = x; this.baseY = y;
    this.mood = 'idle'; this.moodUntil = 0; this.talking = false; this.text = ''; this.textUntil = 0; this.textT0 = 0;
    this.jump = 0; this.rot = 0; this.sx = 1; this.sy = 1; this.blink = 0; this.nextBlink = now() + rand(1500, 4000); this.look = 0; this.dance = false; this.zzz = false;
  }
  setMood(m, ms = 2500) { this.mood = m; this.moodUntil = now() + ms; }
  say(text) { this.text = text; this.talking = true; this.textT0 = now(); this.textUntil = now() + 999999; }
  update(t) {
    if (this.mood !== 'idle' && t > this.moodUntil && !this.zzz) this.mood = 'idle';
    if (t > this.nextBlink) { this.blink = 1; if (t > this.nextBlink + 130) { this.blink = 0; this.nextBlink = t + rand(1800, 5000); } }
    if (!this.talking && this.text && !this.textUntilSet) { this.textUntil = t + 900; this.textUntilSet = true; }
    if (this.talking) this.textUntilSet = false;
    if (this.text && t > this.textUntil) this.text = '';
  }
  mouth(t) { return this.talking ? clamp(0.25 + 0.75 * Math.abs(Math.sin(t / 75 + Math.sin(t / 230) * 2)), 0, 1) : 0; }
  async hop(h = 80, n = 1) { for (let i = 0; i < n; i++) { await tween(this, { jump: h }, 170, t => 1 - (1 - t) * (1 - t)); await tween(this, { jump: 0 }, 170, t => t * t); } }
  async spin() { await tween(this, { rot: Math.PI * 2 }, 650); this.rot = 0; }
  async flip() { const j = tween(this, { jump: 260 }, 380, t => 1 - (1 - t) * (1 - t)); await tween(this, { rot: -Math.PI }, 380); await j; const k = tween(this, { jump: 0 }, 380, t => t * t); await tween(this, { rot: -Math.PI * 2 }, 380); await k; this.rot = 0; }
  async squash() { await tween(this, { sx: 1.25, sy: 0.75 }, 120); await tween(this, { sx: 0.9, sy: 1.1 }, 140); await tween(this, { sx: 1, sy: 1 }, 160); }
}

const cat = new Character('cat', 205, 1335);
const dog = new Character('dog', 880, 1335);
cat.arm = { x: 0, y: 0, active: false };
cat.holding = null; // f.eks. '🌹'
dog.card = { show: 0, value: 0, flip: 0, gold: false };
dog.holding = null;

// ================================================================ 3D-figurer (blokkete low-poly, three.js i chars3d.js)
// ?style=2d gir de gamle 2D-figurene. Mangler WebGL, faller den automatisk tilbake til 2D.
let USE3D = false;
try { if (Q.get('style') !== '2d' && window.Chars3D) USE3D = window.Chars3D.init(W, H, Math.min(3, Number(Q.get('dpr3')) || Math.min(DPR, 2))); } catch (e) { USE3D = false; }
const R3 = { y0: 160, y1: 1620 }; // området figurene kan være i (skjermkoordinater)
function drawShadow(c) { ctx.save(); ctx.translate(c.x, c.y); ctx.scale(1, 0.25); ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.arc(0, 0, Math.max(40, 130 - c.jump * 0.3), 0, 7); ctx.fill(); ctx.restore(); }
function draw3D(kind, t) {
  const c = kind === 'cat' ? cat : dog;
  if (kind === 'cat') drawShadow(c);
  const cv = window.Chars3D.render(kind, c, t, {
    region: R3, tip: kind === 'cat' && cat.arm.active ? { x: cat.arm.x, y: cat.arm.y } : null,
    paint: Painter.active ? Painter.color : '#e63946', gavel: dog.gavel, camYaw: CAM.yaw, camPitch: CAM.pitch,
  });
  if (!cv) return false;
  const d = cv.width / W;
  ctx.drawImage(cv, 0, R3.y0 * d, W * d, (R3.y1 - R3.y0) * d, 0, R3.y0, W, R3.y1 - R3.y0);
  ctx.font = `90px ${EMOJI_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (c.holding) { ctx.save(); ctx.translate(c.x + (kind === 'cat' ? 40 : 0), c.y - c.jump - (kind === 'cat' ? 250 : 400)); ctx.rotate(kind === 'cat' ? -0.5 : 0); ctx.fillText(c.holding, 0, 0); ctx.restore(); }
  if (c.zzz) { for (let i = 0; i < 3; i++) { const p = ((t / 1400 + i / 3) % 1); ctx.globalAlpha = 1 - p; ctx.font = `bold 60px ${FONT}`; outlinedText(ctx, 'Z', c.x + 90 + p * 80, c.y - 480 - p * 160, '#fff', '#2b1a10', 8); } ctx.globalAlpha = 1; }
  return true;
}

// ================================================================ kamera
// Hele «verdenen» (atelier, staffeli, figurer) filmes av et virtuelt kamera som glir, zoomer inn og
// vipper når noe skjer. Tekst (topplinje, toppliste, bobler, bannere) står stille så den alltid kan leses.
// ?cam=0 slår det av, ?cam=0.5 halv styrke, ?cam=1.5 mer dramatisk.
const CAMK = Q.has('cam') ? clamp(Number(Q.get('cam')) || 0, 0, 2) : 1;
const CAM = { x: W / 2, y: H / 2, z: 1, r: 0, punch: 0, shot: null, yaw: 0, pitch: 0 };
function camShot(x, y, z, r = 0, ms = 1800, speed = 4) { if (CAMK) CAM.shot = { x, y, z, r, until: now() + ms, speed }; }
function camPunch(a) { if (CAMK) CAM.punch = Math.max(CAM.punch, a); }
function updateCam(t, dt) {
  let tx, ty, tz, tr, sp = 1.2;
  const sh = CAM.shot && t < CAM.shot.until ? CAM.shot : null;
  if (sh) { tx = sh.x; ty = sh.y; tz = sh.z; tr = sh.r; sp = sh.speed; }
  else {
    // rolig «håndholdt» drift + len mot den som snakker
    tx = 540 + Math.sin(t / 7000) * 30; ty = 950 + Math.cos(t / 6100) * 18; tz = 1.04 + Math.sin(t / 5200) * 0.02; tr = Math.sin(t / 8000) * 0.006;
    if (cat.arm.active) { tx = 450; ty = 900; tz = 1.08; sp = 0.9; }
    if (cat.talking && !dog.talking) { tx -= 45; tz += 0.025; }
    else if (dog.talking && !cat.talking) { tx += 55; tz += 0.025; }
  }
  // styrke: bland mot nøytral
  tx = lerp(540, tx, CAMK); ty = lerp(960, ty, CAMK); tz = lerp(1, tz, CAMK); tr = lerp(0, tr, CAMK);
  const k = 1 - Math.exp(-sp * dt);
  CAM.x += (tx - CAM.x) * k; CAM.y += (ty - CAM.y) * k; CAM.z += (tz - CAM.z) * k; CAM.r += (tr - CAM.r) * k;
  CAM.punch *= Math.exp(-5 * dt);
  CAM.yaw = -(CAM.x - 540) / 540 * 0.55; CAM.pitch = -(CAM.y - 960) / 960 * 0.35;
}
function camView() {
  const z = Math.max(1, CAM.z + CAM.punch, 1 + Math.abs(CAM.r) * 1.9);
  const hw = W / (2 * z), hh = H / (2 * z);
  return { x: clamp(CAM.x, hw, W - hw), y: clamp(CAM.y, hh, H - hh), z, r: CAM.r };
}
let camNow = { x: W / 2, y: H / 2, z: 1, r: 0 };

// ================================================================ småbevegelser (gester) i 3D
// Rent visuelt og «fyr og glem»: de venter aldri på noe, så maling og svar på kommentarer går like fort.
// ?moves=0 slår av de tilfeldige småbevegelsene, ?moves=2 gir dobbelt så mange.
const MOVES = Q.has('moves') ? clamp(Number(Q.get('moves')) || 0, 0, 3) : 1;
const GLIST = { cat: [], dog: [] };
try { if (USE3D) { GLIST.cat = window.Chars3D.gestures('cat'); GLIST.dog = window.Chars3D.gestures('dog'); } } catch { /* 2D */ }
const IDLE_G = { cat: ['wave', 'stretch', 'lickPaw', 'lookAround', 'tailFlick', 'beretTip', 'earTwitch', 'sneeze', 'yawn', 'twirl'], dog: ['scratch', 'glasses', 'sniff', 'yawn', 'gavelTwirl', 'earFlop', 'nodOff', 'wiggle', 'howl', 'tapTap'] };
function gesture(ch, name, delay = 0) {
  if (!USE3D) return;
  const g = GLIST[ch.kind].find(x => x.name === name); if (!g) return;
  const go = () => {
    ch.gesture = { name, t0: now(), dur: g.dur };
    if (ch === cat && name === 'sneeze') setTimeout(() => { burst(cat.x + 60, cat.y - 360, { n: 14, emoji: ['💨', '✨'], size: 40, speed: 10 }); fx.shake = Math.max(fx.shake, 0.2); }, g.dur * 0.6);
    if (ch === cat && name === 'blowKiss') setTimeout(() => floatUp(cat.x + 160, cat.y - 420, '💋', 4), g.dur * 0.45);
    if (ch === dog && name === 'howl') setTimeout(() => floatUp(dog.x, dog.y - 680, '🎵', 4), 300);
    if (ch === cat && name === 'beretTip' && !cat.noBeret) setTimeout(() => burst(cat.x, cat.y - 520, { n: 6, emoji: '✨', size: 30, speed: 6 }), g.dur * 0.5);
  };
  delay ? setTimeout(go, delay) : go();
}
const gBusy = ch => ch.gesture && now() - ch.gesture.t0 < ch.gesture.dur;
const lastIdleG = { cat: '', dog: '' };
setInterval(() => {
  if (!USE3D || !MOVES) return;
  for (const ch of [cat, dog]) {
    if (gBusy(ch) || ch.jump > 1 || ch.rot || ch.dance || ch.zzz || unicorn.on) continue;
    if (Math.random() > 0.11 * MOVES) continue; // ca. én småbevegelse hvert 6.–7. sekund per figur
    let opts = GLIST[ch.kind].filter(g => IDLE_G[ch.kind].includes(g.name) && g.name !== lastIdleG[ch.kind]);
    if (ch === cat && cat.arm.active) opts = opts.filter(g => g.paint);              // ikke forstyrr penselarmen
    if (ch === dog && (dog.card.show > 0.01 || Math.abs((dog.gavel ?? -0.3) + 0.3) > 0.02)) opts = opts.filter(g => !g.gavel);
    if (!opts.length) continue;
    const g = pick(opts); lastIdleG[ch.kind] = g.name; gesture(ch, g.name);
  }
}, 700);
// Gave → bevegelser (katt, hund). Spesialgaver først, ellers etter størrelse.
const GIFT_MOVES = [
  [/rose|rosa/i, 'blowKiss', 'wiggle'],
  [/heart|hjerte|finger/i, 'blowKiss', 'wiggle'],
  [/donut|doughnut|smultring/i, 'clap', 'chomp'],
  [/ice ?cream|iskrem|\bis\b/i, 'shiver', 'chomp'],
  [/perfume|parfyme/i, 'bow', 'sniff'],
  [/galaxy|galakse|star|stjerne|universe|planet/i, 'float', 'float'],
  [/lion|løve/i, 'roar', 'howl'],
  [/tiktok/i, 'dab', 'raiseRoof'],
  [/\bgg\b/i, 'clap', 'clap'],
  [/coffee|kaffe/i, 'shiver', 'shiver'],
  [/cap|lue|hat/i, 'beretTip', 'salute'],
];
const TIER_MOVES = { 1: [['wave', 'bow', 'blowKiss', 'twirl'], ['wiggle', 'salute', 'earFlop']], 2: [['clap', 'dab', 'flex'], ['clap', 'raiseRoof', 'wiggle']], 3: [['flex', 'dab', 'roar'], ['raiseRoof', 'howl']], 4: [['float', 'roar'], ['float', 'raiseRoof']] };
function giftMoves(ev, tier) {
  if (!USE3D) return;
  const sp = GIFT_MOVES.find(m => m[0].test(ev.gift || ''));
  const [c, d] = sp ? [sp[1], sp[2]] : [pick(TIER_MOVES[tier][0]), pick(TIER_MOVES[tier][1])];
  const delay = tier === 3 ? 600 : tier === 4 ? 1100 : 0; // vent til lyset er på igjen
  gesture(cat, c, delay); gesture(dog, d, delay + 250);
  if (tier >= 3) { gesture(cat, pick(TIER_MOVES[tier][0]), delay + 3300); gesture(dog, pick(TIER_MOVES[tier][1]), delay + 3500); }
}
function applyCam() { const v = camNow = camView(); ctx.translate(W / 2, H / 2); ctx.rotate(v.r); ctx.scale(v.z, v.z); ctx.translate(-v.x, -v.y); }
function camPt(x, y) { const v = camNow, dx = (x - v.x) * v.z, dy = (y - v.y) * v.z, c = Math.cos(v.r), s = Math.sin(v.r); return [W / 2 + dx * c - dy * s, H / 2 + dx * s + dy * c]; }

function drawCat(t) {
  const c = cat, bob = Math.sin(t / 420) * 6 + (c.dance ? Math.abs(Math.sin(t / 140)) * 40 : 0);
  ctx.save(); ctx.translate(c.x, c.y - c.jump); ctx.rotate(c.rot + (c.dance ? Math.sin(t / 160) * 0.12 : 0)); ctx.scale(c.sx, c.sy);
  // skygge
  ctx.save(); ctx.scale(1, 0.25); ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.arc(0, 0 + c.jump * 4, 120 - c.jump * 0.2, 0, 7); ctx.fill(); ctx.restore();
  // hale
  ctx.strokeStyle = '#f0913a'; ctx.lineWidth = 34; ctx.lineCap = 'round';
  const tw = Math.sin(t / 500) * 40;
  ctx.beginPath(); ctx.moveTo(-60, -60); ctx.bezierCurveTo(-170, -60, -150 + tw, -230, -110 + tw, -280); ctx.stroke();
  ctx.strokeStyle = '#d9731f'; ctx.lineWidth = 34; ctx.setLineDash([22, 40]); ctx.stroke(); ctx.setLineDash([]);
  // kropp
  ctx.fillStyle = '#f0913a'; ctx.beginPath(); ctx.ellipse(0, -130 - bob * 0.3, 105, 140, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff3e0'; ctx.beginPath(); ctx.ellipse(0, -110 - bob * 0.3, 62, 100, 0, 0, 7); ctx.fill();
  // kunstnerskjerf
  ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.ellipse(0, -245 - bob * 0.5, 88, 26, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(30, -240 - bob * 0.5); ctx.lineTo(70, -150); ctx.lineTo(30, -160); ctx.fill();
  // føtter
  ctx.fillStyle = '#f0913a'; ctx.beginPath(); ctx.ellipse(-50, -14, 46, 26, 0, 0, 7); ctx.ellipse(50, -14, 46, 26, 0, 0, 7); ctx.fill();
  // venstre arm (palett)
  ctx.save(); ctx.translate(-80, -190 - bob * 0.4); ctx.rotate(0.6 + Math.sin(t / 600) * 0.05);
  ctx.fillStyle = '#f0913a'; ctx.beginPath(); ctx.ellipse(0, 50, 26, 60, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#e9c46a'; ctx.beginPath(); ctx.ellipse(-10, 110, 70, 46, -0.4, 0, 7); ctx.fill(); ctx.strokeStyle = '#a0763a'; ctx.lineWidth = 4; ctx.stroke();
  for (const [dx, dy, col] of [[-50, 100, '#e63946'], [-20, 80, '#3ec1d3'], [15, 95, '#ffd23f'], [-10, 125, '#7bd389'], [-40, 130, '#b388eb']]) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(dx, dy, 11, 0, 7); ctx.fill(); }
  ctx.restore();
  // hode
  const headY = -330 - bob;
  drawCatFace(ctx, 0, headY, 1, { mood: c.mood, mouth: c.mouth(t), blink: c.blink, look: c.look });
  // baskerlue
  if (!c.noBeret) {
  ctx.save(); ctx.translate(-8, headY - 92); ctx.rotate(-0.18 + Math.sin(t / 700) * 0.03);
  ctx.fillStyle = '#7b2cbf'; ctx.beginPath(); ctx.ellipse(0, 0, 112, 40, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#5a189a'; ctx.beginPath(); ctx.ellipse(0, 14, 100, 16, 0, 0, Math.PI); ctx.fill();
  ctx.strokeStyle = '#5a189a'; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(10, -36); ctx.lineTo(18, -60); ctx.stroke();
  ctx.restore();
  }
  if (c.holding) { ctx.font = `90px ${EMOJI_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.save(); ctx.translate(0, headY + 60); ctx.rotate(-0.5); ctx.fillText(c.holding, 0, 0); ctx.restore(); }
  ctx.restore();
  // høyre arm med pensel (gummiarm til penselspissen!)
  const sh = { x: c.x + 80, y: c.y - c.jump - 200 - bob * 0.4 };
  let tip;
  if (c.arm.active) tip = { x: c.arm.x, y: c.arm.y };
  else tip = { x: sh.x + 60 + Math.sin(t / 700) * 8, y: sh.y - 150 + Math.cos(t / 600) * 10 + (c.dance ? Math.sin(t / 120) * 50 : 0) };
  const dx = tip.x - sh.x, dy = tip.y - sh.y, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
  const brushLen = Math.min(150, len * 0.5);
  const hand = { x: tip.x - Math.cos(ang) * brushLen, y: tip.y - Math.sin(ang) * brushLen };
  ctx.strokeStyle = '#f0913a'; ctx.lineWidth = 46; ctx.lineCap = 'round';
  const mid = { x: (sh.x + hand.x) / 2 + Math.sin(ang) * 40, y: (sh.y + hand.y) / 2 - Math.cos(ang) * 40 };
  ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.quadraticCurveTo(mid.x, mid.y, hand.x, hand.y); ctx.stroke();
  // pensel
  ctx.save(); ctx.translate(hand.x, hand.y); ctx.rotate(ang);
  ctx.fillStyle = '#8d5524'; roundRect(ctx, -20, -9, brushLen - 30, 18, 9); ctx.fill();
  ctx.fillStyle = '#c0c0c0'; ctx.fillRect(brushLen - 52, -12, 26, 24);
  ctx.fillStyle = Painter.active ? Painter.color : '#e63946'; ctx.beginPath(); ctx.moveTo(brushLen - 28, -14); ctx.quadraticCurveTo(brushLen + 16, -10, brushLen + 6, 0); ctx.quadraticCurveTo(brushLen + 16, 10, brushLen - 28, 14); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#f0913a'; ctx.beginPath(); ctx.arc(hand.x, hand.y, 30, 0, 7); ctx.fill();
  if (c.zzz) { ctx.font = `bold 60px ${FONT}`; ctx.fillStyle = '#fff'; for (let i = 0; i < 3; i++) { const p = ((t / 1400 + i / 3) % 1); ctx.globalAlpha = 1 - p; outlinedText(ctx, 'Z', c.x + 90 + p * 80, c.y - 460 - p * 160, '#fff', '#2b1a10', 8); } ctx.globalAlpha = 1; }
}

function drawDog(t) {
  const d = dog, bob = Math.sin(t / 380 + 1) * 5 + (d.dance ? Math.abs(Math.sin(t / 130)) * 40 : 0);
  ctx.save(); ctx.translate(d.x, d.y - d.jump); ctx.rotate(d.rot + (d.dance ? Math.sin(t / 150) * 0.15 : 0)); ctx.scale(d.sx, d.sy);
  // hale (bak pulten, logrer mer når glad)
  const wagSpeed = (d.mood === 'happy' || d.dance || d.mood === 'love') ? 70 : 260;
  ctx.strokeStyle = '#b07a45'; ctx.lineWidth = 28; ctx.lineCap = 'round';
  ctx.save(); ctx.translate(90, -300); ctx.rotate(Math.sin(t / wagSpeed) * 0.6); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(70, -40, 80, -120); ctx.stroke(); ctx.restore();
  // kropp
  ctx.fillStyle = '#b07a45'; ctx.beginPath(); ctx.ellipse(0, -310 - bob * 0.3, 110, 130, 0, 0, 7); ctx.fill();
  // dommerkappe
  ctx.fillStyle = '#1d1d2b'; ctx.beginPath(); ctx.moveTo(-115, -230); ctx.quadraticCurveTo(-120, -420 - bob * 0.3, 0, -430 - bob * 0.3); ctx.quadraticCurveTo(120, -420 - bob * 0.3, 115, -230); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(-30, -425 - bob * 0.3); ctx.lineTo(0, -360 - bob * 0.3); ctx.lineTo(30, -425 - bob * 0.3); ctx.fill();
  const headY = -500 - bob;
  // parykk (bak)
  ctx.fillStyle = '#f1f1f1';
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(sx * (105 + (i % 2) * 8), headY - 40 + i * 42, 28, 0, 7); ctx.fill(); ctx.strokeStyle = '#cfcfcf'; ctx.lineWidth = 3; ctx.stroke(); }
  drawDogFace(ctx, 0, headY, 1, { mood: d.mood, mouth: d.mouth(t), blink: d.blink, look: d.look, ear: Math.sin(t / 300) * 0.05 + (d.dance ? Math.sin(t / 120) * 0.3 : 0) });
  // parykk (topp)
  for (let i = -3; i <= 3; i++) { ctx.fillStyle = '#f7f7f7'; ctx.beginPath(); ctx.arc(i * 30, headY - 100 + Math.abs(i) * 8, 30, 0, 7); ctx.fill(); ctx.strokeStyle = '#cfcfcf'; ctx.lineWidth = 3; ctx.stroke(); }
  // briller
  ctx.strokeStyle = '#2b1a10'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(-42, headY - 18, 27, 0, 7); ctx.moveTo(69, headY - 18); ctx.arc(42, headY - 18, 27, 0, 7); ctx.moveTo(-15, headY - 22); ctx.lineTo(15, headY - 22); ctx.stroke();
  if (d.holding) { ctx.font = `90px ${EMOJI_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.holding, 0, headY + 95); }
  ctx.restore();
}

function drawDesk(t) {
  // dommerpult foran hunden
  const x = 700, y = 1080, w = 360, h = 260;
  ctx.save();
  ctx.fillStyle = '#6d3b1c'; roundRect(ctx, x - 20, y - 24, w + 40, 44, 14); ctx.fill();
  const gr = ctx.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#9c5a2c'); gr.addColorStop(1, '#7a4220');
  ctx.fillStyle = gr; ctx.fillRect(x, y + 10, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 4; ctx.strokeRect(x + 22, y + 40, w - 44, h - 70);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `bold 46px ${FONT}`; outlinedText(ctx, 'JUDGE', x + w / 2, y + 100, '#ffd23f', '#3b1d0b', 8);
  ctx.font = `bold 38px ${FONT}`; outlinedText(ctx, 'BARKLEY', x + w / 2, y + 150, '#fff', '#3b1d0b', 8);
  // klubbe (i 3D holder hunden den selv)
  if (!USE3D) {
  ctx.save(); ctx.translate(x + 300, y - 30); ctx.rotate(dog.gavel || -0.3);
  ctx.fillStyle = '#5b2e12'; ctx.fillRect(-8, -10, 16, 90); ctx.fillStyle = '#8d5524'; roundRect(ctx, -40, -40, 80, 40, 10); ctx.fill();
  ctx.restore();
  }
  ctx.restore();
  // poengkort
  const cd = dog.card;
  if (cd.show > 0.01) {
    ctx.save(); ctx.translate(dog.x - 10, 820 + (1 - cd.show) * 300); ctx.scale(Math.cos(cd.flip * Math.PI) * cd.show, cd.show); ctx.rotate(Math.sin(t / 300) * 0.04);
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
    roundRect(ctx, -120, -120, 240, 230, 24); ctx.fillStyle = cd.gold ? '#ffd23f' : '#fff'; ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.lineWidth = 10; ctx.strokeStyle = cd.value >= 7 ? '#2a9d8f' : cd.value <= 3 ? '#e63946' : '#f4a261'; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#2b1a10';
    ctx.font = `bold 140px ${FONT}`; ctx.fillText(String(cd.value), 0, -10); ctx.font = `bold 36px ${FONT}`; ctx.fillText('/ 10', 0, 80);
    ctx.restore();
  }
}

// ================================================================ bakgrunn / atelier
const bgCache = mk(W, H);
function buildBackground() {
  const g = bgCache.getContext('2d');
  const wall = g.createLinearGradient(0, 0, 0, 1200); wall.addColorStop(0, '#ffe8c7'); wall.addColorStop(1, '#ffd6a5'); g.fillStyle = wall; g.fillRect(0, 0, W, 1250);
  g.fillStyle = 'rgba(255,255,255,.18)'; for (let x = 0; x < W; x += 90) g.fillRect(x, 0, 40, 1250);
  // gulv
  const fl = g.createLinearGradient(0, 1250, 0, H); fl.addColorStop(0, '#c68b59'); fl.addColorStop(1, '#8d5a3b'); g.fillStyle = fl; g.fillRect(0, 1250, W, H - 1250);
  g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 4; for (let y = 1300; y < H; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.fillStyle = '#7a4220'; g.fillRect(0, 1240, W, 22);
  // malingsflekker på gulvet
  for (let i = 0; i < 14; i++) { g.fillStyle = pick(['#e63946', '#3ec1d3', '#ffd23f', '#7bd389', '#b388eb']); g.globalAlpha = 0.55; g.beginPath(); g.ellipse(rand(0, W), rand(1380, 1880), rand(14, 40), rand(6, 14), 0, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  // teppe
  g.fillStyle = '#e76f51'; g.beginPath(); g.ellipse(540, 1400, 480, 80, 0, 0, 7); g.fill(); g.strokeStyle = '#f4a261'; g.lineWidth = 12; g.beginPath(); g.ellipse(540, 1400, 440, 62, 0, 0, 7); g.stroke();
}

// Galleri over staffeliet
const gallery = []; // { canvas, name, score, gold }
let paintedCount = 0;
function addToGallery(src, name, score, gold, ri = 0, value = 0) {
  const c = mk(160, 160); c.getContext('2d').drawImage(src, 0, 0, 160, 160);
  gallery.unshift({ canvas: c, name, score, gold, ri, value, t0: now() }); if (gallery.length > 4) gallery.pop();
}
function drawGallery(t) {
  const y = 382, size = 120, gap = 26, n = 4, x0 = 44;
  ctx.strokeStyle = '#5b2e12'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(24, y - 12); ctx.lineTo(x0 + n * (size + gap) + 10, y - 12); ctx.stroke();
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (size + gap), gi = gallery[i];
    const sw = gi ? Math.sin(t / 900 + i) * 0.03 + (now() - gi.t0 < 1500 ? Math.sin((now() - gi.t0) / 80) * 0.15 * (1 - (now() - gi.t0) / 1500) : 0) : 0;
    ctx.save(); ctx.translate(x + size / 2, y - 12); ctx.rotate(sw);
    ctx.strokeStyle = '#5b2e12'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-40, 26); ctx.moveTo(0, 0); ctx.lineTo(40, 26); ctx.stroke();
    ctx.fillStyle = gi ? rarityColor(RARITIES[gi.ri || 0], t, i * 40) : '#8d5524'; roundRect(ctx, -size / 2 - 10, 20, size + 20, size + 20, 8); ctx.fill();
    if (gi) { ctx.drawImage(gi.canvas, -size / 2, 30, size, size); }
    else { ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(-size / 2, 30, size, size); ctx.fillStyle = '#c9a27e'; ctx.font = `bold 56px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, 30 + size / 2); }
    if (gi) { ctx.fillStyle = '#fff'; roundRect(ctx, -52, size + 22, 104, 40, 12); ctx.fill(); ctx.fillStyle = '#2b1a10'; ctx.font = `bold 24px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(`🪙${fmtValue(gi.value || 0)}`, 0, size + 43, 96); }
    ctx.restore();
  }
}

// Staffeli
const EASEL = { x: 290, y: 600, size: 420 };
const easelAnim = { s: 1, frameGold: false, nameplate: '', styleName: '' };
function drawEasel(t) {
  const { x, y, size } = EASEL;
  ctx.save();
  ctx.strokeStyle = '#7a4220'; ctx.lineWidth = 26; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + size / 2, y - 60); ctx.lineTo(x + 40, 1300); ctx.moveTo(x + size / 2, y - 60); ctx.lineTo(x + size - 40, 1300); ctx.moveTo(x + size / 2, y + size); ctx.lineTo(x + size / 2, 1260); ctx.stroke();
  ctx.fillStyle = '#7a4220'; ctx.fillRect(x - 20, y + size + 6, size + 40, 26);
  ctx.translate(x + size / 2, y + size / 2); ctx.scale(easelAnim.s, easelAnim.s); ctx.translate(-size / 2, -size / 2);
  ctx.fillStyle = easelAnim.frameGold ? '#ffd23f' : '#5b2e12'; ctx.fillRect(-16, -16, size + 32, size + 32);
  if (easelAnim.frameGold) { ctx.strokeStyle = '#e09f3e'; ctx.lineWidth = 8; ctx.strokeRect(-8, -8, size + 16, size + 16); }
  ctx.fillStyle = '#fffdf5'; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(0,0,0,.035)'; for (let i = 0; i < size; i += 8) ctx.fillRect(i, 0, 1, size);
  ctx.drawImage(Painter.out, 0, 0, size, size);
  ctx.restore();
  if (easelAnim.nameplate) {
    ctx.save(); ctx.font = `bold 32px ${FONT}`; const tw = Math.min(ctx.measureText(easelAnim.nameplate).width + 40, 440);
    ctx.fillStyle = '#ffd23f'; roundRect(ctx, x + size / 2 - tw / 2, y + size + 36, tw, 62, 14); ctx.fill(); ctx.strokeStyle = '#7a4220'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = '#2b1a10'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(easelAnim.nameplate, x + size / 2, y + size + 68, 410);
    ctx.restore();
  }
}

// Tittel, like-mål og kø
const likes = { total: 0, goal: 300, shown: 0 };
let viewers = 0;
function drawHeader(t) {
  // Ligger under TikToks egen topplinje (navn/seertall dekker ca. de øverste 230 px)
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.translate(W / 2, 296); ctx.rotate(Math.sin(t / 1200) * 0.01);
  roundRect(ctx, -500, -54, 1000, 108, 28); ctx.fillStyle = '#7b2cbf'; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.font = `bold 46px ${FONT}`; outlinedText(ctx, "MAESTRO MEOW'S STUDIO", 0, -18, '#ffd23f', '#3c096c', 9);
  let sub = 'Comment = get painted! 🎨';
  ctx.font = `bold 32px ${FONT}`; outlinedText(ctx, paintQueue.length ? '' : sub, 0, 26, '#fff', '#3c096c', 6);
  ctx.restore();
  drawNextUp(t);
}
// «NEXT UP»: viser hele køen, tre navn om gangen, og ruller videre hvert 2,5 sek
const NEXT_PAGE_MS = 2500;
function drawNextUp(t) {
  if (!paintQueue.length) return;
  const groups = []; for (const j of paintQueue) { const g = groups[groups.length - 1]; if (g && g.id === j.user.id) g.n++; else groups.push({ id: j.user.id, name: j.user.name, vip: j.vip, n: 1 }); }
  const per = 3, pages = Math.ceil(groups.length / per);
  const ph = t / NEXT_PAGE_MS, page = Math.floor(ph) % pages, k = ph - Math.floor(ph);
  // glir inn fra høyre, står stille, glir ut til venstre
  const slide = pages > 1 ? (k < 0.12 ? (1 - ease(k / 0.12)) * 1 : k > 0.88 ? -ease((k - 0.88) / 0.12) : 0) : 0;
  ctx.save(); ctx.translate(W / 2, 296); ctx.textBaseline = 'middle';
  // gul «NEXT UP»-merkelapp til venstre
  roundRect(ctx, -484, 6, 170, 42, 21); ctx.fillStyle = '#ffd23f'; ctx.fill();
  ctx.textAlign = 'center'; ctx.font = `bold 26px ${FONT}`; ctx.fillStyle = '#3c096c'; ctx.fillText('NEXT UP', -399, 28);
  // side-teller til høyre
  if (pages > 1) { ctx.textAlign = 'right'; ctx.font = `bold 24px ${FONT}`; ctx.fillStyle = '#e0c3fc'; ctx.fillText(`${page * per + 1}-${Math.min(groups.length, page * per + per)} of ${groups.length}`, 482, 28); }
  ctx.beginPath(); ctx.rect(-305, 2, pages > 1 ? 660 : 780, 52); ctx.clip();
  ctx.translate(slide * 700, 0);
  const items = groups.slice(page * per, page * per + per).map((g, i) => `${page * per + i + 1}. ${g.vip ? '⭐' : ''}${shortName(g.name).slice(0, 14)}${g.n > 1 ? ` ×${g.n}` : ''}`);
  ctx.textAlign = 'left'; let fs = 34; ctx.font = `bold ${fs}px ${FONT}`;
  const txt = items.join('   '), maxW = pages > 1 ? 650 : 770;
  while (fs > 24 && ctx.measureText(txt).width > maxW) { fs -= 2; ctx.font = `bold ${fs}px ${FONT}`; }
  outlinedText(ctx, txt, -295, 28, '#fff', '#3c096c', 6);
  ctx.restore();
}
function drawLikeBar(t) {
  likes.shown = lerp(likes.shown, likes.total, 0.08);
  const x = 140, y = 1120 + 0, w = 0; void x; void y; void w;
  // like-mål: vertikal termometer til venstre for staffeliet
  const bx = 52, by = 670, bh = 180, bw = 50;
  const p = clamp(likes.shown / likes.goal, 0, 1);
  ctx.save();
  roundRect(ctx, bx, by, bw, bh, 25); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#7a4220'; ctx.stroke();
  ctx.save(); roundRect(ctx, bx + 7, by + 7, bw - 14, bh - 14, 18); ctx.clip();
  const fh = (bh - 14) * p; const gr = ctx.createLinearGradient(0, by + bh, 0, by); gr.addColorStop(0, '#ff4d6d'); gr.addColorStop(1, '#ff8fa3'); ctx.fillStyle = gr; ctx.fillRect(bx + 7, by + bh - 7 - fh, bw - 14, fh);
  ctx.restore();
  ctx.font = `50px ${EMOJI_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('❤️', bx + bw / 2, by - 34 + Math.sin(t / 200) * 4);
  ctx.textAlign = 'left'; ctx.font = `bold 34px ${FONT}`; outlinedText(ctx, `${Math.floor(likes.shown)}`, bx + bw + 14, by + bh - 70, '#fff', '#2b1a10', 7);
  ctx.font = `bold 24px ${FONT}`; outlinedText(ctx, `goal ${likes.goal}`, bx + bw + 14, by + bh - 30, '#ffd23f', '#2b1a10', 6);
  ctx.restore();
}
const paintQueue = []; // { user, text, vip, mega }
function drawQueue() { /* køen vises nå i tittelbåndet øverst */ }

// Snakkebobler
function drawBubble(ch, t) {
  if (!ch.text) return;
  const isCat = ch.kind === 'cat';
  const age = t - ch.textT0; const s = easeOutBack(clamp(age / 260, 0, 1));
  ctx.save(); ctx.font = `bold 40px ${FONT}`;
  const maxW = 660; const lines = wrap(ctx, ch.text, maxW - 60).slice(0, 3);
  const lh = 48, h = lines.length * lh + 74, w = Math.min(maxW, Math.max(...lines.map(l => ctx.measureText(l).width)) + 70);
  const [headX, headY] = camPt(ch.x, isCat ? ch.y - ch.jump - 470 : ch.y - ch.jump - 640);
  let bx = isCat ? clamp(headX - 80, 24, W - w - 24) : clamp(headX - w + 90, 24, W - w - 24);
  let by = headY - h - 40;
  by = clamp(Math.min(by, 590 - h), 362, 9999); // over galleriet, under TikToks topplinje
  ctx.translate(bx + w / 2, by + h); ctx.scale(s, s); ctx.translate(-(bx + w / 2), -(by + h));
  ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
  ctx.fillStyle = isCat ? '#fff' : '#fffbe6';
  roundRect(ctx, bx, by, w, h, 34); ctx.fill();
  ctx.beginPath(); const tx = clamp(headX, bx + 50, bx + w - 50); ctx.moveTo(tx - 26, by + h - 4); ctx.lineTo(tx + (isCat ? 10 : -10), headY - 10); ctx.lineTo(tx + 26, by + h - 4); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.lineWidth = 6; ctx.strokeStyle = isCat ? '#7b2cbf' : '#1d1d2b'; roundRect(ctx, bx, by, w, h, 34); ctx.stroke();
  ctx.fillStyle = isCat ? '#7b2cbf' : '#1d1d2b'; ctx.font = `bold 26px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(isCat ? 'MAESTRO MEOW' : 'JUDGE BARKLEY', bx + 32, by + 32);
  ctx.fillStyle = '#2b1a10'; ctx.font = `bold 40px ${FONT}`;
  lines.forEach((l, i) => ctx.fillText(l, bx + 35, by + 76 + i * lh));
  ctx.restore();
}

// Små ambient-ting: støv i lysstrålen, flue
const motes = Array.from({ length: 40 }, () => ({ x: rand(500, 1080), y: rand(380, 1250), s: rand(2, 5), p: rand(0, 6) }));
const fly = { on: false, x: 0, y: 0, t0: 0 };
function drawAmbient(t) {
  ctx.save();
  const lg = ctx.createLinearGradient(900, 500, 500, 1300); lg.addColorStop(0, 'rgba(255,255,220,.22)'); lg.addColorStop(1, 'rgba(255,255,220,0)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.moveTo(900, 360); ctx.lineTo(1080, 360); ctx.lineTo(760, 1300); ctx.lineTo(380, 1300); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  for (const m of motes) { const y = m.y + Math.sin(t / 2000 + m.p) * 30, x = m.x + Math.cos(t / 2600 + m.p) * 20; ctx.globalAlpha = 0.3 + 0.3 * Math.sin(t / 700 + m.p); ctx.beginPath(); ctx.arc(x, y, m.s, 0, 7); ctx.fill(); }
  ctx.restore();
  if (fly.on) {
    const k = (t - fly.t0) / 1000; fly.x = 540 + Math.sin(k * 2.3) * 380 + Math.sin(k * 7) * 40; fly.y = 900 + Math.cos(k * 1.7) * 300 + Math.cos(k * 9) * 30;
    ctx.save(); ctx.translate(fly.x, fly.y); ctx.fillStyle = '#222'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 10, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(200,230,255,.8)'; const fl = Math.sin(t / 15) * 0.5; ctx.beginPath(); ctx.ellipse(-8, -10, 12, 6, -0.6 + fl, 0, 7); ctx.ellipse(8, -10, 12, 6, 0.6 - fl, 0, 7); ctx.fill(); ctx.restore();
    cat.look = clamp((fly.x - cat.x) / 300, -1, 1); dog.look = clamp((fly.x - dog.x) / 300, -1, 1);
  }
}

// Disko-modus for megagaver
let disco = 0;
function drawDisco(t) {
  if (disco <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = Math.min(1, disco) * 0.55;
  for (let i = 0; i < 6; i++) { ctx.fillStyle = `hsl(${(t / 8 + i * 60) % 360},90%,55%)`; ctx.beginPath(); const a = t / 900 + i; ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2 + Math.cos(a) * 1600, Math.sin(a) * 1600 + 900); ctx.lineTo(W / 2 + Math.cos(a + 0.25) * 1600, Math.sin(a + 0.25) * 1600 + 900); ctx.fill(); }
  ctx.restore();
  ctx.save(); ctx.translate(W / 2, 60 + Math.sin(t / 300) * 6); ctx.rotate(t / 700); ctx.fillStyle = '#ccc'; ctx.beginPath(); ctx.arc(0, 0, 50, 0, 7); ctx.fill();
  for (let i = 0; i < 16; i++) { ctx.fillStyle = i % 2 ? '#fff' : '#999'; ctx.fillRect(Math.cos(i) * 30 - 6, Math.sin(i * 1.3) * 30 - 6, 12, 12); } ctx.restore();
}

// Avstemning / gjettelek – vises på staffeliet
let poll = null;   // { q, labels, re, votes:[0,0], until, voters:Set }
let guess = null;  // { n, until, winner }
function drawPoll(t) {
  if (!poll) return;
  const x = EASEL.x, y = EASEL.y, s = EASEL.size;
  ctx.save(); ctx.fillStyle = 'rgba(255,253,245,.96)'; ctx.fillRect(x, y, s, s);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#7b2cbf'; ctx.font = `bold 40px ${FONT}`;
  ctx.fillText('POLL!', x + s / 2, y + 50);
  ctx.fillStyle = '#2b1a10'; ctx.font = `bold 30px ${FONT}`; wrap(ctx, poll.q, s - 60).forEach((l, i) => ctx.fillText(l, x + s / 2, y + 105 + i * 38));
  const tot = Math.max(1, poll.votes[0] + poll.votes[1]);
  for (let i = 0; i < 2; i++) {
    const by = y + 230 + i * 110, p = poll.votes[i] / tot;
    ctx.fillStyle = '#eee'; roundRect(ctx, x + 30, by, s - 60, 80, 20); ctx.fill();
    ctx.fillStyle = i ? '#b07a45' : '#f0913a'; roundRect(ctx, x + 30, by, Math.max(40, (s - 60) * p), 80, 20); ctx.fill();
    ctx.fillStyle = '#2b1a10'; ctx.textAlign = 'left'; ctx.font = `bold 34px ${FONT}`; ctx.fillText(`${poll.labels[i]}`, x + 50, by + 40);
    ctx.textAlign = 'right'; ctx.fillText(`${poll.votes[i]}`, x + s - 50, by + 40);
  }
  const left = Math.max(0, Math.ceil((poll.until - now()) / 1000));
  ctx.textAlign = 'center'; ctx.font = `bold 34px ${FONT}`; ctx.fillStyle = left <= 5 ? '#e63946' : '#2b1a10'; ctx.fillText(`${left}s left`, x + s / 2, y + s - 40);
  ctx.restore(); void t;
}
function drawGuess(t) {
  if (!guess) return;
  const x = EASEL.x, y = EASEL.y, s = EASEL.size;
  ctx.save(); ctx.fillStyle = 'rgba(255,253,245,.97)'; ctx.fillRect(x, y, s, s); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1d1d2b'; ctx.font = `bold 40px ${FONT}`; ctx.fillText('GUESS THE NUMBER!', x + s / 2, y + 60);
  ctx.font = `bold 30px ${FONT}`; ctx.fillText('Barkley is thinking of a', x + s / 2, y + 120); ctx.fillText('number from 1 to 10. Type it!', x + s / 2, y + 160);
  ctx.font = `bold 170px ${FONT}`; ctx.fillStyle = '#f0913a'; ctx.fillText(guess.winner ? String(guess.n) : '?', x + s / 2, y + 300 + Math.sin(t / 200) * 8);
  const left = Math.max(0, Math.ceil((guess.until - now()) / 1000));
  ctx.font = `bold 32px ${FONT}`; ctx.fillStyle = '#2b1a10'; ctx.fillText(guess.winner ? `🏆 ${shortName(guess.winner)}` : `${left}s left`, x + s / 2, y + s - 50);
  ctx.restore();
}

// Status (bare i testmodus/panel)
function drawStatus() {
  if (HOSTED && !STATE.server && !CFG.mock) { // siden ligger på nett, men finner ikke serveren på Mac-en
    ctx.save(); ctx.font = `bold 30px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const t1 = 'Looking for the server on this computer…', t2 = SERVER;
    const w = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width) + 60;
    ctx.fillStyle = 'rgba(0,0,0,.7)'; roundRect(ctx, W / 2 - w / 2, 1800, w, 96, 16); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(t1, W / 2, 1830); ctx.font = `bold 24px ${FONT}`; ctx.fillStyle = '#ffd27a'; ctx.fillText(t2, W / 2, 1868);
    ctx.restore(); return;
  }
  if (!CFG.panel && !CFG.mock) return;
  ctx.save(); ctx.font = `bold 22px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const txt = `${CFG.mock ? 'TEST MODE · ' : ''}server:${STATE.server ? 'yes' : 'no'} · AI:${STATE.ai ? 'on' : 'off'} · voice:${Voice.provider()} · TikTok:${STATE.tiktok}`;
  ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(ctx, 16, 1880, ctx.measureText(txt).width + 24, 32, 10); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(txt, 28, 1885);
  ctx.restore();
}

// ================================================================ hendelser fra TikTok
let lastChatAt = now();
let lastAnyAt = now();
const recentChats = [];      // til replikker
const paintedAt = new Map(); // id -> tid
const followBuf = [];
let lastGreet = 0;

function onEvent(ev) {
  if (!ev || !ev.type) return;
  const u = ev.user || { id: 'x', name: 'Anonym', avatar: '' };
  switch (ev.type) {
    case 'status': if (ev.tiktok) STATE.tiktok = ev.tiktok; if (ev.ai != null) STATE.ai = ev.ai; if (ev.tts) STATE.tts = ev.tts; break;
    case 'chat': {
      lastChatAt = lastAnyAt = now();
      const text = String(ev.text || '');
      if (poll) { for (let i = 0; i < 2; i++) if (poll.re[i].test(text) && !poll.voters.has(u.id)) { poll.votes[i]++; poll.voters.add(u.id); floatUp(EASEL.x + EASEL.size / 2, EASEL.y + 300, i ? '🐶' : '🐱', 1); } }
      if (guess && !guess.winner) { const m = text.match(/\b(10|[1-9])\b/); if (m && Number(m[1]) === guess.n) guess.winner = u.name, guess.winnerUser = u; }
      // inn i malekøen (ikke samme person for ofte)
      const last = paintedAt.has(u.id) ? paintedAt.get(u.id) : -Infinity;
      const queued = paintQueue.some(j => j.user.id === u.id);
      // Ber de om det («paint me», «me», ønsker), males de igjen etter bare 30 sek. Ellers etter CFG.again minutter.
      const w0 = parseWishes(text), asks = /\b(paint|draw)\b|^\s*me\s*[!.]*\s*$|\bme\s*(pls|please|plz|next)\b/i.test(text) || !!(w0.style || w0.color || w0.extras.length);
      const cool = asks ? 30000 : CFG.again * 60000;
      if (!queued && now() - last > cool && paintQueue.length < 40) paintQueue.push({ user: u, text });
      else if (queued) { const w = parseWishes(text); if (w.style || w.color || w.extras.length) for (const j of paintQueue) if (j.user.id === u.id) j.text = text; }
      recentChats.push({ user: u, text, at: now() }); if (recentChats.length > 6) recentChats.shift();
      if (/\b(paint me|draw me)\b/i.test(text)) floatUp(cat.x, cat.y - 500, '🎨', 2);
      break;
    }
    case 'gift': lastAnyAt = now(); handleGiftVisual(ev); giftQueue.push(ev); break;
    case 'follow':
      lastAnyAt = now(); 
      burst(dog.x, dog.y - 600, { n: 20, emoji: ['🐾', '🦴', '💚'], size: 50, speed: 12 }); dog.setMood('happy', 2500); dog.hop(60, 2);
      gesture(dog, pick(['salute', 'wiggle', 'earFlop']), 700); if (Math.random() < 0.5) gesture(cat, 'wave', 300);
      followBuf.push(u); break;
    case 'share':
      lastAnyAt = now(); cat.setMood('love', 2500); burst(cat.x, cat.y - 450, { n: 20, emoji: ['✨', '📣', '⭐'], size: 46 }); if (!cat.arm.active) gesture(cat, pick(['bow', 'blowKiss']));
      shareBuf.push(u); break;
    case 'like': {
      const n = clamp(Number(ev.count) || 1, 1, 15);
      likes.total += Number(ev.count) || 1;
      for (let i = 0; i < Math.min(n, 6); i++) floatUp(rand(880, 1040), 1700, pick(['❤️', '💖', '💗', '💕']), 1);
      break;
    }
    case 'join':
      // (hilsen fjernet: kommentaren leses og besvares i stedet)
      break;
    case 'viewers': viewers = ev.count || 0; break;
  }
}
const shareBuf = [];
const giftQueue = [];

// ================================================================ gaver
function tierOf(ev) { const tot = (ev.diamonds || 1) * (ev.count || 1); return tot >= 1000 ? 4 : tot >= 100 ? 3 : tot >= 5 ? 2 : 1; }
// Egne reaksjoner per gave (navn på engelsk/norsk – TikTok sender ofte engelske navn)
const GIFT_SPECIAL = [
  { re: /rose|rosa/i, emoji: '🌹', fx: () => { cat.holding = '🌹'; setTimeout(() => (cat.holding = null), 6000); cat.setMood('love', 3000); }, cat: 'A rose! Now I am a true romantic artist.', dog: 'Can I eat it? No? Fine.' },
  { re: /heart|hjerte|finger/i, emoji: '💖', fx: () => { cat.setMood('love', 2500); dog.setMood('love', 2500); }, cat: 'Hearts! My artist heart is pounding!', dog: 'I am wagging so hard the desk is shaking!' },
  { re: /donut|doughnut|smultring/i, emoji: '🍩', fx: () => { dog.holding = '🍩'; dog.setMood('happy', 3000); setTimeout(() => (dog.holding = null), 3500); }, cat: 'A donut! Barkley, don\u2019t…', dog: 'Mmm. What donut?' },
  { re: /ice ?cream|iskrem|\bis\b/i, emoji: '🍦', fx: () => { cat.setMood('shock', 2000); }, cat: 'Ice cream! Oh no, brain freeze!', dog: 'I will finish it for you.' },
  { re: /perfume|parfyme/i, emoji: '💐', fx: () => { dog.setMood('shock', 1500); setTimeout(() => dog.squash(), 600); }, cat: 'Perfume! Now the studio smells like Paris.', dog: 'Ah… ah… ACHOO!' },
  { re: /galaxy|galakse|star|stjerne/i, emoji: '🌌', fx: () => rain(['⭐', '✨', '🌟'], 50), cat: 'Stars! I am a cosmic genius!', dog: 'I will paint a star with my tail.' },
  { re: /lion|løve/i, emoji: '🦁', fx: () => { cat.setMood('angry', 2000); cat.squash(); }, cat: 'RAAAWR! Behold, the king of art!', dog: 'That was a very small lion.' },
  { re: /tiktok/i, emoji: '🎵', fx: () => { cat.spin(); dog.spin(); }, cat: 'We dance for you!', dog: 'I am spinning! I am spinning!' },
  { re: /\bgg\b/i, emoji: '🎮', fx: () => {}, cat: 'GG! Good game, good gift!', dog: 'Great gift, great guy!' },
  { re: /coffee|kaffe/i, emoji: '☕', fx: () => { cat.setMood('shock', 1500); cat.hop(100, 3); }, cat: 'Coffee! Now I paint twice as fast!', dog: 'He is never sleeping again.' },
  { re: /cap|lue|hat/i, emoji: '🧢', fx: () => {}, cat: 'A new hat! Almost as nice as my beret.', dog: 'It fits right over my wig!' },
];
// Gaveeffekter: hvert nivå får større romristing, blink og lys enn det forrige
function quake(n, every, strength) { for (let i = 0; i < n; i++) setTimeout(() => (fx.shake = Math.max(fx.shake, strength)), i * every); }
function strobe(colors, n, every, power = 0.7) { for (let i = 0; i < n; i++) setTimeout(() => { fx.flash = Math.max(fx.flash, power); fx.flashColor = colors[i % colors.length]; }, i * every); }
function handleGiftVisual(ev) {
  const tier = tierOf(ev);
  giftMoves(ev, tier);
  // kamera: liten dunk for små gaver, vipp og sveip for store
  if (tier === 1) camPunch(0.04);
  else if (tier === 2) { camPunch(0.07); camShot(380, 980, 1.12, -0.012, 1200, 5); }
  else if (tier === 3) { camPunch(0.1); camShot(540, 940, 1.14, 0.035, 1600, 6); }
  else { camPunch(0.16); camShot(300, 950, 1.18, -0.04, 900, 7); setTimeout(() => camShot(800, 950, 1.18, 0.04, 900, 7), 900); setTimeout(() => camShot(540, 980, 1.0, 0, 2500, 2.5), 1800); }
  const sp = GIFT_SPECIAL.find(s => s.re.test(ev.gift || ''));
  const em = sp?.emoji || '🎁';
  if (tier === 1) { // lite dunk, rosa blink
    burst(cat.x + 150, 1100, { n: 14, emoji: [em, '💖', '✨'], size: 54, speed: 11 });
    fx.shake = Math.max(fx.shake, 0.25); fx.flash = Math.max(fx.flash, 0.22); fx.flashColor = '#ffb3c6'; cat.hop(30);
  }
  if (tier === 2) { // dobbelt dunk, oransje blink, lysstråler og to lyskastere
    burst(W / 2, 900, { n: 60 }); burst(W / 2, 900, { n: 12, emoji: em, size: 70 });
    quake(2, 350, 0.5); strobe(['#ffb347', '#fff'], 2, 300, 0.45);
    fx.beams = Math.max(fx.beams, 2.5); fx.beamColor = '#ffb347'; fx.rainbow = false;
    spotlights(2, 3, ['#ffd23f', '#ff8500']);
  }
  if (tier === 3) { // kort lys-av, så rødt/hvitt stroboskop, jordskjelv, fire lyskastere og litt disko
    blackout(0.6);
    setTimeout(() => {
      strobe(['#ff2a2a', '#fff'], 5, 140, 0.75); quake(5, 300, 0.9);
      fx.beams = Math.max(fx.beams, 4); fx.beamColor = '#ff6b6b'; fx.rainbow = false;
      spotlights(4, 5, ['#ff2a2a', '#ffd23f', '#fff', '#ff7ab6']); disco = Math.max(disco, 3);
      for (let i = 0; i < 4; i++) setTimeout(() => burst(rand(150, 930), rand(600, 1100), { n: 70, speed: 20 }), i * 300); rain(em, 30);
      cat.hop(80, 2);
    }, 600);
  }
  if (tier === 4) { // helt mørkt, så regnbue-stroboskop, kraftig jordskjelv, seks lyskastere, disko og regnbuestråler
    blackout(1.1);
    setTimeout(() => {
      strobe(['#ff2a2a', '#ffd23f', '#3ec1d3', '#7bd389', '#b388eb', '#fff'], 12, 120, 0.85); quake(9, 280, 1.5);
      fx.beams = Math.max(fx.beams, 7); fx.rainbow = true;
      spotlights(6, 8, ['#ff2a2a', '#ffd23f', '#3ec1d3', '#7bd389', '#b388eb', '#ff7ab6']); disco = Math.max(disco, 8);
      rain(['💰', '💎', em, '⭐'], 120); for (let i = 0; i < 8; i++) setTimeout(() => burst(rand(100, 980), rand(500, 1200), { n: 80, speed: 22 }), i * 350);
      cat.hop(120, 3);
    }, 1100);
  }
  sp?.fx?.();
}
// Rommet blir mørkt et øyeblikk før det smeller
let dark = 0, darkMax = 1;
function blackout(sec) { dark = darkMax = sec; }
function drawDark() { if (dark <= 0) return; const p = dark / darkMax; ctx.save(); ctx.globalAlpha = 0.78 * Math.min(1, p * 4); ctx.fillStyle = '#05030a'; ctx.fillRect(-50, -50, W + 100, H + 100); ctx.restore(); }
// Lyskastere som sveiper fra taket
let spots = [];
function spotlights(n, sec, colors) { spots = []; for (let i = 0; i < n; i++) spots.push({ x: (W / (n + 1)) * (i + 1), color: colors[i % colors.length], ph: rand(0, 6), sp: rand(0.8, 1.4), until: now() + sec * 1000, sec }); }
function drawSpots(t) {
  spots = spots.filter(s => t < s.until); if (!spots.length) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const s of spots) {
    const left = (s.until - t) / 1000, a = Math.min(1, left / 0.6, (s.sec - left) / 0.3) * 0.32;
    const ang = Math.sin(t / 600 * s.sp + s.ph) * 0.55, len = 1500, wid = 0.16;
    const g = ctx.createRadialGradient(s.x, 220, 10, s.x, 220, len); g.addColorStop(0, s.color); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(s.x, 220);
    ctx.lineTo(s.x + Math.sin(ang - wid) * len, 220 + Math.cos(ang - wid) * len); ctx.lineTo(s.x + Math.sin(ang + wid) * len, 220 + Math.cos(ang + wid) * len); ctx.fill();
    ctx.globalAlpha = Math.min(1, a * 3); ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(s.x, 220, 16, 0, 7); ctx.fill();
  }
  ctx.restore();
}
// ---------------------------------------------------------------- vitser om brukernavn (når AI er av eller treg)
const FOOD = /(pizza|taco|burger|potato|banana|cheese|noodle|toast|cookie|nugget|sushi|pasta|donut|cake|fries|bacon|sausage|pickle|avocado|waffle|pancake|muffin|bean)/i;
function nameJoke(raw) {
  const n = String(raw || ''); const name = shortName(n); const low = n.toLowerCase();
  const opts = [];
  const food = low.match(FOOD); if (food) opts.push(['dog', `${name}? With ${food[1]} in the name? I am drooling on the desk now.`], ['cat', `${name}! Barkley, stop licking the screen. It is just a name with ${food[1]} in it.`]);
  if (/(cat|kitty|meow|kitten)/.test(low)) opts.push(['cat', `${name}! A fellow cat! Finally someone in this chat with taste.`], ['dog', `${name}? Oh no. Another cat. They are multiplying.`]);
  if (/(dog|puppy|woof|doggo|pup)/.test(low)) opts.push(['dog', `${name}! One of us! One of us! Woof!`]);
  if (/(king|queen|lord|boss|prince|princess|emperor|god)/.test(low)) opts.push(['cat', `${name}? Your majesty! Barkley, bow down!`], ['dog', `All rise for ${name}! The court bows to royalty.`]);
  if (/(official|real|the_?real|original)/.test(low)) opts.push(['dog', `${name}, the REAL one? Not a fake? The court is relieved.`]);
  if (/^user\d{5,}/.test(low)) opts.push(['cat', `${name}! A mysterious agent with a secret number name. Your secret is safe with me.`], ['dog', `${name}… so many numbers. Is that a name or a phone number?`]);
  else { const yr = n.match(/(19[5-9]\d|20[0-2]\d)/); if (yr) opts.push(['cat', `${name}! ${yr[1]}? A classic vintage. Like a fine painting.`]); else if (/\d{4,}/.test(n)) opts.push(['dog', `${name}… were all the other numbers already taken?`]); }
  if (/^(x+_|xx)/i.test(n) && /(_x+|xx)$/i.test(n)) opts.push(['cat', `${name}! A name with armor on both sides! Very dramatic. I approve.`]);
  if (/(gamer|gaming|pro|noob|gg|fortnite|roblox|minecraft)/.test(low)) opts.push(['dog', `${name}! A gamer! Do you have a respawn button? Asking for the cat.`]);
  if (/(sleep|tired|lazy|sloth|nap)/.test(low)) opts.push(['cat', `${name}? Finally someone who understands my sixteen-hour naps.`]);
  if (/(ninja|shadow|dark|ghost|spooky)/.test(low)) opts.push(['dog', `${name}! So mysterious! I did not even hear you arrive. Woof!`]);
  if (/(sun|star|moon|sky|galaxy)/.test(low)) opts.push(['cat', `${name}? A celestial name! I shall paint you among the stars.`]);
  if (n.length > 20) opts.push(['cat', `${name}… I am still reading your name. Barkley, wake me when I am done.`]);
  if ((n.match(/[._]/g) || []).length >= 3) opts.push(['dog', `${name}, so many dots and lines! It looks like my paw prints after a bath.`]);
  return opts.length ? pick(opts) : null;
}

async function actGift(ev) {
  const tier = tierOf(ev), name = shortName(ev.user?.name), sp = GIFT_SPECIAL.find(s => s.re.test(ev.gift || ''));
  const vars = { name, gift: ev.gift, n: ev.count };
  const aiP = tier >= 1 ? ai('gift', { user: name, gift: ev.gift, count: ev.count, diamonds: ev.diamonds, tier: ['', 'small', 'medium', 'big', 'MEGA'][tier] }, 4500) : Promise.resolve(null);
  { // gaver gir flere malerier – de går foran i køen
    const n = paintingsForGift(ev); const mine = paintQueue.filter(j => j.user.id === ev.user.id).length;
    const add = Math.max(0, Math.min(n, 8 - mine)); const gi = paintQueue.findIndex(j => !j.vip); const at = gi < 0 ? paintQueue.length : gi;
    for (let k = 0; k < add; k++) paintQueue.splice(at, 0, { user: ev.user, text: '', vip: true, mega: tier === 4 && k === 0 });
    if (add > 1) setTimeout(() => sayGift('cat', `${name} gets ${add} more paintings in the queue!`), 200);
  }
  const joke = nameJoke(ev.user?.name);
  // Takk med en gang (ingen venting på AI), så eventuelt én AI-replikk etterpå
  if (tier === 1) cat.hop(40); else cat.dance = dog.dance = true;
  const first = tier === 1 ? (sp && Math.random() < 0.6 ? sp.cat : line('cat.thanksSmall', vars)) : tier === 2 ? (sp ? sp.cat : line('cat.thanksSmall', vars)) : tier === 3 ? line('cat.thanksBig', vars) : line('cat.thanksMega', vars);
  const p1 = sayGift('cat', first); lastGiftMention = now();
  if (tier >= 3) dog.flip();
  const r = await Promise.race([aiP, wait(tier === 1 ? 2500 : 4500).then(() => null)]);
  await p1;
  if (r?.lines?.length) { const l = r.lines.find(x => x.who === 'dog') || r.lines[r.lines.length - 1]; await sayGift(l.who, l.text); }
  else if (tier === 1) { if (joke) await sayGift(joke[0], joke[1]); else if (sp && Math.random() < 0.5) await sayGift('dog', sp.dog); }
  else { await sayGift('dog', tier === 2 ? (sp ? sp.dog : line('dog.giftSmall', vars)) : tier === 3 ? line('dog.giftBig', vars) : line('dog.giftMega', vars)); if (joke) await sayGift(joke[0], joke[1]); }
  if (tier === 4) await dog.flip();
  cat.dance = dog.dance = false;
}
async function likeGoalHit(goal) {
  showBanner(`${goal} LIKES!`, 'Like goal reached!', '#ff4d6d', 3000, '❤️');
  rain(['❤️', '💖', '💗'], 60);
  say('dog', line('dog.likesGoal'), { urgent: true }).then(() => dog.flip());
}

// ================================================================ sjeldenhet, taksering og topplisten
// Alt er på liksom: «Mjau-mynter» har ingen verdi utenfor sendingen og kan ikke tas ut.
// Sjeldenheten er helt tilfeldig og LIK for alle – gaver gir flere malerier, ikke bedre odds.
// Odds (lik for alle, gaver endrer dem ikke): Common 30 %, Uncommon 28 %, Rare 20 %, Epic 12 %, Legendary 7 %, Mythic 3 %
const RARITIES = [
  { name: 'COMMON',      color: '#9aa5b1', w: 30,  min: 10,    max: 60,     emoji: '🪨' },
  { name: 'UNCOMMON',     color: '#38b000', w: 28,  min: 80,    max: 300,    emoji: '🍀' },
  { name: 'RARE',     color: '#3a86ff', w: 20,  min: 400,   max: 1200,   emoji: '💠' },
  { name: 'EPIC',       color: '#9d4edd', w: 12,  min: 1500,  max: 5000,   emoji: '🔮' },
  { name: 'LEGENDARY', color: '#ffbe0b', w: 7,   min: 8000,  max: 25000,  emoji: '👑' },
  { name: 'MYTHIC',      color: 'rainbow', w: 3,   min: 50000, max: 150000, emoji: '🌈' },
];
let forceRarity = null;
function rollRarity() {
  if (forceRarity != null) { const f = forceRarity; forceRarity = null; return f; }
  if (Q.has('rarity')) return clamp(Number(Q.get('rarity')), 0, 5);
  const sum = RARITIES.reduce((s, r) => s + r.w, 0); let x = Math.random() * sum;
  for (let i = 0; i < RARITIES.length; i++) { x -= RARITIES[i].w; if (x <= 0) return i; }
  return 0;
}
const rarityColor = (r, t = now(), off = 0) => r.color === 'rainbow' ? `hsl(${(t / 4 + off) % 360},95%,60%)` : r.color;
const fmtValue = v => v >= 10000 ? (v / 1000).toFixed(v >= 100000 ? 0 : 1).replace('.', ',') + 'k' : String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const valueFor = i => { const r = RARITIES[i]; return Math.round(rand(r.min, r.max) / 10) * 10; };

// Skjermeffekter
const fx = { shake: 0, flash: 0, flashColor: '#fff', beams: 0, beamColor: '#fff', rainbow: false };
function applyShake() { if (fx.shake > 0) ctx.translate(rand(-1, 1) * fx.shake * 18, rand(-1, 1) * fx.shake * 18); }
function drawBeams(t) {
  if (fx.beams <= 0) return;
  const cx = EASEL.x + EASEL.size / 2, cy = EASEL.y + EASEL.size / 2;
  ctx.save(); ctx.globalAlpha = Math.min(1, fx.beams) * 0.55; ctx.translate(cx, cy); ctx.rotate(t / 1500);
  for (let i = 0; i < 16; i++) { ctx.fillStyle = fx.rainbow ? `hsl(${(i * 22 + t / 5) % 360},95%,60%)` : fx.beamColor; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 1500, i * Math.PI / 8, i * Math.PI / 8 + 0.12); ctx.fill(); }
  ctx.restore();
}
function drawFlash() { if (fx.flash <= 0) return; ctx.save(); ctx.globalAlpha = clamp(fx.flash, 0, 1); ctx.fillStyle = fx.flashColor; ctx.fillRect(0, 0, W, H); ctx.restore(); }

// Takserings-avsløring på staffeliet
let reveal = null; // { i, shownI, value, shownValue, t0, done }
function drawReveal(t) {
  if (!reveal) return;
  const r = RARITIES[reveal.shownI], i = reveal.done ? reveal.i : 0;
  const x = EASEL.x, y = EASEL.y, s = EASEL.size;
  // Ramme: vanlig = ingen, uvanlig = tynn, sjelden+ = glødende og pulserende
  if (reveal.done && i >= 1) {
    ctx.save(); ctx.lineWidth = i === 1 ? 8 : 16 + i * 3 + Math.sin(t / 120) * (i - 1) * 2; ctx.strokeStyle = rarityColor(r, t);
    if (i >= 2) { ctx.shadowColor = rarityColor(r, t); ctx.shadowBlur = 14 + i * 12; }
    ctx.strokeRect(x - 20, y - 20, s + 40, s + 40); ctx.restore();
  }
  // Glitter rundt rammen – mer for hvert nivå
  if (reveal.done) {
    const rate = [0, 0.25, 0.6, 1.2, 2.2, 4][i];
    for (let k = 0; k < Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0); k++) {
      const side = Math.random() * 4 | 0, u = Math.random();
      const px = side === 0 ? x - 20 + u * (s + 40) : side === 1 ? x + s + 20 : side === 2 ? x - 20 + u * (s + 40) : x - 20;
      const py = side === 0 ? y - 20 : side === 1 ? y - 20 + u * (s + 40) : side === 2 ? y + s + 20 : y - 20 + u * (s + 40);
      particles.push({ x: px, y: py, vx: rand(-1.5, 1.5), vy: rand(-2.5, 0.5), g: 0.02, life: 1.1, age: 0, emoji: i >= 4 ? pick(['✨', '⭐', i === 5 ? '🌈' : '🪙']) : '✨', color: '#fff', size: 18 + i * 6, rot: 0, vr: 0 });
    }
  }
  // Skilt: vanlig = bare liten grå tekst; jo sjeldnere, jo større og villere
  const pop = reveal.done ? easeOutBack(clamp((t - reveal.doneAt) / 400, 0, 1)) : 1;
  ctx.save(); ctx.translate(x + s / 2, y + 70);
  const wob = reveal.done ? Math.sin(t / 150) * 0.025 * i : 0;
  ctx.scale(pop * (1 + wob), pop); ctx.rotate(reveal.done ? Math.sin(t / 300) * 0.012 * i : rand(-0.02, 0.02));
  const size = reveal.done ? [40, 50, 58, 64, 70, 76][i] : 50;
  ctx.font = `bold ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const label = (reveal.done && i >= 1 ? r.emoji + ' ' : '') + r.name + (reveal.done && i >= 1 ? ' ' + r.emoji : '');
  const w = ctx.measureText(label).width + 60;
  if (!reveal.done || i >= 1) { roundRect(ctx, -w / 2, -size * 0.85, w, size * 1.7, 26); ctx.fillStyle = 'rgba(20,12,8,.88)'; ctx.fill(); if (i >= 2 || !reveal.done) { ctx.lineWidth = 6; ctx.strokeStyle = rarityColor(r, t, 120); ctx.stroke(); } }
  if (r.color === 'rainbow') { let xx = -ctx.measureText(label).width / 2; ctx.textAlign = 'left'; [...label].forEach((ch, k) => { outlinedText(ctx, ch, xx, 2, rarityColor(r, t, k * 25), '#000', 8); xx += ctx.measureText(ch).width; }); }
  else outlinedText(ctx, label, 0, 2, reveal.done && i === 0 ? '#e6e9ee' : r.color, '#000', 7);
  ctx.restore();
  if (reveal.done) {
    reveal.shownValue = lerp(reveal.shownValue, reveal.value, 0.07);
    ctx.save(); ctx.translate(x + s / 2, y + s - 60); ctx.font = `bold ${i === 0 ? 36 : 46}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const vt = `🪙 ${fmtValue(reveal.shownValue)} coins`; const vw = Math.min(ctx.measureText(vt).width + 44, s + 40);
    roundRect(ctx, -vw / 2, -38, vw, 76, 22); ctx.fillStyle = 'rgba(20,12,8,.85)'; ctx.fill();
    outlinedText(ctx, vt, 0, 2, i === 0 ? '#e6e9ee' : '#ffd23f', '#000', 6); ctx.restore();
  }
}

// Enhjørningen (bare ved MYTISK)
const unicorn = { on: false, x: -400, y: 1000, flip: 1, rot: 0, jump: 0, beret: false, trail: [], beam: 0 };
function drawUnicorn(t) {
  if (!unicorn.on) return;
  const u = unicorn;
  u.trail.push({ x: u.x, y: u.y - u.jump }); if (u.trail.length > 40) u.trail.shift();
  const cols = ['#ff595e', '#ff924c', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93'];
  ctx.save(); ctx.lineCap = 'round'; ctx.globalAlpha = 0.85;
  cols.forEach((c, k) => { ctx.strokeStyle = c; ctx.lineWidth = 14; ctx.beginPath(); u.trail.forEach((p, j) => { const yy = p.y - 40 + k * 14; j ? ctx.lineTo(p.x - u.flip * 90, yy) : ctx.moveTo(p.x - u.flip * 90, yy); }); ctx.stroke(); });
  ctx.restore();
  if (u.beam > 0) { // regnbuestråle fra hornet til maleriet
    const hx = u.x + u.flip * 90, hy = u.y - u.jump - 150, tx = EASEL.x + EASEL.size / 2, ty = EASEL.y + EASEL.size / 2;
    ctx.save(); ctx.globalAlpha = Math.min(1, u.beam); ctx.lineCap = 'round';
    cols.forEach((c, k) => { ctx.strokeStyle = c; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(hx, hy + (k - 3) * 6); ctx.quadraticCurveTo((hx + tx) / 2, Math.min(hy, ty) - 260, tx, ty + (k - 3) * 10); ctx.stroke(); });
    ctx.restore();
  }
  const gallop = Math.abs(Math.sin(t / 90)) * 30;
  ctx.save(); ctx.translate(u.x, u.y - u.jump - gallop); ctx.rotate(u.rot); ctx.scale(-u.flip, 1);
  ctx.font = `300px ${EMOJI_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🦄', 0, 0);
  if (u.beret) { ctx.fillStyle = '#7b2cbf'; ctx.beginPath(); ctx.ellipse(-10, -150, 80, 28, 0.3, 0, 7); ctx.fill(); }
  ctx.restore();
}
async function unicornShow() {
  const u = unicorn; Object.assign(u, { on: true, x: -350, y: 1000, flip: 1, rot: 0, jump: 0, beret: false, trail: [], beam: 0 });
  camShot(540, 1000, 1.0, 0, 7500, 2.5); // vid: få med hele enhjørningen
  await tween(u, { x: 540 }, 1400, t => t);
  say('dog', 'Is that… a UNICORN?!', { urgent: true }); dog.setMood('shock', 3000); cat.setMood('shock', 3000);
  await tween(u, { jump: 320 }, 420, t => 1 - (1 - t) * (1 - t)); const sp = tween(u, { rot: Math.PI * 2 }, 700); await tween(u, { jump: 0 }, 420, t => t * t); await sp; u.rot = 0;
  burst(u.x, u.y, { n: 60, emoji: ['🌈', '✨', '💖'], size: 50, speed: 18 });
  u.beam = 1.6; window.SFX?.magic(); fx.flash = 0.6; fx.flashColor = '#fff'; await wait(1300); u.beam = 0;
  u.flip = -1; await tween(u, { x: cat.x + 60 }, 700); // stjeler baskerluen
  cat.noBeret = true; u.beret = true; window.SFX?.whoosh(); burst(cat.x, cat.y - 450, { n: 20, emoji: '💨', size: 50 });
  say('cat', 'MY BERET! Come back here!', { urgent: true }); cat.setMood('angry', 3000);
  u.flip = 1; await tween(u, { x: 1400 }, 1500, t => t * t);
  u.on = false;
  setTimeout(async () => { cat.noBeret = false; burst(cat.x, cat.y - 450, { n: 14, emoji: '✨', size: 40 }); }, 2500);
}

async function revealRarity(i, value) {
  reveal = { i, shownI: 0, value, shownValue: 0, t0: now(), done: false, doneAt: 0 };
  // «Spinner» gjennom nivåene og bremser opp – lenger spenning jo sjeldnere
  const steps = 6 + i * 4; let k = 0;
  dog.look = -1; dog.setMood('shock', 2000);
  window.SFX?.spinStart();
  camShot(EASEL.x + EASEL.size / 2, EASEL.y + EASEL.size / 2 + 40, 1.22, 0, 9000, 1.1); // spenning: tett på maleriet
  for (let n = 0; n < steps; n++) {
    k = n >= steps - 1 ? i : (n % (Math.min(RARITIES.length, i + 3)));
    reveal.shownI = k; window.SFX?.spinTick(n / steps); await wait(45 + Math.pow(n / steps, 3) * 260);
  }
  reveal.shownI = i; reveal.done = true; reveal.doneAt = now();
  window.SFX?.reveal(i);
  // kamera etter sjeldenhet: Common glir rolig ut, jo sjeldnere jo mer dramatikk
  if (i === 0) camShot(560, 980, 1.02, 0, 1400, 2);
  else if (i <= 2) { camPunch(0.03 + i * 0.03); camShot(540, 940, 1.06 + i * 0.02, 0, 1500, 3); }
  else { camPunch(0.12 + (i - 3) * 0.05); camShot(540, 960, 1.04, (Math.random() < 0.5 ? -1 : 1) * 0.03 * (i - 2), 1800, 6); if (i >= 4) setTimeout(() => camShot(560, 980, 1.0, 0, 2500, 2), 1600); }
  const cx = EASEL.x + EASEL.size / 2, cy = EASEL.y + EASEL.size / 2;
  // Hvert nivå legger til litt mer enn det forrige
  if (i === 0) { cat.setMood('sad', 1800); }                                                   // bare tekst
  if (i >= 1) burst(cx, cy, { n: 8 + i * 14, emoji: '✨', size: 30 + i * 4, speed: 6 + i * 3 });  // glitter
  if (i === 1) { burst(cx, cy, { n: 6, emoji: '🍀', size: 46, speed: 8 }); }
  if (i >= 2) { fx.beamColor = rarityColor(RARITIES[i]); fx.beams = 1.5 + i; burst(cx, cy, { n: 30 + i * 20, colors: ['#3a86ff', '#8ecae6', '#fff', '#ffd23f'], speed: 14 + i * 2 }); }
  if (i === 2) { showBanner('RARE!', '', '#3a86ff', 1800, '💠'); cat.hop(50); }
  if (i >= 3) { fx.flash = 0.5 + i * 0.15; fx.shake = 0.6 + (i - 3) * 0.6; }
  if (i === 3) { fx.flashColor = '#e0aaff'; rain(['🔮', '⚡', '✨'], 30); showBanner('EPIC!!', '', '#7b2cbf', 2600, '🔮'); cat.setMood('shock', 2000); dog.setMood('shock', 2000); cat.hop(80, 2); }
  if (i >= 4) { disco = 4 + (i - 4) * 6; for (let j = 0; j < 4 + (i - 4) * 6; j++) setTimeout(() => burst(rand(120, 960), rand(500, 1150), { n: 80, speed: 22 }), j * 300); }
  if (i === 4) { fx.flashColor = '#fff6c2'; rain(['🪙', '👑', '⭐', '💰'], 90); showBanner('LEGENDARY!!!', '', '#e09f3e', 3500, '👑'); cat.dance = dog.dance = true; setTimeout(() => (cat.dance = dog.dance = false), 4500); dog.flip(); }
  if (i === 5) { fx.flashColor = '#fff'; fx.rainbow = true; rain(['🌈', '💎', '🪙', '⭐'], 90); showBanner('MYTHIC!!!!', 'one of the rarest ever', '#240046', 2200, '🌈'); cat.dance = dog.dance = true; await wait(1200); cat.dance = dog.dance = false; await unicornShow(); }
  await wait(150 + i * 400);
}
const RARITY_LINES = {
  dog: [
    ['Common. Valued at {v} coins. I have seen more valuable sticks.', 'Common. {v} coins. That is half a biscuit.'],
    ['Uncommon! {v} coins. Not bad!', 'Uncommon, {v} coins. My tail moved a little.'],
    ['RARE! {v} coins! I need to clean my glasses!', 'Rare! Valued at {v} coins! The court is impressed!'],
    ['EPIC! {v} coins! My wig is falling off!', 'This is EPIC! {v} coins! I need to sit down!'],
    ['LEGENDARY! {v} COINS! I have never seen anything like it!', 'LEGENDARY! {v} coins! Call the museum!'],
    ['MYTHIC!!! {v} COINS! This almost never happens! AWOOOO!'],
  ],
  cat: [
    ['Common?! You cannot measure art in coins!', 'Common is just another word for classic.'],
    ['Uncommon! I knew it!', 'Green is my lucky color!'],
    ['Rare! I am just that good!', 'Blue! Like the ocean in my eyes!'],
    ['EPIC! My whiskers are trembling!', 'Purple magic! That is my artistic level!'],
    ['LEGENDARY! I am fainting! No, I am dancing!', 'Gold! Gold! Put it on my tombstone!'],
    ['Mythic… I… I need a moment.'],
  ],
};

// Toppliste: rullerende 30 minutter, sortert på samlet takst
const LB_WINDOW = Number(Q.get('lbmin') || 30) * 60000;
const lbEntries = []; // { id, name, value, t }
let lbLeader = null;
function lbAdd(user, value) {
  lbEntries.push({ id: user.id, name: user.name, value, t: now() });
  const top = lbTop(1)[0];
  if (top && top.id !== lbLeader) { const first = lbLeader == null; lbLeader = top.id; if (!first) { showBanner('NEW LEADER!', top.name, '#d00000', 2600, '🏆'); if (Voice.idle && !recentChats.some(c => !c.replied)) say('dog', `New leader on the leaderboard: ${shortName(top.name)}!`, { urgent: false }); } }
}
function lbTop(n = 5) {
  const cut = now() - LB_WINDOW; while (lbEntries.length && lbEntries[0].t < cut) lbEntries.shift();
  const m = new Map();
  for (const e of lbEntries) { const x = m.get(e.id) || { id: e.id, name: e.name, value: 0, count: 0 }; x.value += e.value; x.count++; x.name = e.name; m.set(e.id, x); }
  return [...m.values()].sort((a, b) => b.value - a.value).slice(0, n);
}
function drawLeaderboard(t) {
  const x = 808, y = 380, w = 258, h = 360;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
  roundRect(ctx, x, y, w, h, 22); ctx.fillStyle = '#3b1d0b'; ctx.fill(); ctx.shadowColor = 'transparent';
  roundRect(ctx, x + 10, y + 10, w - 20, h - 20, 16); ctx.fillStyle = '#2d6a4f'; ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold 34px ${FONT}`; outlinedText(ctx, '🏆 TOP 30 MIN', x + w / 2, y + 44, '#ffd23f', '#1b4332', 6, ctx.font = `bold 28px ${FONT}`);
  const rows = lbTop(5);
  if (!rows.length) { ctx.font = `bold 24px ${FONT}`; ctx.fillStyle = '#d8f3dc'; ctx.fillText('Comment to get', x + w / 2, y + 170); ctx.fillText('painted and', x + w / 2, y + 205); ctx.fillText('join the board!', x + w / 2, y + 240); }
  rows.forEach((r, i) => {
    const ry = y + 100 + i * 56; const medal = ['🥇', '🥈', '🥉', '4.', '5.'][i];
    if (i === 0) { ctx.fillStyle = `rgba(255,210,63,${0.18 + Math.sin(t / 300) * 0.08})`; roundRect(ctx, x + 18, ry - 24, w - 36, 48, 12); ctx.fill(); }
    ctx.textAlign = 'left'; ctx.font = `bold 26px ${i < 3 ? EMOJI_FONT : FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(medal, x + 20, ry);
    ctx.font = `bold 25px ${FONT}`; ctx.fillStyle = '#fff'; let nm = r.name; while (ctx.measureText(nm).width > 105 && nm.length > 3) nm = nm.slice(0, -2); if (nm !== r.name) nm += '…';
    ctx.fillText(nm, x + 62, ry - 7); ctx.font = `bold 17px ${FONT}`; ctx.fillStyle = '#b7e4c7'; ctx.fillText(`${r.count} ${r.count === 1 ? 'painting' : 'paintings'}`, x + 62, ry + 15);
    ctx.textAlign = 'right'; ctx.font = `bold 21px ${FONT}`; ctx.fillStyle = '#ffd23f'; ctx.fillText(`🪙${fmtValue(r.value)}`, x + w - 18, ry);
  });
  ctx.restore();
}
// Gaver gir flere malerier (ikke bedre odds)
function paintingsForGift(ev) { const tot = (ev.diamonds || 1) * (ev.count || 1); return tot >= 1000 ? 5 : tot >= 100 ? 3 : tot >= 10 ? 2 : 1; }

// ================================================================ maling
// ================================================================ ønsker fra chatten
// Seerne kan styre maleriet med ord i kommentaren: stil, farge, tilbehør og bakgrunn.
// Sjeldenhet og takst kan IKKE påvirkes (samme odds for alle).
const WISH_STYLES = [
  [/\b(oil|classic|museum)\b/i, 'oil painting'], [/\bpop ?art\b|\bpop\b|warhol/i, 'pop art'],
  [/\b(charcoal|sketch|pencil|drawing)\b/i, 'charcoal sketch'], [/\b(pixel|8 ?bit|minecraft|retro)\b/i, 'pixel art'],
  [/\b(cubism|cubist|picasso|cube)\b/i, 'cubism'], [/\b(impressionism|impressionist|monet|van ?gogh|starry)\b/i, 'impressionism'],
  [/\b(kid|crayon|child|baby)\b/i, 'kid drawing'],
];
const WISH_COLORS = [
  [/\brainbow\b/i, 'rainbow', 'rainbow'], [/\b(gold|golden)\b/i, 'gold', '#ffc93c'], [/\b(neon)\b/i, 'neon', 'neon'],
  [/\b(black and white|b ?& ?w|bw|grey|gray|noir)\b/i, 'black & white', 'bw'],
  [/\bred\b/i, 'red', '#ff2a2a'], [/\bblue\b/i, 'blue', '#2a6bff'], [/\bgreen\b/i, 'green', '#22c55e'],
  [/\bpink\b/i, 'pink', '#ff5fb2'], [/\b(purple|violet)\b/i, 'purple', '#9b5cff'], [/\borange\b/i, 'orange', '#ff8a00'],
];
// [regex, label, draw(g)] – tegnes oppå maleriet (512×512)
const em = (g, e, x, y, size, rot = 0) => { g.save(); g.translate(x, y); g.rotate(rot); g.font = `${size}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 0, 0); g.restore(); };
const WISH_EXTRAS = [
  [/\b(crown|king|queen|royal|princess|prince)\b/i, 'a crown', g => em(g, '👑', 256, 70, 150, -0.08)],
  [/\b(top ?hat|fancy|gentleman)\b/i, 'a top hat', g => em(g, '🎩', 256, 70, 160)],
  [/\b(cap|hat)\b/i, 'a cap', g => em(g, '🧢', 256, 75, 150, 0.1)],
  [/\b(sunglasses|glasses|shades|cool)\b/i, 'sunglasses', g => em(g, '🕶️', 256, 215, 190)],
  [/\b(mustache|moustache|stache)\b/i, 'a mustache', g => { g.save(); g.fillStyle = '#2b1a10'; g.beginPath(); g.ellipse(215, 300, 48, 18, 0.35, 0, 7); g.ellipse(297, 300, 48, 18, -0.35, 0, 7); g.fill(); g.restore(); }],
  [/\b(beard|wizard)\b/i, 'a beard', g => { g.save(); g.fillStyle = 'rgba(240,240,240,.95)'; g.beginPath(); g.moveTo(160, 320); g.quadraticCurveTo(256, 560, 352, 320); g.quadraticCurveTo(256, 380, 160, 320); g.fill(); g.restore(); }],
  [/\b(clown|honk|funny)\b/i, 'a clown nose', g => { g.save(); g.fillStyle = '#ff1a1a'; g.beginPath(); g.arc(256, 265, 34, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.arc(246, 254, 9, 0, 7); g.fill(); g.restore(); }],
  [/\b(devil|evil|horns?|demon)\b/i, 'devil horns', g => { g.save(); g.fillStyle = '#d00000'; for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(256 + sx * 70, 120); g.quadraticCurveTo(256 + sx * 130, 60, 256 + sx * 120, 10); g.quadraticCurveTo(256 + sx * 105, 80, 256 + sx * 120, 130); g.fill(); } g.restore(); }],
  [/\b(angel|halo|holy)\b/i, 'a halo', g => { g.save(); g.strokeStyle = '#ffe066'; g.lineWidth = 16; g.shadowColor = '#fff3a0'; g.shadowBlur = 25; g.beginPath(); g.ellipse(256, 45, 110, 26, 0, 0, 7); g.stroke(); g.restore(); }],
  [/\b(cat ?ears|kitty|cat)\b/i, 'cat ears', g => { g.save(); for (const sx of [-1, 1]) { g.fillStyle = '#f08a3c'; g.beginPath(); g.moveTo(256 + sx * 40, 110); g.lineTo(256 + sx * 150, 0); g.lineTo(256 + sx * 160, 140); g.fill(); g.fillStyle = '#ffb3c6'; g.beginPath(); g.moveTo(256 + sx * 75, 110); g.lineTo(256 + sx * 145, 40); g.lineTo(256 + sx * 145, 125); g.fill(); } g.restore(); }],
  [/\b(dog|puppy|barkley)\b/i, 'a dog friend', g => em(g, '🐶', 430, 430, 120, 0.15)],
  [/\b(flowers?|roses?|spring)\b/i, 'flowers', g => { for (let i = 0; i < 14; i++) em(g, pick(['🌸', '🌼', '🌹']), i < 7 ? 30 + i * 75 : 30 + (i - 7) * 75, i < 7 ? 470 : 40, 64, rand(-0.4, 0.4)); }],
  [/\b(hearts?|love|cute)\b/i, 'hearts', g => { for (let i = 0; i < 9; i++) em(g, pick(['❤️', '💖', '💕']), rand(30, 482), pick([rand(25, 110), rand(400, 490)]), rand(40, 70), rand(-0.4, 0.4)); }],
  [/\b(stars?|sparkle|shiny|space|galaxy)\b/i, 'stars', g => { for (let i = 0; i < 12; i++) em(g, pick(['⭐', '✨', '🌟']), rand(25, 487), pick([rand(25, 120), rand(390, 490)]), rand(34, 64)); }],
  [/\b(fire|flames?|hot|lit)\b/i, 'fire', g => { for (let i = 0; i < 9; i++) em(g, '🔥', 30 + i * 57, 475, rand(70, 100)); }],
  [/\b(money|rich|cash|dollar)\b/i, 'money', g => { for (let i = 0; i < 10; i++) em(g, pick(['💵', '💰', '💸']), rand(30, 482), pick([rand(25, 110), rand(400, 490)]), rand(50, 80), rand(-0.5, 0.5)); }],
  [/\b(pizza)\b/i, 'pizza', g => { em(g, '🍕', 70, 440, 110, -0.3); em(g, '🍕', 445, 80, 90, 0.4); }],
  [/\b(snow|winter|christmas|xmas)\b/i, 'snow', g => { em(g, '🎅', 256, 60, 0); for (let i = 0; i < 16; i++) em(g, '❄️', rand(15, 497), rand(15, 497), rand(24, 44)); }],
  [/\b(beach|summer|sea|ocean)\b/i, 'the beach', g => { em(g, '🌴', 60, 420, 130); em(g, '☀️', 450, 60, 100); em(g, '🌊', 440, 470, 90); }],
  [/\b(party|birthday|bday)\b/i, 'a party', g => { em(g, '🥳', 450, 450, 0); em(g, '🎉', 60, 60, 100, -0.3); em(g, '🎈', 450, 70, 100); em(g, '🎂', 70, 450, 90); }],
];
function parseWishes(text) {
  text = String(text || '').slice(0, 200);
  const w = { style: null, color: null, extras: [] };
  for (const [re, st] of WISH_STYLES) if (re.test(text)) { w.style = st; break; }
  for (const [re, label, val] of WISH_COLORS) if (re.test(text)) { w.color = { label, val }; break; }
  for (const x of WISH_EXTRAS) if (x[0].test(text) && w.extras.length < 3) w.extras.push(x);
  return w;
}
function wishLabels(w) { return [w.color?.label, ...w.extras.map(x => x[1]), w.style].filter(Boolean); }
function applyWishes(src, w) {
  if (!w.color && !w.extras.length) return src;
  const c = mk(S, S), g = c.getContext('2d'); g.drawImage(src, 0, 0, S, S);
  if (w.color) {
    const v = w.color.val;
    if (v === 'bw') { const t = mk(S, S), tg = t.getContext('2d'); tg.filter = 'grayscale(1) contrast(1.3)'; tg.drawImage(c, 0, 0); g.clearRect(0, 0, S, S); g.drawImage(t, 0, 0); }
    else if (v === 'neon') { const t = mk(S, S), tg = t.getContext('2d'); tg.filter = 'saturate(3) contrast(1.4) hue-rotate(40deg)'; tg.drawImage(c, 0, 0); g.drawImage(t, 0, 0); }
    else { g.save(); g.globalCompositeOperation = 'color'; g.globalAlpha = 0.55;
      if (v === 'rainbow') { const gr = g.createLinearGradient(0, 0, S, S); ['#ff2a2a', '#ff8a00', '#ffe600', '#22c55e', '#2a6bff', '#9b5cff'].forEach((col, i) => gr.addColorStop(i / 5, col)); g.fillStyle = gr; } else g.fillStyle = v;
      g.fillRect(0, 0, S, S); g.restore(); }
  }
  for (const x of w.extras) { try { x[2](g); } catch {} }
  return c;
}

async function actPaint(job) {
  const name = shortName(job.user.name);
  const wish = parseWishes(job.text);
  const style = wish.style || (job.mega ? pick(['oil painting', 'pop art']) : pick(STYLE_NAMES));
  const wishes = wishLabels(wish).join(', ');
  paintedAt.set(job.user.id, now()); paintedCount++;
  easelAnim.frameGold = !!job.vip; easelAnim.nameplate = ''; easelAnim.styleName = style;
  const ri = rollRarity(), value = valueFor(ri);
  const aiP = ai('critique', { user: name, style, text: job.text || '', wishes, rarity: RARITIES[ri].name.toLowerCase(), value }, 9000);
  const imgP = loadAvatar(job.user);
  if (!Voice.busyLive && (wishes || job.vip || (Voice.idle && Math.random() < CFG.talk))) Voice.say('cat', wishes ? fill(pick(window.LINES.cat.wishIntro), { name, wishes, style }) : job.vip ? `VIP portrait of ${name}! Bring out the gold frame!` : line('cat.paintIntro', { name, style }));
  const img = await imgP; let src;
  try { src = STYLES[style](img); } catch { src = STYLES['oil painting'](fakeAvatar(name)); }
  try { src = applyWishes(src, wish); } catch { /* maleriet uten ønsker */ }
  await paintCanvas(src, CFG.paint * 1000 * (job.vip ? 1.2 : 1), () => midPaintChatter());
  easelAnim.nameplate = `"${name}" – ${style}`;
  await revealRarity(ri, value);
  lbAdd(job.user, value);
  await finishCritique(aiP, { name, style, src, gold: !!job.vip, mega: !!job.mega, ri, value });
}
let lastSubject = '';
async function actSelfPaint() {
  const subjects = Object.keys(SUBJECTS);
  // to av tre egne malerier er TikTok-gaver (Money Gun, Galaxy, Rose …), aldri samme motiv to ganger på rad
  let subject; do { subject = Math.random() < 0.67 ? pick(GIFT_SUBJECT_NAMES) : pick(subjects); } while (subject === lastSubject && subjects.length > 1);
  lastSubject = subject;
  const c = mk(S, S); SUBJECTS[subject](c.getContext('2d'));
  easelAnim.frameGold = false; easelAnim.nameplate = '';
  const ri = rollRarity(), value = valueFor(ri);
  const aiP = ai('painting', { subject, rarity: RARITIES[ri].name.toLowerCase(), value }, 9000);
  if (Voice.idle && Math.random() < CFG.talk) say('cat', fill(pick(window.LINES.selfPaint), { subject }));
  await paintCanvas(c, CFG.paint * 1000, () => midPaintChatter());
  easelAnim.nameplate = `"${subject}"`;
  await revealRarity(ri, value);
  await finishCritique(aiP, { name: 'Maestro Meow', style: subject, src: c, gold: false, self: true, ri, value });
}
async function paintCanvas(src, dur, mid) {
  cat.arm.active = true; cat.look = 1;
  camShot(pick([430, 470, 520]), pick([860, 900]), pick([1.1, 1.14, 1.18]), pick([-0.012, 0, 0.012]), dur * 0.9, 0.8); // sakte innzoom på staffeliet
  const painting = Painter.run(src, dur);
  let midDone = false;
  const follow = () => { if (!Painter.active) return; cat.arm.x = EASEL.x + Painter.tip.x / S * EASEL.size; cat.arm.y = EASEL.y + Painter.tip.y / S * EASEL.size; if (Math.random() < 0.08) burst(cat.arm.x, cat.arm.y, { n: 2, colors: [Painter.color], size: 10, speed: 5, up: 2, life: 0.8 }); requestAnimationFrame(follow); };
  follow();
  const brush = () => { if (!Painter.active) return; window.SFX?.brush(); setTimeout(brush, rand(170, 340)); };
  brush();
  setTimeout(() => { if (!midDone) { midDone = true; mid?.(); } }, dur * 0.35);
  await painting;
  cat.arm.active = false; cat.look = 0;
  window.SFX?.paintDone();
  burst(EASEL.x + EASEL.size / 2, EASEL.y + EASEL.size / 2, { n: 40, emoji: ['✨', '🎨', '⭐'], size: 44, speed: 16 });
  camPunch(0.03);
  await tween(easelAnim, { s: 1.06 }, 180); await tween(easelAnim, { s: 1 }, 220);
}
function midPaintChatter() {
  // Kommentarer besvares av chatSvarer(). Her blir det bare en sjelden malekommentar når chatten er stille.
  if (!Voice.idle || recentChats.some(c => !c.replied)) return;
  if (Math.random() < CFG.talk * 0.4) say(Math.random() < 0.75 ? 'cat' : 'dog', Math.random() < 0.75 ? line('cat.paintMid') : line('dog.chatReply', { name: 'chat' }));
}
// Svarer på kommentarer fortløpende, parallelt med malingen. Nyeste kommentar først, eldre enn 20 sek hoppes over.
async function chatResponder() {
  for (;;) {
    await wait(300);
    try {
      if (Voice.busyLive || paused()) continue;
      const fresh = recentChats.filter(c => !c.replied && now() - c.at < 30000 && c.text.trim().length > 1 && !/^\s*(\d{1,2}|[a-z])\s*$/i.test(c.text));
      if (!fresh.length) continue;
      const c = fresh[fresh.length - 1]; c.replied = true;
      await replyToChat(c);
      await wait(600);
    } catch (e) { console.error(e); await wait(1000); }
  }
}
function paused() { return !!(poll || guess); }
async function replyToChat(c) {
  // Leser kommentaren høyt først (så seerne hører at den ble lest), så svarer de på den
  const name = shortName(c.user.name);
  const text = String(c.text || '').replace(/\s+/g, ' ').trim();
  const aiP = ai('chat', { user: name, text }, 4500);
  const reader = Math.random() < 0.6 ? 'cat' : 'dog';
  const quoted = text.length > 90 ? text.slice(0, 87) + '…' : text;
  if (quoted) await sayChat(reader, pick([`${name} says: "${quoted}"`, `${name} wrote: "${quoted}"`, `Comment from ${name}: "${quoted}"`]));
  const r = await Promise.race([aiP, wait(2500).then(() => null)]);
  if (r?.lines?.length) { for (const l of r.lines.slice(0, 2)) await sayChat(l.who, l.text); }
  else { const [who, reply] = cannedReply(name, text, reader); await sayChat(who, reply); }
  // Har det gått en stund siden gaver ble nevnt? Heng på et lite gave-hint til denne seeren.
  if (CFG.ask && window.LINES?.giftTag && now() - lastGiftMention > CFG.ask * 60000 * 0.6 && !Voice.queue.some(x => x.prio > 1)) {
    lastGiftMention = now();
    const pos = paintQueue.findIndex(j => shortName(j.user.name) === name);
    const pool = window.LINES.giftTag.filter(([, t]) => !t.includes('{pos}') || pos >= 1);
    let i; do { i = irand(0, pool.length - 1); } while (pool.length > 1 && pool[i] === window.LINES.giftTag[lastTag]); lastTag = window.LINES.giftTag.indexOf(pool[i]);
    const tag = fill(pool[i][1], { name, pos: pos + 1 });
    await sayChat(pool[i][0], tag.charAt(0).toUpperCase() + tag.slice(1));
  }
}
// Svar uten AI: kjenner igjen vanlige typer kommentarer og svarer på dem
function cannedReply(name, text, reader) {
  const t = text.toLowerCase(), other = reader === 'cat' ? 'dog' : 'cat';
  const pos = paintQueue.findIndex(j => j.user.name && shortName(j.user.name) === name);
  const R = (who, arr) => { const x = fill(pick(arr), { name }); return [who, x.charAt(0).toUpperCase() + x.slice(1)]; };
  let m;
  if ((m = t.match(/\b(?:from|in)\s+([a-zæøå .'-]{3,20})/i)) && /\b(hi|hey|hello|hallo|greetings|watching|from)\b/.test(t)) { const place = m[1].trim().replace(/\b\w/g, x => x.toUpperCase()); return R('cat', [`${place}! Hello to ${place}, {name}! I will paint a little flag for you.`, `Greetings to ${place}! Barkley, we are international now!`]); }
  if (/\b(how old|your age|age\b)/.test(t)) return R('cat', ['How old am I, {name}? Nine lives, and I am on my third. Very young.', '{name}, an artist never tells his age. But I am seven. In cat years. Maybe.']);
  if (/\b(your names?|who are you|what are you called|names)\b/.test(t)) return R('dog', ['I am Judge Barkley, {name}. And that is Maestro Meow, the painter.', '{name}, I am Barkley, the judge. The cat with the beret is Maestro Meow.']);
  { const w = parseWishes(text), wl = wishLabels(w); if (wl.length && !/\?/.test(t)) return R('cat', pos >= 0 ? [`${wl.join(' and ')}? You got it, {name}! You are number ${pos + 1} in the queue.`] : [`${wl.join(' and ')} for {name}? Easy. I am a professional.`, `{name} wants ${wl.join(' and ')}! Noted, coming up!`]); }
  if (/\b(paint|draw)\b.*\b(dog|barkley)\b/.test(t)) return R('dog', ['{name} wants me painted! Finally, someone with taste!', 'Paint ME? {name}, you are my new favorite person.']);
  if (/\b(paint|draw)\s+(me|my)\b|\bpaint\b/.test(t)) return R('cat', pos >= 0 ? [`{name}, you are number ${pos + 1} in the queue! Get ready!`] : ['{name}, you are on my list! Keep watching the easel!', 'Coming right up, {name}! My brush is ready.']);
  if (/dog\s*>|>\s*cat|dog (is|are) (the )?best|team dog|barkley is (the )?best/.test(t)) return R('dog', ['{name} says dogs are better. The court agrees. Case closed!', 'Thank you, {name}! Finally, justice!']);
  if (/cat\s*>|>\s*dog|cat (is|are) (the )?best|team cat|meow is (the )?best/.test(t)) return R('cat', ['{name} has excellent taste. Cats are superior. Barkley, take notes.', 'Merci, {name}! Barkley, you heard the people!']);
  if (/\b(strict|mean|unfair|harsh)\b/.test(t)) return R('dog', ['Strict, {name}? I am FAIR. Mostly. Sometimes.', '{name}, the court does not do discounts!']);
  if (/(10\s*\/\s*10|give me (a )?10)/.test(t)) return R('dog', ['A ten, {name}? You will have to earn it! Or bribe me with a treat.', '{name}, tens are rare. Like a clean dog.']);
  if (/\b(first time|new here)\b/.test(t)) return R('cat', ['Welcome, {name}! Comment anything and I will paint your profile picture!', 'First time? Welcome, {name}! Sit down, you are getting painted!']);
  if (/\b(love|❤|💜|💖|🥰|😍)/.test(t)) return R('cat', ['We love you too, {name}! Barkley, blow a kiss!', '{name}, that warms my whiskers!']);
  if (/\b(lol|lmao|haha+|😂|🤣)/.test(t)) return R('cat', ['{name} is laughing! Barkley, we are comedians now.', 'Glad you are laughing, {name}! Wait. With us or at us?']);
  if (/\b(pizza|taco|tacos|burger|food|treat|snack)\b/.test(t)) return R('dog', ['{name} said food. I am now hungry. Thanks a lot.', 'Did someone say food? {name}, do you have extra?']);
  if (/\b(meow|woof)\b/.test(t)) return R(/woof/.test(t) ? 'dog' : 'cat', ['{name} speaks my language! Meow meow, my friend.', 'Woof right back at you, {name}!']);
  if (/\b(hi|hey|hello|hallo|yo|sup)\b/.test(t)) return R(other, ['Hi {name}! Welcome to the studio!', 'Hey {name}! Good to see you!']);
  if (/\?\s*$/.test(t)) return R(other, ['Great question, {name}. The answer is… yes. Probably.', 'Hmm, {name}. The court will think about it. Ask again after this painting!', '{name}, I asked Barkley. He said woof. So, yes.']);
  return R(other, ['Love that, {name}!', 'Good point, {name}! Barkley, write that down.', 'The court has heard you, {name}!', 'Magnifique, {name}!']);
}
let cardTimer = 0;
async function finishCritique(aiP, { name, style, src, gold, mega, self, ri = 0, value = 0 }) {
  // Kommentaren om maleriet sies MENS maleriet står på staffeliet (så det alltid stemmer), men kort:
  // én replikk fra hunden (+ katten reagerer på Epic og bedre). Bare gaver kan snike foran.
  const r = await Promise.race([aiP, wait(600).then(() => null)]);
  let score;
  if (r?.score >= 1) score = clamp(Math.round(r.score), 1, 10); else score = gold ? irand(8, 10) : irand(2, 10);
  if (mega) score = 11;
  dog.look = -1;
  clearTimeout(cardTimer);
  revealScore(score, gold);
  if (score <= 3) cat.setMood('angry', 2500);
  else if (score >= 8) { cat.setMood('happy', 2500); cat.hop(60, 2); }
  const dogLines = (r?.lines || []).filter(l => l.who === 'dog'), aiCat = r?.lines?.find(l => l.who === 'cat');
  const pool = score >= 8 ? 'dog.critiqueHigh' : score <= 3 ? 'dog.critiqueLow' : 'dog.critique';
  // AI: siste hunde-replikk (den med karakteren). Uten AI: takst for Rare+, ellers karakter-replikk.
  const dogText = dogLines.length ? dogLines[dogLines.length - 1].text : ri >= 2 ? fill(pick(RARITY_LINES.dog[ri]), { v: fmtValue(value) }) : line(pool, { score, name });
  const t0 = now();
  await Voice.say('dog', dogText, { prio: 1.5, maxWait: 2500 });
  if (ri >= 3 && !Voice.busyLive) await Voice.say('cat', aiCat?.text || pick(RARITY_LINES.cat[ri]), { prio: 1.5, maxWait: 800 });
  addToGallery(src, name, score, gold, ri, value);
  const minShow = ri >= 3 ? 1600 : 900; if (now() - t0 < minShow) await wait(minShow - (now() - t0));
  reveal = null;
  cardTimer = setTimeout(() => { tween(dog.card, { show: 0 }, 300); dog.look = 0; }, 1200);
  await tween(easelAnim, { s: 0.0 }, 160);
  Painter.clear(); easelAnim.nameplate = ''; easelAnim.frameGold = false;
  await tween(easelAnim, { s: 1 }, 200, easeOutBack);
}
async function revealScore(score, gold) {
  dog.card.value = score; dog.card.gold = gold || score >= 10; dog.card.flip = 0;
  camShot(dog.x - 90, 930, 1.2, 0.012, 1700, 5); // klipp til dommeren
  await tween(dog, { gavel: -1.2 }, 150); await tween(dog, { gavel: 0.2 }, 90); camPunch(0.06); burst(USE3D ? dog.x - 150 : 1000, 1050, { n: 10, emoji: '💥', size: 40, speed: 8 }); tween(dog, { gavel: -0.3 }, 200);
  await tween(dog.card, { show: 1 }, 380, easeOutBack);
  if (score >= 8) { dog.setMood('happy', 2500); burst(dog.x, 800, { n: 40 }); }
  else if (score <= 3) dog.setMood('angry', 2000);
}

// ================================================================ dødtid-motoren
// Når chatten er stille, velger vi hele tiden noe nytt å gjøre. Vekter og nedkjøling hindrer gjentakelse.
const IDLE_ACTS = [
  // Katten maler nesten alltid. De andre påfunnene kommer sjelden, som et lite avbrekk.
  { id: 'selfpaint', w: 30, cd: 0, fn: actSelfPaint },
  { id: 'banter', w: 1, cd: 90000, fn: actBanter },
  { id: 'cta', w: 1.5, cd: 120000, fn: actCallToAction },
  { id: 'poll', w: 0.6, cd: 360000, fn: actPoll },
  { id: 'guess', w: 0.5, cd: 420000, fn: actGuess },
  { id: 'fly', w: 0.3, cd: 300000, fn: actFly },
  { id: 'nap', w: 0.3, cd: 360000, fn: actNap },
  { id: 'review', w: 0.3, cd: 300000, fn: actReReview },
  { id: 'tail', w: 0.3, cd: 300000, fn: actTailChase },
  { id: 'dance', w: 0.4, cd: 300000, fn: actDanceBreak },
];
const lastRun = new Map();
function pickIdle() {
  const t = now();
  const ok = IDLE_ACTS.filter(a => t - (lastRun.get(a.id) || -1e9) > a.cd && !(a.id === 'review' && !gallery.length));
  if (!ok.length) return actSelfPaint;
  let sum = ok.reduce((s, a) => s + a.w, 0), r = Math.random() * sum;
  for (const a of ok) { r -= a.w; if (r <= 0) { lastRun.set(a.id, t); return a.fn; } }
  return ok[0].fn;
}
async function actBanter() {
  const r = await ai('banter', { topic: pick(['', '', 'art', 'food', 'who is the best', 'the weather', 'dreams', 'the chat', 'treats', 'a weird noise from the kitchen']) }, 6000);
  const lines = r?.lines?.length ? r.lines.map(l => [l.who, l.text]) : pick(window.LINES.banter);
  for (const [who, text] of lines) {
    const ch = who === 'dog' ? dog : cat; const other = who === 'dog' ? cat : dog;
    other.look = who === 'dog' ? 1 : -1; if (Math.random() < 0.3) ch.hop(30);
    await say(who, text);
    if (/[!?]$/.test(text) && Math.random() < 0.4) other.setMood(pick(['shock', 'happy']), 1200);
  }
  cat.look = dog.look = 0;
}
async function actCallToAction() {
  await say('cat', line('cat.callToAction'));
  if (Math.random() < 0.5) await say('dog', pick(['Yes! Do it! My tail is ready.', 'Follow, and I get a treat. That is science.', 'Tap the screen! I am counting likes!']));
}
async function actPoll() {
  const p = pick(window.LINES.poll);
  poll = { ...p, votes: [0, 0], voters: new Set(), until: now() + 25000 };
  await say('cat', 'Poll time! ' + p.q);
  await say('dog', 'You have twenty-five seconds. The court is waiting!');
  while (now() < poll.until) { await wait(1000); if (Voice.idle && Math.random() < 0.15) say(pick(['cat', 'dog']), pick(['Vote now!', `${p.labels[0]} or ${p.labels[1]}?`, 'It is close!', 'Type in the chat!'])); }
  const [a, b] = poll.votes; const win = a === b ? -1 : a > b ? 0 : 1;
  if (win < 0) await say('dog', `A tie! ${a} to ${b}. The court is confused.`);
  else { burst(W / 2, 800, { n: 60 }); await say(win === 0 ? 'cat' : 'dog', `${p.labels[win]} wins with ${poll.votes[win]} votes! Thanks for voting!`); }
  poll = null;
}
async function actGuess() {
  guess = { n: irand(1, 10), until: now() + 30000, winner: null };
  await say('dog', 'I am thinking of a number from one to ten. Guess in the chat! The winner gets painted in a gold frame!');
  while (now() < guess.until && !guess.winner) await wait(500);
  if (guess.winner) {
    burst(W / 2, 800, { n: 80, speed: 20 }); dog.setMood('happy', 3000);
    await say('dog', `${shortName(guess.winner)} guessed it! It was ${guess.n}!`);
    paintQueue.unshift({ user: guess.winnerUser, text: '', vip: true });
    await say('cat', 'The gold frame is ready. You are next!');
  } else {
    guess.winner = '–'; await say('dog', `Nobody got it! The number was ${guess.n}. I am too smart for you.`);
  }
  await wait(1500); guess = null;
}
async function actFly() {
  fly.on = true; fly.t0 = now();
  await say('dog', 'What was that? A fly!');
  await say('cat', 'Hold still. I am going to paint it.');
  await wait(1800);
  cat.arm.active = true; cat.arm.x = fly.x; cat.arm.y = fly.y; await wait(200); cat.arm.active = false; cat.squash();
  await say('cat', 'Missed. The fly wins.');
  dog.hop(120); dog.setMood('shock', 1200);
  await say('dog', 'I got it! … No. It is gone.');
  fly.on = false; cat.look = dog.look = 0;
  await say('cat', 'Type FLY in the chat if you saw where it went!');
}
async function actNap() {
  cat.zzz = true; cat.mood = 'sleep';
  await say('dog', 'Psst… the Maestro fell asleep. Type in the chat to wake him up!');
  const t0 = now(); while (now() - t0 < 7000 && now() - lastChatAt > 1000) await wait(300);
  cat.zzz = false; cat.setMood('shock', 1500); await cat.hop(120);
  await say('cat', now() - lastChatAt < 2000 ? 'Huh?! I was awake the whole time! Thanks for waking me!' : 'Huh?! I was not sleeping! I was meditating on art!');
}
async function actReReview() {
  const g = pick(gallery);
  await say('dog', `I have been thinking more about the painting of ${g.name}.`);
  const n = clamp(g.score + pick([-2, -1, 1, 2, 3]), 1, 10);
  await say('dog', n > g.score ? `It actually deserves ${n}. It has grown on me.` : `I am lowering it to ${n}. It keeps giving me a weird look.`);
  g.score = n; g.t0 = now();
  await say('cat', n > g.score - 1 ? 'Finally, justice!' : 'This is a scandal!');
}
async function actTailChase() {
  await say('dog', 'Wait. Someone is following me.');
  for (let i = 0; i < 3; i++) await dog.spin();
  await say('cat', 'That is your tail, Barkley.');
  dog.setMood('shock', 1500); await say('dog', 'It has followed me my whole life!');
}
async function actDanceBreak() {
  await say('cat', 'Dance break! Tap the screen so we get likes!');
  cat.dance = dog.dance = true; disco = 5;
  await wait(4000);
  cat.dance = dog.dance = false;
  await say('dog', 'I am out of breath. Type in the chat while I rest.');
}

// ================================================================ regissøren (hovedløkka)
// Rullerer køen: samme person males ikke to ganger på rad hvis andre venter (VIP-er går fortsatt foran)
let lastPaintedId = null;
function nextJob() {
  let i = 0;
  if (paintQueue[0].user.id === lastPaintedId) { const j = paintQueue.findIndex(x => x.user.id !== lastPaintedId && x.vip === paintQueue[0].vip); if (j > 0) i = j; }
  const job = paintQueue.splice(i, 1)[0]; lastPaintedId = job.user.id; return job;
}
async function thankFollows(fus) {
  const names = fus.map(u => shortName(u.name));
  camPunch(0.035); camShot(dog.x - 120, 960, 1.12, 0.01, 1400, 4);
  const r = names.length === 1 ? await Promise.race([ai('follow', { user: names[0] }, 3500), wait(1200).then(() => null)]) : null;
  if (r?.lines?.length) return sayFan(r.lines[0].who, r.lines[0].text);
  await sayFan('dog', names.length === 1 ? line('dog.follow', { name: names[0] }) : `WOOF! New followers: ${names.slice(0, 4).join(', ')}! Welcome, everyone!`);
  const jk = fus.slice(0, 4).map(u => nameJoke(u.name)).find(Boolean); if (jk && Math.random() < 0.5) await sayFan(jk[0], jk[1]);
}
// Gaver, følgere og delinger tas med en gang, uansett hva katten holder på med
// Lekne gave-oppfordringer med jevne mellomrom (?ask=2 minutter, 0 = av). Bare når ingen gave/kommentar venter.
// Gaver nevnes minst én gang per CFG.ask minutt: helst hengt på et svar til en seer (giftTag), ellers en egen replikk (giftAsk).
let lastGiftMention = now() - 30000, lastAsk = -1, lastTag = -1;
function maybeAskForGifts() {
  if (!CFG.ask || now() - lastGiftMention < CFG.ask * 60000 || Voice.busyLive || paused() || !window.LINES?.giftAsk) return;
  if (recentChats.some(c => !c.replied && now() - c.at < 30000)) return;
  lastGiftMention = now();
  const pool = window.LINES.giftAsk; let i; do { i = irand(0, pool.length - 1); } while (pool.length > 1 && i === lastAsk); lastAsk = i;
  const [who, text] = pool[i];
  (who === 'dog' ? dog : cat).hop(40);
  say(who, text);
}
async function liveLoop() {
  for (;;) {
    await wait(100);
    try {
      if (giftQueue.length) actGift(giftQueue.shift()).catch(e => console.error(e));
      if (followBuf.length) thankFollows(followBuf.splice(0)).catch(e => console.error(e));
      if (shareBuf.length) { const u = shareBuf.splice(0)[0]; sayFan('cat', line('cat.share', { name: shortName(u.name) })); }
      maybeAskForGifts();
    } catch (e) { console.error(e); }
  }
}
async function director() {
  await wait(800);
  say('cat', 'Welcome to the studio! Type anything in the chat and I will paint your profile picture!');
  await wait(1500);
  for (;;) {
    try {
      // Gaver, følgere og delinger snakkes om MENS katten maler, så malingen stopper aldri
      if (paintQueue.length) { await actPaint(nextJob()); }
      else {
        // Tom kø: katten maler et eget motiv. Av og til et kort avbrekk (avstemning, prat osv.)
        const act = pickIdle();
        if (act === actSelfPaint) await act();
        else { while (!Voice.idle) await wait(120); await act(); while (!Voice.idle) await wait(120); }
      }
      await wait(150);
    } catch (e) { console.error(e); await wait(1000); }
  }
}

// ================================================================ testmodus (simulert chat)
const MOCK_NAMES = ['sophie_2009', 'jake.miller', 'catmom_88', 'gamer_josh', 'emma💜', 'fishboy_ben', 'NoraBallerina', 'hotdogking', 'xX_Tyler_Xx', 'grandma77', 'luckyduck', 'ida.paints', 'pizza_pete', 'texas_tina', 'dogdad', 'snowflake', 'mom_of_3', 'kid_from_ohio'];
const MOCK_CHAT = ['paint me with a crown!', 'pixel art please', 'make me pink with sunglasses', 'give me a mustache lol', 'rainbow + hearts!!', 'paint me as an angel', 'devil horns pls', 'pop art with fire', 'paint me!!', 'hahaha', 'the cat is the best', 'dog > cat', 'hi from London 👋', 'C', 'D', 'pizza!', 'how old is the cat?', 'i love this live', 'paint the dog', '5', '7', 'lol', 'give me 10/10', 'what are your names?', 'first time here', 'yes', 'no', 'tacos', 'S', '❤️❤️❤️', 'barkley is so strict', 'meow'];
const MOCK_GIFTS = [['Rose', 1], ['TikTok', 1], ['Finger Heart', 5], ['Doughnut', 30], ['Ice Cream Cone', 1], ['Perfume', 20], ['Galaxy', 1000], ['Lion', 29999], ['GG', 1], ['Coffee', 1], ['Cap', 99], ['Hand Hearts', 100]];
const mockUser = n => ({ id: n, name: n, avatar: '' });
const Mock = {
  quiet: false,
  start() {
    const loop = async () => {
      for (;;) {
        // veksle mellom travle og stille perioder, så dødtid-motoren også vises
        const busy = rand(25000, 45000), t0 = now();
        this.quiet = false;
        while (now() - t0 < busy) {
          const r = Math.random();
          if (r < 0.55) onEvent({ type: 'chat', user: mockUser(pick(MOCK_NAMES)), text: pick(MOCK_CHAT) });
          else if (r < 0.75) onEvent({ type: 'like', user: mockUser(pick(MOCK_NAMES)), count: irand(1, 15) });
          else if (r < 0.85) { const g = pick(MOCK_GIFTS.filter(g => g[1] < 1000 || Math.random() < 0.15)); onEvent({ type: 'gift', user: mockUser(pick(MOCK_NAMES)), gift: g[0], diamonds: g[1], count: g[1] < 10 ? irand(1, 5) : 1 }); }
          else if (r < 0.93) onEvent({ type: 'follow', user: mockUser(pick(MOCK_NAMES)) });
          else if (r < 0.96) onEvent({ type: 'share', user: mockUser(pick(MOCK_NAMES)) });
          else onEvent({ type: 'join', user: mockUser(pick(MOCK_NAMES)) });
          await wait(rand(1800, 5000));
        }
        this.quiet = true;
        const quiet = rand(30000, 55000), q0 = now();
        while (now() - q0 < quiet) { await wait(rand(2500, 6000)); if (Math.random() < 0.5) onEvent({ type: 'like', user: mockUser('x'), count: irand(1, 4) }); if ((poll || guess) && Math.random() < 0.7) onEvent({ type: 'chat', user: mockUser(pick(MOCK_NAMES)), text: poll ? pick([poll.a[0], poll.a[1]]) : String(irand(1, 10)) }); }
      }
    };
    loop();
  },
};

// Kontrollpanel (?panel=1 eller trykk P)
function buildPanel() {
  const p = document.getElementById('panel'); if (!p) return;
  const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; p.appendChild(b); };
  const u = () => mockUser(pick(MOCK_NAMES));
  btn('💬 Chat', () => onEvent({ type: 'chat', user: u(), text: pick(MOCK_CHAT) }));
  btn('🌹 Rose', () => onEvent({ type: 'gift', user: u(), gift: 'Rose', diamonds: 1, count: 1 }));
  btn('🍩 Donut', () => onEvent({ type: 'gift', user: u(), gift: 'Doughnut', diamonds: 30, count: 1 }));
  btn('🎁 Big gift', () => onEvent({ type: 'gift', user: u(), gift: 'Hand Hearts', diamonds: 100, count: 2 }));
  btn('👑 Mega gift', () => onEvent({ type: 'gift', user: u(), gift: 'Lion', diamonds: 29999, count: 1 }));
  btn('➕ Follow', () => onEvent({ type: 'follow', user: u() }));
  btn('❤️ 50 likes', () => onEvent({ type: 'like', user: u(), count: 50 }));
  btn('📣 Share', () => onEvent({ type: 'share', user: u() }));
  btn('🌈 Test mythic', () => { forceRarity = 5; onEvent({ type: 'chat', user: { id: 'myt' + Math.random(), name: 'luckyduck', avatar: '' }, text: 'mal meg' }); });
  btn('🔇 Quiet', () => { lastChatAt = now() - CFG.idleAfter * 1000; });
  btn('🔊 Sound on', () => { window.SFX?.unlock(); if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('')); CFG.tts = CFG.tts || (STATE.server && STATE.tts !== 'none' ? 'server' : 'browser'); });
  p.style.display = CFG.panel ? 'flex' : 'none';
  addEventListener('keydown', e => { if (e.key === 'p' || e.key === 'P') p.style.display = p.style.display === 'none' ? 'flex' : 'none'; });
}

// ================================================================ tilkobling
function connectWS() {
  if (!STATE.server) return;
  const ws = new WebSocket(SERVER ? SERVER.replace(/^http/i, 'ws') + '/ws' : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onmessage = m => { try { onEvent(JSON.parse(m.data)); } catch { /* */ } };
  ws.onclose = () => setTimeout(connectWS, 3000);
}
async function detectServer() {
  if (location.protocol === 'file:' && !SERVER) return;
  try {
    const r = await fetch(SERVER + '/api/status', { cache: 'no-store' });
    if (!r.ok) return; const s = await r.json();
    STATE.server = true; STATE.ai = !!s.ai; STATE.tiktok = s.tiktok || 'av';
    STATE.tts = s.tts === 'piper' || s.tts === 'elevenlabs' || s.tts === 'mac' ? s.tts : (s.tts === 'none' ? 'none' : 'browser');
  } catch { /* ingen server: forhåndsvisning */ }
}

// ================================================================ tegneløkke
let lastT = now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  runTweens(t); Painter.update(t); updateParticles(dt); updateBanner(t); cat.update(t); dog.update(t);
  if (disco > 0) disco -= dt;
  if (dark > 0) dark -= dt;
  fx.shake = Math.max(0, fx.shake - dt * 0.8); fx.flash = Math.max(0, fx.flash - dt * 2.2); fx.beams = Math.max(0, fx.beams - dt); if (fx.beams <= 0) fx.rainbow = false;
  updateCam(t, dt);
  ctx.save(); applyShake();
  ctx.fillStyle = '#1a1210'; ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.save(); applyCam();
  ctx.drawImage(bgCache, 0, 0);
  drawAmbient(t); drawGallery(t);
  drawBeams(t);
  drawEasel(t); drawReveal(t);
  if (!(USE3D && draw3D('dog', t))) drawDog(t);
  drawDesk(t);
  if (!(USE3D && draw3D('cat', t))) drawCat(t);
  drawDark();
  drawDisco(t);
  drawSpots(t);
  drawParticles();
  drawUnicorn(t);
  ctx.restore();
  drawLeaderboard(t); drawHeader(t); // like-målet er fjernet (Jan 2026-12-16)
  drawPoll(t); drawGuess(t);
  drawQueue(t);
  drawBubble(dog, t); drawBubble(cat, t);
  drawBanner(t);
  ctx.restore();
  drawFlash();
  drawStatus();
  requestAnimationFrame(frame);
}

(async () => {
  buildBackground(); Voice.init(); buildPanel();
  await detectServer();
  // Ligger siden på nett og serveren ikke er startet ennå: ikke testmodus, bare prøv igjen til den svarer
  if (HOSTED && !STATE.server && !CFG.mock) {
    if (Q.get('tts')) CFG.tts = Q.get('tts');
    requestAnimationFrame(frame);
    while (!STATE.server) { await wait(3000); await detectServer(); }
    connectWS(); director(); chatResponder(); liveLoop();
    window.KH = { cat, dog, CAM, SUBJECTS, onEvent, say, CFG, STATE, parseWishes, applyWishes, STYLES, fakeAvatar, wishLabels, SERVER };
    return;
  }
  if (!STATE.server) { CFG.mock = true; CFG.panel = true; STATE.tts = 'browser'; const pn = document.getElementById('panel'); if (pn) pn.style.display = 'flex'; }
  if (Q.get('tts')) CFG.tts = Q.get('tts');
  else if (!STATE.server) CFG.tts = 'none'; // forhåndsvisning uten server: start stille, trykk «Lyd på»
  connectWS();
  if (CFG.mock) Mock.start();
  requestAnimationFrame(frame);
  director(); chatResponder(); liveLoop();
  window.KH = { cat, dog, CAM, SUBJECTS, onEvent, say, CFG, STATE, parseWishes, applyWishes, STYLES, fakeAvatar, wishLabels }; // for feilsøking i konsollen
})();
})();
