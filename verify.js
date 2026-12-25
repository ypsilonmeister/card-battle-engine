'use strict';
/* Verification for card-battle-engine. Run: node verify.js */
const assert = require('assert');
const { createGame } = require('./engine');
const cpu = require('./cpu');
const trumpCards = require('./games/trump/cards');
const trumpRules = require('./games/trump/rules');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

// ---------- trump sample ----------
const trumpDefs = trumpCards.buildCards();
const trumpDeck = trumpCards.buildDeckIds();

function newTrumpGame(seed) {
  const game = createGame({
    rules: trumpRules.buildRules(trumpDeck),
    cardDefs: trumpDefs,
    players: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }],
    seed: seed || 42,
  });
  game.start();
  return game;
}

check('trump: 52 distinct cards are dealt into decks/hands', () => {
  const g = newTrumpGame();
  const p1 = g.playerById('p1');
  // initial hand 5, plus the draw phase at game start draws 1 more
  assert.strictEqual(p1.zones.hand.length, 6);
  assert.strictEqual(p1.zones.deck.length + p1.zones.hand.length, 52);
});

check('trump: spade deals its value as damage to the opponent', () => {
  const g = newTrumpGame();
  const p2 = g.playerById('p2');
  const card = g.giveCard('p1', 'spade-7', 'hand');
  const before = p2.resources.hp;
  assert.strictEqual(g.playCard('p1', card.uid, { targetPlayerId: 'p2' }).ok, true);
  assert.strictEqual(p2.resources.hp, before - 7);
});

check('trump: ace happens twice (heart-A heals 2, not 1)', () => {
  const g = newTrumpGame();
  const p1 = g.playerById('p1');
  g.setResource(p1, 'hp', 20);
  const card = g.giveCard('p1', 'heart-A', 'hand');
  g.playCard('p1', card.uid, {});
  assert.strictEqual(p1.resources.hp, 22);
});

check('trump: face cards stay on the field, number cards go to discard', () => {
  const g = newTrumpGame();
  const p1 = g.playerById('p1');
  const king = g.giveCard('p1', 'spade-K', 'hand');
  g.playCard('p1', king.uid, { targetPlayerId: 'p2' });
  assert.ok(p1.zones.field.some((c) => c.uid === king.uid));
  const five = g.giveCard('p1', 'heart-5', 'hand');
  g.playCard('p1', five.uid, {});
  assert.ok(p1.zones.discard.some((c) => c.uid === five.uid));
});

check('trump: club applies poison state to the opponent', () => {
  const g = newTrumpGame();
  const p2 = g.playerById('p2');
  const card = g.giveCard('p1', 'club-6', 'hand');
  g.playCard('p1', card.uid, { targetPlayerId: 'p2' });
  const poison = p2.states.find((s) => s.id === 'poison');
  assert.ok(poison && poison.magnitude === 6);
});

check('trump: four of a kind in hand+field wins immediately', () => {
  const g = newTrumpGame();
  ['spade-9', 'heart-9', 'diamond-9', 'club-9'].forEach((id) => g.giveCard('p1', id, 'hand'));
  g.checkWin();
  assert.strictEqual(g.state.winner, 'p1');
  assert.strictEqual(g.state.over, true);
});

check('trump: same cards, swapped suit meanings — engine untouched, behaviour flips', () => {
  // Rebuild a pack where hearts damage and spades heal, by editing data only.
  const swapped = {};
  Object.values(trumpDefs).forEach((def) => {
    const copy = JSON.parse(JSON.stringify(def));
    if (copy.suit === 'heart') copy.effects = [{ op: 'resource.add', resource: 'hp', amount: -copy.value, target: 'opponent' }];
    if (copy.suit === 'spade') copy.effects = [{ op: 'resource.add', resource: 'hp', amount: copy.value, target: 'self' }];
    swapped[copy.id] = copy;
  });
  const g = createGame({
    rules: trumpRules.buildRules(trumpDeck), cardDefs: swapped,
    players: [{ id: 'p1' }, { id: 'p2' }], seed: 7,
  });
  g.start();
  const p2 = g.playerById('p2');
  const before = p2.resources.hp;
  const card = g.giveCard('p1', 'heart-5', 'hand');
  g.playCard('p1', card.uid, { targetPlayerId: 'p2' });
  assert.strictEqual(p2.resources.hp, before - 5); // heart now damages
});

check('cpu: picks the spade over passing when hp has positive weight', () => {
  const g = newTrumpGame();
  const p1 = g.playerById('p1');
  p1.zones.hand = [g.giveCard('p1', 'spade-9', 'hand')];
  // giveCard appended; rebuild hand with only that card:
  p1.zones.hand = p1.zones.hand.filter((c) => c.defId === 'spade-9');
  const choice = cpu.choosePlay(g, 'p1', { weights: { hp: 1 } });
  assert.ok(choice && choice.defId === 'spade-9');
});

// ---------- megabank-shaped mini game (requirements 1,2,3,5,6,7) ----------
check('megabank shape: 3 players, shared credit, reaction, environment phase, cpu mode switch', () => {
  const defs = {
    fix: { id: 'fix', name: 'fix', effects: [{ op: 'resource.add', resource: 'outage', amount: -5, target: 'self' }] },
    blame: { id: 'blame', name: 'blame', cost: { resource: 'influence', amount: 1 },
             effects: [{ op: 'resource.add', resource: 'credit', amount: -3, target: 'self' },
                       { op: 'resource.add', resource: 'contribution', amount: 2, target: 'self' }] },
    incident: { id: 'incident', name: 'incident', effects: [{ op: 'resource.add', resource: 'outage', amount: 4, target: 'allPlayers' }] },
  };
  const rules = {
    resources: [
      { id: 'credit', scope: 'shared', initial: 20, min: 0, max: 99 },
      { id: 'outage', scope: 'shared', initial: 10, min: 0, max: 99 },
      { id: 'influence', scope: 'player', initial: 3, min: 0, max: 99 },
      { id: 'contribution', scope: 'player', initial: 0, min: 0, max: 99 },
      { id: 'responsibility', scope: 'player', initial: 0, min: 0, max: 99 },
    ],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    sharedZones: [],
    environmentZones: ['deck', 'discard'],
    environmentDeck: ['incident'],
    phases: [
      { id: 'incident', actor: 'environment' },
      { id: 'main', actor: 'current' },
    ],
    initialHand: 0,
    deck: [],
    reactions: [
      { on: 'resourceChange', resource: 'credit', direction: 'decrease',
        effects: [{ op: 'resource.add', resource: 'responsibility', amount: 2, target: 'self' }] },
    ],
    winConditions: [
      { id: 'credit-gone', resource: 'credit', scope: 'shared', op: '<=', value: 0, result: 'allLose' },
    ],
  };
  const g = createGame({
    rules, cardDefs: defs, seed: 3,
    players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
  });
  g.start(); // environment phase fires: the incident raises the shared outage once (not once per player)
  assert.strictEqual(g.state.shared.resources.outage, 14);
  const creditBefore = g.state.shared.resources.credit;
  const a = g.playerById('A');
  const blame = g.giveCard('A', 'blame', 'hand');
  assert.strictEqual(g.playCard('A', blame.uid, {}).ok, true);
  assert.strictEqual(g.state.shared.resources.credit, creditBefore - 3, 'shared credit decreased');
  assert.strictEqual(a.resources.responsibility, 2, 'reaction: credit decrease raised actor responsibility');
  assert.strictEqual(a.resources.contribution, 2);
  assert.strictEqual(a.resources.influence, 2, 'cost was paid');

  // CPU mode switch: with credit low, the cautious profile outweighs blame
  const profile = {
    weights: { credit: 1, contribution: 1 },
    modes: [{ when: { resource: 'credit', scope: 'shared', op: '<=', value: 5 }, weights: { credit: 10, contribution: 0 } }],
  };
  const wHigh = cpu.activeWeights(g, a, profile);
  g.state.shared.resources.credit = 4;
  const wLow = cpu.activeWeights(g, a, profile);
  assert.strictEqual(wHigh.credit, 1);
  assert.strictEqual(wLow.credit, 10);
});

check('selectors: leader picks the opponent with the highest resource', () => {
  const defs = {
    snipe: { id: 'snipe', name: 'snipe', effects: [{ op: 'resource.add', resource: 'hp', amount: -3, target: 'leader' }] },
  };
  const rules = {
    resources: [{ id: 'hp', scope: 'player', initial: 10, min: 0, max: 99 }],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 0, deck: [],
    winConditions: [],
  };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }], seed: 1 });
  g.start();
  g.setResource(g.playerById('B'), 'hp', 8);
  g.setResource(g.playerById('C'), 'hp', 15);
  const card = g.giveCard('A', 'snipe', 'hand');
  // leader selector uses effect.resource (hp): C (15) is the leader among opponents
  g.playCard('A', card.uid, { resource: 'hp' });
  assert.strictEqual(g.playerById('C').resources.hp, 12);
  assert.strictEqual(g.playerById('B').resources.hp, 8);
});

// ---------- mechanisms added from the megabank port (2026-12-24) ----------
check('environment phase with oncePerRound fires once per round, not per turn', () => {
  const defs = { inc: { id: 'inc', name: 'inc', effects: [{ op: 'resource.add', resource: 'outage', amount: 1, target: 'self' }] } };
  const rules = {
    resources: [{ id: 'outage', scope: 'shared', initial: 0, min: 0, max: 99 }],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    environmentZones: ['deck', 'discard'],
    environmentDeck: ['inc', 'inc', 'inc', 'inc'],
    phases: [{ id: 'incident', actor: 'environment', oncePerRound: true }, { id: 'main', actor: 'current' }],
    initialHand: 0, deck: [], winConditions: [],
  };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  g.start();                       // round 1, player A: incident fires (outage 1)
  g.advancePhase(); g.advancePhase(); // -> player B, incident phase: must NOT fire
  assert.strictEqual(g.state.shared.resources.outage, 1);
  g.advancePhase(); g.advancePhase(); // -> round 2, player A: fires again
  assert.strictEqual(g.state.shared.resources.outage, 2);
});

check('deltaTo: contribution equals the actual reduction after clamping', () => {
  const defs = {
    recover: { id: 'recover', name: 'recover', effects: [
      { op: 'resource.add', resource: 'severity', amount: -10, target: 'self',
        deltaTo: { resource: 'contribution', target: 'self' }, deltaScale: -1 },
    ] },
  };
  const rules = {
    resources: [
      { id: 'severity', scope: 'shared', initial: 4, min: 0, max: 99 },
      { id: 'contribution', scope: 'player', initial: 0, min: 0, max: 99 },
    ],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 0, deck: [], winConditions: [],
  };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  g.start();
  const card = g.giveCard('A', 'recover', 'hand');
  g.playCard('A', card.uid, {});
  assert.strictEqual(g.state.shared.resources.severity, 0);
  assert.strictEqual(g.playerById('A').resources.contribution, 4, 'only the 4 actually removed counts');
});

check('cpu: scoreHint makes a custom-effect card playable for the CPU', () => {
  const defs = {
    fix: { id: 'fix', name: 'fix', scoreHint: 5, effects: [{ op: 'custom', handler: 'noop' }] },
    dud: { id: 'dud', name: 'dud', effects: [] },
  };
  const rules = {
    resources: [], playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [{ id: 'main', actor: 'current' }], initialHand: 0, deck: [],
    handlers: { noop: function () {} }, winConditions: [],
  };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  g.start();
  g.giveCard('A', 'dud', 'hand');
  g.giveCard('A', 'fix', 'hand');
  const choice = cpu.choosePlay(g, 'A', { weights: {} });
  assert.ok(choice && choice.defId === 'fix');
});

// ---------- mechanisms added from the jinken gap list (2026-12-25) ----------
const miniRules = (extra) => Object.assign({
  resources: [{ id: 'hp', scope: 'player', initial: 10, min: 0, max: 99 }],
  playerZones: ['deck', 'hand', 'field', 'discard'],
  phases: [{ id: 'main', actor: 'current' }],
  initialHand: 0, deck: [], winConditions: [],
}, extra || {});

check('api.rng is exposed for seed-deterministic custom handlers', () => {
  const rules = miniRules({ handlers: { bump: function (api, ctx) { if (api.rng() < 1) api.addResource(ctx.actor, 'hp', 1); } } });
  const defs = { roll: { id: 'roll', name: 'roll', effects: [{ op: 'custom', handler: 'bump' }] } };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  assert.strictEqual(typeof g.rng, 'function');
  const c = g.giveCard('A', 'roll', 'hand');
  g.playCard('A', c.uid, {});
  assert.strictEqual(g.playerById('A').resources.hp, 11);
});

check('playCondition accepts an array (AND)', () => {
  const defs = { gated: { id: 'gated', name: 'gated',
    playCondition: [{ resource: 'hp', op: '<=', value: 5 }, { resource: 'hp', op: '>=', value: 3 }],
    effects: [{ op: 'resource.add', resource: 'hp', amount: 1 }] } };
  const g = createGame({ rules: miniRules(), cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  const a = g.playerById('A');
  const c = g.giveCard('A', 'gated', 'hand');
  assert.strictEqual(g.canPlay(a, c).ok, false); // hp 10 fails the first leg
  g.setResource(a, 'hp', 4);
  assert.strictEqual(g.canPlay(a, c).ok, true);
});

check('a card chain resolves fully, then the game is judged once (chain-atomic)', () => {
  const rules = miniRules({ resources: [
    { id: 'hp', scope: 'player', initial: 10, min: 0, max: 99 },
    { id: 'marker', scope: 'player', initial: 0, min: 0, max: 99 },
  ] });
  rules.winConditions = [{ id: 'zero', resource: 'hp', op: '<=', value: 0, result: 'lose' }];
  const defs = { finisher: { id: 'finisher', name: 'finisher', effects: [
    { op: 'resource.add', resource: 'hp', target: 'opponent', amount: -10 },
    { op: 'resource.add', resource: 'marker', target: 'self', amount: 5 },
  ] } };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  const c = g.giveCard('A', 'finisher', 'hand');
  g.playCard('A', c.uid, {});
  // the whole chain applies (marker +5) and only then is the win judged
  assert.strictEqual(g.playerById('A').resources.marker, 5);
  assert.strictEqual(g.state.over, true);
  assert.strictEqual(g.state.winner, 'A');
});

// Regression (megabank W-743): one card reaching severity 0 AND credit 0 in the
// same chain must be judged on the final state: all-lose beats the recovery win.
check('regression: severity 0 and credit 0 in one chain resolves to all-lose', () => {
  const rules = {
    resources: [
      { id: 'severity', scope: 'shared', initial: 5, min: 0, max: 99 },
      { id: 'credit', scope: 'shared', initial: 2, min: 0, max: 99 },
      { id: 'contribution', scope: 'player', initial: 0, min: 0, max: 99 },
    ],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    environmentZones: ['deck', 'discard'],
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 0, deck: [],
    winConditions: [{ id: 'judge', check: function (state) {
      if (state.shared.resources.credit <= 0) return { winner: 'all-lose' };
      if (state.shared.resources.severity <= 0) {
        let best = null;
        state.players.forEach((p) => { if (!best || p.resources.contribution > best.resources.contribution) best = p; });
        return { winner: best.id };
      }
      return null;
    } }],
  };
  const defs = { reboot: { id: 'reboot', name: 'reboot', effects: [
    { op: 'resource.add', resource: 'severity', amount: -5, target: 'self' },
    { op: 'resource.add', resource: 'credit', amount: -2, target: 'self' },
    { op: 'resource.add', resource: 'contribution', amount: 2, target: 'self' },
  ] } };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  const c = g.giveCard('A', 'reboot', 'hand');
  g.playCard('A', c.uid, {});
  assert.strictEqual(g.state.over, true);
  assert.strictEqual(g.state.winner, 'all-lose');
});

// Regression (megabank W-743): a handler that lowers severity and only then adds
// contribution must be judged on the final contribution standings.
check('regression: winner is decided by the final score after contribution lands', () => {
  const rules = {
    resources: [
      { id: 'severity', scope: 'shared', initial: 3, min: 0, max: 99 },
      { id: 'contribution', scope: 'player', initial: 0, min: 0, max: 99 },
    ],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 0, deck: [],
    handlers: { restore: function (api, ctx) {
      api.addResource(ctx.actor, 'severity', -3);
      api.addResource(ctx.actor, 'contribution', 3);
    } },
    winConditions: [{ id: 'judge', check: function (state) {
      if (state.shared.resources.severity > 0) return null;
      let best = null;
      state.players.forEach((p) => { if (!best || p.resources.contribution > best.resources.contribution) best = p; });
      return { winner: best.id };
    } }],
  };
  const defs = { rollback: { id: 'rollback', name: 'rollback', effects: [{ op: 'custom', handler: 'restore' }] } };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  g.setResource(g.playerById('A'), 'contribution', 5);
  g.setResource(g.playerById('B'), 'contribution', 6);
  const c = g.giveCard('A', 'rollback', 'hand');
  g.playCard('A', c.uid, {});
  assert.strictEqual(g.state.winner, 'A', 'A reaches 8 after the handler completes');
});

check('onDraw hook fires; beforeCardEffects can cancel a card', () => {
  let draws = 0;
  const rules = miniRules({ hooks: {
    onDraw: function () { draws += 1; },
    beforeCardEffects: function (api, player, instance) { return instance.defId === 'nullified' ? { cancel: true } : null; },
  } });
  const defs = { nullified: { id: 'nullified', name: 'nullified', effects: [{ op: 'resource.add', resource: 'hp', amount: 7 }] } };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  g.drawCards(g.playerById('A'), 0); // deck is empty: no draws, no hook calls
  const stocked = createGame({ rules: miniRules({ deck: ['nullified', 'nullified'], hooks: rules.hooks }), cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  stocked.drawCards(stocked.playerById('A'), 2);
  assert.strictEqual(draws, 2);
  const c = stocked.giveCard('A', 'nullified', 'hand');
  stocked.playCard('A', c.uid, {});
  assert.strictEqual(stocked.playerById('A').resources.hp, 10, 'cancelled card had no effect');
});

check('card.move moves instances between zones; instances carry meta', () => {
  const defs = {
    token: { id: 'token', name: 'token', afterPlay: 'field', effects: [] },
    sweep: { id: 'sweep', name: 'sweep', effects: [{ op: 'card.move', from: 'field', to: 'discard', target: 'self', which: 'all' }] },
  };
  const g = createGame({ rules: miniRules(), cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }], seed: 5 });
  const t = g.giveCard('A', 'token', 'hand');
  assert.strictEqual(typeof t.meta, 'object');
  g.playCard('A', t.uid, {});
  assert.strictEqual(g.playerById('A').zones.field.length, 1);
  const s = g.giveCard('A', 'sweep', 'hand');
  g.playCard('A', s.uid, {});
  assert.strictEqual(g.playerById('A').zones.field.length, 0);
  assert.ok(g.playerById('A').zones.discard.some((c) => c.defId === 'token'));
});

// Regression (megabank W-744): activity is per-round, so a later player in the
// same round can target the player who moved the most earlier in that round.
check('regression: mostActive sees earlier players within the same round', () => {
  const defs = {
    pump: { id: 'pump', name: 'pump', effects: [{ op: 'resource.add', resource: 'hp', amount: 5, target: 'self' }] },
    snipe: { id: 'snipe', name: 'snipe', effects: [{ op: 'resource.add', resource: 'hp', amount: -3, target: 'mostActive' }] },
  };
  const rules = {
    resources: [{ id: 'hp', scope: 'player', initial: 10, min: 0, max: 99 }],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 0, deck: [], winConditions: [],
  };
  const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }], seed: 5 });
  g.start();
  const pump = g.giveCard('A', 'pump', 'hand');
  g.playCard('A', pump.uid, {}); // A moves 5 resource this round
  g.advancePhase(); // -> B's turn (same round: A's activity must still be visible)
  const snipe = g.giveCard('B', 'snipe', 'hand');
  g.playCard('B', snipe.uid, {});
  assert.strictEqual(g.playerById('A').resources.hp, 12, 'B sniped A (15 - 3), the most active this round');
  assert.strictEqual(g.playerById('C').resources.hp, 10);
});

// Regression (megabank W-744): with everyone tied, mostActive must not be
// pinned to the first seat.
check('regression: mostActive ties are not pinned to the first opponent', () => {
  const defs = {
    snipe: { id: 'snipe', name: 'snipe', effects: [{ op: 'resource.add', resource: 'hp', amount: -3, target: 'mostActive' }] },
  };
  const rules = {
    resources: [{ id: 'hp', scope: 'player', initial: 10, min: 0, max: 99 }],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 0, deck: [], winConditions: [],
  };
  const hit = { A: 0, C: 0 };
  for (let seed = 1; seed <= 30; seed++) {
    const g = createGame({ rules, cardDefs: defs, players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }], seed });
    g.start();
    g.advancePhase(); // -> B's turn, nobody has moved anything (all tied at 0)
    const snipe = g.giveCard('B', 'snipe', 'hand');
    g.playCard('B', snipe.uid, {});
    if (g.playerById('A').resources.hp === 7) hit.A += 1;
    if (g.playerById('C').resources.hp === 7) hit.C += 1;
  }
  assert.ok(hit.A > 0 && hit.C > 0, 'both opponents were chosen across seeds: ' + JSON.stringify(hit));
});

console.log('\nALL PASS (' + passed + ' checks)');
