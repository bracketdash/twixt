"use strict";
/* Node tests for twixt.js, the TwixT rules: npm test. Links, routes and wins are each checked against a slow, plain version. */
const T = require("../twixt.js");
const Judge = require("../judge.js");
const { check, eq, section, done } = require("./check.js").suite();

const seeded = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const legal = (state, player) => Array.from({ length: state.n * state.n }, (_, i) => i).filter((i) => T.isLegal(state, player, i));
const pick = (list, rng) => list[Math.floor(rng() * list.length)];
/** A board from [row, column, player] pegs, in order. */
const at = (n, ...pegs) => T.stateFor(pegs.map(([r, c, p]) => (r * n + c) * 2 + p - 1), n);
const links = (state) => T.linksOf(state).map(([a, b]) => [a, b].join("-")).sort();

/* ---------- slow, plain versions ---------- */

/** Do two links cross? By solving for the point where they meet, in whole numbers. */
function meet([ar, ac, br, bc], [cr, cc, dr, dc]) {
  const ur = br - ar, uc = bc - ac, vr = dr - cr, vc = dc - cc, det = ur * vc - uc * vr;
  if (!det) return false;
  const s = ((cr - ar) * vc - (cc - ac) * vr) / det, t = ((cr - ar) * uc - (cc - ac) * ur) / det;
  return s > 0 && s < 1 && t > 0 && t < 1;
}

/** Replay the pegs, looking at every link on the board each time. */
function plainLinks(state) {
  const { n } = state, pegs = [], out = [];
  for (const x of state.m) {
    const r = Math.floor((x >> 1) / n), c = (x >> 1) % n, p = x & 1;
    for (const q of pegs) {
      if (q.p !== p || Math.abs((q.r - r) * (q.c - c)) !== 2) continue;
      if (!out.some((l) => meet([r, c, q.r, q.c], l))) out.push([r, c, q.r, q.c]);
    }
    pegs.push({ r, c, p });
  }
  return out;
}

/** The fewest pegs to join a player's edges, by relaxing every step until nothing changes. */
function plainNeed(state, player) {
  const { n } = state, made = plainLinks(state), who = new Map(state.m.map((x) => [x >> 1, (x & 1) + 1]));
  const ok = (r, c) => r >= 0 && c >= 0 && r < n && c < n && !((player === 1 ? c : r) % (n - 1) === 0) && [undefined, player].includes(who.get(r * n + c));
  const cost = (r, c) => (who.has(r * n + c) ? 0 : 1), d = new Map();
  const steps = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!ok(r, c)) continue;
    d.set(r * n + c, (player === 1 ? r : c) === 0 ? cost(r, c) : Infinity);
    for (const [dr, dc] of [[1, 2], [1, -2], [2, 1], [2, -1]]) {
      if (ok(r + dr, c + dc) && !made.some((l) => meet([r, c, r + dr, c + dc], l))) steps.push([r * n + c, (r + dr) * n + c + dc, cost(r, c), cost(r + dr, c + dc)]);
    }
  }
  for (let again = true; again; ) {
    again = false;
    for (const [a, b, ca, cb] of steps) {
      if (d.get(a) + cb < d.get(b)) { d.set(b, d.get(a) + cb); again = true; }
      if (d.get(b) + ca < d.get(a)) { d.set(a, d.get(b) + ca); again = true; }
    }
  }
  const best = Math.min(...[...d].filter(([i]) => (player === 1 ? Math.floor(i / n) : i % n) === n - 1).map(([, v]) => v));
  return best === Infinity ? T.FAR : best;
}

/* ---------- the rules ---------- */

section("Pegs and links", () => {
  const start = T.initialState();
  eq("starts empty, 24 across", [start.n, start.m.length, start.w], [24, 0, ""]);
  eq("red can't use the left and right columns", [T.isLegal(start, 1, 24 * 5), T.isLegal(start, 1, 24 * 5 + 23), T.isLegal(start, 1, 5)], [false, false, true]);
  eq("black can't use the top and bottom rows", [T.isLegal(start, 2, 5), T.isLegal(start, 2, 24 * 23 + 5), T.isLegal(start, 2, 24 * 5)], [false, false, true]);
  eq("nobody can use the corners", [0, 23, 24 * 23, 575].flatMap((i) => [1, 2].map((p) => T.isLegal(start, p, i))).some(Boolean), false);
  eq("a taken hole can't be used", T.isLegal(at(12, [5, 5, 1]), 2, 65), false);
  eq("a knight's move apart: linked", links(at(12, [5, 5, 1], [7, 6, 1])), ["65-90"]);
  eq("not otherwise, and not to the other side", links(at(12, [5, 5, 1], [7, 7, 1], [5, 7, 1], [7, 4, 2])), []);
  eq("one peg can make several links", links(at(12, [5, 5, 1], [5, 7, 1], [7, 6, 1])).length, 2);
  eq("a link there already stops another crossing it", links(at(12, [5, 5, 1], [5, 6, 2], [7, 6, 1], [7, 5, 2])), ["65-90"]);
  eq("whichever came first stays", links(at(12, [5, 5, 1], [5, 6, 2], [7, 5, 2], [7, 6, 1])), ["66-89"]);
  eq("your own links stop you too", links(at(12, [5, 5, 1], [7, 6, 1], [5, 6, 1], [7, 5, 1])).length, 1);
  eq("each kind of link has nine that cross it", T.CROSSING.map((x) => x.length), [9, 9, 9, 9]);
  const before = at(12, [5, 5, 1], [2, 2, 2]), copy = JSON.stringify(before);
  T.getNextState(before, 1, 90);
  eq("a move leaves the board before it alone", [JSON.stringify(before), links(before).length], [copy, 0]);
});

section("Winning", () => {
  const chain = [[0, 5], [2, 6], [4, 5], [6, 6], [8, 5], [10, 6]].map(([r, c]) => [r, c, 1]);
  const near = at(12, ...chain);
  eq("one peg to go", [near.w, T.routes(near, 1).need], ["", 1]);
  const won = T.getNextState(near, 1, 11 * 12 + 4);
  eq("red joins top and bottom", [won.state.w, T.isOver(won.state), T.getMoves(won.state, 2).length], ["r", true, 0]);
  eq("a gap isn't a chain", at(12, ...chain.filter((_, k) => k !== 2), [11, 8, 1]).w, "");
  eq("black joins left and right", at(12, ...chain.map(([r, c]) => [c, r, 2]), [4, 11, 2]).w, "b");
  eq("no pegs after a win", T.isLegal(won.state, 2, 50), false);
  eq("scores say so", [T.outcome(T.getStateScore(won.state, 1) - T.getStateScore(won.state, 2)), T.getStateScore(won.state, 2)], ["win", 0]);
});

section("The swap rule", () => {
  const one = T.getNextState(T.initialState(12), 1, 2 * 12 + 7).state;
  eq("black may swap after red's first peg", [T.canSwap(one, 2), T.canSwap(one, 1), T.getMoves(one, 2)[0]], [true, false, T.SWAP]);
  const next = T.getNextState(one, 2, T.SWAP);
  eq("the peg turns black, row and column traded, and red moves", [next.state.m, next.player], [[(7 * 12 + 2) * 2 + 1], 1]);
  eq("only once", T.canSwap(next.state, 1) || T.canSwap(T.getNextState(one, 2, 60).state, 2), false);
  eq("not with the rule off", T.canSwap(T.getNextState(T.initialState(12, false), 1, 31).state, 2), false);
  check("a peg on red's edge lands on black's", T.boardOf(12).open[T.mirror(12, 5)] === 2);
});

section("Random games against slow, plain versions", () => {
  const rng = seeded(3);
  let steps = 0;
  const bad = { links: 0, need: 0, last: 0, valid: 0, key: 0, won: 0, moves: 0 };
  for (let g = 0; g < 30; g++) {
    let state = T.initialState(12, g % 2 === 0), player = 1;
    while (!T.isOver(state) && state.m.length < 90) {
      // Half the time a promising move, so chains get built.
      const list = rng() < 0.5 ? T.getMoves(state, player) : legal(state, player), move = pick(list, rng);
      const before = { state, player }, next = T.getNextState(state, player, move);
      ({ state, player } = next);
      steps++;
      const want = move === T.SWAP ? state.m[0] >> 1 : move;
      if (T.lastMove([before, next]) !== want) bad.last++;
      if (!T.isValid(JSON.parse(JSON.stringify(state)))) bad.valid++;
      const plain = plainLinks(state).map(([a, b, c, d]) => [a * 12 + b, c * 12 + d].sort((x, y) => x - y).join("-")).sort();
      if (plain.join() !== links(state).join()) bad.links++;
      const again = T.stateFor(state.m, 12, state.swap);
      if (again.w !== state.w) bad.won++;
      if (T.keyOf(again) !== T.keyOf(state)) bad.key++;
      if (T.getMoves(state, player).some((i) => i !== T.SWAP && !T.isLegal(state, player, i))) bad.moves++;
      if (steps % 4 === 0) for (const p of [1, 2]) if (plainNeed(state, p) !== T.routes(state, p).need) bad.need++;
      if ((state.w === "r") !== (T.routes(state, 1).need === 0) || (state.w === "b") !== (T.routes(state, 2).need === 0)) bad.won++;
    }
  }
  check(`played enough (${steps} moves)`, steps > 900);
  eq("links, pegs needed, last moves, saves, names, wins and moves all agree", bad, { links: 0, need: 0, last: 0, valid: 0, key: 0, won: 0, moves: 0 });
});

section("The judge, and what's kept beside a state", () => {
  const rng = seeded(77), value = (state, turn) => T.getStateScore(state, turn, 0, T.other(turn)) - T.getStateScore(state, T.other(turn), 0, T.other(turn));
  const bad = { saved: 0, reach: 0, traded: 0 };
  let boards = 0;
  for (let g = 0; g < 24; g++) {
    const n = T.SIZES[g % 3];
    let state = T.initialState(n, false), player = 1;
    while (!T.isOver(state) && state.m.length < 60) {
      const list = rng() < 0.6 ? T.getMoves(state, player) : legal(state, player);
      ({ state, player } = T.getNextState(state, player, pick(list, rng)));
      if (T.isOver(state)) break;
      boards++;
      const saved = JSON.parse(JSON.stringify(state));
      if (value(saved, player) !== value(state, player)) bad.saved++;
      // How far each hole is, kept up from the last position, against counting it all again.
      for (const p of [1, 2]) for (const side of [0, 1]) if (T.reach(saved, p, side).join() !== T.routes(state, p)[side ? "z" : "a"].join()) bad.reach++;
      // Rows and columns traded, and the colors with them, is the same game.
      const traded = T.stateFor(state.m.map((x) => (((x >> 1) % n) * n + Math.floor((x >> 1) / n)) * 2 + 1 - (x & 1)), n, false);
      if (value(traded, T.other(player)) !== value(state, player)) bad.traded++;
    }
  }
  eq(`right from move to move, and fair to both sides (${boards} boards)`, bad, { saved: 0, reach: 0, traded: 0 });
  const weights = Judge.unpack(require("../weights.js")), again = Judge.unpack(Judge.pack(weights));
  check("weights come through packing as they were", weights.every((w, k) => Math.abs(w - again[k]) < 1e-3) && weights.some((w) => w));
});

section("Moves MinnieMax is shown", () => {
  const rng = seeded(11);
  let wins = 0, missedWins = 0, threats = 0, missedBlocks = 0;
  for (let g = 0; g < 160; g++) {
    let state = T.initialState(12, false), player = 1;
    while (!T.isOver(state) && state.m.length < 70) {
      const winning = legal(state, player).filter((i) => T.getNextState(state, player, i).state.w), shown = T.getMoves(state, player);
      if (winning.length) {
        wins++;
        if (!shown.some((i) => winning.includes(i))) missedWins++;
      } else if (T.routes(state, T.other(player)).need === 1) {
        // The other side wins next turn unless this one stops it.
        const stops = (i) => T.routes(T.getNextState(state, player, i).state, T.other(player)).need > 1;
        if (legal(state, player).some(stops)) {
          threats++;
          if (!shown.some(stops)) missedBlocks++;
        }
      }
      const next = T.getNextState(state, player, pick(rng() < 0.7 ? shown.slice(0, 5) : legal(state, player), rng));
      state = next.state;
      player = next.player;
    }
  }
  check(`met enough wins and threats (${wins}, ${threats})`, wins > 60 && threats > 25);
  eq("always shown a win when there is one", missedWins, 0);
  eq("always shown a way to stop one when there is one", missedBlocks, 0);
  eq("the first peg can go near the edge, as black may swap it", T.getMoves(T.initialState(24), 1).includes(1), true);
});

section("Saves and edited boards", () => {
  eq("nonsense isn't valid", [null, {}, { n: 13, m: [], w: "" }, { n: 12, m: [0], w: "" }, { n: 12, m: [100, 101], w: "" }, { n: 12, m: [2.5], w: "" }].map(T.isValid), Array(6).fill(false));
  eq("a board set by hand finds its winner", at(12, ...[0, 2, 4, 6, 8, 10].map((r, k) => [r, 5 + (k % 2), 1]), [11, 8, 1]).w, "r");
  eq("no last move after an edit", T.lastMove([{ state: at(12, [5, 5, 1]), player: 2 }, { state: at(12, [6, 6, 1], [4, 4, 2]), player: 1 }]), -1);
  eq("black can be shown moves on an empty board too", T.getMoves(T.initialState(12), 2).every((i) => T.isLegal(T.initialState(12), 2, i)), true);
  eq("holes have names", [T.nameOf(24, 0), T.nameOf(24, 575), T.nameOf(24, 50)], ["A1", "X24", "C3"]);
});

/* ---------- MinnieMax ---------- */

const MinnieMax = require("minnie-max");
const timer = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => (ms ? timer(fn, ms, ...args) : setImmediate(fn, ...args));
const search = (state, player, movesAhead) =>
  new MinnieMax({
    getMoves: (a) => T.getMoves(a.state, a.player),
    getNextState: (a) => T.getNextState(a.state, a.player, a.move),
    getStateScore: (a) => T.getStateScore(a.state, a.player, a.movesRemaining, a.lastPlayer),
    isGameOver: (a) => T.isOver(a.state),
    getStateKey: (a) => T.keyOf(a.state) + a.player,
    maxMovesAhead: movesAhead, efforts: { medium: Infinity },
  }).getScoredMoves(state, player);

/** The value of a position, trying everything. */
function plain(state, player, me, depth) {
  if (T.isOver(state) || depth === 0) return T.getStateScore(state, me, depth, T.other(player)) - T.getStateScore(state, T.other(me), depth, T.other(player));
  const values = T.getMoves(state, player).map((m) => T.getNextState(state, player, m)).map((s) => plain(s.state, s.player, me, depth - 1));
  return player === me ? Math.max(...values) : Math.min(...values);
}

section("MinnieMax", async () => {
  const rng = seeded(7);
  let wrong = 0;
  for (let g = 0; g < 25; g++) {
    let state = T.initialState(12, false), player = 1;
    for (let k = 0; k < 4 + g && !T.isOver(state); k++) ({ state, player } = T.getNextState(state, player, pick(T.getMoves(state, player), rng)));
    if (T.isOver(state)) continue;
    // A win or loss counts as the same however far off: MinnieMax stops looking once it's sure.
    const mine = (await search(state, player, 3))[0].score, real = plain(state, player, player, 3);
    if (T.outcome(real) === "even" ? mine !== real : T.outcome(mine) !== T.outcome(real)) wrong++;
  }
  eq("three moves ahead, scores 25 boards as a plain search does", wrong, 0);
  const near = at(12, [0, 5, 1], [2, 6, 1], [4, 5, 1], [6, 6, 1], [8, 5, 1], [10, 6, 1]);
  const best = (await search(near, 1, 3))[0];
  eq("takes a win", [T.getNextState(near, 1, best.move).state.w, T.outcome(best.score)], ["r", "win"]);
  const middle = T.getNextState(T.initialState(12), 1, 5 * 12 + 5).state;
  eq("swaps a first peg in the middle", (await search(middle, 2, 3))[0].move, T.SWAP);
}).then(() => done());
