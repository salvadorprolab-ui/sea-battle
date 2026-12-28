import { DurableObject } from "cloudflare:workers";
import { act, bot, game, parse, phase, requireValid, view } from "./game.js";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const newCode = () => Array.from(random(4), (b) => alphabet[b % 32]).join("");
const token = () =>
  Array.from(random(32), (b) => b.toString(16).padStart(2, "0")).join("");

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/ws") return new Response(null, { status: 404 });
    if (
      request.method !== "GET" ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    )
      return new Response(null, { status: 426 });
    if (request.headers.get("Origin") !== url.origin)
      return new Response(null, { status: 403 });
    const mode = url.searchParams.get("mode");
    const create = mode === "solo" || mode === "create";
    let code = url.searchParams.get("room");
    if (
      !create &&
      (!(mode === "join" || mode === "resume") ||
        !/^[A-Z0-9]{4}$/.test(code ?? ""))
    )
      return new Response(null, { status: 400 });
    const key = request.headers.get("CF-Connecting-IP") || "local";
    if (
      !(await env.CONNECTIONS.limit({ key })).success ||
      !(await env.GUESSES.limit({ key: mode + ":" + key })).success
    )
      return new Response(null, { status: 429 });

    // The server chooses all new room codes. Collision retries never attach to an existing room.
    for (let i = 0; i < 5; i++) {
      if (create) code = newCode();
      const room = env.ROOMS.get(env.ROOMS.idFromName(code));
      const dest = new URL("/" + mode + "/" + code, url.origin);
      const response = await room.fetch(dest.href, {
        headers: { Upgrade: "websocket" },
      });
      if (response.status !== 409 || !create) return response;
    }
    return new Response(null, { status: 503 });
  },
};

function throttle(times, count, ms) {
  const now = Date.now();
  while (times.length && times[0] <= now - ms) times.shift();
  if (times.length >= count) return false;
  times.push(now);
  return true;
}
function send(socket, data) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(data));
}
function reject(socket, body = "Комната недоступна. Проверьте код") {
  send(socket, { type: "error", body });
  socket.close(1008, "Rejected");
}

// The hibernation API restores WebSockets and their sequence numbers after eviction.
// Only match state is persisted. Audio and text are relayed and never written to storage.
export class BattleRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.kv = ctx.storage.kv;
    this.room = this.kv.get("room");
  }
  players() {
    const slots = [null, null];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (ws.readyState === 1 && this.room?.ids[a.p] === a.id) slots[a.p] = ws;
    }
    return slots;
  }
  expired() {
    const now = Date.now(),
      r = this.room;
    return r && (r.idle <= now || r.grace.some((t) => t && t <= now));
  }
  fetch(request) {
    if (this.expired()) this.end();
    const [, mode, code] = new URL(request.url).pathname.split("/");
    const create = mode === "create" || mode === "solo";
    if (create && this.room) return new Response(null, { status: 409 });
    if (this.ctx.getWebSockets().length >= 8)
      return new Response(null, { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    const id = crypto.randomUUID();
    const until = Date.now() + 12000;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      id,
      mode,
      code,
      p: -1,
      seq: 0,
      until,
      times: [],
      large: [],
    });
    if (create) {
      this.room = {
        code,
        owner: id,
        g: game(mode === "solo"),
        tokens: [null, null],
        ids: [null, null],
        grace: [null, null],
        idle: until,
        botAt: null,
        radio: 0,
        limits: [
          { text: [], voice: [] },
          { text: [], voice: [] },
        ],
      };
    }
    this.save();
    return new Response(null, { status: 101, webSocket: client });
  }
  save() {
    const r = this.room;
    const deadlines = [];
    if (r) {
      this.kv.put("room", r);
      deadlines.push(r.idle, r.botAt, ...r.grace);
    }
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a.p === -1 && ws.readyState === 1) deadlines.push(a.until);
    }
    const next = Math.min(...deadlines.filter(Boolean));
    if (Number.isFinite(next)) this.ctx.storage.setAlarm(next);
    else this.ctx.storage.deleteAlarm();
  }
  update() {
    const r = this.room,
      slots = this.players();
    const connected = r.g.solo ? !!slots[0] : slots.every(Boolean);
    if (r.g.solo && connected && phase(r.g) === "battle" && r.g.turn === 1)
      r.botAt ??= Date.now() + 850;
    else r.botAt = null;
    this.save();
    slots.forEach((ws, p) => {
      if (ws) send(ws, { ...view(r.g, p), connected, paired: !!r.tokens[1] });
    });
  }
  attach(ws, a, m) {
    const r = this.room;
    if (
      !r ||
      a.until <= Date.now() ||
      m.type !== a.mode ||
      a.code !== r.code ||
      (m.code && m.code !== r.code)
    )
      return reject(ws);
    let p = -1;
    if (a.id === r.owner) p = 0;
    else if (
      m.type === "join" &&
      !r.g.solo &&
      !r.tokens[1] &&
      this.players()[0]
    )
      p = 1;
    else if (m.type === "resume") p = r.tokens.indexOf(m.token);
    if (p === -1) return reject(ws);
    const old = this.players()[p];
    a.p = p;
    ws.serializeAttachment(a);
    r.ids[p] = a.id;
    r.tokens[p] ??= token();
    r.grace[p] = null;
    old?.close(1000, "Reconnected");
    r.idle = Date.now() + (r.g.solo || r.tokens[1] ? 1800000 : 300000);
    send(ws, {
      type: "session",
      p,
      code: r.code,
      token: r.tokens[p],
      solo: r.g.solo,
    });
    this.update();
  }
  webSocketMessage(ws, raw) {
    if (this.expired()) return this.end();
    const a = ws.deserializeAttachment();
    let m;
    try {
      requireValid(
        throttle(a.times, 18, 2000) &&
          (raw.length <= 4096 || throttle(a.large, 3, 10000)),
      );
      m = parse(raw, ++a.seq);
    } catch {
      ws.close(1008, "Invalid message");
      return;
    }
    if (a.p === -1) return this.attach(ws, a, m);
    ws.serializeAttachment(a);
    const r = this.room,
      p = a.p;
    if (!r || r.ids[p] !== a.id) return ws.close(1008, "Expired");
    if (m.type === "leave") return this.end();
    const slots = this.players();
    if (!r.g.solo && !slots.every(Boolean))
      return send(ws, { type: "error", body: "Соперник отключён" });
    if (m.type === "voice" || m.type === "text") {
      const voice = m.type === "voice";
      if (
        r.g.solo ||
        !throttle(r.limits[p][m.type], voice ? 2 : 5, voice ? 12000 : 5000)
      )
        return send(ws, {
          type: "error",
          body: "Рация занята. Подождите несколько секунд",
        });
      const packet = {
        type: m.type,
        id: ++r.radio,
        p,
        body: m.body,
        codec: m.codec,
      };
      this.save();
      for (const peer of slots) send(peer, packet);
      return;
    }
    try {
      r.g = act(r.g, p, m);
    } catch {
      return send(ws, { type: "error", body: "Действие отклонено" });
    }
    r.idle = Date.now() + 1800000;
    this.update();
  }
  webSocketClose(ws) {
    const a = ws.deserializeAttachment(),
      r = this.room;
    if (r && r.ids[a.p] === a.id) {
      r.ids[a.p] = null;
      r.grace[a.p] = Date.now() + 60000;
      this.update();
    }
    if (ws.readyState === 2) ws.close(1000, "Closed");
  }
  webSocketError(ws) {
    this.webSocketClose(ws);
  }
  alarm() {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a.p === -1 && a.until <= now && ws.readyState === 1)
        ws.close(1008, "Timeout");
    }
    const r = this.room;
    if (!r || this.expired()) return this.end();
    if (r.botAt && r.botAt <= now) {
      r.botAt = null;
      if (this.players()[0]) bot(r.g);
      this.update();
    } else this.save();
  }
  end() {
    this.room = null;
    this.kv.delete("room");
    this.ctx.storage.deleteAlarm();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState === 1) {
        send(ws, { type: "closed" });
        ws.close(1000, "Finished");
      }
    }
  }
}
