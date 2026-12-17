// Lydeffekter for scenen – alt lages med Web Audio i nettleseren (ingen lydfiler, ingen lisenser).
// Pensel mens katten maler, tikk + trommevirvel mens sjeldenheten spinner, og en avsløringslyd
// som går fra litt trist (Common) til full hype (Mythic).
// Volum: ?sfx=0.7 (0 = av), ganges med ?vol.
(() => {
'use strict';
const Q = new URLSearchParams(location.search);
const LEVEL = clamp(Number(Q.get('sfx') ?? 0.7), 0, 2) * clamp(Number(Q.get('vol') || 1), 0, 1);
function clamp(v, a, b) { return Math.max(a, Math.min(b, isNaN(v) ? a : v)); }
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12); // MIDI-nummer -> Hz

let ac = null, master = null, noiseBuf = null;
function ctx() {
  if (LEVEL <= 0) return null;
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ac = new AC();
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
    master = ac.createGain(); master.gain.value = LEVEL;
    const out = ac.createGain(); out.gain.value = 0.74; // litt headroom så Mythic ikke klipper
    master.connect(comp); comp.connect(out); out.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}
// Nettlesere (ikke OBS) krever et klikk før lyd – lås opp ved første klikk/tast
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => ctx(), { once: true });

// ---------------------------------------------------------------- byggeklosser
function env(g, t, peak, a, hold, r) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r);
  return t + a + hold + r;
}
// Én tone. o: { type, gain, a, hold, r, glide (Hz å gli til), vib (Hz), vibDepth (cent), lp (lavpass Hz), lpTo, detune, dest }
function tone(freq, t, o = {}) {
  const a = ac; if (!a) return;
  const osc = a.createOscillator(), g = a.createGain();
  osc.type = o.type || 'triangle'; osc.frequency.setValueAtTime(freq, t); if (o.detune) osc.detune.value = o.detune;
  const end = env(g, t, o.gain ?? 0.2, o.a ?? 0.005, o.hold ?? 0.05, o.r ?? 0.25);
  if (o.glide) osc.frequency.exponentialRampToValueAtTime(o.glide, end);
  if (o.vib) { const l = a.createOscillator(), lg = a.createGain(); l.frequency.value = o.vib; lg.gain.value = o.vibDepth ?? 30; l.connect(lg); lg.connect(osc.detune); l.start(t); l.stop(end + 0.05); }
  let node = osc;
  if (o.lp) { const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t); if (o.lpTo) f.frequency.exponentialRampToValueAtTime(o.lpTo, t + (o.a ?? 0.005) + (o.hold ?? 0.05)); f.Q.value = o.q ?? 1; node.connect(f); node = f; }
  node.connect(g); g.connect(o.dest || master);
  osc.start(t); osc.stop(end + 0.05);
}
// Støy gjennom et filter. o: { gain, a, hold, r, type ('bandpass'|'highpass'|'lowpass'), f, fTo, q, am (Hz – virvel), dest }
function noise(t, o = {}) {
  const a = ac; if (!a) return null;
  const s = a.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = o.rate ?? 1;
  const f = a.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.setValueAtTime(o.f ?? 1500, t); f.Q.value = o.q ?? 1;
  const g = a.createGain();
  const end = env(g, t, o.gain ?? 0.2, o.a ?? 0.005, o.hold ?? 0.05, o.r ?? 0.2);
  if (o.fTo) f.frequency.exponentialRampToValueAtTime(o.fTo, end);
  let last = g;
  if (o.am) { const m = a.createGain(), l = a.createOscillator(), lg = a.createGain(); m.gain.value = 0.5; l.type = 'square'; l.frequency.value = o.am; lg.gain.value = 0.5; l.connect(lg); lg.connect(m.gain); g.connect(m); last = m; l.start(t); l.stop(end + 0.05); }
  s.connect(f); f.connect(g); last.connect(o.dest || master);
  s.start(t, Math.random() * 1.5); s.stop(end + 0.05);
  return { src: s, gain: g, end };
}
const kick = (t, gain = 0.9) => tone(150, t, { type: 'sine', gain, a: 0.002, hold: 0.02, r: 0.35, glide: 40 });
const snare = (t, gain = 0.3) => { noise(t, { type: 'highpass', f: 1800, gain, hold: 0.01, r: 0.14 }); tone(200, t, { type: 'triangle', gain: gain * 0.6, hold: 0.01, r: 0.08, glide: 120 }); };
const crash = (t, gain = 0.25, len = 1.6) => noise(t, { type: 'highpass', f: 5000, gain, a: 0.002, hold: 0.02, r: len });
const sparkle = (t, n = 8, spread = 0.6, gain = 0.06, lo = 84, hi = 100) => { for (let k = 0; k < n; k++) tone(NOTE(Math.round(rand(lo, hi))), t + rand(0, spread), { type: 'sine', gain, hold: 0.01, r: rand(0.15, 0.4) }); };
// Messing: tre litt forstemte sagtann gjennom et lavpass som åpner seg
const brass = (freq, t, dur, gain = 0.12, bright = 2600) => { for (const d of [-9, 0, 8]) tone(freq, t, { type: 'sawtooth', gain: gain / 2, a: 0.03, hold: dur, r: 0.25, detune: d, lp: 500, lpTo: bright, q: 2 }); };
const chord = (notes, t, dur, gain, bright) => notes.forEach(n => brass(NOTE(n), t, dur, gain, bright));
const coins = (t, n = 14, spread = 1.4) => { for (let k = 0; k < n; k++) { const s = t + rand(0, spread), f = NOTE(pick([88, 91, 93, 96])); tone(f, s, { type: 'square', gain: 0.035, hold: 0.03, r: 0.12, lp: 6000 }); tone(f * 1.33, s + 0.06, { type: 'square', gain: 0.03, hold: 0.04, r: 0.2, lp: 6000 }); } };
const whoosh = (t, dur = 0.5, up = true, gain = 0.2) => noise(t, { type: 'bandpass', f: up ? 400 : 4000, fTo: up ? 5000 : 300, q: 2, gain, a: dur * 0.7, hold: 0, r: dur * 0.3 });
const cheer = (t, dur = 2.5, gain = 0.12) => { noise(t, { type: 'bandpass', f: 1300, q: 0.7, gain, a: 0.25, hold: dur, r: 1.2 }); noise(t, { type: 'bandpass', f: 2600, q: 1.5, gain: gain * 0.5, a: 0.3, hold: dur * 0.8, r: 1 }); for (let k = 0; k < 10; k++) tone(NOTE(Math.round(rand(74, 86))), t + rand(0.1, dur), { type: 'sine', gain: 0.03, a: 0.04, hold: 0.08, r: 0.2, glide: NOTE(Math.round(rand(86, 92))) }); };
const airhorn = (t, dur, gain = 0.1) => { for (const [f, d] of [[466, 0], [466, 12], [698, -6], [233, 4]]) tone(f, t, { type: 'sawtooth', gain: gain / 2, a: 0.01, hold: dur, r: 0.08, detune: d, glide: f * 0.97, lp: 3500 }); };

// ---------------------------------------------------------------- lydene
let roll = null;
const SFX = {
  unlock() { ctx(); },

  // Penselstrøk mens katten maler (nøytralt – røper ikke sjeldenheten)
  brush() {
    if (!ctx()) return; const t = ac.currentTime + 0.01;
    const up = Math.random() < 0.5;
    noise(t, { type: 'bandpass', f: up ? rand(700, 1100) : rand(2200, 3200), fTo: up ? rand(2200, 3200) : rand(700, 1100), q: 1.4, gain: rand(0.05, 0.09), a: 0.05, hold: rand(0.05, 0.14), r: 0.12, rate: 0.8 });
    if (Math.random() < 0.18) tone(rand(160, 220), t, { type: 'sine', gain: 0.08, hold: 0.01, r: 0.1, glide: 90 }); // «dask» mot lerretet
  },
  // Ferdig maleri – en liten, nøytral «pling-pling»
  paintDone() {
    if (!ctx()) return; const t = ac.currentTime + 0.01;
    tone(NOTE(79), t, { type: 'triangle', gain: 0.16, hold: 0.06, r: 0.3 }); tone(NOTE(84), t + 0.11, { type: 'triangle', gain: 0.16, hold: 0.08, r: 0.5 });
    sparkle(t + 0.15, 5, 0.35, 0.04);
  },

  // Sjeldenhetshjulet: trommevirvel under, tikk for hvert hakk
  spinStart() {
    if (!ctx()) return; this.spinStop(true); const t = ac.currentTime + 0.01;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.3); g.connect(master);
    const n = noise(t, { type: 'bandpass', f: 2200, q: 0.8, gain: 0.07, a: 0.2, hold: 60, r: 0.1, am: 22, dest: g });
    n.gain.gain.cancelScheduledValues(t + 0.3); n.gain.gain.setValueAtTime(0.07, t + 0.3); n.gain.gain.linearRampToValueAtTime(0.2, t + 4); // crescendo
    roll = { g, n };
  },
  spinTick(p) { // p = 0..1 hvor langt i spinnet
    if (!ctx()) return; const t = ac.currentTime + 0.005;
    tone(900 + p * 900, t, { type: 'square', gain: 0.05, a: 0.001, hold: 0.005, r: 0.035, lp: 4000 });
    noise(t, { type: 'highpass', f: 3000, gain: 0.05, hold: 0.002, r: 0.02 });
  },
  spinStop(quiet) {
    if (!roll || !ac) { roll = null; return; } const t = ac.currentTime;
    roll.g.gain.cancelScheduledValues(t); roll.g.gain.setValueAtTime(roll.g.gain.value, t); roll.g.gain.exponentialRampToValueAtTime(0.0001, t + (quiet ? 0.05 : 0.12));
    try { roll.n.src.stop(t + 0.2); } catch { /* */ } roll = null;
  },

  // Avsløringen – fra litt trist til full hype
  reveal(i) {
    if (!ctx()) return; this.spinStop(); const t = ac.currentTime + 0.03;
    if (i <= 0) {                                    // COMMON: trist trombone eller en lekk ballong
      if (Math.random() < 0.6) {
        [62, 61, 60].forEach((n, k) => tone(NOTE(n - 12), t + k * 0.38, { type: 'sawtooth', gain: 0.24, a: 0.03, hold: 0.24, r: 0.1, lp: 900 }));
        tone(NOTE(47), t + 1.14, { type: 'sawtooth', gain: 0.24, a: 0.03, hold: 0.9, r: 0.35, lp: 900, vib: 6, vibDepth: 45, glide: NOTE(46) });
      } else {
        tone(NOTE(76), t, { type: 'sine', gain: 0.2, a: 0.02, hold: 0.9, r: 0.2, glide: NOTE(52), vib: 7, vibDepth: 20 });
        tone(NOTE(40), t + 1.05, { type: 'triangle', gain: 0.26, hold: 0.05, r: 0.4, glide: NOTE(35) });
      }
    } else if (i === 1) {                            // UNCOMMON: hyggelig «ding-ding» og litt glitter
      tone(NOTE(72), t, { type: 'triangle', gain: 0.26, hold: 0.06, r: 0.3 });
      tone(NOTE(79), t + 0.12, { type: 'triangle', gain: 0.26, hold: 0.1, r: 0.6 });
      sparkle(t + 0.2, 7, 0.5, 0.045);
    } else if (i === 2) {                            // RARE: whoosh + klokkespill opp
      whoosh(t - 0.02, 0.35, true, 0.12);
      [72, 76, 79, 84, 88].forEach((n, k) => { tone(NOTE(n), t + k * 0.09, { type: 'triangle', gain: 0.24, hold: 0.06, r: 0.6 }); tone(NOTE(n + 12), t + k * 0.09, { type: 'sine', gain: 0.07, hold: 0.02, r: 0.5 }); });
      kick(t + 0.45, 0.5); sparkle(t + 0.45, 12, 0.8, 0.05);
    } else if (i === 3) {                            // EPIC: smell + «DUN-DUN!» med messing
      kick(t, 0.9); crash(t, 0.18, 1.2); chord([48, 55, 60, 64], t, 0.12, 0.13, 2200);
      kick(t + 0.28, 0.9); chord([50, 57, 62, 66], t + 0.28, 0.12, 0.13, 2400);
      kick(t + 0.56, 1); crash(t + 0.56, 0.22, 1.8); chord([52, 59, 64, 68, 71], t + 0.56, 1.0, 0.15, 3200);
      whoosh(t + 0.5, 0.6, true, 0.1); sparkle(t + 0.6, 18, 1.2, 0.05);
    } else if (i === 4) {                            // LEGENDARY: fanfare, mynter og jubel
      [[67, 0, 0.1], [67, 0.16, 0.1], [67, 0.32, 0.1], [72, 0.48, 0.55], [67, 1.12, 0.12], [72, 1.3, 1.2]].forEach(([n, d, len]) => brass(NOTE(n), t + d, len, 0.17, 3800));
      chord([60, 64, 67], t + 1.3, 1.2, 0.09, 3000);
      [0, 0.48, 1.3].forEach(d => kick(t + d, 1)); [0.16, 0.32, 1.12].forEach(d => snare(t + d, 0.25));
      crash(t + 0.48, 0.2, 1.5); crash(t + 1.3, 0.26, 2.2);
      coins(t + 0.5, 22, 2.2); cheer(t + 1.2, 2.2, 0.1); sparkle(t + 1.3, 20, 1.5, 0.05);
    } else {                                         // MYTHIC: stigning, smell, lufthorn, kor, fanfare – ALT
      noise(t, { type: 'highpass', f: 300, fTo: 8000, q: 1, gain: 0.18, a: 1.1, hold: 0, r: 0.05 });
      tone(NOTE(48), t, { type: 'sawtooth', gain: 0.07, a: 1.1, hold: 0, r: 0.05, glide: NOTE(72), lp: 4000 });
      for (let k = 0; k < 8; k++) snare(t + 0.2 + k * (0.9 / 8) * (1 - k * 0.04), 0.12 + k * 0.03);
      const h = t + 1.15;
      kick(h, 1); tone(70, h, { type: 'sine', gain: 0.6, a: 0.005, hold: 0.3, r: 1.2, glide: 30 }); crash(h, 0.3, 2.5);
      airhorn(h, 0.18, 0.12); airhorn(h + 0.28, 0.18, 0.12); airhorn(h + 0.56, 0.7, 0.13);
      [60, 64, 67, 72, 76].forEach(n => [-12, 7, 0].forEach(d => tone(NOTE(n), h + 0.1, { type: 'sawtooth', gain: 0.018, a: 0.6, hold: 2.2, r: 1.4, detune: d, lp: 1600, vib: 5, vibDepth: 10 }))); // kor-teppe
      const f = h + 1.4;
      [[72, 0, 0.1], [72, 0.14, 0.1], [72, 0.28, 0.1], [79, 0.42, 0.4], [76, 0.9, 0.12], [84, 1.06, 1.4]].forEach(([n, d, len]) => brass(NOTE(n), f + d, len, 0.15, 4500));
      [0, 0.42, 1.06].forEach(d => { kick(f + d, 1); crash(f + d, 0.2, 1.6); });
      coins(h + 0.4, 34, 3.2); cheer(h + 0.3, 3.5, 0.12); sparkle(h, 40, 3.5, 0.05, 86, 104);
    }
  },

  // Enhjørningen (Mythic): magisk harpe-glissando på strålen, whoosh når baskerluen blir stjålet
  magic() { if (!ctx()) return; const t = ac.currentTime + 0.01; [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96].forEach((n, k) => tone(NOTE(n), t + k * 0.05, { type: 'triangle', gain: 0.1, hold: 0.02, r: 0.5 })); sparkle(t + 0.5, 14, 1, 0.05); },
  whoosh(up = false) { if (!ctx()) return; whoosh(ac.currentTime + 0.01, 0.4, up, 0.15); },
};
window.SFX = SFX;
})();
