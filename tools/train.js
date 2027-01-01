/* Teaches the judge (judge.js) TwixT on the two smaller boards by playing itself, and
   saves what it learned in weights.js.

     node tools/train.js [minutes] [workers]          start from nothing
     node tools/train.js more [minutes] [workers]     carry on from training.bin

   It plays the best move it knows, and now and then any move. After each game, last position first, what the judge
   says of each one is nudged toward what its best move led to, so what wins and what loses works its way back
   to the start (TD learning). A weight moves less once its nudges start to cancel out. The workers all share
   one set of weights. training.bin keeps them unrounded, and isn't part of the repository. */
"use strict";
const fs = require("fs");
const path = require("path");
const { Worker, isMainThread, workerData } = require("worker_threads");
const G = require("../twixt.js");
const Judge = require("../judge.js");
const { SIZE, MOST, same } = Judge;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** What a game that's over was worth to the side to play: it has lost, or it's a draw. */
const worthAtEnd = (state) => (state.w ? -1 : 0);

if (isMainThread) {
  const args = process.argv.slice(2), more = args[0] === "more";
  if (more) args.shift();
  const minutes = +args[0] || 10, workers = +args[1] || 4, bin = path.join(__dirname, "training.bin");
  // For each weight, itself, the sum of its nudges, and the sum of their sizes.
  const shared = new SharedArrayBuffer(SIZE * 12), games = new SharedArrayBuffer(4), all = new Float32Array(shared);
  if (more) all.set(new Float32Array(new Uint8Array(fs.readFileSync(bin)).buffer));
  else Judge.start(all);
  const end = Date.now() + minutes * 60000;
  let left = workers;
  for (let i = 0; i < workers; i++) new Worker(__filename, { workerData: { shared, games, end } }).on("exit", () => {
    if (--left) return;
    fs.writeFileSync(bin, Buffer.from(shared));
    const text = Judge.pack(Float32Array.from(all.subarray(0, SIZE)));
    fs.writeFileSync(path.join(__dirname, "../weights.js"), `/* What the judge learned, made by tools/train.js. */\nglobalThis.TWIXT_WEIGHTS = "${text}";\nif (typeof module === "object") module.exports = globalThis.TWIXT_WEIGHTS;\n`);
    console.log(new Int32Array(games)[0], "games");
  });
} else {
  const { shared, games, end } = workerData, part = (k) => new Float32Array(shared, k * SIZE * 4, SIZE);
  const weights = part(0), nudges = part(1), sizes = part(2), used = new Int32Array(MOST);
  const sum = (state, player) => {
    const n = G.look(state, player, used);
    let total = 0;
    for (let k = 0; k < n; k++) total += weights[same[used[k]]];
    return Math.tanh(total); // from -1, lost, to 1, won
  };
  function learn(state, player, target) {
    const said = sum(state, player), n = G.look(state, player, used), nudge = (1.5 * (1.1 - said * said) * (target - said)) / n;
    for (let j = 0; j < n; j++) {
      const k = same[used[j]];
      weights[k] += (sizes[k] ? Math.abs(nudges[k]) / sizes[k] : 1) * nudge;
      nudges[k] += nudge;
      sizes[k] += Math.abs(nudge);
    }
  }
  const value = (state, player) => (G.isOver(state) ? worthAtEnd(state, player) : sum(state, player));

  while (Date.now() < end) {
    let state = G.initialState(pick(Judge.SIZES), false), player = 1;
    // A few moves of anything first, so the games differ.
    for (let k = 1 + Math.floor(Math.random() * 3); k > 0; k--) {
      const next = G.getNextState(state, player, pick([...Array(state.n * state.n).keys()].filter((i) => G.isLegal(state, player, i))));
      if (G.isOver(next.state)) break;
      ({ state, player } = next);
    }
    const game = [];
    while (!G.isOver(state) && game.length < 200) {
      let best = null, top = -Infinity;
      const after = G.getMoves(state, player).map((move) => G.getNextState(state, player, move));
      for (const next of after) {
        const v = -value(next.state, next.player);
        if (v > top) { top = v; best = next; }
      }
      const any = Math.random() < 0.1 && !G.isOver(best.state);
      game.push({ state, player, top, any });
      ({ state, player } = any ? pick(after) : best);
    }
    // Each position's target is half what its best move looked like then, and half what the next one's target says now.
    let later = G.isOver(state) ? worthAtEnd(state, player) : null;
    for (const { state, player, top, any } of game.reverse()) {
      const target = any || later === null ? top : (top - later) / 2;
      if (!G.isOver(state)) learn(state, player, target);
      later = target;
    }
    Atomics.add(new Int32Array(games), 0, 1);
  }
}
