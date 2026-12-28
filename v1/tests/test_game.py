import asyncio
import base64
import json
import unittest

from aiohttp import WSServerHandshakeError
from aiohttp.test_utils import AioHTTPTestCase

from game import Game, random_fleet, validate
import server


class Rules(unittest.TestCase):
    def test_placement(self):
        for _ in range(20):
            validate(random_fleet())
        for ship in ([8, 9, 10, 11], [0, 0, 0, 0], [0, 1, 2, 100],
                     [False, 1, 2, 3], [-1, 0, 1, 2], [0, 1, 2]):
            fleet = random_fleet()
            fleet[0] = ship
            with self.assertRaises(ValueError):
                validate(fleet)
        fleet[:2] = [[0, 1, 2, 3], [14, 15, 16]]
        with self.assertRaises(ValueError):
            validate(fleet)

    def test_turn_and_fog(self):
        g = Game()
        g.ready(0, random_fleet())
        with self.assertRaises(ValueError):
            g.shoot(0, 0)
        fleet = random_fleet()
        g.ready(1, fleet)
        self.assertEqual(g.view(0)["enemy"], [""] * 100)
        self.assertEqual(g.view(0)["sunk"], [])
        self.assertNotIn(fleet, g.view(0).values())
        for n in [-1, 100, True, 1.5, "0", None]:
            with self.assertRaises(ValueError):
                g.shoot(0, n)
        n = fleet[0][0]
        with self.assertRaises(ValueError):
            g.shoot(1, n)
        g.shoot(0, n)
        with self.assertRaises(ValueError):
            g.shoot(0, n)
        self.assertEqual(g.move, 1)
        for ship in fleet:
            for k in ship:
                if k != n:
                    g.shoot(0, k)
        self.assertEqual(g.winner, 0)
        self.assertEqual(len(g.sunk[1]), 10)
        with self.assertRaises(ValueError):
            g.shoot(0, 0)

    def test_bot_and_miss(self):
        g = Game(True)
        g.ready(0, random_fleet())
        while g.phase == "battle":
            if g.turn:
                g.shoot(1, g.bot_target())
            else:
                g.shoot(0, g.marks[1].index(""))
        self.assertLessEqual(g.move, 200)

    def test_protocol(self):
        voice = dict(type="voice", seq=1, codec="pcm16le-16000-mono")
        def clip(n):
            return base64.b64encode(bytes(n)).decode()
        server.parse(json.dumps(dict(voice, body=clip(320000))), 1)
        for packet in [dict(voice, body=clip(320002)), dict(voice, body=clip(3201)),
                       dict(voice, body="!"), dict(voice, body=clip(3200), codec="mp3"),
                       dict(type="solo", seq=2), dict(type="text", seq=1, body="a"*241),
                       dict(type="text", seq=1, body="\ud800"), dict(type="result", seq=1),
                       dict(type="fire", seq=1, round=1, move=0, n=0, hit=True)]:
            with self.assertRaises(ValueError):
                server.parse(json.dumps(packet), 1)
        with self.assertRaises(ValueError):
            server.parse('{"type":"solo","seq":1,"seq":1}', 1)


class Network(AioHTTPTestCase):
    async def get_application(self):
        server.LIMITS.clear()
        return server.application()

    async def connect(self):
        origin = server.ORIGIN or str(self.client.make_url("/")).rstrip("/")
        return await self.client.ws_connect("/ws", origin=origin)

    async def test_origin_and_private_files(self):
        with self.assertRaises(WSServerHandshakeError):
            await self.client.ws_connect("/ws", origin="https://invalid.example")
        for path in ("/server.py", "/index_backup.html", "/.git/config"):
            self.assertEqual((await self.client.get(path)).status, 404)

    async def test_duplicate(self):
        ws = await self.connect()
        await ws.send_json(dict(type="solo", seq=1))
        await ws.receive_json()
        await ws.receive_json()
        await ws.send_json(dict(type="solo", seq=1))
        self.assertEqual((await ws.receive()).data, 1008)

    async def test_resume_and_rate_limits(self):
        a, b = await self.connect(), await self.connect()
        await a.send_json(dict(type="create", seq=1))
        session = await a.receive_json()
        code = session["code"]
        await a.receive_json()
        await b.send_json(dict(type="join", code=code, seq=1))
        self.assertNotEqual((await b.receive_json())["token"], session["token"])
        await b.receive_json()
        self.assertTrue((await a.receive_json())["connected"])
        await a.close()
        self.assertFalse((await asyncio.wait_for(b.receive_json(), 2))["connected"])
        a = await self.connect()
        await a.send_json(dict(type="resume", seq=1, code=code, token="0"*64))
        self.assertEqual((await a.receive_json())["type"], "error")
        await a.send_json(dict(type="resume", seq=2, code=code, token=session["token"]))
        self.assertEqual((await a.receive_json())["p"], 0)
        self.assertTrue((await a.receive_json())["connected"])
        self.assertTrue((await b.receive_json())["connected"])
        for seq in range(3, 9):
            await a.send_json(dict(type="text", body="test", seq=seq))
            self.assertEqual((await a.receive_json())["type"], "text" if seq < 8 else "error")
        await a.send_json(dict(type="leave", seq=9))
        self.assertEqual((await a.receive_json())["type"], "closed")
        self.assertNotIn(code, server.ROOMS)
