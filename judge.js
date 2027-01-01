/* How good a TwixT board is, for twixt.js.
 *
 * It looks from the side to play, at how many pegs each side still needs, and how many holes are on a route that
 * short, or on one a peg longer (more ways across are harder to block). There's a weight for every way those can be,
 * a set for each size of board, as the same numbers mean something else on a bigger one. A board is worth
 * their sum to the side to play. There's no set for 24 × 24: what it learned there won no more games than the
 * plain rule in twixt.js, so that size still uses the rule. The weights (weights.js) come from tools/train.js, which learned them by
 * playing itself.
 */
(function (root) {
  "use strict";

  const PEGS = 20, NEED = 12, WIDTHS = [1, 2, 3, 5, 8, 12, 18, 27, 40, 60, 90], STEPS = WIDTHS.length + 1;
  const SIZES = [12, 18], BOARD = PEGS * PEGS + 4 * NEED * STEPS, SIZE = BOARD * SIZES.length, MOST = 5;
  const same = Int32Array.from({ length: SIZE }, (_, k) => k); // no weight shares another's

  const stepOf = Uint8Array.from({ length: 1000 }, (_, n) => WIDTHS.filter((w) => n >= w).length);

  /** Which weights a board uses: written to `out`. Returns how many. `mine` and `theirs` are the routes of the side to play and the other. */
  function features(n, mine, theirs, out) {
    const board = SIZES.indexOf(n) * BOARD, rest = board + PEGS * PEGS;
    const a = Math.max(0, Math.min(mine.need, NEED) - 1) * STEPS, b = Math.max(0, Math.min(theirs.need, NEED) - 1) * STEPS;
    out[0] = board + Math.min(mine.need, PEGS - 1) * PEGS + Math.min(theirs.need, PEGS - 1);
    out[1] = rest + a + stepOf[mine.width];
    out[2] = rest + NEED * STEPS + b + stepOf[theirs.width];
    out[3] = rest + NEED * STEPS * 2 + a + stepOf[mine.near >> 1];
    out[4] = rest + NEED * STEPS * 3 + b + stepOf[theirs.near >> 1];
    return MOST;
  }

  /** Somewhere to start learning from: a peg ahead is good, and so are more ways across. */
  function start(weights) {
    const middle = [0, 1, 2, 4, 6, 10, 15, 22, 33, 50, 60, 60];
    for (let s = 0; s < SIZES.length; s++) {
      const board = s * BOARD, rest = board + PEGS * PEGS;
      for (let m = 0; m < PEGS - 1; m++) for (let t = 0; t < PEGS - 1; t++) weights[board + m * PEGS + t] = 0.35 * (t - m) + 0.17;
      for (let k = 0; k < NEED * STEPS; k++) {
        weights[rest + k] = 0.0035 * middle[k % STEPS];
        weights[rest + NEED * STEPS + k] = -0.0035 * middle[k % STEPS];
      }
    }
  }

  /* ---------- the weights, as text ---------- */

  // A character for each weight, 91 to choose from: finer steps for small weights than for big ones. "!" and a
  // character stand for that many nothings in a row. First comes the size of a step.
  const LETTERS = Array.from({ length: 92 }, (_, k) => String.fromCharCode(35 + k)).filter((ch) => ch !== "\\").join(""), MID = 45;

  function pack(weights) {
    const step = weights.reduce((most, w) => Math.max(most, Math.abs(w)), 0) / (MID * MID);
    let text = "", none = 0;
    const gap = () => { for (; none > 0; none -= LETTERS.length) text += "!" + LETTERS[Math.min(none, LETTERS.length) - 1]; none = 0; };
    for (let k = 0; k < SIZE; k++) {
      if (same[k] !== k) continue; // it shares another's
      const n = Math.sign(weights[k]) * Math.round(Math.sqrt(Math.abs(weights[k]) / step));
      if (!n) { none++; continue; }
      gap();
      text += LETTERS[n + MID];
    }
    return step.toPrecision(6) + " " + text;
  }

  function unpack(packed) {
    const weights = new Float32Array(SIZE), step = parseFloat(packed), text = packed.slice(packed.indexOf(" ") + 1);
    let at = 0, none = 0;
    for (let k = 0; k < SIZE; k++) {
      if (same[k] !== k) { weights[k] = weights[same[k]]; continue; }
      if (!none && text[at] === "!") { none = LETTERS.indexOf(text[at + 1]) + 1; at += 2; }
      if (none) { none--; continue; }
      if (at >= text.length) continue; // the rest are nothing
      const n = LETTERS.indexOf(text[at++]) - MID;
      weights[k] = Math.sign(n) * n * n * step;
    }
    return weights;
  }

  const TwixTJudge = { SIZES, SIZE, MOST, same, features, start, pack, unpack };
  if (typeof module === "object" && module.exports) module.exports = TwixTJudge;
  else root.TwixTJudge = TwixTJudge;
})(typeof globalThis !== "undefined" ? globalThis : this);
