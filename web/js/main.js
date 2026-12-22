import { buildWorld } from './world.js';
import { createStage } from './stage.js';
import { createInput } from './input.js';
import { LocalMatch, OnlineMatch } from './match.js';
import { Net, serverUp } from './net.js';
import { sound } from './sound.js';
import { LOW, store } from './settings.js';
import { light, holdFrameRate } from './quality.js';

const $ = (id) => document.getElementById(id), show = (id) => { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; document.body.dataset.screen = id || 'play'; };
const world = buildWorld(), { H } = world, stage = createStage(world), canvas = H.renderer.domElement, input = createInput(canvas, stage.pointAt);
canvas.setAttribute('aria-label', 'Sân chơi ném tuyết'); canvas.setAttribute('role', 'img');

let match = null, mode = 'menu', room = null, last = null, steps = [];

// ---- a match: start, draw, end ---------------------------------------------------------------------------------------
function begin(m, kind) {
  match = m; mode = kind; last = null; steps = m.players.map(() => 0); if (m.players.length) stage.cast(m.players, m.me);
  $('feed').replaceChildren(); $('hud').hidden = kind === 'menu'; $('tags').hidden = kind === 'menu'; input.enabled = kind !== 'menu'; document.body.dataset.team = m.players[m.me]?.t ?? 0;
}
const demo = () => begin(new LocalMatch({ size: 3, difficulty: 1 }), 'menu');
function playLocal() { sound.unlock(); show(null); begin(new LocalMatch({ size: +pick('size'), difficulty: +pick('level'), name: myName() }), 'local'); }

H.onStep((t, dt) => {
  if (!match) return;
  const { view, events } = match.frame(dt, input.read); if (!view) return;
  if (!steps.length) { steps = view.p.map(() => 0); stage.cast(view.p, match.me); document.body.dataset.team = view.p[match.me]?.t ?? 0; }
  stage.draw(view, match.me, dt);
  for (const e of events) { stage.event(e, match.me, view.p); if (mode !== 'menu') hear(e, view); }
  if (mode !== 'menu') { footsteps(view, dt); hud(view); }
  if (last && last.ph !== 2 && view.ph === 2) (mode === 'menu' ? demo : () => finish(view))();
  last = view;
});

function hear(e, view) {
  const me = view.p[match.me], pan = me ? (e.x - me.x) / 25 : 0, far = me ? Math.hypot(e.x - me.x, e.z - me.z) : 0;
  if (e.k === 'throw' || e.k === 'splat' || e.k === 'wall' || e.k === 'break') sound.play(e.k, { pan, far });
  else if (e.k === 'pack' && e.p === match.me) sound.play('pack');
  else if (e.k === 'hit') sound.play('hit', { pan, far: e.p === match.me || e.q === match.me ? 0 : far });
  else if (e.k === 'down') { sound.play('hit', { pan }); sound.flap(false, pan); note(view.p[e.p], view.p[e.q]); }
  else if (e.k === 'up') sound.flap(true, pan);
  else if (e.k === 'start') sound.chime('start');
}
function footsteps(view, dt) { const p = view.p[match.me]; if (!p || p.dn > 0) return; const v = Math.hypot(p.vx, p.vz), was = Math.floor(steps[match.me] / 1.5); steps[match.me] += v * dt; const now = Math.floor(steps[match.me] / 1.5); if (now !== was) sound.step(now % 2); }

function note(by, who) {
  if (!by || !who) return;
  const li = document.createElement('li'); for (const [p, mid] of [[by], [null, ' hạ '], [who]]) { const s = document.createElement('span'); if (p) { s.className = 'team' + p.t; s.textContent = p.n; } else s.textContent = mid; li.append(s); }
  $('feed').append(li); while ($('feed').children.length > 4) $('feed').firstChild.remove(); setTimeout(() => li.remove(), 5000);
}
const text = (id, v) => { const el = $(id); if (el.textContent !== v) el.textContent = v; };
function pips(id, n, max, cls) { const el = $(id); if (el.dataset.n === String(n)) return; el.dataset.n = n; el.replaceChildren(...Array.from({ length: max }, (_, i) => { const s = document.createElement('i'); s.className = cls + (i < n ? ' full' : ''); return s; })); el.setAttribute('aria-label', `${n} trên ${max}`); }
function hud(v) {
  text('score0', String(v.sc[0])); text('score1', String(v.sc[1]));
  const s = Math.ceil(v.ph === 1 ? v.tl : v.ph === 0 ? 180 : 0); text('clock', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); $('clock').classList.toggle('late', v.ph === 1 && v.tl <= 15);
  const p = v.p[match.me]; if (!p) return;
  pips('hp', p.hp, 3, 'heart'); pips('ammo', p.am, 5, 'ball'); $('power').style.transform = `scaleX(${Math.max(0, p.ch)})`; $('packing').style.transform = `scaleX(${p.pk})`;
  text('call', v.ph === 0 ? String(Math.max(1, Math.ceil(v.tl))) : p.dn > 0 ? `Đứng dậy sau ${Math.ceil(p.dn)}` : p.am === 0 && p.pk === 0 ? 'Hết tuyết! Đứng yên để vo thêm' : '');
  $('call').className = v.ph === 0 ? 'big' : '';
}

function finish(v) {
  input.enabled = false; const me = v.p[match.me], mine = v.sc[me.t], theirs = v.sc[1 - me.t], k = mine > theirs ? 'win' : mine < theirs ? 'lose' : 'draw';
  sound.chime(k); text('call', ''); text('result', { win: 'Đội bạn thắng!', lose: 'Đội bạn thua', draw: 'Hòa nhau!' }[k]); $('final').replaceChildren(...[0, 1].map((t) => { const s = document.createElement('span'); s.className = 'team' + t; s.textContent = v.sc[t]; return s; }));
  { const table = $('scoreboard'); for (const tb of [...table.tBodies]) tb.remove(); table.append(...[0, 1].map((t) => {
    const tb = document.createElement('tbody'); tb.className = 'team' + t;
    v.p.map((p, i) => [p, i]).filter(([p]) => p.t === t).sort(([a], [b]) => b.k - a.k || a.d - b.d).forEach(([p, i]) => { const tr = tb.insertRow(); if (i === match.me) tr.className = 'me'; for (const c of [p.n, p.k, p.d]) tr.insertCell().textContent = c; });
    return tb;
  })); }
  $('again').textContent = mode === 'online' ? 'Về phòng chờ' : 'Chơi lại'; show('over');
}

// ---- the menu --------------------------------------------------------------------------------------------------------
const pick = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const myName = () => { const n = $('name').value.trim().slice(0, 14) || 'Bạn'; store.set('name', n); return n; };
$('name').value = store.get('name', '');
for (const k of ['level', 'size']) { const v = store.get(k, null), el = v && document.querySelector(`input[name="${k}"][value="${v}"]`); if (el) el.checked = true; for (const i of document.querySelectorAll(`input[name="${k}"]`)) i.addEventListener('change', () => store.set(k, i.value)); }
function toMenu(message = '') { net.close(); room = null; history.replaceState(null, '', location.pathname + location.search); show('menu'); say(message); demo(); }
const say = (m) => text('menu-note', m);
$('play').addEventListener('click', playLocal);
$('again').addEventListener('click', () => { if (mode === 'online') { net.send({ t: 'lobby' }); lobby(); } else playLocal(); });
for (const b of document.querySelectorAll('.to-menu')) b.addEventListener('click', () => toMenu());

const pause = (on) => { if (mode === 'menu' || !match || last?.ph === 2) return; match.paused = on; input.enabled = !on; show(on ? 'paused' : null); $('paused-title').textContent = mode === 'online' ? 'Trận vẫn đang chạy' : 'Tạm dừng'; };
$('pause').addEventListener('click', () => pause(true)); $('resume').addEventListener('click', () => pause(false));
addEventListener('keydown', (e) => { if (e.code === 'Escape') { if (!$('paused').hidden) pause(false); else if (document.body.dataset.screen === 'play') pause(true); } });

// ---- online ----------------------------------------------------------------------------------------------------------
const ERR = { full: 'Phòng đã đủ người.', missing: 'Không tìm thấy phòng này. Bạn kiểm tra lại mã nhé.', busy: 'Máy chủ đang đông, bạn thử lại sau ít phút.' };
const net = new Net({
  room(m) { room = m; if (mode !== 'online' || document.body.dataset.screen === 'lobby') lobby(); },
  start(m) { show(null); const o = new OnlineMatch(net, m.pid); begin(o, 'online'); },
  s(m) { if (mode === 'online') match.receive(m.ack, m.s); },
  err(m) { toMenu(ERR[m.m] ?? 'Có lỗi, bạn thử lại nhé.'); },
  lost() { toMenu('Mất kết nối với máy chủ.'); },
});
async function online(first) {
  sound.unlock(); say('Đang nối máy chủ…');
  if (!(await serverUp())) { say('Địa chỉ này chưa có máy chủ trực tuyến nên không tạo hay vào phòng được. Bạn vẫn chơi với máy được.'); return; }
  say(''); net.open({ ...first, name: myName() });
}
$('create').addEventListener('click', () => online({ t: 'create', size: +pick('size'), diff: +pick('level') }));
$('join').addEventListener('submit', (e) => { e.preventDefault(); const code = $('code').value.trim().toUpperCase(); if (code.length === 4) online({ t: 'join', code }); else say('Mã phòng gồm 4 ký tự.'); });
const link = () => `${location.origin}${location.pathname}#phong=${room.code}`;
function lobby() {
  if (!room) return;
  if (mode !== 'menu') demo();
  show('lobby'); history.replaceState(null, '', `#phong=${room.code}`); text('room-code', room.code);
  text('room-info', `${room.size} đấu ${room.size}, máy ${['dễ', 'vừa', 'khó'][room.diff]} lấp chỗ trống`);
  const mine = room.members.find((m) => m.id === room.you);
  for (const t of [0, 1]) {
    const list = room.members.filter((m) => m.team === t);
    $('side' + t).replaceChildren(...Array.from({ length: room.size }, (_, i) => { const li = document.createElement('li'), m = list[i]; li.textContent = m ? m.name + (m.id === room.host ? ' (chủ phòng)' : '') : 'Máy'; if (!m) li.className = 'bot'; if (m?.id === room.you) li.className = 'me'; return li; }));
    $('to' + t).disabled = mine?.team === t || list.length >= room.size;
  }
  $('only-here').hidden = !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const host = room.host === room.you; $('go').hidden = !host; $('go').textContent = room.playing ? 'Đang chơi…' : 'Bắt đầu'; $('go').disabled = room.playing; $('waiting').hidden = host;
}
for (const t of [0, 1]) $('to' + t).addEventListener('click', () => net.send({ t: 'team', team: t }));
$('go').addEventListener('click', () => net.send({ t: 'start' }));
$('copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(link()); $('copy').textContent = 'Đã chép link'; } catch { prompt('Chép link này gửi bạn bè:', link()); } setTimeout(() => { $('copy').textContent = 'Chép link mời'; }, 2000); });

// ---- switches ----------------------------------------------------------------------------------------------------------
const label = () => { $('mute').textContent = sound.muted ? 'Âm thanh: tắt' : 'Âm thanh: bật'; $('graphics').textContent = LOW ? 'Đồ họa: nhẹ' : 'Đồ họa: đẹp'; };
$('mute').addEventListener('click', () => { sound.muted = !sound.muted; if (!sound.muted) sound.unlock(); label(); });
$('graphics').addEventListener('click', () => { store.set('graphics', LOW ? 'high' : 'low'); location.reload(); }); label();
addEventListener('pointerdown', () => sound.unlock(), { once: true });

/** An invite link, on opening the page or pasted into a tab that already shows the menu. */
function invited() {
  const code = /^#phong=([A-Za-z0-9]{4})$/.exec(location.hash)?.[1].toUpperCase(); if (!code || document.body.dataset.screen !== 'menu') return;
  $('code').value = code; say(`Bạn được mời vào phòng ${code}. Nhập tên rồi bấm Vào phòng.`); $('name').focus();
}
show('menu'); demo(); light(H, () => H.start()); holdFrameRate(H);
invited(); addEventListener('hashchange', invited);
document.body.classList.add('ready');
window.__snowball = { H, get match() { return match; }, get view() { return last; }, get room() { return room; } };
