// The Rust rules (web/snowball.wasm) behind a small JS face. Text crosses through one shared buffer in wasm memory.
const { instance } = await load();
const x = instance.exports, enc = new TextEncoder(), dec = new TextDecoder();

async function load() {
  const url = new URL('../snowball.wasm', import.meta.url);
  try { return await WebAssembly.instantiateStreaming(fetch(url)); }
  catch { // a host that serves .wasm with another content type
    const r = await fetch(url);
    if (!r.ok) throw new Error(`snowball.wasm: HTTP ${r.status}`);
    return WebAssembly.instantiate(await r.arrayBuffer());
  }
}
const send = (bytes) => { const at = x.input_ptr(bytes.length); new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes); return bytes.length; };
const read = (len) => JSON.parse(dec.decode(new Uint8Array(x.memory.buffer, x.output_ptr(), len)));

export const RULES = read(x.map_json());

export const game = {
  start({ seed = (Math.random() * 2 ** 32) >>> 0, size, difficulty, name = null }) {
    x.game_new(seed, size, difficulty, name !== null, send(enc.encode(name ?? '')));
  },
  step: (i) => x.game_step(i.mx, i.mz, i.aim, i.fire),
  snapshot: () => read(x.game_snapshot()),
};

export const predict = {
  start: () => x.predict_new(),
  step: (seq, i) => x.predict_step(seq, i.mx, i.mz, i.aim, i.fire),
  correct(ack, p, frozen, walls) { x.predict_correct(ack, p.x, p.z, p.vx, p.vz, p.ch, p.am, frozen, send(Uint8Array.from(walls))); },
  get x() { return x.predict_x(); },
  get z() { return x.predict_z(); },
  get charge() { return x.predict_charge(); },
};

/** Points along a throw, the same arc the rules fly, until it reaches the ground. */
export function arc(px, pz, aim, charge, step = 0.07) {
  const T = RULES.throw, v = T.vMin + (T.vMax - T.vMin) * charge, flat = v * Math.cos(T.pitch), up = v * Math.sin(T.pitch), s = Math.sin(aim), c = Math.cos(aim), out = [];
  for (let t = step; ; t += step) {
    const y = T.hand + up * t - T.gravity * t * t / 2, r = T.reach + flat * t;
    if (y < 0.1) {
      const land = (up + Math.sqrt(up * up + 2 * T.gravity * T.hand)) / T.gravity, R = T.reach + flat * land;
      out.push([px + s * R, 0, pz + c * R]); return out;
    }
    out.push([px + s * r, y, pz + c * r]);
  }
}
