// All traffic goes through the main process (it holds the engine's app key); the session token lives here in memory only.
let token = null;
export const bus = new EventTarget();
export const setToken = (t) => { token = t; };
export const hasSession = () => !!token;

export async function api(path, { method = 'GET', body } = {}) {
  const r = await window.kbu.api({ method, path, body, token });
  if (r.status === 401 && token && path !== '/api/login') {
    token = null;
    bus.dispatchEvent(new Event('session-expired'));
  }
  if (!r.ok) {
    const err = new Error(r.data?.error || 'Request failed');
    err.status = r.status;
    err.data = r.data || {};
    throw err;
  }
  return r.data;
}

/** Opens the console socket (same command registry as the old CMD shell). Resolves to { send, close }. */
export async function openConsole(onEvent, onClose) {
  const info = await window.kbu.info();
  // Electron's page has an app:// origin, so the console socket always has to be the explicit loopback
  // address; a page served by the bridge itself (the web/mobile client) instead gets a same-origin
  // wsBase from kbu-web.js and must use that, since it isn't necessarily on 127.0.0.1 at all.
  const ws = new WebSocket(info.wsBase ? `${info.wsBase}/ws` : `ws://127.0.0.1:${info.port}/ws`);
  await new Promise((resolve, reject) => {
    ws.onopen = () => ws.send(JSON.stringify({ token }));
    ws.onerror = () => reject(new Error('Could not open the console.'));
    ws.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.t === 'ready') { ws.onmessage = (x) => onEvent(JSON.parse(x.data)); resolve(); }
      else if (ev.t === 'err') reject(new Error(ev.text));
    };
  });
  ws.onclose = () => onClose && onClose();
  return { send: (line) => ws.send(JSON.stringify({ type: 'run', line })), close: () => ws.close() };
}
