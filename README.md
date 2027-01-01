# TwixT Trainer

1. Go here: https://bracketdash.github.io/twixt/
2. Pick a board: 24 × 24 is the real game's, and 12 × 12 and 18 × 18 are quicker. Red goes first and joins the top and bottom rows; Black joins the left and right columns.
3. See the best move: a faint, ringed peg, with the links it would make. Tap a hole to put a peg there. Its links go in by themselves, and the last peg gets a small dot. On a phone the holes are too small to tap, so the first tap zooms in there and the second puts the peg in. The arrow at the top right switches between normal and fast animations. (If your device is set to reduce motion, pegs just appear.)
4. The swap rule is on to start with: after Red's first peg, Black can tap *Swap* to take it instead of playing. It turns black, in the mirror-image hole, and Red moves next. Turn the rule off if you play without it. Changing the size or the rule starts a new game, and undo brings the old one back.
5. To match a game already in progress, tap Edit board, tap holes to change them (red, black, empty), then tap Done. Where two links would cross, the pegs you put in first get theirs. Switch whose turn it is at any time and undo moves (on a phone, with the arrow beside whose turn it is).
6. Or play against MinnieMax: the control bar has a row for each player, P1 (red) and P2 (black). Choose Low, Mid or High in one row and MinnieMax plays that side by itself, thinking that hard; Manual, the default, is you. The best move always shows on your turns (*Highlight best move*, under the rows, stays on): this is for finding good moves, not a replacement for the real game. Choose an effort in both rows to watch MinnieMax play itself.

## How it works

The suggestions come from [MinnieMax](https://github.com/bracketdash/minnie-max), which assumes both players play their best. It gets about 1 second to think over a suggestion; when it plays a side, Low, Mid or High gives it about half a second, 1 second or 4.6 seconds.

TwixT has over 500 places for a peg, far too many to try them all. So MinnieMax only looks at the 12 most promising each turn: holes on, or one peg off, either side's shortest way across, and ones whose link would cut the other side's. That lets it look about four moves ahead on the big board, and five on the small one. When one side is a peg from winning, it's always shown a peg that wins, or one that stops it if there is one. Since it skips the rest, it says a side *should* win unless it can win with this very move.

Where it stops looking, it judges the board by how few more pegs each side needs to join their edges, and by how many holes are on ways that short, or (on the two smaller boards) one peg longer. There, it learned what each mix of those is worth by playing itself. On 24 × 24, what it learned won no more games than a plain rule that puts pegs first and ways second, so it still uses the rule. It doesn't know the patterns strong players do, such as which gaps can't be cut, or how a race down the board's edge will end, so a good player can out-plan it.

Links go in whenever they can. In the real game you may leave one out, or take your own out to make room for another; that's hardly ever useful, and it's left out here.

## Built with

[MinnieMax](https://bracketdash.github.io/minnie-max/) does the thinking and draws the control bar, and [Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the help window and the light / dark / system switch. Playset's utils plugin moves over the board with the arrow keys. All of it loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `twixt.js` (the rules and scoring), `judge.js` (how good a board is), `weights.js` (what the judge learned) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/twixt.test.js` checks pegs, links, wins, the swap rule, saves and edited boards. It plays random games, checking the links and how many pegs each side needs against a slow, plain version of the rules, checks that the judge is fair to both sides and that MinnieMax is always shown a win or a way to stop one, and checks its search against a plain one. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved. To teach the judge again, run `npm run train` (`node tools/train.js more 5` carries on for five more minutes).
