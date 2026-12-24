'use strict';
/*
 * Sample rules pack for the trump meaning-battle. See SAMPLE.md.
 * Everything here is declaration + two small hooks; no engine changes.
 */
(function (global) {

function buildRules(deckIds) {
  return {
    resources: [
      { id: 'hp', scope: 'player', initial: 30, min: 0, max: 30 },
      { id: 'fate', scope: 'player', initial: 0, min: 0, max: 99 },
    ],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    phases: [
      { id: 'draw', actor: 'current' },
      { id: 'main', actor: 'current' },
    ],
    initialHand: 5,
    deck: deckIds,
    hooks: {
      onPhaseEnter: function (game, phase) {
        if (phase.id !== 'draw') return;
        const p = game.currentPlayer();
        // poison ticks at the start of your turn: lose hp equal to poison, then it halves
        const poison = p.states.find(function (s) { return s.id === 'poison'; });
        if (poison && poison.magnitude > 0) {
          game.addResource(p, 'hp', -poison.magnitude);
          poison.magnitude = Math.floor(poison.magnitude / 2);
          if (poison.magnitude <= 0) p.states = p.states.filter(function (s) { return s.id !== 'poison'; });
        }
        game.drawCards(p, 1);
        // fate: at 13+, spend 13 to draw a card (the diamonds were saving for this)
        if (p.resources.fate >= 13) {
          game.addResource(p, 'fate', -13);
          game.drawCards(p, 1);
        }
      },
    },
    winConditions: [
      { id: 'hp-zero', resource: 'hp', op: '<=', value: 0, result: 'lose' },
      {
        id: 'four-of-a-kind',
        check: function (state) {
          for (const p of state.players) {
            if (p.eliminated) continue;
            const byRank = {};
            p.zones.hand.concat(p.zones.field).forEach(function (c) {
              const rank = c.defId.split('-')[1];
              byRank[rank] = (byRank[rank] || 0) + 1;
            });
            if (Object.values(byRank).some(function (n) { return n >= 4; })) {
              return { winner: p.id };
            }
          }
          return null;
        },
      },
    ],
  };
}

const exported = { buildRules: buildRules };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.TrumpRules = exported;

})(typeof window !== 'undefined' ? window : globalThis);
