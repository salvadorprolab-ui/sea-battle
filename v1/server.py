"""Single-process, in-memory rooms. No client-supplied results or identities."""
import asyncio
import base64
from collections import deque
from ipaddress import ip_address
import json
import os
from pathlib import Path
import re
import secrets
from time import monotonic

from aiohttp import web, WSMsgType
from game import Game, require

ROOT = Path(__file__).resolve().parent
ORIGIN = os.getenv("PUBLIC_ORIGIN")
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOMS = {}
LIMITS = {}
CONNECTIONS = set()
FIELDS = {
    "solo": "", "create": "", "join": "code", "resume": "code token",
    "leave": "", "ready": "round fleet", "fire": "round move n",
    "again": "round", "text": "body", "voice": "body codec",
}


def allow(key, count, seconds):
    now = monotonic()
    times = LIMITS.setdefault(key, deque())
    while times and times[0] <= now - seconds:
        times.popleft()
    if len(times) >= count:
        return False
    times.append(now)
    return True


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs))
    return obj


def parse(raw, seq):
    m = json.loads(raw, object_pairs_hook=unique)
    require(type(m) is dict and type(m.get("type")) is str)
    t = m["type"]
    require(t in FIELDS and set(m) == {"type", "seq", *FIELDS[t].split()})
    require(type(m["seq"]) is int and m["seq"] == seq)
    for key in ("round", "move"):
        if key in m:
            require(type(m[key]) is int)
    if "code" in m:
        require(type(m["code"]) is str and re.fullmatch("[A-Z0-9]{4}", m["code"]))
    if t == "resume":
        require(type(m["token"]) is str and re.fullmatch("[a-f0-9]{64}", m["token"]))
    if t == "text":
        s = m["body"]
        require(type(s) is str and 0 < len(s) <= 240 and s.strip())
        require(not re.search(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff\u202a-\u202e\u2066-\u2069]", s))
    if t == "voice":
        s = m["body"]
        require(m["codec"] == "pcm16le-16000-mono" and type(s) is str and len(s) <= 426668)
        size = len(base64.b64decode(s, validate=True))
        require(3200 <= size <= 320000 and size % 2 == 0)
    return m


class Peer:
    def __init__(self, ws):
        self.ws = ws
        self.room = None
        self.out = asyncio.Queue(maxsize=16)

    def send(self, **payload):
        if self.out.full():
            self.writer.cancel()
        else:
            self.out.put_nowait(json.dumps(payload, ensure_ascii=False))

    async def write(self):
        try:
            while True:
                await asyncio.wait_for(self.ws.send_str(await self.out.get()), 5)
        finally:
            await self.ws.close()


class Room:
    def __init__(self, solo):
        while True:
            self.code = "".join(secrets.choice(ALPHABET) for _ in range(4))
            if self.code not in ROOMS:
                break
        self.game = Game(solo)
        self.players = [None, None]
        self.tokens = [None, None]
        self.expiry = [None, None]
        self.bot = None
        self.idle = None
        self.radio = 0
        ROOMS[self.code] = self

    def attach(self, peer, p):
        if self.expiry[p]:
            self.expiry[p].cancel()
        old = self.players[p]
        if old:
            old.room = None
            old.writer.cancel()
        peer.room, peer.p = self, p
        self.tokens[p] = self.tokens[p] or secrets.token_hex(32)
        self.players[p] = peer
        peer.send(type="session", code=self.code, p=p, token=self.tokens[p], solo=self.game.solo)
        self.update()

    def detach(self, peer):
        p = peer.p
        self.players[p] = peer.room = None
        self.expiry[p] = asyncio.get_running_loop().call_later(60, self.close)
        self.update()

    def close(self):
        ROOMS.pop(self.code, None)
        for handle in [self.idle, self.bot, *self.expiry]:
            if handle:
                handle.cancel()
        for peer in self.players:
            if peer:
                peer.room = None
                peer.send(type="closed")

    def update(self):
        if self.idle:
            self.idle.cancel()
        loop = asyncio.get_running_loop()
        self.idle = loop.call_later(1800 if self.tokens[1] or self.game.solo else 300, self.close)
        for p, peer in enumerate(self.players):
            if peer:
                peer.send(type="state", connected=self.game.solo or all(self.players),
                          paired=bool(self.tokens[1]), **self.game.view(p))
        if (self.game.solo and self.players[0] and self.game.phase == "battle"
                and self.game.turn and not self.bot):
            self.bot = loop.call_later(0.85, self.bot_move)

    def bot_move(self):
        self.bot = None
        if self.players[0]:
            self.game.shoot(1, self.game.bot_target())
            self.update()

    def act(self, peer, m):
        t, p, g = m["type"], peer.p, self.game
        if t == "leave":
            self.close()
            return
        require(g.solo or all(self.players))
        if t in ("text", "voice"):
            require(not g.solo)
            if not allow((self.tokens[p], t), 5 if t == "text" else 2, 5 if t == "text" else 12):
                raise ValueError("Рация занята. Подождите несколько секунд")
            self.radio += 1
            for player in self.players:
                player.send(type=t, id=self.radio, p=p, body=m["body"],
                            **({"codec": m["codec"]} if t == "voice" else {}))
            return
        require(m.get("round") == g.round)
        if t == "ready":
            g.ready(p, m["fleet"])
        elif t == "fire":
            require(m["move"] == g.move)
            g.shoot(p, m["n"])
        elif t == "again":
            require(g.phase == "end" and not g.votes[p])
            g.votes[p] = True
            if all(g.votes):
                self.game = Game(g.solo, g.round + 1)
        else:
            raise ValueError
        self.update()


def handle(peer, m, ip):
    if peer.room:
        peer.room.act(peer, m)
        return
    t = m["type"]
    if t in ("create", "solo"):
        require(len(ROOMS) < 500 and allow(("create", ip), 20, 60))
        Room(t == "solo").attach(peer, 0)
        return
    require(t in ("join", "resume") and allow((t, ip), 18, 60))
    room = ROOMS.get(m["code"])
    if room:
        if t == "join" and not room.game.solo and not room.tokens[1] and room.players[0]:
            room.attach(peer, 1)
            return
        if t == "resume":
            for p, key in enumerate(room.tokens):
                if key and secrets.compare_digest(key, m["token"]):
                    room.attach(peer, p)
                    return
    raise ValueError("Комната недоступна. Проверьте код")


async def socket(request):
    origin = ORIGIN or f"{request.scheme}://{request.host}"
    if request.headers.get("Origin") != origin:
        raise web.HTTPForbidden()
    ip = request.remote
    # Only accept an overwritten client address from a configured direct proxy.
    if ip and ip == os.getenv("TRUSTED_PROXY"):
        try:
            ip = str(ip_address(request.headers.get("X-Real-IP", "")))
        except ValueError:
            raise web.HTTPBadRequest()
    if len(CONNECTIONS) >= 1000 or not allow(("connect", ip), 60, 60):
        raise web.HTTPTooManyRequests()
    ws = web.WebSocketResponse(max_msg_size=430000, heartbeat=15, compress=False)
    await ws.prepare(request)
    peer = Peer(ws)
    CONNECTIONS.add(peer)
    peer.writer = asyncio.create_task(peer.write())
    seq = 0
    try:
        while True:
            msg = await ws.receive(timeout=1900 if peer.room else 15)
            if msg.type != WSMsgType.TEXT or len(msg.data) > 430000:
                break
            if not allow(peer, 18, 2) or (len(msg.data) > 4096 and not allow((peer, "large"), 3, 10)):
                break
            seq += 1
            try:
                m = parse(msg.data, seq)
            except (ValueError, RecursionError, OverflowError):
                await ws.close(code=1008)
                break
            try:
                handle(peer, m, ip)
            except ValueError as exc:
                peer.send(type="error", body=str(exc) or "Действие отклонено")
    except (TimeoutError, ConnectionError):
        pass
    finally:
        if peer.room:
            peer.room.detach(peer)
        CONNECTIONS.discard(peer)
        LIMITS.pop(peer, None)
        LIMITS.pop((peer, "large"), None)
        peer.writer.cancel()
        await asyncio.gather(peer.writer, return_exceptions=True)
        await ws.close()
    return ws


async def shutdown(app):
    await asyncio.gather(*(peer.ws.close(code=1001) for peer in list(CONNECTIONS)))


async def cleanup(app):
    while True:
        await asyncio.sleep(60)
        for key, times in list(LIMITS.items()):
            if not times or times[-1] < monotonic() - 60:
                LIMITS.pop(key)


async def lifespan(app):
    task = asyncio.create_task(cleanup(app))
    yield
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    for room in list(ROOMS.values()):
        room.close()


async def files(request):
    name = request.match_info.get("name")
    path = ROOT / "public" / name if name else ROOT / "index.html"
    if not path.is_file() or path.is_symlink():
        raise web.HTTPNotFound()
    return web.FileResponse(path, headers={
        "Content-Security-Policy": "default-src 'self'; script-src 'self' https://telegram.org/js/telegram-web-app.js; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
        "Cache-Control": "no-cache",
    })


def application():
    app = web.Application()
    app.cleanup_ctx.append(lifespan)
    app.on_shutdown.append(shutdown)
    app.router.add_get("/ws", socket)
    app.router.add_get("/", files)
    app.router.add_get("/index.html", files)
    app.router.add_get(r"/public/{name:[a-zA-Z0-9_.-]+}", files)
    return app


if __name__ == "__main__":
    web.run_app(application(), access_log=None, host=os.getenv("HOST", "127.0.0.1"), port=int(os.getenv("PORT", 8000)))
