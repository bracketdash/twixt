/* TwixT rules and scoring for MinnieMax, shared by the page and the tests.
 *
 * A state is { n, m, swap, w }:
 *   n  the board's size: n × n holes (12, 18 or 24), without the four corners
 *   m  the pegs in the order they went in, each hole * 2 + (0 for red, 1 for black). Holes are
 *      numbered row by row from the top. The order matters, as a link that's there already stops
 *      another from crossing it.
 *   swap  true when the swap rule is on
 *   w  the winner, "r" or "b", or "" while nobody has won
 * Player 1 plays red, goes first, and joins the top and bottom rows; player 2 plays black and joins
 * the left and right columns. Neither may put a peg on the other's two edges. A move is a hole, or
 * SWAP: with the swap rule on, black's first move may take red's first peg, which turns black at its
 * mirror image (row and column traded).
 *
 * Two pegs of one color a knight's move apart are linked, unless a link that's already there is in
 * the way, whoever it belongs to. Links go in by themselves, and stay.
 *
 * Everything worked out from the pegs (which holes are taken, the links, and the links they rule
 * out) is kept beside the state, and passed on from one state to the next: see positionOf.
 *
 * MinnieMax can't look at hundreds of moves each turn, so getMoves gives it only the holes on, or
 * nearly on, either side's shortest routes. A position it stops at is worth how few pegs each side
 * still needs, and how many ways there are to do it. On the two smaller boards the judge (judge.js) says
 * how much, from what it learned by playing itself; on 24 × 24 a plain rule does as well.
 */
(function (root) {
  "use strict";

  const node = typeof module === "object" && module.exports;
  const Judge = node ? require("./judge.js") : root.TwixTJudge;
  const weights = Judge.unpack(node ? require("./weights.js") : root.TWIXT_WEIGHTS);

  const SIZES = [12, 18, 24];
  const WIN = 100000;
  const SWAP = -1;
  const NAMES = { r: "Red", b: "Black" };
  const SYMBOLS = { 1: "r", 2: "b" };
  const FAR = 200; // no way there

  const symbolOf = (player) => SYMBOLS[player];
  const other = (player) => (player === 1 ? 2 : 1);

  /* ---------- the board's geometry, worked out once for each size ---------- */

  // A link is kept with its upper hole, as one of four ways down.
  const DOWN = [[1, -2], [1, 2], [2, -1], [2, 1]];

  const wayOf = (bit) => (bit === 1 ? 0 : bit === 2 ? 1 : bit === 4 ? 2 : 3);

  /** Do two links cross? Sharing an end doesn't count. Each is [r, c, r, c]. */
  function crosses([ar, ac, br, bc], [cr, cc, dr, dc]) {
    const side = (r, c, pr, pc, qr, qc) => Math.sign((pr - r) * (qc - c) - (pc - c) * (qr - r));
    return side(ar, ac, br, bc, cr, cc) * side(ar, ac, br, bc, dr, dc) < 0 && side(cr, cc, dr, dc, ar, ac) * side(cr, cc, dr, dc, br, bc) < 0;
  }

  // The links that cross each of the four, as [rows down, columns across, way] from its upper hole: nine each.
  const CROSSING = DOWN.map(([dr, dc]) => {
    const out = [];
    for (let r = -2; r <= 2; r++) for (let c = -4; c <= 4; c++) DOWN.forEach(([er, ec], way) => {
      if (crosses([0, 0, dr, dc], [r, c, r + er, c + ec])) out.push([r, c, way]);
    });
    return out;
  });

  const BOARDS = {};
  /** For a size: each hole's neighbors, and what each link crosses. */
  function boardOf(n) {
    if (BOARDS[n]) return BOARDS[n];
    const size = n * n, on = (r, c) => r >= 0 && r < n && c >= 0 && c < n;
    // Eight neighbors for each hole: the hole it goes to (or -1), and the link's upper hole and bit.
    const to = new Int16Array(size * 8).fill(-1), up = new Int16Array(size * 8), bits = new Uint8Array(size * 8);
    const crossing = [];
    for (let i = 0; i < size; i++) {
      const r = Math.floor(i / n), c = i % n;
      DOWN.forEach(([dr, dc], way) => {
        if (on(r + dr, c + dc)) { to[i * 8 + way] = i + dr * n + dc; up[i * 8 + way] = i; bits[i * 8 + way] = 1 << way; }
        if (on(r - dr, c - dc)) { const j = i - dr * n - dc; to[i * 8 + 4 + way] = j; up[i * 8 + 4 + way] = j; bits[i * 8 + 4 + way] = 1 << way; }
        const list = [];
        for (const [er, ec, k] of CROSSING[way]) if (on(r + er, c + ec) && on(r + er + DOWN[k][0], c + ec + DOWN[k][1])) list.push((i + er * n + ec) * 4 + k);
        crossing[i * 4 + way] = list;
      });
    }
    // Where each player may put a peg: 1 for red, 2 for black, 3 for both.
    const open = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      const r = Math.floor(i / n), c = i % n, side = c === 0 || c === n - 1, end = r === 0 || r === n - 1;
      open[i] = side && end ? 0 : side ? 2 : end ? 1 : 3;
    }
    // Random numbers for naming positions: for each peg and each link.
    let seed = 12345;
    const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) | 0) ^ (seed >>> 11);
    const names = Int32Array.from({ length: size * 12 }, next);
    return (BOARDS[n] = { n, size, to, up, bits, crossing, open, names });
  }

  /** Is this hole on one of a player's own two edges? side 0 is the top or left, 1 the bottom or right. */
  const onEdge = (n, i, player, side) => (player === 1 ? Math.floor(i / n) : i % n) === (side ? n - 1 : 0);

  /* ---------- the pegs and links ---------- */

  const POSITION = Symbol("position"), ROUTES = Symbol("routes"), CAME = Symbol("came from");

  const blank = (n) => ({ peg: new Uint8Array(n * n), link: new Uint8Array(n * n), shut: new Uint8Array(n * n), a: 0, b: 0 });

  /** Put a peg in, with its links. Returns how many links it made, and adds the ones they newly rule out to `stopped`. */
  function put(board, at, i, player, stopped) {
    const { to, up, bits, crossing, size, names } = board;
    let made = 0;
    at.peg[i] = player;
    at.a ^= names[i * 2 + player - 1];
    at.b ^= names[size * 6 + i * 2 + player - 1];
    for (let k = i * 8; k < i * 8 + 8; k++) {
      const j = to[k];
      if (j < 0 || at.peg[j] !== player || at.shut[up[k]] & bits[k]) continue;
      at.link[up[k]] |= bits[k];
      made++;
      const id = up[k] * 4 + wayOf(bits[k]);
      at.a ^= names[size * 2 + id];
      at.b ^= names[size * 8 + id];
      for (const x of crossing[id]) {
        if (stopped && !(at.shut[x >> 2] & (1 << (x & 3)))) stopped.push(x);
        at.shut[x >> 2] |= 1 << (x & 3);
      }
    }
    return made;
  }

  /** A state's pegs and links: { peg: who's in each hole, link: the links going down from it, shut: the links that can't be made }. */
  function positionOf(state) {
    if (state[POSITION]) return state[POSITION];
    const board = boardOf(state.n), at = blank(state.n);
    for (const x of state.m) put(board, at, x >> 1, (x & 1) + 1);
    Object.defineProperty(state, POSITION, { value: at });
    return at;
  }

  /** The pegs joined to hole i by links, itself included. */
  function groupOf(state, i) {
    const { to, up, bits } = boardOf(state.n), { link } = positionOf(state);
    const seen = new Set([i]), list = [i];
    for (let q = 0; q < list.length; q++) {
      for (let k = list[q] * 8; k < list[q] * 8 + 8; k++) {
        if (to[k] >= 0 && link[up[k]] & bits[k] && !seen.has(to[k])) { seen.add(to[k]); list.push(to[k]); }
      }
    }
    return list;
  }

  /** Does the chain with this peg join its color's two edges? */
  function joins(state, i, player) {
    const group = groupOf(state, i);
    return group.some((j) => onEdge(state.n, j, player, 0)) && group.some((j) => onEdge(state.n, j, player, 1));
  }

  /** Every link on the board, as [from, to, player]. */
  function linksOf(state) {
    const { n } = state, { link, peg } = positionOf(state), out = [];
    link.forEach((mask, i) => DOWN.forEach(([dr, dc], way) => { if (mask & (1 << way)) out.push([i, i + dr * n + dc, peg[i]]); }));
    return out;
  }

  /* ---------- playing ---------- */

  const initialState = (n = 24, swap = true) => ({ n: SIZES.includes(n) ? n : 24, m: [], swap: swap !== false, w: "" });

  /** May the player to move take red's first peg? Only black, only with the rule on, only as their first move. */
  const canSwap = (state, player) => state.swap && player === 2 && !state.w && state.m.length === 1 && (state.m[0] & 1) === 0;

  /** The same hole with its row and column traded: black's view of it. */
  const mirror = (n, i) => (i % n) * n + Math.floor(i / n);

  /** Is the game over? Won, or neither side has a way left, which is a draw. */
  const isDraw = (state) => !state.w && routes(state, 1).need >= FAR && routes(state, 2).need >= FAR;
  const isOver = (state) => !!state.w || isDraw(state);

  const isLegal = (state, player, i) => !state.w && Number.isInteger(i) && i >= 0 && i < state.n * state.n && !!(boardOf(state.n).open[i] & player) && !positionOf(state).peg[i];

  function getNextState(state, player, i) {
    const { n, swap } = state;
    if (i === SWAP && canSwap(state, player)) return { state: { n, m: [mirror(n, state.m[0] >> 1) * 2 + 1], swap, w: "" }, player: 1 };
    if (!isLegal(state, player, i)) return { state, player };
    const was = positionOf(state);
    const at = { peg: was.peg.slice(), link: was.link.slice(), shut: was.shut.slice(), a: was.a, b: was.b };
    const stopped = [], made = put(boardOf(n), at, i, player, stopped);
    const next = { n, m: state.m.concat(i * 2 + player - 1), swap, w: "" };
    Object.defineProperty(next, POSITION, { value: at });
    Object.defineProperty(next, CAME, { value: { from: state, i, player, stopped } });
    if (made && joins(next, i, player)) next.w = symbolOf(player);
    return { state: next, player: other(player) };
  }

  /* ---------- how close each side is ---------- */

  /**
   * How many pegs it takes to reach each hole from one of a player's edges, their own pegs being free.
   */
  function reach(state, player, side) {
    const { n } = state, { size, to, up, bits, open } = boardOf(n), { peg, shut } = positionOf(state);
    const d = new Uint8Array(size).fill(FAR);
    let level = [], next = [];
    for (let k = 0; k < n; k++) {
      const i = player === 1 ? (side ? (n - 1) * n + k : k) : side ? k * n + n - 1 : k * n;
      if (!(open[i] & player) || (peg[i] && peg[i] !== player)) continue;
      const c = peg[i] ? 0 : 1;
      d[i] = c;
      (c ? next : level).push(i);
    }
    for (let depth = 0; level.length || next.length; depth++) {
      // Free steps first: every peg joined on at this depth.
      for (let q = 0; q < level.length; q++) {
        const i = level[q];
        for (let k = i * 8; k < i * 8 + 8; k++) {
          const j = to[k];
          if (j < 0 || shut[up[k]] & bits[k]) continue;
          if (peg[j] === player && d[j] > depth) { d[j] = depth; level.push(j); }
          else if (!peg[j] && open[j] & player && d[j] > depth + 1) { d[j] = depth + 1; next.push(j); }
        }
      }
      level = next;
      next = [];
    }
    return d;
  }

  /**
   * The same as reach(), worked out from the position before the last peg, when that's known: a peg
   * changes few holes, so only those are counted again. Null when it isn't known.
   */
  function reachAfter(state, player, side) {
    const came = state[CAME], known = came && came.from[ROUTES] && came.from[ROUTES][player];
    if (!known) return null;
    const { n } = state, { to, up, bits, open } = boardOf(n), { peg, shut } = positionOf(state), { i, stopped } = came;
    const own = came.player === player, d = (side ? known.z : known.a).slice();
    const mine = (x) => peg[x] === player && x !== i; // the new peg counts as an empty hole until the end
    const usable = (x) => open[x] & player && (!peg[x] || peg[x] === player);

    // First, the holes that were reached through the new peg's hole (when it's the other player's) or a
    // link it stops. They're looked at nearest first. One that has no other way as short is lost, and
    // so the ones reached through it are looked at in turn.
    const levels = [], lost = [];
    const suspect = (x) => { if (d[x] < FAR) (levels[d[x] * 2 + (mine(x) ? 1 : 0)] ||= []).push(x); };
    const after = (x, was) => {
      for (let k = x * 8; k < x * 8 + 8; k++) {
        const j = to[k];
        if (j >= 0 && usable(j) && d[j] < FAR && d[j] === was + (mine(j) ? 0 : 1)) suspect(j);
      }
    };
    if (!own && d[i] < FAR) {
      const was = d[i];
      d[i] = FAR;
      after(i, was);
    }
    for (const x of stopped) {
      const u = x >> 2, [dr, dc] = DOWN[x & 3], v = u + dr * n + dc;
      if (usable(u) && usable(v)) { suspect(u); suspect(v); }
    }
    for (let l = 0; l < levels.length; l++) {
      if (!levels[l]) continue;
      for (let q = 0; q < levels[l].length; q++) {
        const x = levels[l][q], was = d[x], cost = l & 1 ? 0 : 1;
        if (was !== l >> 1) continue; // lost already
        let held = was === cost && onEdge(n, x, player, side);
        // (A peg joined to another may only lead back here, so for a peg that doesn't count.)
        for (let k = x * 8; k < x * 8 + 8 && !held; k++) {
          const j = to[k];
          held = j >= 0 && !(shut[up[k]] & bits[k]) && d[j] + cost === was && usable(j) && (cost === 1 || !mine(j));
        }
        if (held) continue;
        d[x] = FAR;
        lost.push(x);
        after(x, was);
      }
    }

    // Then the lost ones again, from the holes around them, and the new peg, which is free from now on.
    const steps = [];
    const found = (x, v) => { if (v < d[x]) { d[x] = v; (steps[v] ||= []).push(x); } };
    const nearest = (x) => {
      let best = onEdge(n, x, player, side) ? 0 : FAR;
      for (let k = x * 8; k < x * 8 + 8; k++) if (to[k] >= 0 && !(shut[up[k]] & bits[k]) && usable(to[k]) && d[to[k]] < best) best = d[to[k]];
      return best;
    };
    for (const x of lost) { const v = nearest(x); if (v < FAR) found(x, v + (peg[x] === player ? 0 : 1)); }
    if (own) found(i, nearest(i));
    for (let v = 0; v < steps.length; v++) {
      if (!steps[v]) continue;
      for (let q = 0; q < steps[v].length; q++) {
        const x = steps[v][q];
        if (d[x] !== v) continue;
        for (let k = x * 8; k < x * 8 + 8; k++) {
          const j = to[k];
          if (j >= 0 && !(shut[up[k]] & bits[k]) && usable(j)) found(j, v + (peg[j] === player ? 0 : 1));
        }
      }
    }
    return d;
  }

  /** { need, width, near, a, z }: the pegs a player still needs to join their edges (FAR if there's no way), how
   * many holes are on routes that short, and on ones a peg longer, and how far each hole is from both edges. */
  function routes(state, player) {
    let known = state[ROUTES];
    if (!known) Object.defineProperty(state, ROUTES, { value: (known = [null, null, null]) });
    if (known[player]) return known[player];
    const { n } = state, { peg } = positionOf(state);
    const a = reachAfter(state, player, 0) || reach(state, player, 0), z = reachAfter(state, player, 1) || reach(state, player, 1);
    let need = FAR, width = 0, near = 0;
    for (let k = 0; k < n; k++) need = Math.min(need, a[player === 1 ? (n - 1) * n + k : k * n + n - 1]);
    if (need < FAR) for (let i = 0; i < n * n; i++) {
      if (peg[i]) continue;
      const off = a[i] + z[i] - 1 - need;
      if (off === 0) width++;
      else if (off === 1) near++;
    }
    return (known[player] = { need, width, near, a, z });
  }

  /* ---------- what MinnieMax looks at ---------- */

  const MOST = 12; // moves to look at each turn: more of them won fewer games, as it then sees less far ahead

  /** Holes for red's first peg when black may take it: a spread over a quarter of the board, as the rest is the same turned over. */
  function firstMoves(n) {
    const out = [];
    for (let r = 0; r < n / 2; r += 2) for (let c = 1; c < n / 2; c += 3) out.push(r * n + c);
    return out;
  }

  /**
   * The most promising moves, best first: holes on either side's shortest routes or one peg off them,
   * and ones whose link would cut the other side's. Ones that link up, and nearer the middle, come first.
   */
  function getMoves(state, player) {
    if (isOver(state)) return [];
    const { n } = state, { to, up, bits, crossing, open, size } = boardOf(n), { peg, shut } = positionOf(state);
    if (!state.m.length && state.swap && player === 1) return firstMoves(n);
    const mine = routes(state, player), theirs = routes(state, other(player)), mid = (n - 1) / 2, out = [];
    for (let i = 0; i < size; i++) {
      if (peg[i] || !(open[i] & player)) continue;
      const off = mine.need < FAR ? mine.a[i] + mine.z[i] - 1 - mine.need : FAR;
      const block = theirs.need < FAR ? theirs.a[i] + theirs.z[i] - 1 - theirs.need : FAR;
      let links = 0, cuts = 0;
      for (let k = i * 8; k < i * 8 + 8; k++) {
        if (to[k] < 0 || peg[to[k]] !== player || shut[up[k]] & bits[k]) continue;
        links++;
        if (theirs.need >= FAR) continue;
        for (const x of crossing[up[k] * 4 + wayOf(bits[k])]) {
          const u = x >> 2, [dr, dc] = DOWN[x & 3], v = u + dr * n + dc;
          if (!(shut[u] & (1 << (x & 3))) && Math.min(theirs.a[u] + theirs.z[v], theirs.a[v] + theirs.z[u]) <= theirs.need) cuts++;
        }
      }
      if (off > 1 && block > 1 && !cuts) continue;
      const middle = (Math.abs(Math.floor(i / n) - mid) + Math.abs((i % n) - mid)) / n;
      out.push([1.5 * (Math.min(off, 3) + Math.min(block, 3)) + middle - Math.min(links, 2) / 2 - Math.min(cuts, 3), i, off, block === 0 || cuts > 0]);
    }
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let best = out;
    if (mine.need === 1) best = out.filter(([, , off]) => off === 0); // a peg that wins
    else if (theirs.need === 1) {
      // They win next turn, unless this peg stops them.
      const stops = out.filter(([, i, , blocks]) => blocks && routes(getNextState(state, player, i).state, other(player)).need > 1);
      if (stops.length) best = stops;
    }
    const moves = best.slice(0, MOST).map(([, i]) => i);
    if (!moves.length) for (let i = 0; i < size; i++) if (isLegal(state, player, i)) moves.push(i);
    return canSwap(state, player) ? [SWAP, ...moves] : moves;
  }

  /** Which of the judge's weights a position uses, for `turn`, who plays next: written to `out`. Returns how many. */
  const look = (state, turn, out) => Judge.features(state.n, routes(state, turn), routes(state, other(turn)), out);

  const used = new Int32Array(Judge.MOST);
  let judged = null, judgedTurn = 0, worth = 0;

  /** What the judge makes of a position, to `turn`, who plays next. MinnieMax asks for both players in a row, so the last is kept. */
  function judge(state, turn) {
    if (judged === state && judgedTurn === turn) return worth;
    const n = look(state, turn, used);
    let sum = 0;
    for (let k = 0; k < n; k++) sum += weights[used[k]];
    judged = state;
    judgedTurn = turn;
    return (worth = Math.round(sum * 1000));
  }

  /**
   * MinnieMax's scorer: what the position is worth to `player`. MinnieMax takes the other player's score away
   * from it, so each gets half of what the judge says. `lastPlayer` is who has just moved. On the biggest
   * board it's how few pegs they still need, then how many holes are on routes that short.
   */
  function getStateScore(state, player, movesRemaining = 0, lastPlayer = other(player)) {
    if (state.w) return state.w === symbolOf(player) ? WIN + movesRemaining : 0;
    if (!Judge.SIZES.includes(state.n)) {
      const { need, width } = routes(state, player);
      return need >= FAR ? 0 : 100 * (60 - need) + Math.min(width, 60);
    }
    const turn = other(lastPlayer), value = judge(state, turn) / 2;
    return player === turn ? value : -value;
  }

  const outcome = (score) => (score >= WIN ? "win" : score <= -WIN ? "lose" : "even");

  /** A short name for a position, the same whatever order its pegs went in (if the links came out the same). */
  const keyOf = (state) => {
    const { a, b } = positionOf(state);
    return `${state.n}:${a}:${b}:${state.m.length}${state.swap ? "s" : ""}`;
  };

  /* ---------- saved games, editing and the last move ---------- */

  /** A state for pegs set up by hand, with the winner worked out. */
  function stateFor(m, n, swap) {
    const state = { n, m: m.slice(), swap: swap !== false, w: "" };
    for (const player of [1, 2]) {
      if (!state.w && state.m.some((x) => (x & 1) + 1 === player && onEdge(n, x >> 1, player, 0) && joins(state, x >> 1, player))) state.w = symbolOf(player);
    }
    return state;
  }

  /** Is a saved state one this version understands? */
  function isValid(state) {
    if (!state || !SIZES.includes(state.n) || !Array.isArray(state.m) || !["", "r", "b"].includes(state.w)) return false;
    const { open, size } = boardOf(state.n);
    return new Set(state.m.map((x) => x >> 1)).size === state.m.length && state.m.every((x) => Number.isInteger(x) && x >= 0 && x < size * 2 && !!(open[x >> 1] & ((x & 1) + 1)));
  }

  /** The hole the last peg went in, or -1 when the last two steps aren't one move apart. */
  function lastMove(history) {
    const [before, now] = history.length > 1 ? history.slice(-2) : [];
    if (!before || before.state.n !== now.state.n) return -1;
    const a = before.state.m, b = now.state.m, last = b[b.length - 1];
    if (canSwap(before.state, before.player) && b.length === 1 && last === mirror(now.state.n, a[0] >> 1) * 2 + 1) return last >> 1;
    return b.length === a.length + 1 && (last & 1) + 1 === before.player && a.every((x, k) => x === b[k]) ? last >> 1 : -1;
  }

  /** A hole's name, column letter first: "C5". */
  const nameOf = (n, i) => String.fromCharCode(65 + (i % n)) + (Math.floor(i / n) + 1);

  const api = { SIZES, WIN, SWAP, FAR, NAMES, DOWN, CROSSING, crosses, boardOf, onEdge, symbolOf, other, positionOf, groupOf, linksOf, initialState, canSwap, mirror, stateFor, isValid, lastMove, nameOf, isDraw, isOver, isLegal, getNextState, routes, reach, getMoves, look, getStateScore, outcome, keyOf };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TwixT = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
