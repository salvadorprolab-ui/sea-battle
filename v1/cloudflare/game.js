import { sizes, valid, validFleet, shuffle, x, y } from "../public/rules.js";

const fields = {
  create: [],
  solo: [],
  join: ["code"],
  resume: ["code", "token"],
  leave: [],
  again: ["round"],
  ready: ["round", "fleet"],
  fire: ["round", "move", "n"],
  text: ["body"],
  voice: ["codec", "body"],
};

export function requireValid(ok) {
  if (!ok) throw new Error("Invalid command");
}

export function parse(raw, seq) {
  requireValid(typeof raw === "string" && raw.length <= 430000);
  const m = JSON.parse(raw);
  requireValid(
    m &&
      typeof m.type === "string" &&
      Object.hasOwn(fields, m.type) &&
      m.seq === seq,
  );
  const keys = fields[m.type];
  requireValid(
    Object.keys(m).length === keys.length + 2 &&
      keys.every((k) => Object.hasOwn(m, k)),
  );
  if (keys.includes("code"))
    requireValid(typeof m.code === "string" && /^[A-Z0-9]{4}$/.test(m.code));
  if (m.type === "resume")
    requireValid(typeof m.token === "string" && /^[0-9a-f]{64}$/.test(m.token));
  if (m.type === "text")
    requireValid(
      typeof m.body === "string" &&
        m.body.trim() &&
        [...m.body].length <= 240 &&
        !/[\x00-\x1f\x7f-\x9f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(
          m.body,
        ),
    );
  if (m.type === "voice") {
    const s = m.body;
    requireValid(
      m.codec === "pcm16le-16000-mono" &&
        typeof s === "string" &&
        s.length <= 426668 &&
        s.length % 4 === 0 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(s),
    );
    const bytes =
      (s.length / 4) * 3 - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0);
    requireValid(bytes >= 3200 && bytes <= 320000 && bytes % 2 === 0);
  }
  return m;
}

export function game(solo, round = 1) {
  return {
    solo,
    round,
    move: 0,
    turn: (round - 1) % 2,
    winner: null,
    last: null,
    votes: [false, solo],
    fleets: [null, solo ? shuffle() : null],
    marks: [Array(100).fill(""), Array(100).fill("")],
    sunk: [[], []],
  };
}
export function phase(g) {
  return g.winner !== null
    ? "end"
    : g.fleets.every(Boolean)
      ? "battle"
      : "setup";
}
export function view(g, p) {
  const q = 1 - p;
  return {
    type: "state",
    phase: phase(g),
    round: g.round,
    move: g.move,
    turn: g.turn === p,
    won: g.winner === p,
    voted: g.votes[p],
    asked: g.votes[q],
    last: g.last,
    fleet: g.fleets[p],
    ready: !!g.fleets[q],
    own: g.marks[p],
    enemy: g.marks[q],
    sunk: g.sunk[q],
  };
}

function near(n, diagonal) {
  const result = [];
  for (let row = Math.max(0, y(n) - 1); row <= Math.min(9, y(n) + 1); row++)
    for (let col = Math.max(0, x(n) - 1); col <= Math.min(9, x(n) + 1); col++)
      if (diagonal || row === y(n) || col === x(n)) result.push(row * 10 + col);
  return result;
}

function fire(g, p, n) {
  const q = 1 - p,
    marks = g.marks[q];
  requireValid(phase(g) === "battle" && p === g.turn && valid(n) && !marks[n]);
  g.move++;
  g.last = [p, n];
  const ship = g.fleets[q].find((s) => s.includes(n));
  if (!ship) {
    marks[n] = "miss";
    g.turn = q;
    return;
  }
  marks[n] = "hit";
  if (ship.every((k) => marks[k] === "hit")) {
    g.sunk[q].push(ship);
    for (const k of ship) {
      marks[k] = "sunk";
      for (const j of near(k, true)) marks[j] ||= "water";
    }
    if (g.sunk[q].length === sizes.length) g.winner = p;
  }
}

export function bot(g) {
  const marks = g.marks[0];
  const pool = marks.flatMap((v, n) =>
    v === "hit" ? near(n, false).filter((k) => !marks[k]) : [],
  );
  if (!pool.length)
    marks.forEach((v, n) => {
      if (!v) pool.push(n);
    });
  fire(g, 1, pool[Math.floor(Math.random() * pool.length)]);
}

export function act(g, p, m) {
  requireValid(m.round === g.round);
  if (m.type === "ready") {
    requireValid(!g.fleets[p] && m.fleet && validFleet(m.fleet));
    g.fleets[p] = m.fleet;
  } else if (m.type === "fire") {
    requireValid(m.move === g.move);
    fire(g, p, m.n);
  } else {
    requireValid(m.type === "again" && phase(g) === "end" && !g.votes[p]);
    g.votes[p] = true;
    if (g.votes.every(Boolean)) return game(g.solo, g.round + 1);
  }
  return g;
}
