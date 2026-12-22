// Draws one moment of a match on the paper stage: kids, balls, bits of torn paper, the aiming arc and the name tags.
import { createKid, createBall } from './kid.js';
import { TEAM } from './pieces.js';
import { arc, RULES } from './rules.js';
import { VIEW } from './world.js';

const BITS = 260, DOTS = 40;

export function createStage({ H, THREE, setWalls }) {
  const kids = [], tags = [], balls = new Map(), pool = [], tagBox = document.getElementById('tags');
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  const cards = (geo, n, o = {}) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...o }), n); m.frustumCulled = false; m.count = 0; H.scene.add(m); return m; };

  // bits of torn paper that burst from a hit
  const bits = [], bitMesh = cards(new THREE.CircleGeometry(1, 5), BITS); bitMesh.castShadow = true;
  for (let i = 0; i < BITS; i++) bitMesh.setColorAt(i, col.set('#ffffff'));
  function burst(x, y, z, n, colors, power = 7) {
    for (let i = 0; i < n; i++) {
      if (bits.length >= BITS) bits.shift();
      const a = Math.random() * 6.283, v = power * (0.3 + Math.random() * 0.7);
      bits.push({ x, y, z, vx: Math.cos(a) * v, vy: 3 + Math.random() * power, vz: Math.sin(a) * v, r: Math.random() * 6, s: 0.1 + Math.random() * 0.15, t: 0, c: colors[i % colors.length] });
    }
  }
  function stepBits(dt) {
    for (const b of bits) {
      b.t += dt; if (b.y > 0.05 || b.vy > 0) { b.vy -= 22 * dt; b.vx *= 1 - 2 * dt; b.vz *= 1 - 2 * dt; b.x += b.vx * dt; b.y = Math.max(0.05, b.y + b.vy * dt); b.z += b.vz * dt; b.r += dt * 9; }
    }
    while (bits.length && bits[0].t > 1.8) bits.shift();
    bits.forEach((b, i) => {
      const flat = b.y <= 0.05; q.setFromEuler(e.set(flat ? -Math.PI / 2 : b.r, b.r * 0.7, 0));
      bitMesh.setMatrixAt(i, m4.compose(pos.set(b.x, b.y, b.z), q, scl.setScalar(b.s * Math.min(1, (1.8 - b.t) * 3)))); bitMesh.setColorAt(i, col.set(b.c));
    });
    bitMesh.count = bits.length; bitMesh.instanceMatrix.needsUpdate = true; bitMesh.instanceColor.needsUpdate = true;
  }

  // the aiming arc: punched dots and a ring where the ball comes down
  const dots = cards(new THREE.CircleGeometry(0.13, 10), DOTS, { color: '#27315e' });
  const ringOf = (r0, r1, color, y) => { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshLambertMaterial({ color })); m.rotation.x = -Math.PI / 2; m.position.y = y; m.visible = false; H.scene.add(m); return m; };
  const land = ringOf(0.62, 0.86, '#27315e', 0.1), mine = ringOf(1.0, 1.24, '#f0a22e', 0.09);
  const shades = cards(new THREE.CircleGeometry(0.36, 16), 40, { color: '#4f618f', transparent: true, opacity: 0.4, depthWrite: false });
  function aimAt(v) {
    const on = v && v.ch >= 0 && v.dn <= 0; land.visible = !!on; dots.count = 0;
    if (!on) return;
    const line = arc(v.x, v.z, v.a, v.ch); dots.count = Math.min(DOTS, line.length - 1);
    for (let i = 0; i < dots.count; i++) dots.setMatrixAt(i, m4.compose(pos.set(...line[i]), H.camera.quaternion, scl.setScalar(1 - 0.4 * i / line.length)));
    dots.instanceMatrix.needsUpdate = true;
    const [x, , z] = line[line.length - 1]; land.position.x = x; land.position.z = z;
  }

  /** Seat the players of a match. me: whose view it is, -1 for nobody. */
  function cast(players, me) {
    for (const k of kids) k.dispose(); kids.length = 0; tagBox.replaceChildren(); tags.length = 0;
    players.forEach((p, i) => {
      kids.push(createKid(H, p.t, i >> 1));
      const el = document.createElement('div'), name = document.createElement('b'), hp = document.createElement('i');
      el.className = `tag team${p.t}${i === me ? ' me' : ''}`; el.append(name, hp); tagBox.append(el);
      tags.push({ el, name, hp, n: null, h: null });
    });
  }

  function drawBalls(list, dt) {
    const seen = new Set(); let n = 0;
    for (const b of list) {
      let m = balls.get(b.id); seen.add(b.id);
      if (!m) { m = pool.pop() || createBall(H); balls.set(b.id, m); H.scene.add(m); }
      m.position.set(b.x, b.y, b.z); m.rotation.x += dt * 9; m.rotation.y += dt * 5;
      if (n < 40) shades.setMatrixAt(n++, m4.compose(pos.set(b.x, 0.08, b.z), q.setFromEuler(e.set(-Math.PI / 2, 0, 0)), scl.setScalar(1)));
    }
    shades.count = n; shades.instanceMatrix.needsUpdate = true;
    for (const [id, m] of balls) if (!seen.has(id)) { balls.delete(id); H.scene.remove(m); pool.push(m); }
  }

  let shake = 0; const [AX, AZ] = RULES.arena;
  const look = { x: 0, z: 0 };
  H.setCameraController((t, dt, { camera, target, frame, setFocus, lights }) => {
    // keep the player in view, but never pan past the edge of the village
    const half = VIEW.dist * Math.tan(frame.fovY * Math.PI / 360), pitch = VIEW.pitch * Math.PI / 180;
    const lx = Math.max(0, AX + 3 - half * frame.aspect), lz = Math.max(0, AZ + 3 - half / Math.sin(pitch)), k = dt ? 1 - Math.exp(-dt * 5) : 1;
    target.x += (Math.max(-lx, Math.min(lx, look.x)) - target.x) * k; target.z += (Math.max(-lz, Math.min(lz, look.z)) - 0.8 - target.z) * k; target.y = 1.5;
    shake *= Math.exp(-dt * 9);
    camera.position.set(target.x + Math.sin(t * 57) * shake, target.y + Math.sin(pitch) * VIEW.dist + Math.sin(t * 71) * shake, target.z + Math.cos(pitch) * VIEW.dist);
    camera.lookAt(target.x, target.y, target.z); setFocus(target.x, 1.5, target.z);
    H.lights = lights;
  });

  const v3 = new THREE.Vector3();
  function drawTags(view) {
    const w = innerWidth, h = innerHeight;
    view.p.forEach((p, i) => {
      const t = tags[i]; if (!t) return;
      if (t.n !== p.n) t.name.textContent = t.n = p.n;
      if (t.h !== p.hp) { t.h = p.hp; t.hp.textContent = '●'.repeat(p.hp) + '○'.repeat(Math.max(0, RULES.maxHp - p.hp)); }
      v3.set(p.x, 4.3, p.z).project(H.camera);
      t.el.style.transform = `translate(${((v3.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v3.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
      t.el.classList.toggle('down', p.dn > 0); t.el.classList.toggle('safe', p.sf);
    });
  }

  return {
    cast,
    draw(view, me, dt) {
      view.p.forEach((p, i) => kids[i]?.pose(p, dt, H.time));
      drawBalls(view.b, dt); setWalls(view.w, dt); stepBits(dt);
      const p = view.p[me]; if (p) { look.x = p.x; look.z = p.z; } else { look.x = 0; look.z = 0; }
      mine.visible = !!p && p.dn <= 0; if (p) { mine.position.x = p.x; mine.position.z = p.z; }
      aimAt(p); drawTags(view);
    },
    event(ev, me, players) {
      const snow = ['#ffffff', '#e8edf7', '#c3cfe6'];
      if (ev.k === 'throw') kids[ev.p]?.threw();
      else if (ev.k === 'splat') burst(ev.x, ev.y, ev.z, 9, snow, 4);
      else if (ev.k === 'wall') burst(ev.x, ev.y, ev.z, 14, snow, 6);
      else if (ev.k === 'break') burst(ev.x, 1, ev.z, 34, snow, 9);
      else if (ev.k === 'hit' || ev.k === 'down') {
        const t = TEAM[players[ev.q]?.t ?? 0]; kids[ev.q]?.struck();
        burst(ev.x, ev.y, ev.z, ev.k === 'down' ? 30 : 16, [...snow, t.main, t.accent], ev.k === 'down' ? 10 : 7);
        if (ev.q === me) shake = ev.k === 'down' ? 0.5 : 0.28;
      }
    },
    /** Where on the page (at chest height) a point of the window is. */
    pointAt(sx, sy) {
      v3.set(sx / innerWidth * 2 - 1, 1 - sy / innerHeight * 2, 0.5).unproject(H.camera).sub(H.camera.position);
      const k = (1.6 - H.camera.position.y) / v3.y; return [H.camera.position.x + v3.x * k, H.camera.position.z + v3.z * k];
    },
  };
}
