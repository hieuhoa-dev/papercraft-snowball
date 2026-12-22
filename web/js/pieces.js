// The printed pieces of the snow village: every function returns [outline, print] for a papercraft card.
import * as P2 from 'papercraft/lib/paperkit-2d.js';

export const C = {
  ground: '#cfd6e4', wash: '#bdc8dc', washPale: '#dfe4ee', track: '#aebcd4', ice: '#9fc3d6', iceDeep: '#7aa9c4',
  snow: '#eef1f7', snowShade: '#b9c5de', pine: '#2f6b5e', pineB: '#3f7d62', bark: '#6d4634', log: '#9a5c3c', logDark: '#6b3b2a',
  plank: '#b97a4a', stone: '#8d93a6', berry: '#c22f45', window: '#ffc861', door: '#2f7f86', ink: '#2c2a3f',
  red: '#d13f43', redDark: '#9c2836', blue: '#2f74b8', blueDark: '#1f4f86', cream: '#f6ead2', mustard: '#e2a93b',
};
export const TEAM = [{ main: C.red, dark: C.redDark, trim: C.cream, accent: C.mustard }, { main: C.blue, dark: C.blueDark, trim: C.cream, accent: '#f08a4b' }];

const D = P2.draw2, S = P2.shape;
// shadows between the layers of a print take the snow's lilac-blue, not the kit's warm brown
export const COLD = { shadowColor: 'rgba(38,48,92,0.4)', lipColor: '#ffffff', shadeColor: '#2a3560', rimColor: '#f4f6fb' };
const inner = (P, a = 0.26) => P.innerShade('#26305c', { alpha: a, blurPx: 10 });
/** A cap of snow along the top of the card, its lower edge in soft scallops. */
function snowCap(P, share, n = 5) {
  const { box, r } = P, y0 = box.y1 - box.h * share, w = box.w / n;
  P.layer((g) => {
    g.beginPath(); g.moveTo(box.x0 - 1, box.y1 + 1); g.lineTo(box.x0 - 1, y0);
    for (let i = 0; i < n; i++) { const x = box.x0 + i * w, d = box.h * share * (0.25 + r() * 0.5); g.bezierCurveTo(x + w * 0.1, y0 - d, x + w * 0.9, y0 - d, x + w, y0); }
    g.lineTo(box.x1 + 1, box.y1 + 1); g.closePath(); g.fill();
  }, C.snow, { ...COLD, rim: 0.5 });
}

const TIERS = 4;
/** A snowy fir: four skirts on a stub of trunk, each with a lap of snow. */
export function pine(r, h) {
  const w = h * 0.66, trunk = h * 0.11, th = (h - trunk) / TIERS, tip = (i) => w / 2 * (1 - i * 0.2);
  const right = [[w * 0.075, 0], [w * 0.075, trunk]];
  for (let i = 0; i < TIERS; i++) {
    const y = trunk + i * th * 0.92;
    right.push([tip(i) * 0.96, y - th * 0.02], [tip(i), y + th * 0.12]);
    if (i < TIERS - 1) right.push([tip(i + 1) * 0.62, y + th * 0.86]);
  }
  const pts = [...right, [0, h], ...right.slice().reverse().map(([x, y]) => [-x, y])];
  const paint = (P) => {
    P.fill(C.bark); P.felt(1);
    for (let i = 0; i < TIERS; i++) {
      const y = trunk + i * th * 0.92, hw = tip(i) * 1.05, top = i === TIERS - 1 ? h * 1.02 : y + th * 1.5, n = 5 - (i > 1);
      const skirt = (g, lo, dep, k) => {
        g.beginPath(); g.moveTo(-hw * k, lo);
        for (let q = 0; q < n; q++) { const x = -hw * k + q * 2 * hw * k / n, s = 2 * hw * k / n; g.quadraticCurveTo(x + s / 2, lo - dep, x + s, lo); }
        g.lineTo(0, top); g.closePath(); g.fill();
      };
      P.layer((g) => skirt(g, y + th * 0.1, th * 0.22, 1), i % 2 ? C.pineB : C.pine, { ...COLD, rim: 0.4 });
      P.draw((g) => { g.fillStyle = P2.shade(C.pine, -0.35); for (let q = 0; q < 7; q++) P2.fillLeaf(g, (r() - 0.5) * hw * 1.5, y + th * (0.08 + r() * 0.12), th * 0.24, Math.PI / 2 + (r() - 0.5), 0.2); });
      P.layer((g) => skirt(g, y + th * 0.52, th * 0.26, 0.68), i % 2 ? C.snow : P2.mix(C.snow, C.snowShade, 0.25), { ...COLD, rim: 0.4 });
    }
    inner(P, 0.2);
  };
  return [P2.roughen(pts, r), paint];
}

/** A bare birch with snow on its forks. */
export const birch = () => P2.drawnPiece((g, ink) => {
  g.fillStyle = ink('#e9e2d6'); P2.fillLimb(g, 0, 0, 0.1, 2.4, -0.05, 5.6, 0.42, 0.16);
  P2.fillLimb(g, 0.04, 2.2, 0.9, 2.9, 1.35, 4.3, 0.26, 0.1); P2.fillLimb(g, 0.02, 3.0, -0.8, 3.4, -1.3, 4.7, 0.24, 0.1); P2.fillLimb(g, 0.8, 3.1, 1.5, 3.2, 1.9, 3.7, 0.16, 0.09);
  g.fillStyle = ink('#51465a', 'print'); for (let i = 0; i < 9; i++) D.rect(g, (i % 2 ? -0.18 : 0.0), 0.4 + i * 0.52, 0.17, 0.09, 0.03);
  g.fillStyle = ink(C.snow); D.ell(g, 1.36, 4.34, 0.26, 0.13); D.ell(g, -1.3, 4.72, 0.26, 0.13); D.ell(g, -0.05, 5.62, 0.24, 0.14); D.ell(g, 1.9, 3.74, 0.2, 0.11);
}, { w: 4.6, h: 6, name: 'birch', layer: COLD });

export const drift = (r, w, h, tone = 0) => [P2.roughen(S.mound(r, { w, h, lobes: 3, depth: 0.08 }), r), (P) => {
  const { box } = P, base = P2.mix(C.snow, C.snowShade, tone);
  P.gradient(base, P2.mix(base, C.snowShade, 0.8), 0.2); P.felt(1);
  for (let k = 0; k < 2; k++) P.layer(S.mound(P.r, { w: box.w * (0.8 - k * 0.28), h: box.h * (0.62 - k * 0.24), lobes: 3, depth: 0.1 }).map(([x, y]) => [x + box.w * (0.08 - k * 0.22), y]), P2.mix(base, '#ffffff', 0.35 + k * 0.3), { ...COLD, rim: 0.6 });
  inner(P, 0.16);
}];

export const rock = (r, w, h) => [P2.roughen(S.mound(r, { w, h, lobes: 4, depth: 0.1 }), r), (P) => {
  const { box } = P;
  P.gradient(P2.shade(C.stone, 0.14), P2.shade(C.stone, -0.16), 0.5); P.felt(1.2);
  P.layer([[box.x0 + box.w * 0.55, box.y1], [box.x0 + box.w * 0.42, box.y0 + box.h * 0.5], [box.x0 + box.w * 0.52, box.y0 - 1], [box.x1 + 1, box.y0 - 1], [box.x1 + 1, box.y1]], P2.shade(C.stone, -0.24), { ...COLD, lip: 0.4 });
  P.marks('dot', { color: P2.shade(C.stone, -0.5), alpha: 0.4, size: 0.04, density: 0.4 });
  snowCap(P, 0.36, 4); inner(P);
}];

export const bush = (r, w) => [P2.roughen(S.mound(r, { w, h: w * 0.55, lobes: 6, depth: 0.16 }), r), (P) => {
  const { box } = P;
  P.gradient(P2.shade(C.pine, 0.1), P2.shade(C.pine, -0.2), 0.4); P.felt(1);
  P.layer((g) => { g.fillStyle = C.pineB; for (let i = 0; i < 16; i++) P2.fillLeaf(g, box.x0 + box.w * P.r(), box.y0 + box.h * (0.05 + P.r() * 0.5), box.h * 0.3, Math.PI * P.r(), 0.32); }, C.pineB, { ...COLD, depth: 0.7 });
  P.layer((g) => { g.fillStyle = C.berry; for (let i = 0; i < 11; i++) D.ell(g, box.x0 + box.w * (0.08 + 0.84 * P.r()), box.y0 + box.h * (0.1 + P.r() * 0.45), 0.15, 0.15); }, C.berry, { ...COLD, depth: 0.7 });
  snowCap(P, 0.36, 5); inner(P);
}];

export const logs = () => P2.drawnPiece((g, ink) => {
  const rows = [[4, 0], [3, 0.74], [2, 1.48]];
  g.fillStyle = ink(C.logDark); D.poly(g, [[-1.75, 0], [1.75, 0], [0.9, 2.1], [-0.9, 2.1]]);
  for (const [n, y] of rows) for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.88;
    g.fillStyle = ink(C.log); D.ell(g, x, y + 0.43, 0.45, 0.43); g.fillStyle = ink('#e6b98a'); D.ell(g, x, y + 0.43, 0.32, 0.31);
    g.fillStyle = ink('#b77d52', 'print'); D.ell(g, x, y + 0.43, 0.14, 0.13);
  }
  g.fillStyle = ink(C.snow); D.ell(g, 0, 2.28, 1.15, 0.26); D.ell(g, -1.25, 1.62, 0.42, 0.17); D.ell(g, 1.25, 1.62, 0.42, 0.17);
}, { w: 4, h: 2.8, name: 'logs', layer: COLD });

export const sled = () => P2.drawnPiece((g, ink) => {
  g.fillStyle = ink(C.logDark); D.rect(g, -1.6, 0, 3.1, 0.2, 0.1); D.rect(g, -1.1, 0.1, 0.2, 0.7); D.rect(g, 0.8, 0.1, 0.2, 0.7);
  P2.fillLimb(g, 1.4, 0.1, 2.0, 0.1, 1.9, 0.85, 0.2, 0.16);
  g.fillStyle = ink(C.berry); D.rect(g, -1.5, 0.72, 3.1, 0.3, 0.1);
  g.fillStyle = ink(C.door); D.rect(g, -1.1, 1.0, 1.1, 0.8, 0.08); g.fillStyle = ink(C.mustard); D.rect(g, 0.1, 1.0, 0.95, 0.62, 0.08);
  g.fillStyle = ink(C.cream, 'print'); D.rect(g, -0.64, 1.0, 0.16, 0.8); D.rect(g, 0.5, 1.0, 0.14, 0.62);
}, { w: 4.4, h: 2, name: 'sled', layer: COLD });

export const fence = () => P2.drawnPiece((g, ink) => {
  g.fillStyle = ink(C.logDark); D.rect(g, -2.6, 0.55, 5.2, 0.26, 0.06); D.rect(g, -2.6, 1.2, 5.2, 0.26, 0.06);
  for (let i = 0; i < 5; i++) { const x = -2.2 + i * 1.1; g.fillStyle = ink(i % 2 ? C.plank : C.log); D.rect(g, x - 0.22, 0, 0.44, 1.75, 0.08); g.fillStyle = ink(C.snow); D.ell(g, x, 1.76, 0.33, 0.17); }
}, { w: 5.6, h: 2.1, name: 'fence', layer: COLD });

export const lantern = () => P2.drawnPiece((g, ink) => {
  g.fillStyle = ink(C.ink); D.rect(g, -0.13, 0, 0.26, 3.2); D.rect(g, -0.4, 0, 0.8, 0.24, 0.06); D.rect(g, -0.5, 3.0, 1.0, 1.15, 0.12);
  g.fillStyle = ink(C.window); D.rect(g, -0.34, 3.16, 0.68, 0.8, 0.08); g.fillStyle = ink('#fff0c4', 'print'); D.ell(g, 0, 3.5, 0.16, 0.24);
  g.fillStyle = ink(C.snow); D.poly(g, [[-0.68, 4.1], [0.68, 4.1], [0.22, 4.6], [-0.22, 4.6]]);
}, { w: 1.6, h: 4.8, name: 'lantern', layer: COLD });

export const rabbit = () => P2.drawnPiece((g, ink) => {
  const c = '#cbbba8';
  g.fillStyle = ink(P2.shade(c, -0.14)); D.ell(g, 0.62, 1.55, 0.13, 0.48, -0.15); g.fillStyle = ink(c); D.ell(g, -0.1, 0.55, 0.78, 0.55); D.ell(g, 0.5, 1.0, 0.42, 0.38); D.ell(g, 0.4, 1.6, 0.13, 0.5, 0.15);
  g.fillStyle = ink(C.snow); D.ell(g, -0.86, 0.55, 0.24, 0.22); D.rect(g, -0.3, 0, 0.9, 0.2, 0.1);
  g.fillStyle = ink(C.ink, 'print'); D.ell(g, 0.62, 1.06, 0.06, 0.07); g.fillStyle = ink('#d98a94', 'print'); D.ell(g, 0.88, 0.94, 0.06, 0.05);
}, { w: 2.5, h: 2.3, name: 'rabbit', layer: COLD });

/** The snowman's front, and what the slotted card behind him shows from the side. */
export const snowman = () => P2.drawnPiece((g, ink) => {
  g.fillStyle = ink(C.logDark); P2.fillLimb(g, 0.6, 1.7, 1.2, 1.8, 1.6, 2.4, 0.13, 0.1); P2.fillLimb(g, -0.6, 1.7, -1.2, 1.7, -1.6, 2.2, 0.13, 0.1);
  g.fillStyle = ink(P2.mix(C.snow, C.snowShade, 0.35)); D.ell(g, 0, 0.95, 1.18, 0.95); g.fillStyle = ink(C.snow); D.ell(g, 0, 2.55, 0.72, 0.68);
  g.fillStyle = ink(C.berry); D.rect(g, -0.66, 1.84, 1.32, 0.3, 0.14); D.rect(g, 0.16, 1.1, 0.32, 0.9, 0.08);
  g.fillStyle = ink(C.ink); D.rect(g, -0.78, 3.02, 1.56, 0.2, 0.08); D.rect(g, -0.5, 3.1, 1.0, 0.8, 0.1); g.fillStyle = ink(C.mustard, 'print'); D.rect(g, -0.5, 3.24, 1.0, 0.16);
  g.fillStyle = ink('#ee8436'); D.poly(g, [[-0.04, 2.6], [-0.04, 2.42], [0.5, 2.46]]);
  g.fillStyle = ink(C.ink, 'print'); D.ell(g, -0.26, 2.72, 0.08, 0.09); D.ell(g, 0.22, 2.72, 0.08, 0.09); for (const y of [0.7, 1.05, 1.4]) D.ell(g, -0.2, y, 0.08, 0.08);
}, { w: 4.2, h: 4.4, name: 'snowman', layer: COLD });

/** A flag of the team whose home it marks. */
export const flag = (t) => P2.drawnPiece((g, ink) => {
  g.fillStyle = ink(C.logDark); D.rect(g, -0.1, 0, 0.2, 4.7); D.ell(g, 0, 4.7, 0.2, 0.2);
  g.fillStyle = ink(TEAM[t].main); D.poly(g, [[0.05, 4.5], [2.1, 4.3], [1.6, 3.65], [2.1, 3.0], [0.05, 2.9]]);
  g.fillStyle = ink(TEAM[t].trim); star(g, 0.85, 3.7, 0.48);
}, { w: 4.6, h: 5, name: 'flag', layer: COLD });

export function star(g, x, y, r) {
  g.beginPath(); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + Math.PI / 2, k = i % 2 ? r * 0.42 : r; (i ? g.lineTo : g.moveTo).call(g, x + Math.cos(a) * k, y + Math.sin(a) * k); } g.closePath(); g.fill();
}

// ---- the cabin (a box fold) and the snow blocks (a prism) -----------------------------------------------------------
const logRows = (P, n = 6) => { const { box } = P; P.fill(C.logDark); P.layer((g) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? C.log : P2.shade(C.log, 0.1); g.fillRect(box.x0 - 1, box.y0 + box.h * i / n + 0.03, box.w + 2, box.h / n - 0.06); } }, C.log, { ...COLD, depth: 0.7 }); };
const pane = (P, x, y, w, h) => {
  P.layer((g) => D.rect(g, x - w / 2 - 0.12, y - 0.12, w + 0.24, h + 0.24, 0.05), C.cream, COLD);
  P.glow((g) => { g.fillStyle = C.window; g.fillRect(x - w / 2, y, w, h); });
  P.draw((g) => { g.fillStyle = C.cream; g.fillRect(x - 0.05, y, 0.1, h); g.fillRect(x - w / 2, y + h / 2 - 0.05, w, 0.1); });
  P.layer((g) => D.rect(g, x - w / 2 - 0.22, y - 0.28, w + 0.44, 0.2, 0.08), C.snow, COLD);
};
export const cabin = {
  front: (P) => {
    logRows(P); pane(P, -1.75, 1.15, 1.1, 1.1); pane(P, 1.75, 1.15, 1.1, 1.1);
    P.layer((g) => D.rect(g, -0.62, 0, 1.24, 2.3, 0.3), C.cream, COLD); P.layer((g) => D.rect(g, -0.48, 0, 0.96, 2.14, 0.24), C.door, COLD);
    P.layer((g) => { g.fillStyle = C.pine; g.beginPath(); g.arc(0, 1.5, 0.34, 0, 7); g.arc(0, 1.5, 0.17, 0, 7, true); g.fill(); g.fillStyle = C.berry; D.ell(g, 0, 1.2, 0.1, 0.1); }, C.pine, { ...COLD, depth: 0.6 }); inner(P, 0.2);
  },
  gable: (P) => { logRows(P, 9); pane(P, (P.box.x0 + P.box.x1) / 2, 1.15, 1.0, 1.1); inner(P, 0.2); },
  roof: (P) => {
    const { box } = P; P.gradient(C.snow, C.snowShade, 0.1); P.felt(1);
    for (const [y, c] of [[0.2, C.snowShade], [0.36, P2.mix(C.snow, C.snowShade, 0.4)], [0.55, C.snow]]) P.layer((g) => {
      const n = 7, w = box.w / n, yy = box.y0 + box.h * y; g.beginPath(); g.moveTo(box.x0 - 1, box.y1 + 1); g.lineTo(box.x0 - 1, yy);
      for (let i = 0; i < n; i++) g.quadraticCurveTo(box.x0 + (i + 0.5) * w, yy - box.h * 0.16, box.x0 + (i + 1) * w, yy); g.lineTo(box.x1 + 1, box.y1 + 1); g.closePath(); g.fill();
    }, c, { ...COLD, rim: 0.5 });
    inner(P, 0.12);
  },
};
export const block = {
  wall: (P) => {
    const { box } = P, rows = 3, h = box.h / rows; P.fill('#8fa3c8'); P.felt(1);
    P.layer((g) => { for (let j = 0; j < rows; j++) for (let i = -1; i < 3; i++) { const w = box.w / 1.6, x = box.x0 + i * w + (j % 2) * w / 2; g.fillStyle = (i + j) % 2 ? C.snow : '#dbe3f1'; D.rect(g, x + 0.05, box.y0 + j * h + 0.05, w - 0.1, h - 0.1, 0.12); } }, C.snow, { ...COLD, rim: 0.4 });
    inner(P, 0.18);
  },
  lid: (P) => { P.gradient('#ffffff', C.snow, 0.4); P.felt(1); P.layer(S.mound(P.r, { w: P.box.w * 0.7, h: P.box.h * 0.6, lobes: 4, depth: 0.12 }).map(([x, y]) => [x, y + P.box.h * 0.15]), '#ffffff', { ...COLD, depth: 0.6 }); },
};
