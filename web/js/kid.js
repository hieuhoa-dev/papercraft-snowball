// A player: a folded paper toy. Every part is a small box folded from one printed sheet, so it reads from any side: players
// face each other across the page, which is side-on to the camera. It faces +z.
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { paperMaterial, FlapSpring } from 'papercraft/lib/paperkit-3d.js';
import { C, TEAM, COLD, star } from './pieces.js';

const D = P2.draw2, PPU = 72;
const SKIN = ['#f3d3b3', '#dba27a', '#f0c8a0', '#b97d55'], HAIR = ['#4a2f2a', '#2c2430', '#a3582f', '#33262a'];
const cache = new Map();   // one print per team, look and part: everyone of the same look shares it

/**
 * A box w x h x d standing on y = 0, folded from one sheet. paint(face) returns the print of a face: 'front', 'back',
 * 'side' (its +x points forward on the right side), 'top'. taper narrows the top.
 */
function foldedBox(H, key, w, h, d, paint, taper = 1) {
  if (cache.has(key)) return cache.get(key).clone();
  const { THREE } = H, faces = [['side', d, h], ['side', d, h], ['top', w, d], ['top', w, d], ['front', w, h], ['back', w, h]];   // BoxGeometry's order: +x -x +y -y +z -z
  const gap = 4, prints = faces.map(([f, fw, fh], i) => P2.printCard([[-fw / 2, 0], [fw / 2, 0], [fw / 2, fh], [-fw / 2, fh]], { pxPerUnit: PPU, sheet: H.paper.sheet, seed: cache.size * 7 + i, tooth: 0.3,
    paint: (P) => { paint(f)(P); P.innerShade('#26305c', { alpha: 0.28, blurPx: 7 }); P.draw((g) => { g.strokeStyle = 'rgba(38,32,58,0.55)'; g.lineWidth = 0.045; g.strokeRect(-fw / 2, 0, fw, fh); }); } }));
  const W = prints.reduce((n, p) => n + p.canvas.width + gap, 0), T = Math.max(...prints.map((p) => p.canvas.height)), c = document.createElement('canvas'); c.width = W; c.height = T;
  const g = c.getContext('2d'), geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv, pos = geo.attributes.position; let x = 0;
  prints.forEach((p, i) => {
    const [, fw, fh] = faces[i], k = p.canvas.width, m = p.canvas.height, bw = fw * PPU, bh = fh * PPU, ox = (k - bw) / 2, oy = (m - bh) / 2; g.drawImage(p.canvas, x, 0);
    for (let v = i * 4; v < i * 4 + 4; v++) { let u = uv.getX(v); if (i === 0) u = 1 - u; uv.setXY(v, (x + ox + 0.5 + u * (bw - 1)) / W, 1 - (oy + 0.5 + (1 - uv.getY(v)) * (bh - 1)) / T); }
    x += k + gap;
  });
  for (let v = 0; v < pos.count; v++) if (pos.getY(v) > 0) { pos.setX(v, pos.getX(v) * taper); pos.setZ(v, pos.getZ(v) * taper); }
  geo.translate(0, h / 2, 0); geo.computeVertexNormals();
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mesh = new THREE.Mesh(geo, paperMaterial({ map })); mesh.castShadow = mesh.receiveShadow = true; cache.set(key, mesh);
  return mesh.clone();
}

export function createKid(H, team, look) {
  const { THREE } = H, t = TEAM[team], l = look % 4, skin = SKIN[l], hair = HAIR[l], hatC = l % 2 ? t.trim : t.main, hatB = l % 2 ? t.main : t.trim;
  const group = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group();
  group.add(pivot); pivot.add(body); H.scene.add(group);
  const part = (name, [w, h, d], [x, y, z], paint, { parent = body, taper = 1 } = {}) => { const m = foldedBox(H, `${team}.${l}.${name}`, w, h, d, paint, taper); m.position.set(x, y, z); parent.add(m); return m; };
  const flat = (c) => (P) => { P.gradient(P2.shade(c, 0.07), P2.shade(c, -0.07), 0.4); P.felt(); };
  // stripes across a face, bottom up: [height, colour]
  const bands = (list) => (P) => { let y = P.box.y0; for (const [h, c] of list) { P.layer((g) => g.fillRect(P.box.x0 - 1, y, P.box.w + 2, h + 0.02), c, { ...COLD, depth: 0.5 }); y += h; } };

  const legs = [-1, 1].map((s) => {
    const hip = new THREE.Group(); hip.position.set(s * 0.29, 0.84, 0); body.add(hip);
    part('leg', [0.4, 0.62, 0.42], [0, -0.62, 0], () => flat('#3b3f5c'), { parent: hip });
    part('boot', [0.48, 0.34, 0.68], [0, -0.84, 0.08], (f) => (f === 'top' ? flat(C.logDark) : bands([[0.09, '#3a2530'], [0.17, C.logDark], [0.1, t.trim]])), { parent: hip });
    return hip;
  });
  part('coat', [1.28, 1.14, 0.92], [0, 0.74, 0], (f) => (P) => {
    bands([[0.4, t.main], [0.38, P2.shade(t.main, -0.1)], [0.4, t.main]])(P);
    if (f === 'front') { P.layer((g) => g.fillRect(-0.07, 0, 0.14, 1.2), t.trim, COLD); P.layer((g) => { D.rect(g, -0.52, 0.2, 0.32, 0.12, 0.05); D.rect(g, 0.2, 0.2, 0.32, 0.12, 0.05); }, t.dark, COLD); }
    if (f === 'back') P.layer((g) => star(g, 0, 0.58, 0.38), t.trim, COLD);
  }, { taper: 0.84 });
  part('scarf', [1.14, 0.3, 0.98], [0, 1.78, 0], (f) => (P) => { flat(t.accent)(P); if (f !== 'top') P.layer((g) => { for (let x = -0.45; x < 0.6; x += 0.36) g.fillRect(x, -0.1, 0.12, 0.6); }, t.dark, { ...COLD, depth: 0.4 }); });
  part('tail', [0.3, 0.66, 0.08], [0.28, 1.2, 0.5], () => bands([[0.12, t.dark], [0.16, t.accent], [0.12, t.dark], [0.3, t.accent]]));
  part('head', [1.2, 0.92, 1.06], [0, 2.02, 0], (f) => (P) => {
    flat(f === 'back' || f === 'top' ? hair : skin)(P);
    if (f === 'side') { P.layer((g) => D.rect(g, -0.6, -0.1, 0.56, 1.2, 0.12), hair, COLD); P.layer((g) => D.ell(g, 0.1, 0.4, 0.1, 0.13), P2.shade(skin, -0.12), { ...COLD, depth: 0.5 }); }
    if (f === 'front') {
      P.draw((g) => { g.fillStyle = C.ink; D.ell(g, -0.25, 0.42, 0.075, 0.105); D.ell(g, 0.25, 0.42, 0.075, 0.105); D.rect(g, -0.1, 0.17, 0.2, 0.055, 0.025); g.fillStyle = '#fff'; D.ell(g, -0.225, 0.46, 0.025, 0.03); D.ell(g, 0.275, 0.46, 0.025, 0.03); g.fillStyle = 'rgba(224,110,104,0.75)'; D.ell(g, -0.42, 0.26, 0.11, 0.075); D.ell(g, 0.42, 0.26, 0.11, 0.075); });
      P.layer((g) => D.ell(g, 0, 0.31, 0.075, 0.06), P2.shade(skin, -0.14), { ...COLD, depth: 0.5 });
    }
  });
  part('brim', [1.32, 0.3, 1.18], [0, 2.74, 0], (f) => (P) => { flat(hatB)(P); if (f !== 'top') P.layer((g) => { for (let x = -0.62; x < 0.7; x += 0.2) g.fillRect(x, 0.03, 0.08, 0.24); }, P2.shade(hatB, -0.14), { ...COLD, depth: 0.4 }); });
  part('hat', [1.2, 0.5, 1.06], [0, 3.02, 0], (f) => (f === 'top' ? flat(hatC) : bands([[0.2, hatC], [0.12, hatB], [0.2, hatC]])), { taper: 0.6 });
  const pom = part('pom', [0.36, 0.36, 0.36], [0, 3.46, 0], () => flat(hatB)); pom.rotation.set(0.5, 0.7, 0.4);
  const arms = [-1, 1].map((s) => {
    const sh = new THREE.Group(); sh.position.set(s * 0.8, 1.74, 0); body.add(sh);
    part('arm', [0.38, 0.74, 0.42], [0, -0.7, 0], () => bands([[0.12, t.trim], [0.32, t.main], [0.32, P2.shade(t.main, -0.1)]]), { parent: sh });
    part('mitten', [0.36, 0.3, 0.4], [0, -0.98, 0.02], () => flat(t.accent), { parent: sh }); sh.rotation.z = s * 0.12;
    return sh;
  });
  const held = createBall(H); held.position.set(0, -1.16, 0.12); arms[1].add(held);

  const spring = new FlapSpring({ p: 1, size: 0.3 });
  let standing = true, walked = 0, swing = 0, crouch = 0, throwT = 9, flinch = 0, wind = 0, yaw = null;

  return {
    group,
    threw() { throwT = 0; }, struck() { flinch = 1; },
    /** v: { x, z, a, vx, vz, ch, pk, dn }: where he is and what he is doing. */
    pose(v, dt, time) {
      const up = v.dn <= 0;
      if (up !== standing) { standing = up; spring.set(up ? 1 : 0); }
      const p = spring.step(dt);
      group.position.set(v.x, 0.02, v.z);
      if (up) { if (yaw === null) yaw = v.a; yaw += Math.atan2(Math.sin(v.a - yaw), Math.cos(v.a - yaw)) * (1 - Math.exp(-dt * 22)); }
      group.rotation.y = yaw ?? v.a;
      // knocked down he folds back about his heels, like any card in the book
      pivot.rotation.x = -(1 - p) * (Math.PI / 2 - 0.1);
      const speed = up ? Math.hypot(v.vx, v.vz) : 0, along = speed > 0.3 ? Math.sign(v.vx * Math.sin(yaw ?? 0) + v.vz * Math.cos(yaw ?? 0) + 0.01) : 1;
      walked += speed * dt * along; swing += (Math.min(1, speed / 6) - swing) * (1 - Math.exp(-dt * 14));
      const s = Math.sin(walked * 2.1) * 0.62 * swing, k = 1 - Math.exp(-dt * 16);
      legs[0].rotation.x = s; legs[1].rotation.x = -s;
      const packing = up && v.pk > 0; crouch += ((packing ? 1 : 0) - crouch) * k; wind += ((v.ch >= 0 ? 0.35 + 0.65 * v.ch : 0) - wind) * k;
      throwT += dt; flinch *= Math.exp(-dt * 7);
      body.rotation.x = crouch * 0.34 - wind * 0.16 - flinch * 0.4 + (throwT < 0.3 ? Math.sin(throwT / 0.3 * Math.PI) * 0.3 : 0) + swing * 0.07 * along;
      body.position.y = Math.abs(Math.cos(walked * 2.1)) * 0.07 * swing;
      const pat = crouch * (-0.9 + Math.sin(time * 15) * 0.16);
      arms[0].rotation.x = -s * 0.8 + pat - wind * 0.9;
      // the throwing arm goes up and back while winding up, then over the top and down
      arms[1].rotation.x = throwT < 0.3 ? 2.6 + (throwT / 0.3) ** 0.7 * (Math.PI * 2 - 2.6) : s * 0.8 * (1 - Math.min(1, wind * 2)) + pat + wind * 2.6;
      held.visible = up && (v.ch >= 0 || packing); held.scale.setScalar(v.ch >= 0 ? 0.85 : 0.3 + 0.5 * (v.pk || 0));
    },
    dispose() { H.scene.remove(group); },
  };
}

let ball = null;
/** A snowball: a ball of crumpled paper. */
export function createBall(H) {
  if (!ball) {
    const { THREE } = H, geo = new THREE.IcosahedronGeometry(0.42, 1), p = geo.attributes.position, seen = new Map(), r = P2.rng(12);
    for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join(); if (!seen.has(k)) seen.set(k, 0.86 + r() * 0.24); const s = seen.get(k); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s); }
    geo.computeVertexNormals(); ball = new THREE.Mesh(geo, paperMaterial({ color: '#f4f7fd' })); ball.castShadow = true;
  }
  return ball.clone();
}
