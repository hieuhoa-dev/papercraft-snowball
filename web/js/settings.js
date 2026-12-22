// Choices kept between visits. Private windows may refuse storage: then they last until the page closes.
const mem = {};
export const store = {
  get(k, or) { try { return localStorage.getItem('snowball.' + k) ?? or; } catch { return mem[k] ?? or; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem('snowball.' + k, v); } catch { /* kept in memory */ } },
};
const weak = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
/** Light graphics: plain shadows, no lens blur, fewer trees. Chosen once per page load. */
export const LOW = (new URLSearchParams(location.search).get('graphics') ?? store.get('graphics', weak ? 'low' : 'high')) === 'low';
