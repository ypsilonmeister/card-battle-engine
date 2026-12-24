'use strict';
/*
 * Sample card pack: an ordinary 52-card deck.
 *
 * The cards are pure data generated from suit + rank. The *meanings*
 * (spades = damage, hearts = healing, ...) are arbitrary on purpose:
 * they live in this pack's data, never in the engine. See SAMPLE.md.
 */
(function (global) {

const SUITS = [
  { id: 'spade',   mark: '♠', color: 'black' },
  { id: 'heart',   mark: '♥', color: 'red' },
  { id: 'diamond', mark: '♦', color: 'red' },
  { id: 'club',    mark: '♣', color: 'black' },
];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function effectsFor(suit, value, rank) {
  // Aces are small but happen twice. Face cards stay on the field ('court').
  const times = rank === 'A' ? 2 : 1;
  switch (suit) {
    case 'spade':
      return [{ op: 'resource.add', resource: 'hp', amount: -value, target: 'opponent', times: times }];
    case 'heart':
      return [{ op: 'resource.add', resource: 'hp', amount: value, target: 'self', times: times }];
    case 'diamond':
      return [{ op: 'resource.add', resource: 'fate', amount: value, target: 'self', times: times }];
    case 'club':
      return [{ op: 'state.add', state: 'poison', amount: value, target: 'opponent', times: times }];
    default:
      return [];
  }
}

function buildCards() {
  const defs = {};
  SUITS.forEach(function (suit) {
    RANKS.forEach(function (rank, i) {
      const value = i + 1; // A=1 ... J=11, Q=12, K=13
      const id = suit.id + '-' + rank;
      const face = ['J', 'Q', 'K'].indexOf(rank) >= 0;
      defs[id] = {
        id: id,
        name: suit.mark + rank,
        suit: suit.id, rank: rank, value: value, color: suit.color,
        effects: effectsFor(suit.id, value, rank),
        afterPlay: face ? 'field' : 'discard',
      };
    });
  });
  return defs;
}

function buildDeckIds() {
  const ids = [];
  SUITS.forEach(function (suit) {
    RANKS.forEach(function (rank) { ids.push(suit.id + '-' + rank); });
  });
  return ids;
}

const exported = { buildCards: buildCards, buildDeckIds: buildDeckIds, SUITS: SUITS, RANKS: RANKS };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.TrumpCards = exported;

})(typeof window !== 'undefined' ? window : globalThis);
