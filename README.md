# card-battle-engine

A small, dependency-free, headless card game engine for the browser and Node.

The engine knows nothing about your game: no resource names, no card names,
no win conditions. A game is three separate pieces of data —

- **engine** (`engine.js`, `cpu.js`) — zones, resources, phases, effect
  resolution, target selectors, reactions, a profile-driven CPU
- **rules** — resource/zone/phase declarations, win conditions, reactions,
  CPU personalities, and a small number of custom handlers when needed
- **cards** — data only. Effects are written in a small vocabulary
  (`resource.add`, `card.draw`, `state.add`, `flow.branch`, …), never code

Swap the rules and cards, keep the engine, and you have a different game.

## Battle screen template

`template/battle-screen/` holds the shared battle-screen skeleton for games
built on this engine (layout, rendering contract, and the FX contract:
floating delta pills, persistent headlines, sound on by default), distilled
from the series' shipped screens. New games start their screen from there.

## Sample: trump meaning-battle

`games/trump/` is a complete sample built on an ordinary 52-card deck.
The suits were given arbitrary meanings (♠ damage, ♥ healing, ♦ fate,
♣ poison) precisely to prove the point: the engine does not know what a
spade is. Swap the meanings in the card data and the same engine plays a
different game — `verify.js` tests exactly that.

## Run the verification

```
node verify.js
```

Ten checks cover the trump sample, a 3-player shared-resource game shaped
like a co-opetitive bank-rescue game (shared credit, per-player
responsibility raised by a rule reaction, an environment deck that plays
itself, CPU attitude modes that switch on a shared resource), and the
target selectors.

## Status

Phase 1 (engine core) — see `DESIGN.md` for the boundary between engine,
rules and cards, and the roadmap.

## Optional battle feedback

The headless engine does not depend on this module. To highlight a turning
point on a game screen, load `feedback.css` and `feedback.js` from this
repository (typically `engine/feedback.css` and `engine/feedback.js` in
a consuming game). The browser sample at `index.html` uses it for a low-HP
crossing and a final verdict; routine moves keep their ordinary HUD.

```js
const feedback = CardBattleFeedback.create({ motion: () => motionEnabled });
// After the whole move has resolved, select ONE important visible change.
feedback.show({
  title: "運行再開",
  detail: "最終便に間に合った。",
  tone: "good",
  changes: [{ label: "残りの便", before: 0, after: 1 }],
  major: true
});
feedback.clear();   // on restart / scene change
feedback.destroy(); // when the board is removed
```

The caller owns all copy, conditions, and color meanings. Never pass private
hands, hidden thresholds or exact hidden counters, even as labels or
accessibility text. `title` is required. Optional tones are `neutral`,
`good`, `bad`, and `warning`; at most three changed, finite numeric pairs
are shown. All text is inserted literally, without parsing markup. Keep titles
and explanations short, and record anything essential in the board or log.

One non-interactive layer and one polite status region are allocated per
instance. There is no state observer, input lock, audio, game clock or queue.
A routine message lasts 3s, a major beat 4.4s. Identical visible messages
are ignored; during the first 1.2s of a major beat a routine one won't replace
it. A new major beat always may replace a different one. `show` returns true
only when a message was displayed. `clear` cancels pending expiry immediately.
The motion callback and the OS reduced-motion preference are both respected.
The game may theme `--cb-feedback-bg`, `--cb-feedback-ink`, and
`--cb-feedback-{neutral,good,bad,warning}`; use `--cb-feedback-top` and
`--cb-feedback-z` to position the layer away from essential controls and
below dialogs. The UI never shifts the board or takes focus.

Run the headless and presentation checks separately:
`node verify.js` and `node --test tests/feedback.test.cjs`.
Optional real-browser check (Playwright installed): `node tests/feedback-browser.cjs`.
It plays the sample to its verdict at phone size and checks focus, pointer
hit-testing, literal text, and reduced motion at three viewport sizes.
