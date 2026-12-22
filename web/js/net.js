// The line to the game server. The page and the server usually share an address; a page hosted elsewhere names its server
// in <meta name="snowball-server" content="https://...">.
const base = () => new URL(document.querySelector('meta[name="snowball-server"]')?.content || '.', location.href);

export async function serverUp() {
  try { const r = await fetch(new URL('health', base()), { signal: AbortSignal.timeout(4000), cache: 'no-store' }); return r.ok && (await r.text()) === 'snowball'; } catch { return false; }
}

export class Net {
  constructor(on) { this.on = on; this.ws = null; }
  /** Open the line and say the first thing (create or join a room). */
  open(first) {
    this.close(); const url = new URL('ws', base()); url.protocol = url.protocol.replace('http', 'ws');
    const ws = (this.ws = new WebSocket(url));
    ws.onopen = () => ws.send(JSON.stringify(first));
    ws.onmessage = (e) => { if (this.ws !== ws) return; const m = JSON.parse(e.data); this.on[m.t]?.(m); };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.on.lost?.(); } };
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { const ws = this.ws; this.ws = null; ws?.close(); }
}
