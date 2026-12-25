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
