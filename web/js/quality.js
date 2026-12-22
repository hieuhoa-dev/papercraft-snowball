// Light graphics, and a frame rate that holds on slow machines.
import { LOW } from './settings.js';

/** Start the harness; in light graphics put three's own shadows back and skip the lens. */
export function light(H, start) {
  const { THREE, renderer } = H, plain = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (LOW) { const set = renderer.setPixelRatio.bind(renderer); renderer.setPixelRatio = (r) => set(Math.min(r, 1.25)); }
  start();
  if (!LOW) return;
  // nothing is compiled before the first frame, so the kit's 40-sample shadow never reaches the graphics card
  THREE.ShaderChunk.shadowmap_pars_fragment = plain; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
  const { post } = window.__papercraft; post.render = () => { renderer.setRenderTarget(null); renderer.render(H.scene, H.camera); };
}

/** Slow for two seconds running: draw fewer pixels, down to 60 %. */
export function holdFrameRate(H) {
  let slow = 0, n = 0, t0 = performance.now(), k = 1; const base = H.renderer.setPixelRatio.bind(H.renderer);
  H.renderer.setPixelRatio = (r) => base(r * k);
  H.onStep(() => {
    n++; const now = performance.now(); if (now - t0 < 1000) return;
    const fps = n * 1000 / (now - t0); n = 0; t0 = now; if (document.hidden || now < 6000) { slow = 0; return; }
    slow = fps < 40 ? slow + 1 : 0;
    if (slow >= 2 && k > 0.6) { k = Math.max(0.6, k * 0.8); slow = 0; dispatchEvent(new Event('resize')); }
    window.__papercraft.flapEvents.length = 0;   // the kit logs sounds for film export; a game never reads them
  });
}
