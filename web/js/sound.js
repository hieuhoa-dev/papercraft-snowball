// Soft paper and snow sounds. The kit's flaps for cards that fold; short filtered noise for throws and snow.
import { PaperSound, noiseGen } from 'papercraft/lib/paper-sound.js';
import { FeltPianoPlayer } from 'papercraft/lib/paper-music.js';
import { store } from './settings.js';

let muted = store.get('muted', '0') === '1';
// the harness keeps its own PaperSound, so the switch works on the class
const play = PaperSound.prototype._play; PaperSound.prototype._play = function (...a) { return muted ? false : play.apply(this, a); };
const paper = new PaperSound({ spacing: 0.12, spacingJitter: 0.03, maxVoices: 10 }), harp = new FeltPianoPlayer({});
harp.muted = muted;

const RECIPES = {   // length s, cutoff from -> to Hz, attack s, decay s, level
  throw: [0.22, 900, 2600, 0.05, 0.07, 0.3], splat: [0.2, 1500, 420, 0.003, 0.045, 0.5], wall: [0.26, 1100, 300, 0.003, 0.06, 0.65],
  break: [0.6, 1300, 220, 0.004, 0.16, 0.9], hit: [0.28, 1900, 300, 0.002, 0.06, 0.95], pack: [0.14, 700, 1200, 0.02, 0.04, 0.3],
};
const buffers = {};
function buffer(ctx, k) {
  if (buffers[k]) return buffers[k];
  const [len, f0, f1, at, dec] = RECIPES[k], sr = ctx.sampleRate, n = Math.floor(len * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), noise = noiseGen(k.length * 991 + 7);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, f = f0 + (f1 - f0) * Math.min(1, t / (dec * 3)), a = 1 - Math.exp(-2 * Math.PI * f / sr);
    // snow crunches: the noise comes in grains
    const crunch = k === 'throw' ? 1 : 0.55 + 0.45 * Math.sign(Math.sin(t * 2 * Math.PI * (70 + 40 * Math.sin(t * 90))));
    lp += (noise() * crunch - lp) * a; lp2 += (lp - lp2) * a;
    const env = t < at ? t / at : Math.exp(-(t - at) / dec), thud = k === 'hit' || k === 'break' ? Math.sin(2 * Math.PI * (95 - 60 * t) * t) * Math.exp(-t / 0.07) * 0.35 : 0;
    d[i] = (lp2 * 2.2 + thud) * env * Math.min(1, (n - i) / 300);
  }
  return (buffers[k] = b);
}

export const sound = {
  get muted() { return muted; },
  set muted(m) { muted = m; store.set('muted', m ? '1' : '0'); harp.setMuted(m); },
  /** Browsers allow audio only after a gesture. */
  unlock() { const ctx = paper.unlock(); harp.unlock(ctx); },
  play(k, { pan = 0, far = 0 } = {}) {
    const ctx = paper.ctx; if (!ctx || muted || ctx.state !== 'running') return;
    const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = buffer(ctx, k); s.playbackRate.value = 0.9 + Math.random() * 0.2; g.gain.value = RECIPES[k][5] * 0.5 / (1 + (far / 16) ** 2); p.pan.value = Math.max(-0.6, Math.min(0.6, pan));
    s.connect(g).connect(p).connect(ctx.destination); s.start();
  },
  flap: (up, pan = 0) => paper.flap({ size: 0.45, up, pan }),
  step: (foot, pan = 0) => paper.step({ surface: 'grass', foot, pan }),
  chime: (kind) => harp.chime({ start: [72, 79, 84], win: [72, 76, 79, 84, 88], lose: [76, 72, 69, 64], draw: [72, 76, 72] }[kind], { vel: 0.16, step: 0.1 }),
};
