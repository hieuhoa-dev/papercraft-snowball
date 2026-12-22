// Keys and mouse, or two thumbs: always the same four numbers for the rules.
const KEYS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

export function createInput(canvas, pointAt) {
  const keys = new Set(), mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false, used: false };
  const sticks = { move: stick('stick-move'), aim: stick('stick-aim') };
  let on = false, aim = Math.PI / 2, aimed = -1e9;   // aimed: when the right thumb last pointed somewhere

  function stick(id) { return { el: document.getElementById(id), id: null, x0: 0, y0: 0, dx: 0, dy: 0 }; }
  const show = (s) => { s.el.style.transform = `translate(${s.x0}px, ${s.y0}px) translate(-50%, -50%)`; s.el.firstElementChild.style.transform = `translate(${s.dx * 42}px, ${s.dy * 42}px)`; s.el.classList.toggle('on', s.id !== null); };
  const release = () => { keys.clear(); mouse.down = false; for (const s of Object.values(sticks)) { s.id = null; s.dx = s.dy = 0; show(s); } };

  addEventListener('keydown', (e) => {
    if (!on || e.target.closest?.('input') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (KEYS[e.code] || e.code === 'Space') { keys.add(e.code); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    if (!on) return;
    if (e.pointerType === 'mouse') { if (e.button === 0) mouse.down = true; mouse.used = true; mouse.x = e.clientX; mouse.y = e.clientY; return; }
    document.body.classList.add('touch'); mouse.used = false;
    const s = e.clientX < innerWidth / 2 ? sticks.move : sticks.aim;
    if (s.id !== null) return;
    Object.assign(s, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 }); show(s);
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; if (on) mouse.used = true; return; }
    for (const s of Object.values(sticks)) if (s.id === e.pointerId) {
      const dx = (e.clientX - s.x0) / 50, dy = (e.clientY - s.y0) / 50, k = Math.max(1, Math.hypot(dx, dy)); s.dx = dx / k; s.dy = dy / k; show(s);
    }
  });
  const lift = (e) => { if (e.pointerType === 'mouse') { mouse.down = false; return; } for (const s of Object.values(sticks)) if (s.id === e.pointerId) { s.id = null; s.dx = s.dy = 0; show(s); } };
  addEventListener('pointerup', lift); addEventListener('pointercancel', lift);

  return {
    set enabled(v) { on = v; release(); },
    /** me: { x, z }, where the player stands now. */
    read(me) {
      if (!on) return { mx: 0, mz: 0, aim, fire: false };
      let mx = sticks.move.dx, mz = sticks.move.dy, fire = mouse.down || keys.has('Space');
      for (const k of keys) if (KEYS[k]) { mx += KEYS[k][0]; mz += KEYS[k][1]; }
      if (Math.hypot(mx, mz) < 0.18) mx = mz = 0;
      const a = sticks.aim;
      if (a.id !== null) { if (Math.hypot(a.dx, a.dy) > 0.3) { aim = Math.atan2(a.dx, a.dy); aimed = performance.now(); fire = true; } }
      else if (mouse.used) { const [x, z] = pointAt(mouse.x, mouse.y); if (Math.hypot(x - me.x, z - me.z) > 0.4) aim = Math.atan2(x - me.x, z - me.z); }
      // letting go throws where the thumb pointed, not where the feet are going
      else if ((mx || mz) && performance.now() - aimed > 350) aim = Math.atan2(mx, mz);
      return { mx, mz, aim, fire };
    },
  };
}
