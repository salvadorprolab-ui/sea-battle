import test from "node:test";
import assert from "node:assert/strict";
import { act, bot, game, parse, phase, view } from "../cloudflare/game.js";
import { shuffle } from "../public/rules.js";

function battle(solo = false) {
  const g = game(solo);
  for (const p of solo ? [0] : [0, 1])
    act(g, p, { type: "ready", round: 1, fleet: shuffle() });
  return g;
}

test("invalid geometry and duplicate readiness cannot modify the fleet", () => {
  const g = game(false);
  const fleet = shuffle();
  for (const ship of [
    [9, 10, 11, 12],
    [0, 0, 0, 0],
    [0, 1, 2, 100],
    [true, 1, 2, 3],
  ]) {
    assert.throws(() =>
      act(g, 0, { type: "ready", round: 1, fleet: [ship, ...fleet.slice(1)] }),
    );
  }
  assert.throws(() =>
    act(g, 0, {
      type: "ready",
      round: 1,
      fleet: [[0, 1, 2, 3], [14, 15, 16], ...fleet.slice(2)],
    }),
  );
  assert.equal(g.fleets[0], null);
  const m = { type: "ready", round: 1, fleet };
  act(g, 0, m);
  assert.throws(() => act(g, 0, m));
});

test("turn, bounds, shot replay and hidden ships", () => {
  const g = battle();
  const n = g.fleets[1][0][0],
    m = { type: "fire", n, move: 0, round: 1 };
  assert.throws(() => act(g, 1, m));
  for (const invalid of [100, 1.3, -1, true, null, "0"])
    assert.throws(() => act(g, 0, { ...m, n: invalid }));
  act(g, 0, m);
  assert.throws(() => act(g, 0, m));
  assert.throws(() => act(g, 0, { ...m, move: 1 }));
  const snapshot = view(g, 0);
  assert.equal(snapshot.enemy[n], "hit");
  assert.equal(snapshot.enemy.filter(Boolean).length, 1);
  assert.deepEqual(snapshot.sunk, []);
  assert.deepEqual(snapshot.fleet, g.fleets[0]);
  assert.equal(snapshot.fleets, undefined);
});

test("win, mutual rematch and rejection of previous round commands", () => {
  let g = battle();
  for (const n of g.fleets[1].flat())
    act(g, 0, { type: "fire", n, move: g.move, round: 1 });
  assert.equal(g.winner, 0);
  assert.equal(view(g, 0).sunk.length, 10);
  const vote = { type: "again", round: 1 };
  g = act(g, 0, vote);
  assert.equal(phase(g), "end");
  g = act(g, 1, vote);
  assert.equal(g.turn, 1);
  assert.equal(g.round, 2);
  assert.throws(() => act(g, 0, { type: "ready", fleet: shuffle(), round: 1 }));
});

test("bot completes a solo game without invalid shots", () => {
  const g = battle(true);
  while (phase(g) === "battle") {
    if (g.turn) bot(g);
    else
      act(g, 0, {
        type: "fire",
        round: g.round,
        move: g.move,
        n: g.marks[1].indexOf(""),
      });
  }
  assert.ok(g.move <= 200);
});

test("strict sequence, packet structure, text limits and ten seconds of PCM", () => {
  const check = (m) => parse(JSON.stringify({ seq: 1, ...m }), 1);
  const clip = (n) => ({
    type: "voice",
    codec: "pcm16le-16000-mono",
    body: Buffer.alloc(n).toString("base64"),
  });
  check(clip(320000));
  for (const m of [
    clip(320002),
    clip(319999),
    { ...clip(3200), codec: "mp3" },
    { type: "solo", seq: 2 },
    { type: "text", body: "a".repeat(241) },
    { type: "text", body: "\u0000" },
    { type: "solo", p: 1 },
    { type: "fire", n: 1, round: 1, move: 1, hit: true },
    { type: "result" },
  ])
    assert.throws(() => check(m));
});
