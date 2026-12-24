'use strict';
/*
 * card-battle-engine — a tiny, profile-driven CPU.
 *
 * The engine ships the *mechanism* (enumerate playable cards, score them,
 * pick the best). A game supplies the *personality* as data:
 *
 *   profile = {
 *     weights: { <resourceId>: number, draw: number, state: number },
 *     modes: [ { when: { resource, scope:'shared'|'player', op, value },
 *                weights: { ... } } ]   // first matching mode wins
 *   }
 *
 * Mode switching is how e.g. a megabank CPU changes attitude when the
 * shared credit runs low: the condition and the weights are rule data,
 * the switching itself is engine mechanism.
 */
(function (global) {

function conditionMatches(state, game, player, cond) {
  if (!cond) return false;
  const value = cond.scope === 'shared'
    ? state.shared.resources[cond.resource]
    : player.resources[cond.resource];
  if (value == null) return false;
  const ops = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '==': (a, b) => a === b };
  return ops[cond.op || '<='](value, cond.value);
}

function activeWeights(game, player, profile) {
  let weights = Object.assign({}, profile.weights || {});
  (profile.modes || []).forEach(function (mode) {
    if (conditionMatches(game.state, game, player, mode.when)) {
      weights = Object.assign(weights, mode.weights || {});
    }
  });
  return weights;
}

function scoreEffect(effect, weights, isOpponentTarget) {
  let score = 0;
  // scoreHint: a card pack may declare the value of effects the CPU cannot
  // price generically (custom handlers, delayed effects, ...).
  if (typeof effect.scoreHint === 'number') score += effect.scoreHint;
  const sign = isOpponentTarget ? -1 : 1;
  if (effect.op === 'resource.add') {
    score += sign * (effect.amount || 0) * (weights[effect.resource] || 0);
  } else if (effect.op === 'card.draw') {
    score += (effect.amount || 1) * (weights.draw || 0);
  } else if (effect.op === 'state.add') {
    score += sign * (effect.amount || 1) * (weights.state || 0);
  } else if (effect.op === 'flow.branch') {
    const branches = [].concat(effect.then || [], effect.else || []);
    branches.forEach(function (e) { score += scoreEffect(e, weights, isOpponentTarget) * 0.5; });
  }
  return score * (effect.times || 1);
}

function scoreCard(game, player, def, weights) {
  let score = 0;
  if (typeof def.scoreHint === 'number') score += def.scoreHint;
  (def.effects || []).forEach(function (effect) {
    const opponentTarget = ['opponent', 'allOpponents', 'leader', 'mostActive', 'randomOpponent'].indexOf(effect.target || 'self') >= 0;
    score += scoreEffect(effect, weights, opponentTarget);
  });
  if (def.cost) score -= (def.cost.amount || 0) * (weights[def.cost.resource] || 0) * 0.5;
  return score;
}

// Returns { uid, defId, score } for the best playable card, or null to pass.
function choosePlay(game, playerId, profile) {
  const player = game.playerById(playerId);
  if (!player || player.eliminated) return null;
  const weights = activeWeights(game, player, profile || {});
  let best = null;
  player.zones.hand.forEach(function (instance) {
    const def = game.cardDefs[instance.defId];
    if (!game.canPlay(player, instance).ok) return;
    const score = scoreCard(game, player, def, weights);
    if (!best || score > best.score) best = { uid: instance.uid, defId: instance.defId, score: score };
  });
  if (best && best.score <= 0 && !(profile && profile.playWorst)) return null;
  return best;
}

const exported = { choosePlay: choosePlay, activeWeights: activeWeights };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.CardBattleCpu = exported;

})(typeof window !== 'undefined' ? window : globalThis);
