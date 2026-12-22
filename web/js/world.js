// The village: the kit's harness (paper, light, lens, hinges) with this game's ground, pieces and camera.
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { boxFold, prismFold } from 'papercraft/lib/paperkit-3d.js';
import { createLife } from 'papercraft/lib/paper-life.js';
import { createHarness } from 'papercraft/harness.js';
import * as K from './pieces.js';
import { RULES } from './rules.js';
import { LOW } from './settings.js';

const { C } = K, [AX, AZ] = RULES.arena;
const touch = matchMedia('(pointer: coarse)').matches;
export const VIEW = { pitch: 49, dist: touch ? 50 : 60, fov: 26 };

export function buildWorld() {
  const H = createHarness({
    ground: C.ground, stock: '#eef1f6', bounds: { x0: -52, x1: 52, z0: -48, z1: 34 }, heroHeight: 3.6, roam: true,
    view: { ...VIEW, target: [0, 1.5, 0], closer: 1.5 },
    light: { key: '#fff0dc', keyIntensity: 3.0, keyDir: [-0.75, 1.0, 0.5], fill: '#a9bfe4', fillIntensity: 0.95, sky: '#dfe9fb', ground: '#9fb0d0', skyIntensity: 0.55,
      leak: '#6c84b0', target: undefined, shadowExtent: 46, mapSize: LOW ? 2048 : 4096 },
    lens: { focusBand: 0.62, ramp: 0.3, maxBlur: 11, tint: [1.0, 1.0, 1.02], saturation: 1.04, greenDesat: 0.1, exposure: 0.8, contrast: 1.14, haze: '#aab9d6', hazeStart: 30, hazeEnd: 80, hazeAmount: 0.35,
      shadowTint: '#2a3462', vignette: 0.05, vignetteColor: '#2a3560', aoTint: '#4a5c8e', edgeLineColor: '#8b98b8', grain: 0.008 },
  });
  const { THREE } = H;

  // ---- the page: trodden snow, a frozen pond in the middle, each home side washed in its team's colour ----
  H.printGround(({ g, ppu, X, Z, rnd, washes, torn, water, line, drifts }) => {
    washes([C.wash, C.washPale, C.washPale, C.wash]);
    const blob = (cx, cz, rx, rz, w = 0.08) => Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2, k = 1 + w * Math.sin(a * 3 + cx) + w * 0.6 * Math.sin(a * 5 + cz); return [cx + Math.cos(a) * rx * k, cz + Math.sin(a) * rz * k]; });
    torn(blob(0, 0, AX + 2.6, AZ + 2.4, 0.025), P2.rgba('#e6eaf3', 0.75), 'rgba(255,255,255,0.8)');
    for (const t of [0, 1]) { const s = t ? 1 : -1; torn(blob(s * 21.5, 0.6, 4.6, 12.5, 0.06), P2.rgba(P2.mix(K.TEAM[t].main, '#e6eaf3', 0.62), 0.6), 'rgba(255,255,255,0.85)'); }
    water(blob(0, 1.2, 5.0, 8.2, 0.07), { colors: [C.ice, C.iceDeep], rim: '#f4f6fb', marks: 'cracks', markColor: 'rgba(255,255,255,0.85)' });
    // paths trodden from each home to the pond
    for (const s of [-1, 1]) for (const z of [-7.5, 1, 9]) {
      const p = P2.pathLine([[s * 21, z * 0.6], [s * 14, z * 0.3 + 1], [s * 6, z]]).pts; line(p, 1.1, P2.rgba(C.track, 0.35));
      p.forEach(([x, y], i) => { if (i % 2) return; g.fillStyle = P2.rgba('#8fa0c2', 0.5); g.beginPath(); g.ellipse(X(x), Z(y + (i % 4 ? 0.28 : -0.28)), 0.26 * ppu, 0.14 * ppu, 0, 0, 7); g.fill(); });
    }
    drifts((x, y) => { g.fillStyle = rnd() < 0.6 ? 'rgba(255,255,255,0.8)' : P2.rgba('#93a5c8', 0.6); g.beginPath(); g.arc(x, y, 1 + rnd() * 2.2, 0, 7); g.fill(); });
  });

  // ---- what the rules know about: drawn exactly where people bump into it ----
  const r = P2.rng(77), between = (a, b) => a + r() * (b - a);
  const pines = [7.6, 8.4, 9.2].map((h) => { const [pts, paint] = K.pine(r, h); return { h, pts, materials: H.printed(pts, paint, { cross: true }) }; });
  const pine = (x, z, h) => { const p = pines[Math.floor(r() * pines.length)]; H.popup(p.pts, null, { x, z, cross: true, scale: h / p.h, sway: 0.4, materials: p.materials }); };
  const life = createLife({ scene: H.scene, camera: H.camera, heroHeight: H.heroHeight, seed: 5, wind: [0.9, 0.3] });
  for (const o of RULES.map.obstacles) {
    if (o.kind === 'pine') pine(o.x, o.z, o.h);
    else if (o.kind === 'rock') { for (const [dx, dz, k] of [[-0.35, -0.6, 1], [0.4, 0.1, 0.86], [-0.2, 0.75, 0.62]]) H.popup(...K.rock(r, o.hx * 2 * k, o.h * k), { x: o.x + dx * o.hx * 0.6, z: o.z + dz * o.hx * 0.8, yaw: between(-0.12, 0.12) }); }
    else if (o.kind === 'snowman') H.popup(...K.snowman(), { x: o.x, z: o.z, cross: 'half', yaw: -0.15 });
    else if (o.kind === 'house') {
      const node = boxFold({ w: o.hx * 2, d: o.hz * 2, wallH: 3.1, roofH: 2.4, overhang: 0.35, paper: H.paper, seed: 9, paints: cabinPaints, print: H.cardOpts(o.x, o.z) });
      const h = H.popup(null, null, { node, height: o.h, x: o.x, z: o.z + o.hz, yaw: 0 });
      H.glowing(h.group); life.puffs({ at: [[o.x - 1.4, o.h + 0.5, o.z]], colors: ['#f7f9fd', '#dbe3f1'] });
    }
  }
  const { hx, hz, h: wallH, hp } = RULES.wall;
  const walls = RULES.map.walls.map((w, i) => {
    const node = prismFold([[-hx, hz], [hx, hz], [hx, -hz], [-hx, -hz]], { h: wallH, center: true, paper: H.paper, seed: 200 + i * 9, paints: { wall: K.block.wall, roof: K.block.lid }, print: H.cardOpts(w.x, w.z) });
    const hinge = H.popup(null, null, { node, height: wallH, x: w.x, z: w.z, yaw: 0, level: true });
    return { hinge, node, x: w.x, z: w.z, hp, shake: 0, lean: i % 2 ? 1 : -1 };
  });

  // ---- the village around the arena: groups of different things, never in front of the play ----
  const put = (piece, x, z, o = {}) => H.popup(...piece, { x, z, ...o });
  for (const [x, z, h] of [[-19, -17.4, 8.5], [-14.5, -19.5, 9.5], [-24, -20, 9], [6.5, -18.6, 8.6], [10.5, -21, 9.8], [21, -17.8, 8.4], [25.5, -20, 9.4], [-7.5, -20.8, 9], [-30.5, -12, 8.8], [-33, -5, 9.4], [30.5, -11, 9], [33.5, -4, 8.6], [-31.5, 5, 7.6], [32, 6.5, 8]]) pine(x, z, h);
  const far = P2.rng(31);
  for (let i = 0; i < (LOW ? 16 : 34); i++) { const x = (far() - 0.5) * 92, z = -24 - far() * 20; pine(x, z, 7.5 + far() * 2.6); }
  for (let i = 0; i < (LOW ? 6 : 14); i++) { const s = i % 2 ? 1 : -1; pine(s * (35 + far() * 13), -16 + far() * 36, 7 + far() * 2.4); }
  for (const [x, z, w, h] of [[-11, -16.8, 7, 2.2], [15.5, -17, 8, 2.6], [-28.5, -16, 7, 3], [29, -16.5, 7.5, 3], [-29, 1, 5, 2], [29.6, 1.6, 5, 2.1], [-3.5, -17.5, 6, 1.9]]) { put(K.drift(r, w, h, 0.35), x, z - 0.8); put(K.drift(r, w * 0.75, h * 0.66, 0), x + w * 0.16, z); }
  for (const [x, z] of [[-17, -16.4], [11.5, -16.4], [-27.8, -8.5], [28, -7.5], [-28, 9.5], [28.4, 11]]) put(K.bush(r, between(3, 3.8)), x, z, { sway: 0.4 });
  put(K.birch(), -10.6, -18.2, { cross: true, sway: 0.4 }); put(K.birch(), 18.2, -19, { cross: true, sway: 0.4 }); put(K.birch(), 29.8, 14, { cross: true, scale: 0.8 });
  put(K.logs(), 5.4, -15.8, { yaw: -0.15 }); put(K.logs(), -29, -2.6, { yaw: 0.3, scale: 0.85 }); put(K.sled(), -6.4, -15.9, { yaw: 0.2 }); put(K.sled(), 28.6, -1.6, { yaw: -0.3, scale: 0.9 });
  for (const s of [-1, 1]) { put(K.flag(s < 0 ? 0 : 1), s * 26.6, -5.6, { yaw: s * 0.1, sway: 0.5 }); put(K.lantern(), s * 4.6, -14.6, {}); put(K.fence(), s * 22, -15.7, { yaw: s * 0.06 }); put(K.fence(), s * 27.6, 4.6, { yaw: s * -0.5, scale: 0.9 }); }
  for (const [x, z, y] of [[-13.4, -15.7, 0], [24.6, -15.8, 0.3], [-27.4, 13.2, 0.2]]) put(K.rabbit(), x, z, { yaw: y, scale: 0.85 });
  // the near edge stays low, so nothing hides a player; big blurred pieces only past the corner of the page
  for (let i = 0; i < 9; i++) { const x = -26 + i * 6.5; put(i % 3 === 1 ? K.bush(r, 3) : K.drift(r, between(4, 6), between(0.9, 1.4), 0.15), x + between(-0.8, 0.8), 17 + between(0, 0.8)); }
  for (const x of [-21, -9, 8, 20]) put(K.rock(r, 2.6, 1.3), x, 18.6);
  for (const [x, z, k] of [[-25, 22.5, 1.3], [24, 23, 1.4], [-2, 22.6, 1.0]]) put(K.bush(r, 4), x, z, { scale: k });
  pine(-34, 20, 9); pine(35, 19, 9);

  life.fallers({ count: LOW ? 60 : 130, cut: 'disc', colors: ['#ffffff', '#f2f5fb', '#dfe7f4'], size: [0.05, 0.09], fall: [0.45, 0.8], sway: 0.35, land: 5 });
  life.flock({ size: 4, height: 4, colors: ['#5b6484', '#6d7796'] });
  life.reset(H.target);
  H.onStep((t, dt) => life.update(dt, H.target));

  /** Follow the wall state of a match: shake when struck, fold down when broken, stand up again for the next one. */
  function setWalls(state, dt) {
    walls.forEach((w, i) => {
      const v = state[i];
      if (v !== w.hp) { if (v < w.hp) w.shake = 1; if ((v > 0) !== (w.hp > 0)) H.fold(w.hinge, v > 0, v > 0 ? 0.02 * i : 0); w.hp = v; }
      w.shake *= Math.exp(-dt * 7);
      w.node.rotation.z = v > 0 ? w.lean * (hp - v) * 0.075 + Math.sin(H.time * 45) * 0.09 * w.shake : 0;
    });
  }
  H.onStep((t) => { H.time = t; });
  return { H, THREE, setWalls };
}
const cabinPaints = K.cabin;
