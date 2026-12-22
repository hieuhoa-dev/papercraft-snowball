// Where a match comes from: the rules in this page, or the server. Both give the stage the same thing to draw.
import { game, predict, RULES } from './rules.js';

const DT = RULES.dt, mixAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** The moment a share k of the way from snapshot a to snapshot b. */
function between(a, b, k) {
  if (!a || a === b) return { ...b, p: b.p.map((q) => ({ ...q })), b: b.b.map(ball) };
  const was = new Map(a.b.map((v) => [v[0], v]));
  return {
    ...b,
    p: b.p.map((q, i) => { const o = a.p[i], jump = Math.hypot(q.x - o.x, q.z - o.z) > 4 ? 1 : k; return { ...q, x: o.x + (q.x - o.x) * jump, z: o.z + (q.z - o.z) * jump, a: mixAngle(o.a, q.a, k), ch: q.ch >= 0 && o.ch >= 0 ? o.ch + (q.ch - o.ch) * k : q.ch }; }),
    b: b.b.map((v) => { const o = was.get(v[0]); return ball(o ? [v[0], o[1] + (v[1] - o[1]) * k, o[2] + (v[2] - o[2]) * k, o[3] + (v[3] - o[3]) * k] : v); }),
  };
}
const ball = ([id, x, y, z]) => ({ id, x, y, z });

/** Against the machine: everything runs here. me -1: only bots, the village behind the menu. */
export class LocalMatch {
  constructor({ size, difficulty, name = null }) {
    game.start({ size, difficulty, name }); this.me = name === null ? -1 : 0; this.cur = this.prev = game.snapshot(); this.acc = 0; this.paused = false;
  }
  get players() { return this.cur.p; }
  frame(dt, read) {
    const events = [];
    if (!this.paused) this.acc += dt;
    let input = null;
    while (this.acc >= DT) {
      this.acc -= DT; input ??= read(this.cur.p[Math.max(0, this.me)]);
      game.step(input); this.prev = this.cur; this.cur = game.snapshot(); events.push(...this.cur.e);
    }
    const view = between(this.prev, this.cur, this.acc / DT);
    if (this.me >= 0 && this.cur.ph === 1 && !this.paused) view.p[0].a = read(view.p[0]).aim;
    return { view, events };
  }
  stop() {}
}

const DELAY = 0.1;   // others are shown this far in the past, so a late packet does not stutter

/** Online: the server decides; our own kid moves at once and is corrected quietly. */
export class OnlineMatch {
  constructor(net, me) {
    this.net = net; this.me = me; this.snaps = []; this.offset = null; this.seq = 0; this.batch = []; this.last = null; this.acc = 0;
    this.err = [0, 0]; this.was = [0, 0]; this.now = [0, 0]; this.frozen = true; predict.start();
  }
  get players() { return this.snaps.at(-1)?.p ?? []; }
  get ready() { return this.snaps.length > 0; }
  receive(ack, s) {
    const at = s.tick * DT - performance.now() / 1000, p = s.p[this.me], first = this.offset === null;
    this.offset = first ? at : this.offset + (at - this.offset) * (at > this.offset ? 0.3 : 0.05);
    this.snaps.push(s); if (this.snaps.length > 40) this.snaps.shift();
    if (!p) return;
    const [x, z] = this.now, frozen = s.ph !== 1 || p.dn > 0, back = this.frozen && !frozen; this.frozen = frozen;
    predict.correct(ack, p, frozen, s.w);
    const nx = predict.x, nz = predict.z, dx = x - nx, dz = z - nz;
    // hide a small correction by letting it melt away; a big one (sent home) is a jump
    this.err = first || back || Math.hypot(dx, dz) > 4 ? [0, 0] : [this.err[0] + dx, this.err[1] + dz];
    this.was = [this.was[0] - dx, this.was[1] - dz]; this.now = [nx, nz]; if (first || back) this.was = [nx, nz];
  }
  frame(dt, read) {
    const now = performance.now() / 1000, latest = this.snaps.at(-1); if (!latest) return { view: null, events: [] };
    this.acc = Math.min(0.25, this.acc + (this.last === null ? 0 : now - this.last)); this.last = now;
    while (this.acc >= DT) {
      this.acc -= DT; const i = read({ x: this.now[0], z: this.now[1] }); this.input = i;
      predict.step(++this.seq, i); this.was = this.now; this.now = [predict.x, predict.z]; this.batch.push([+i.mx.toFixed(3), +i.mz.toFixed(3), +i.aim.toFixed(3), i.fire ? 1 : 0]);
      if (this.batch.length >= 2) { this.net.send({ t: 'i', s: this.seq - this.batch.length + 1, i: this.batch }); this.batch = []; }
    }
    const tick = (now + this.offset - DELAY) / DT; let b = 0; while (b < this.snaps.length - 1 && this.snaps[b].tick < tick) b++;
    const B = this.snaps[b], A = this.snaps[Math.max(0, b - 1)], view = between(A, B, A === B ? 1 : Math.min(1, Math.max(0, (tick - A.tick) / (B.tick - A.tick))));
    const events = [];
    for (const s of this.snaps) if (!s.done && s.tick <= tick) { s.done = true; events.push(...s.e); }
    const p = view.p[this.me], mine = latest.p[this.me];
    if (p && mine) {
      Object.assign(p, { hp: mine.hp, am: mine.am, pk: mine.pk, dn: mine.dn, sf: mine.sf });
      if (!this.frozen) {
        const k = this.acc / DT, fade = Math.exp(-dt * 12); this.err = [this.err[0] * fade, this.err[1] * fade];
        p.x = this.was[0] + (this.now[0] - this.was[0]) * k + this.err[0]; p.z = this.was[1] + (this.now[1] - this.was[1]) * k + this.err[1];
        p.a = this.input?.aim ?? p.a; p.ch = predict.charge;
        if (dt > 0) { p.vx = (this.now[0] - this.was[0]) / DT; p.vz = (this.now[1] - this.was[1]) / DT; }
      }
    }
    view.tl = latest.tl; view.ph = latest.ph; view.sc = latest.sc;
    return { view, events };
  }
  stop() {}
}
