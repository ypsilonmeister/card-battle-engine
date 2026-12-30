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

## Games built with this engine

Play the six standalone games directly in your browser via GitHub Pages, or explore their source repositories. Each has its own rules, cards and presentation.

| Game | Overview | Repository | GitHub Pages |
| --- | --- | --- | --- |
| 人権カードバトル | Rights, dignity, and the limits of taking from others. | [Source](https://github.com/ypsilonmeister/jinken-card-battle) | [Play](https://ypsilonmeister.github.io/jinken-card-battle/) |
| 政局カードバトル | Government and opposition compete for public support. | [Source](https://github.com/ypsilonmeister/seikyoku-card-battle) | [Play](https://ypsilonmeister.github.io/seikyoku-card-battle/) |
| メガバンク障害対応カードバトル | Restore a bank's systems while rival factions compete for credit. | [Source](https://github.com/ypsilonmeister/megabank-card-battle) | [Play](https://ypsilonmeister.github.io/megabank-card-battle/) |
| 確定申告カードバトル | File a tax return before the deadline without an audit. | [Source](https://github.com/ypsilonmeister/kakutei-card-battle) | [Play](https://ypsilonmeister.github.io/kakutei-card-battle/) |
| 地方出身者カードバトル | Balance city life, hometown ties, and dialect. | [Source](https://github.com/ypsilonmeister/chihou-card-battle) | [Play](https://ypsilonmeister.github.io/chihou-card-battle/) |
| 情報セキュリティカードバトル | Balance defensive measures, limited resources, and workplace convenience. | [Source](https://github.com/ypsilonmeister/security-card-battle) | [Play](https://ypsilonmeister.github.io/security-card-battle/) |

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
below dialogs. The default overlay does not shift the board; neither mode takes focus.

Run the headless and presentation checks separately:
`node verify.js` and `node --test tests/feedback.test.cjs`.
Optional real-browser check (Playwright installed): `node tests/feedback-browser.cjs`.
It plays the sample to its verdict at phone size and checks focus, pointer
hit-testing, literal text, and reduced motion at three viewport sizes.

## Optional state readouts (status, preview, and reasons)

Load `readout.js` and `readout.css` beside the optional feedback module.
The browser sample uses this on both player's poison status, its card
confirmation dialog, and the reason-bearing public resource log.

```js
CardBattleReadout.render(statusHost, {
  effects: [{label: '軽減', detail: '次の1回 −1', tone: 'good'}]
});
CardBattleReadout.render(previewHost, {
  changes: [{label: '信用', before: 6, after: 4}],
  notes: ['信用が0になると全員敗北']
});
const line = CardBattleReadout.formatChange({
  reason: '手番終了の精算', label: '責任', before: 0, after: 1
});
// line: 手番終了の精算：責任 0 → 1
CardBattleReadout.preload(publicArtUrls); // optional, nonblocking
```

The readout is display-only (no engine mutations, inferred rules, hidden
state, or markup interpolation). `effects` contain a label and optional
detail/tone (neutral/good/bad/warning). `changes` accept finite numeric or
nonempty string before/after, omitting unchanged values; notes are plain
strings. Rendering replaces the host's contents; empty data hides the host.
Give the container a unique dedicated element; do not put actionable
controls inside it. For an unknown outcome (e.g. a hidden suspicion value,
uncertain opponent response), give a truthful static hint, not an exact
prediction. Never pass private state into a label, DOM, log or ARIA.

Use `.cb-card-title` on card title **text elements** for balanced wrapping
and Japanese line-break rules; choose a type size that fits the card and
check short and long real titles. Preload only known same-origin HTTP(S)
artwork, not arbitrary URLs; at most 128 distinct cached/requested assets
and four requests concurrently. Failures time out or return false and do
not block gameplay. Call shortly before the first draw or during opening
screen; keep a fallback for errors. The sample uses suit text instead of
external image assets.

Prefer a game-owned in-flow host for moment feedback so it does not cover
gauges, names, or controls:

```js
const feedback = CardBattleFeedback.create({
  motion: () => motionEnabled, host: document.getElementById('battle-feedback')
});
```

The host should sit in a **message area** (not a metric or button); allocate
room or remove duplicate headline/pills to keep short viewports usable.
Without a host the older overlay behavior is unchanged, for compatibility.
Use persistent logs for consequential automatic changes; never rely only
on temporary cues. CSS theme controls for readout are
`--cb-readout-size`, `--cb-chip-{bg,border,good,bad,warning}`.

Check `node --test tests/*.test.cjs` and (Playwright) `node tests/readout-browser.cjs`.
The latter checks real confirmation/cancel, inline non-overlap, viewport
bounds and deduplicated, bounded same-origin preloading.

## Optional achieved-moment presentation

Use this **only after** a real card effect resolves and a notable public event
actually happens. It does not inspect game state, change rules, play sounds,
run a reward schedule, or manufacture random bonuses.

```js
const moment = CardBattleMoment.create({
  host: document.getElementById('battle-feedback'),
  motion: () => motionEnabled
});
// A previously played public card actually enabled a conditional bonus.
feedback.clear(); // don't stack temporary cues in a compact message area
moment.show({kind:'combo', title:'連携成立', detail:'追加効果で信用 +2'});
moment.clear(); // when a major normal beat supersedes it / on restart
moment.destroy(); // when the game is removed
```

Load `moment.js` and `moment.css`; kinds are `combo`, `comeback` and
`power`. Provide an explicit host within the board's message area. Missing
host, invalid data and duplicate currently visible messages return false.
Text is literal, the animation is optional and bounded, and the cue is
non-interactive with a polite accessible status. New distinct moments replace
rather than queue; expiry is 3.6s. Prioritize consequential results in
persistent logs/boards, not transient effects. Both game and OS reduced
motion settings apply; no automatic effects are triggered by private values.
Theme via `--cb-moment-{combo,comeback,power,bg,ink}`.

The Trump sample demonstrates an actual resolved HP-lead reversal, combining
accumulated fate to reach 13, and large HP damage. No rules were changed.

## Optional LAN two-player mode

The rules engine and CPU remain independent of networking. A game can
opt in by loading `lan-match.js`, `lan-peer.js`, `lan-session.js`,
`lan-lobby.js` and `lan-lobby.css`. Solo games (or games that are not
suitable for two players) need not load them. The trump sample provides
both CPU and same-Wi-Fi play. The human-rights game is the first consuming
game. No other game is converted automatically.

- `CardBattleLanMatch`: one host's authoritative two-seat match, legal
  hand/turn/phase checks, opaque card handles, revision checks, private
  per-seat views and a title-specific public projection.
- `CardBattleLanPeer`: one ordered WebRTC DataChannel with manual
  invitation/answer codes; no signaling, STUN or TURN server.
- `CardBattleLanSession`: version and title-ID handshake before the first
  view, action-only guest requests, authoritative snapshots, pending state,
  stale-command rejection and disconnect/timeout handling.
- `CardBattleLanLobby`: optional accessible connection dialog, QR scan/display and copy/share
  controls and connection status; uses `--cb-lan-*` CSS theme variables.

Host integration example (see the live trump sample for the full adapter):

```js
const lobby = CardBattleLanLobby.mount({
  gameId: "my-game-v1", // both sides must use the same game/rules protocol version
  createAuthority() {
    const game = makeStartedGameAtMainPhase(); // exactly two seats; real engine only on host
    return CardBattleLanMatch.create({
      game, seats: ["you", "rival"],
      policy: {
        resources: ["hp"], stateFields: { poison: ["magnitude"] },
        publicZones: ["field"], countZones: ["hand", "deck"],
        cardMeta: []
      },
      project: view => view, // only sanitized values; no raw game or engine log
      playOptions: ({ opponent }) => ({ targetPlayerId: opponent })
    });
  },
  beforeOpen: () => stopOldCpuMatch(),
  onView(view, { role, first, rejected }) { renderSeatView(view); },
  onPending(waiting) { setActionBusy(waiting); },
  onDisconnect(reason) { disableActionsAndShowReason(reason); },
  onLeave(wasActive) { if (wasActive) startCpuGame(); }
});
document.querySelector("#lan-button").onclick = () => lobby.open();
lobby.act("play", card.uid); // UID from own projected hand, not engine UID
lobby.act("end");
lobby.leave(); // silent local teardown on changing modes
```

The authority must start at a user-action phase (default `main`). It
validates the active seat, ownership, phase, revision and `game.canPlay`,
then runs the existing rule engine. Ending the turn advances the declared
phases until the next seat's action phase or a verdict. Custom action
selectors, asynchronous choices, simultaneous actions, more than two
seats and reconnection are not included in this first LAN mode.

`project(ctx)` receives `revision, turn, active, over, winner, seat,
opponent, own, other, lastPlay`. Seat IDs in this input are the
original IDs; the UI decides how to map "you" and "opponent". Each side
contains allowlisted `resources`, `states`, `zones` and `counts`.
Only the viewer's own `zones.hand` has card identities and playable flags;
both decks have counts at most. `publicZones` cannot expose `hand`
or `deck`. Card meta is scalar and allowlisted. The title owns additional
public-only copy, UI and animations. Never forward the complete game state,
engine logs (they may contain draws), raw card UIDs, RNG or the seed.

**Two phones:** open the game on both devices (HTTPS, same Wi-Fi). Host:
「対戦をつくる」; guest: 「対戦に参加」 → 「カメラでQRを読む」 and scan the host's
invite **inside the game**. The guest displays a reply QR; the host scans
it inside the game. A standard phone QR/URL launcher is not required.
The invitation and camera frames stay on the device; no QR API, upload
or signaling service is used. Give camera permission only for scanning.
Copy/paste or device sharing is still available when the camera is
unavailable, permission is denied or a code is too dense. Existing
`CB-LAN1.` clipboard codes and the match protocol are unchanged.

Serve `lan-qr.js` and `vendor/lan-qr/` next to `lan-lobby.js` when enabling
the optional QR UI. The encoder (qrcode-generator) and decoder (jsQR)
are loaded on demand from that same deployment; CPU play is unaffected.

Direct connections work only if the network/browser permits peer traffic.
No online matching, server, account, wagering or cheat-proof host is
provided. The host necessarily holds private cards in its process;
trust the host. The other seat's unplayed-card identities are not sent in
the wire view. Codes may contain local connection information; share them
only with the intended opponent. A different title/protocol is rejected
before the host creates/sends a private view. Closing/disconnecting
ends the duel without inventing a victory; restart or return to CPU play.

Verification: `node --test tests/lan-core.test.cjs`. A real Chromium
integration test in `tests/lan-sample-browser.cjs` checks a full two-seat
duel, actual WebRTC messages, invalid requests and disconnect. Real
separate devices/Wi-Fi and non-Chromium browser support are not implied.
