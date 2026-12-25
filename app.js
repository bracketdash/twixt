const T = window.TwixT;
const STORAGE_KEY = "twixt";
const EDGES = { 1: "top and bottom", 2: "left and right" };
const UNIT = 10;  // a hole's width in the picture
const ZOOM = 2.5; // how much bigger a tap makes a board whose holes are too small for a finger

const $ = (id) => document.getElementById(id);
const boardEl = $("board"), fieldEl = $("field"), pictureEl = $("picture"), holesEl = $("holes"), zoomerEl = $("zoomer");
const zoomOutEl = $("zoom-out"), statusEl = $("status"), hintEl = $("hint"), sizesEl = $("sizes"), swapRuleEl = $("swap-rule");
const swapEl = $("swap"), undoEl = document.getElementById("undo"), turnEl = $("switch-turn"), editEl = $("edit"), clearEl = $("clear");

let scores = null;  // every move with its score, best first, for the position shown
let cells = [];     // a button for each hole
let builtFor = 0;
let zoomed = null;  // where the board is zoomed in, as { x, y } from 0 to 1, or null
const drawn = new Map(); // the pegs and links in the picture, by name

/* ---------- the position ---------- */

const current = (minnie) => {
  const { state, player } = minnie.getState();
  return { state, player: player === 2 ? 2 : 1 };
};

/** What the board shows: the game, or the board being edited. */
const shown = (minnie) => {
  if (!minnie.editing) return current(minnie);
  const { state, player } = minnie.editing;
  return { state: T.stateFor(state.m, state.n, state.swap), player };
};

/** New Game starts the size and rule being played, kept in step with the board shown. */
function matchVariant(minnie) {
  const { state } = current(minnie), start = minnie.initialState;
  if (start.n !== state.n || start.swap !== state.swap) minnie.initialState = T.initialState(state.n, state.swap);
}

/* ---------- drawing ---------- */

const keys = Playset.grid.keys(holesEl, { cells: () => cells, cols: () => builtFor });

const NS = "http://www.w3.org/2000/svg";
const draw = (tag, cls, attrs, parent) => {
  const el = document.createElementNS(NS, tag);
  el.setAttribute("class", cls);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.append(el);
  return el;
};
const xOf = (n, i) => (i % n) * UNIT + UNIT / 2;
const yOf = (n, i) => Math.floor(i / n) * UNIT + UNIT / 2;
const layer = (name) => pictureEl.querySelector(`.${name}`);

function buildBoard(n) {
  if (builtFor === n) return;
  builtFor = n;
  zoomed = null;
  drawn.clear();
  const size = n * UNIT, a = UNIT * 1.1, z = size - a;
  pictureEl.setAttribute("viewBox", `0 0 ${size} ${size}`);
  // Each side's two edges are the lines between them and the rest of the board.
  const line = (cls, x1, y1, x2, y2) => `<line class="edge ${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  let html = line("r", a + 2, a, z - 2, a) + line("r", a + 2, z, z - 2, z) + line("b", a, a + 2, a, z - 2) + line("b", z, a + 2, z, z - 2);
  const { open } = T.boardOf(n);
  for (let i = 0; i < n * n; i++) if (open[i]) html += `<circle class="hole" cx="${xOf(n, i)}" cy="${yOf(n, i)}" r="1.1"/>`;
  pictureEl.innerHTML = html + '<g class="links"></g><g class="ghost"></g><g class="pegs"></g><g class="marks"></g>';
  holesEl.style.setProperty("--n", n);
  holesEl.replaceChildren(...(cells = Array.from({ length: n * n }, (_, i) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = open[i] ? "ps-plain" : "ps-plain none";
    el.dataset.i = i;
    return el;
  })));
}

/** The pegs and links: ones that are there already stay the same elements, so an animation carries on. */
function drawPieces(state, win) {
  const { n } = state, keep = new Set();
  const piece = (name, tag, cls, attrs, parent, dim) => {
    keep.add(name);
    let el = drawn.get(name);
    if (!el) drawn.set(name, (el = draw(tag, cls, attrs, parent)));
    el.classList.toggle("dim", dim);
  };
  for (const x of state.m) {
    const i = x >> 1, c = x & 1 ? "b" : "r";
    piece(`${c}${i}`, "circle", `peg ${c}`, { cx: xOf(n, i), cy: yOf(n, i), r: 3.7 }, layer("pegs"), !!win && !win.has(i));
  }
  for (const [a, b, player] of T.linksOf(state)) {
    piece(`${a}-${b}-${player}`, "line", `link ${T.symbolOf(player)}`, { x1: xOf(n, a), y1: yOf(n, a), x2: xOf(n, b), y2: yOf(n, b) }, layer("links"), !!win && !win.has(a));
  }
  for (const [name, el] of drawn) if (!keep.has(name)) { el.remove(); drawn.delete(name); }
}

/** The suggested peg, with the links it would make. */
function drawGhost(state, player, best) {
  const { n } = state, ghost = layer("ghost"), marks = layer("marks");
  ghost.replaceChildren();
  marks.replaceChildren();
  if (best === null || best === T.SWAP) return;
  const c = T.symbolOf(player), next = T.getNextState(state, player, best).state;
  for (const [a, b] of T.linksOf(next)) {
    if (a === best || b === best) draw("line", `link ${c}`, { x1: xOf(n, a), y1: yOf(n, a), x2: xOf(n, b), y2: yOf(n, b) }, ghost);
  }
  draw("circle", `peg ${c}`, { cx: xOf(n, best), cy: yOf(n, best), r: 3.7 }, ghost);
  draw("circle", "ring", { cx: xOf(n, best), cy: yOf(n, best), r: 5.6 }, marks);
}

const dotFor = (symbol) => `<span class="ps-dot ${symbol === "r" ? "ps-dot--red" : "dot-black"}"></span>`;

function render(minnie) {
  const { state, player } = shown(minnie), { n } = state;
  buildBoard(n);
  const editing = !!minnie.editing, over = T.isOver(state), aiTurn = minnie.isAiTurn(); // MinnieMax is choosing its own move
  const best = !editing && !over && scores ? scores[0].move : null;
  const last = editing ? -1 : T.lastMove(minnie.history);
  const { peg } = T.positionOf(state), { open } = T.boardOf(n);

  // The chain that won: the one that reaches both edges.
  let win = null;
  if (state.w) {
    const p = state.w === "r" ? 1 : 2;
    const from = state.m.map((x) => x >> 1).find((i) => peg[i] === p && T.onEdge(n, i, p, 0) && T.groupOf(state, i).some((j) => T.onEdge(n, j, p, 1)));
    win = new Set(T.groupOf(state, from));
  }
  drawPieces(state, win);
  drawGhost(state, player, best);
  if (last >= 0) draw("circle", "last", { cx: xOf(n, last), cy: yOf(n, last), r: 1.2 }, layer("marks"));

  cells.forEach((el, i) => {
    if (!open[i]) return void (el.disabled = true);
    el.disabled = editing ? false : over || aiTurn || !!peg[i] || !(open[i] & player);
    let label = `${T.nameOf(n, i)}: ${peg[i] ? T.NAMES[T.symbolOf(peg[i])] : "empty"}`;
    if (editing) label += ", tap to change";
    else if (i === best) label += ", best move";
    else if (i === last) label += ", last move";
    if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
  });
  boardEl.classList.toggle("editing", editing);
  showZoom();

  statusEl.classList.toggle("is-over", over);
  const symbol = T.symbolOf(player);
  if (over) statusEl.textContent = state.w ? `${T.NAMES[state.w]} wins!` : "A draw";
  else statusEl.innerHTML = `${dotFor(symbol)}${T.NAMES[symbol]} to move`;

  const canSwap = !editing && !aiTurn && T.canSwap(state, player);
  swapEl.hidden = !canSwap;
  swapEl.classList.toggle("ps-btn--primary", canSwap && best === T.SWAP);
  swapEl.setAttribute("aria-label", canSwap && best === T.SWAP ? "Swap, best move" : "Swap");
  hintEl.textContent = hintText(minnie, state, player, { over, aiTurn, canSwap });
  sizesEl.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(+b.dataset.size === n)));
  swapRuleEl.checked = state.swap;
  undoEl.disabled = !minnie.canUndo();
  turnEl.textContent = `${T.NAMES[T.symbolOf(T.other(player))]}'s turn instead`;
  turnEl.disabled = aiTurn || over;
  editEl.textContent = editing ? "Done" : "Edit board";
  editEl.disabled = aiTurn;
  editEl.classList.toggle("ps-btn--primary", editing);
  clearEl.hidden = !editing;
  keys.keep();
}

function hintText(minnie, state, player, { over, aiTurn, canSwap }) {
  if (minnie.editing) return "Tap a hole to change it: red, black, empty. Where links would cross, the first pegs you put in get theirs.";
  if (state.w) return "Undo a move, edit the board or start a new game.";
  if (over) return "Neither side can join their edges any more.";
  const me = T.NAMES[T.symbolOf(player)], them = T.NAMES[T.symbolOf(T.other(player))];
  if (aiTurn) return `MinnieMax is choosing ${me}'s move…`;
  if (!minnie.shouldShowBestMove()) return `Your move: join the ${EDGES[player]} edges.${canSwap ? " Or swap." : ""}`;
  if (!scores) return "Thinking…";
  const where = scores[0].move === T.SWAP ? "swap" : "the ringed hole";
  // MinnieMax isn't shown every hole, so a win further off than this move is only likely.
  const { outcome, moves } = MinnieMax.readScore(scores[0], T.WIN), mine = Math.ceil(moves / 2);
  if (outcome === "win") return moves === 1 ? `${me} wins with ${where}.` : `Best move: ${where}. ${me} should win ${mine === 1 ? "from here" : `in ${mine} moves`}.`;
  if (outcome === "lose") return `Best try: ${where}. ${them} should win from here.`;
  return `Best move, looking ${scores[0].depth === 1 ? "1 move" : `${scores[0].depth} moves`} ahead: ${where}.`;
}

/* ---------- zooming in ---------- */

/** Are the holes too small for the finger being used? */
const isTiny = () => matchMedia("(pointer: coarse)").matches && boardEl.clientWidth / builtFor < 24;

function showZoom() {
  const tiny = isTiny();
  if (!tiny) zoomed = null;
  zoomerEl.hidden = !tiny || !!zoomed;
  zoomOutEl.hidden = !zoomed;
  // Keep the place tapped where it was, without showing anything past the board's edges.
  const shift = (at) => -at * (ZOOM - 1) * 100;
  fieldEl.style.transform = zoomed ? `translate(${shift(zoomed.x)}%, ${shift(zoomed.y)}%) scale(${ZOOM})` : "";
}

/* ---------- showing a move happen ---------- */

/** How many times normal speed to play: the switch in the header (speed.js, shared by all the apps). */
const rate = () => window.AnimationSpeed?.rate() ?? 1;
let seen = null;   // the last step drawn, so only a new move is animated
let moving = [];   // the animations running now

function run(el, frames, options) {
  const a = el.animate(frames, { fill: "backwards", ...options });
  a.playbackRate = rate();
  moving.push(a);
}

/** Stop what's playing: the board is up to date already, so it's just drawn as it is. */
function stopMoving() {
  moving.forEach((a) => a.cancel());
  moving = [];
}

/** Show the last move: the peg drops in, then its links stretch out to the others. After a swap, the peg crosses over. */
function animate(minnie, before) {
  const now = minnie.getState().state, { n } = now, i = T.lastMove(minnie.history);
  if (i < 0) return; // a new size, or a board that was edited
  const DROP = 260, LINK = 240, c = now.m[now.m.length - 1] & 1 ? "b" : "r";
  const el = drawn.get(`${c}${i}`);
  minnie.minMoveTime = (DROP + LINK + 350) / rate(); // MinnieMax's next move waits for this one to play out
  if (now.m.length === before.state.m.length) {
    const was = before.state.m[0] >> 1;
    run(el, [{ transform: `translate(${xOf(n, was) - xOf(n, i)}px, ${yOf(n, was) - yOf(n, i)}px)` }, { transform: "none" }], { duration: DROP + LINK, easing: "ease-in-out" });
    return;
  }
  el.style.transformOrigin = `${xOf(n, i)}px ${yOf(n, i)}px`;
  run(el, [{ transform: "scale(2.4)", opacity: 0 }, { transform: "none" }], { duration: DROP, easing: "ease-in" });
  for (const [a, b, player] of T.linksOf(now)) {
    if (a !== i && b !== i) continue;
    const link = drawn.get(`${a}-${b}-${player}`);
    link.style.transformOrigin = `${xOf(n, i)}px ${yOf(n, i)}px`;
    run(link, [{ transform: "scale(0)" }, { transform: "none" }], { delay: DROP, duration: LINK, easing: "ease-out" });
  }
}

/* ---------- thinking ---------- */

function think(minnie) {
  scores = null;
  render(minnie);
  minnie.getSuggestions().then((moves) => {
    if (!moves) return; // nothing to show, or the board has changed since
    scores = moves;
    render(minnie);
  });
}

/** Something changed: draw it, think about it, and show how it happened if it's a new step. */
function changed(minnie) {
  const { history } = minnie, now = history[history.length - 1], before = history[history.length - 2];
  const isNew = !!before && before === seen;
  if (now !== seen) {
    seen = now;
    zoomed = null;
    stopMoving();
  } else if (minnie.editing) stopMoving();
  matchVariant(minnie);
  think(minnie);
  if (isNew && !matchMedia("(prefers-reduced-motion: reduce)").matches) animate(minnie, before);
}

/* ---------- moves and tools ---------- */

function play(minnie, move) {
  if (minnie.editing || minnie.isAiTurn()) return false;
  const { state, player } = current(minnie);
  if (move === T.SWAP ? !T.canSwap(state, player) : !T.isLegal(state, player, move)) return false;
  const next = T.getNextState(state, player, move);
  minnie.pushState(next.state, next.player); // onChange thinks about the new board
  return true;
}

/** While editing: empty, red, black and back, passing over a color that can't go there. */
function changeHole(minnie, i) {
  const { state } = minnie.editing, { open } = T.boardOf(state.n), at = state.m.findIndex((x) => x >> 1 === i);
  const now = at < 0 ? 0 : (state.m[at] & 1) + 1;
  if (at >= 0) state.m.splice(at, 1);
  const next = [1, 2].find((p) => p > now && open[i] & p);
  if (next) state.m.push(i * 2 + next - 1);
  render(minnie);
}

/** A new game with another size or rule, kept as a step so Undo brings the old game back. */
function setVariant(minnie, n, swap) {
  const { state } = current(minnie);
  if (state.n !== n || state.swap !== swap) minnie.pushState(T.initialState(n, swap), 1);
}

new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  forceHighlight: "This trainer is for finding good moves. It isn't a replacement for TwixT, so the best move always shows. To play without it, get the real game.",
  initialState: T.initialState(),
  getMoves: ({ state, player }) => T.getMoves(state, player),
  getNextState: ({ state, player, move }) => T.getNextState(state, player, move),
  getStateScore: ({ state, player, movesRemaining }) => T.getStateScore(state, player, movesRemaining),
  isGameOver: ({ state }) => T.isOver(state),
  getStateKey: ({ state, player }) => T.keyOf(state) + player,
  isValidState: ({ state }) => T.isValid(state),
  onChange: ({ minnie }) => changed(minnie),
  onReady: ({ minnie }) => {
    holesEl.addEventListener("click", (e) => {
      const el = e.target.closest("button");
      if (!el) return;
      if (minnie.editing) changeHole(minnie, +el.dataset.i);
      else play(minnie, +el.dataset.i);
    });
    zoomerEl.addEventListener("click", (e) => {
      const box = boardEl.getBoundingClientRect(), part = (v) => Math.min(1, Math.max(0, v));
      zoomed = { x: part((e.clientX - box.left) / box.width), y: part((e.clientY - box.top) / box.height) };
      showZoom();
    });
    zoomOutEl.addEventListener("click", () => {
      zoomed = null;
      showZoom();
    });
    addEventListener("resize", showZoom);
    sizesEl.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) setVariant(minnie, +b.dataset.size, current(minnie).state.swap);
    });
    swapRuleEl.addEventListener("change", () => setVariant(minnie, current(minnie).state.n, swapRuleEl.checked));
    swapEl.addEventListener("click", () => play(minnie, T.SWAP));
    undoEl.addEventListener("click", () => minnie.undo());
    turnEl.addEventListener("click", () => minnie.switchTurn());
    editEl.addEventListener("click", stopMoving);
    editEl.addEventListener("click", () => (minnie.editing ? minnie.stopEditing(shown(minnie).state) : minnie.startEditing()));
    clearEl.addEventListener("click", () => {
      if (!minnie.editing) return;
      minnie.editing.state.m = [];
      render(minnie);
    });
    window.TwixTApp = {
      minnie, play,
      get scores() { return scores; },
      get editing() { return !!minnie.editing; },
      get zoomed() { return zoomed; },
    };
  },
});
seen = window.TwixTApp?.minnie.getState() ?? seen;
