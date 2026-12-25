'use strict';
/*
 * card-battle-engine — a small, dependency-free, headless card game engine.
 *
 * The engine knows nothing about any particular game: no resource names,
 * no card names, no win conditions. A game is supplied as data:
 *   rules    — resources, zones, phases, reactions, win conditions (DESIGN.md)
 *   cardDefs — { id: { id, name, cost?, effects?, afterPlay? } }  (data only)
 *
 * Works in Node (module.exports) and in the browser (window.CardBattleEngine).
 */
(function (global) {

// ---------- deterministic RNG (mulberry32) ----------
function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}

const OPS = {
  '<':  (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>':  (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
};

// ---------- game creation ----------
function createGame(config) {
  const rules = config.rules;
  const cardDefs = config.cardDefs || {};
  const rng = createRng(config.seed == null ? 1 : config.seed);

  const playerZones = rules.playerZones || ['deck', 'hand', 'field', 'discard'];
  const sharedZones = rules.sharedZones || [];
  const resourceDefs = {};
  (rules.resources || []).forEach(function (r) { resourceDefs[r.id] = r; });

  const state = {
    turn: 0,
    phaseIndex: 0,
    currentPlayerIndex: 0,
    players: [],
    shared: { resources: {}, zones: {} },
    environment: { zones: {} },
    delayed: [],        // { turnsLeft, effects, sourceId, target }
    log: [],
    winner: null,       // player id, 'all-lose', or null
    over: false,
    activity: {},       // playerId -> { played: n, resourceMoved: n } this turn
    uidSeq: 0,
  };

  sharedZones.forEach(function (z) { state.shared.zones[z] = []; });
  (rules.environmentZones || ['deck', 'discard']).forEach(function (z) { state.environment.zones[z] = []; });

  Object.keys(resourceDefs).forEach(function (id) {
    const def = resourceDefs[id];
    if (def.scope === 'shared') state.shared.resources[id] = def.initial || 0;
  });

  function makeInstances(defIds) {
    return (defIds || []).map(function (defId) {
      if (!cardDefs[defId]) throw new Error('unknown card def: ' + defId);
      state.uidSeq += 1;
      return { uid: 'c' + state.uidSeq, defId: defId, meta: {} };
    });
  }

  (config.players || []).forEach(function (p) {
    const player = {
      id: p.id, name: p.name || p.id,
      resources: {}, zones: {}, states: [], eliminated: false,
    };
    playerZones.forEach(function (z) { player.zones[z] = []; });
    Object.keys(resourceDefs).forEach(function (id) {
      const def = resourceDefs[id];
      if (def.scope !== 'shared') player.resources[id] = def.initial || 0;
    });
    const deckDefIds = (rules.deckFor && rules.deckFor(p.id)) || rules.deck || [];
    player.zones.deck = shuffle(makeInstances(deckDefIds), rng);
    state.players.push(player);
    state.activity[p.id] = { played: 0, resourceMoved: 0 };
  });

  if (rules.environmentDeck && state.environment.zones.deck) {
    state.environment.zones.deck = shuffle(makeInstances(rules.environmentDeck), rng);
  }

  // ---------- helpers ----------
  function log(entry) { state.log.push(Object.assign({ turn: state.turn }, entry)); }
  function playerById(id) { return state.players.find(function (p) { return p.id === id; }); }
  function currentPlayer() { return state.players[state.currentPlayerIndex]; }
  function opponentsOf(player) {
    return state.players.filter(function (p) { return p.id !== player.id && !p.eliminated; });
  }
  function getResource(owner, resourceId) {
    const def = resourceDefs[resourceId];
    if (!def) throw new Error('unknown resource: ' + resourceId);
    if (def.scope === 'shared') return state.shared.resources[resourceId];
    return owner.resources[resourceId];
  }

  // ctx: { source: player who caused this, actor: player the effect belongs to }
  function setResource(owner, resourceId, value, ctx, depth) {
    const def = resourceDefs[resourceId];
    let v = value;
    if (def.min != null) v = Math.max(def.min, v);
    if (def.max != null) v = Math.min(def.max, v);
    const before = getResource(owner, resourceId);
    if (def.scope === 'shared') state.shared.resources[resourceId] = v;
    else owner.resources[resourceId] = v;
    const delta = v - before;
    if (delta !== 0) {
      if (ctx && ctx.source) {
        state.activity[ctx.source.id].resourceMoved += Math.abs(delta);
      }
      log({ type: 'resource', resource: resourceId, owner: def.scope === 'shared' ? 'shared' : owner.id, from: before, to: v });
      fireReactions(resourceId, delta, ctx, depth || 0);
      // Win checks are deferred while an effect chain is resolving: a card's
      // effects are judged on the state after the whole chain, not mid-way.
      if (!state.deferWin) checkWin();
    }
    return v;
  }

  function fireReactions(resourceId, delta, ctx, depth) {
    if (depth > 3) return; // reaction chains are capped; see DESIGN.md
    (rules.reactions || []).forEach(function (reaction) {
      if (reaction.on !== 'resourceChange' || reaction.resource !== resourceId) return;
      if (reaction.direction === 'decrease' && delta >= 0) return;
      if (reaction.direction === 'increase' && delta <= 0) return;
      const effects = reaction.effects || [];
      // reaction target 'actor' = the player who caused the change
      const reactionCtx = { source: ctx && ctx.source, actor: ctx && ctx.source };
      effects.forEach(function (effect) {
        applyEffect(effect, reactionCtx, { fixedTarget: ctx && ctx.source }, depth + 1);
      });
    });
  }

  // ---------- target selectors ----------
  function resolveTargets(selector, ctx, opts) {
    const actor = (opts && opts.fixedTarget) || ctx.actor;
    switch (selector || 'self') {
      case 'self': return actor ? [actor] : [];
      case 'opponent': {
        const opps = opponentsOf(actor);
        if (opts && opts.targetPlayerId) return opps.filter(function (p) { return p.id === opts.targetPlayerId; });
        return opps.slice(0, 1);
      }
      case 'allOpponents': return opponentsOf(actor);
      case 'allPlayers': return state.players.filter(function (p) { return !p.eliminated; });
      case 'leader': { // opponent with the highest value of opts.resource (or effect.resource)
        const resourceId = (opts && opts.resource) || null;
        const opps = opponentsOf(actor);
        if (!opps.length) return [];
        let best = opps[0];
        opps.forEach(function (p) { if (getResource(p, resourceId) > getResource(best, resourceId)) best = p; });
        return [best];
      }
      case 'mostActive': { // opponent who moved the most resources this round
        const opps = opponentsOf(actor);
        if (!opps.length) return [];
        let bestValue = -1;
        opps.forEach(function (p) { bestValue = Math.max(bestValue, state.activity[p.id].resourceMoved); });
        const tied = opps.filter(function (p) { return state.activity[p.id].resourceMoved === bestValue; });
        // ties are broken by the engine rng, not by seat order
        return [tied[Math.floor(rng() * tied.length)]];
      }
      case 'randomOpponent': {
        const opps = opponentsOf(actor);
        return opps.length ? [opps[Math.floor(rng() * opps.length)]] : [];
      }
      default: throw new Error('unknown target selector: ' + selector);
    }
  }

  function evalCondition(cond, ctx, opts) {
    if (!cond) return true;
    if (Array.isArray(cond)) return cond.every(function (c) { return evalCondition(c, ctx, opts); }); // array = AND

    const targets = resolveTargets(cond.target || 'self', ctx, opts);
    if (!targets.length) return false;
    const value = getResource(targets[0], cond.resource);
    const op = OPS[cond.op || '>='];
    if (!op) throw new Error('unknown condition op: ' + cond.op);
    return op(value, cond.value);
  }

  // ---------- effects ----------
  function applyEffect(effect, ctx, opts, depth) {
    if (state.over) return; // once the game is decided, no further effects run
    state.deferWin = (state.deferWin || 0) + 1;
    try {
      if (effect.when && !evalCondition(effect.when, ctx, opts)) return;
      const times = effect.times || 1;
      for (let i = 0; i < times; i++) {
        if (state.over) return;
        applyEffectOnce(effect, ctx, opts, depth);
      }
    } finally {
      state.deferWin -= 1;
      if (state.deferWin === 0) checkWin(); // one judgement per completed chain
    }
  }

  function applyEffectOnce(effect, ctx, opts, depth) {
    switch (effect.op) {
      case 'resource.add': {
        let targets = resolveTargets(effect.target, ctx, Object.assign({}, opts, { resource: effect.resource }));
        // a shared resource exists only once: applying it per target would multiply it
        if (resourceDefs[effect.resource] && resourceDefs[effect.resource].scope === 'shared') targets = targets.slice(0, 1);
        let totalDelta = 0;
        targets.forEach(function (t) {
          const before = getResource(t, effect.resource);
          setResource(t, effect.resource, before + effect.amount, ctx, depth);
          totalDelta += getResource(t, effect.resource) - before;
        });
        // deltaTo: feed the *actual* applied change (after clamping) into another
        // resource. deltaScale -1 turns "reduced by 4" into "+4 contribution".
        if (effect.deltaTo && totalDelta !== 0) {
          const scaled = totalDelta * (effect.deltaScale != null ? effect.deltaScale : 1);
          if (scaled !== 0) {
            let dTargets = resolveTargets(effect.deltaTo.target || 'self', ctx, opts);
            if (resourceDefs[effect.deltaTo.resource] && resourceDefs[effect.deltaTo.resource].scope === 'shared') dTargets = dTargets.slice(0, 1);
            dTargets.forEach(function (t) {
              setResource(t, effect.deltaTo.resource, getResource(t, effect.deltaTo.resource) + scaled, ctx, depth);
            });
          }
        }
        break;
      }
      case 'resource.set': {
        let targets = resolveTargets(effect.target, ctx, Object.assign({}, opts, { resource: effect.resource }));
        if (resourceDefs[effect.resource] && resourceDefs[effect.resource].scope === 'shared') targets = targets.slice(0, 1);
        targets.forEach(function (t) { setResource(t, effect.resource, effect.amount, ctx, depth); });
        break;
      }
      case 'card.draw': {
        const targets = resolveTargets(effect.target, ctx, opts);
        targets.forEach(function (t) { drawCards(t, effect.amount || 1); });
        break;
      }
      case 'card.discardRandom': {
        const targets = resolveTargets(effect.target, ctx, opts);
        targets.forEach(function (t) {
          for (let i = 0; i < (effect.amount || 1) && t.zones.hand.length; i++) {
            const idx = Math.floor(rng() * t.zones.hand.length);
            t.zones.discard.push(t.zones.hand.splice(idx, 1)[0]);
          }
        });
        break;
      }
      case 'card.move': {
        // move card instances between one player's zones.
        // { from, to, target?, which?: 'last'|'first'|'random'|'all', amount? }
        const targets = resolveTargets(effect.target, ctx, opts);
        targets.forEach(function (t) {
          const from = t.zones[effect.from]; const to = t.zones[effect.to];
          if (!from || !to) return;
          const count = effect.which === 'all' ? from.length : (effect.amount || 1);
          for (let i = 0; i < count && from.length; i++) {
            let idx = from.length - 1;
            if (effect.which === 'first') idx = 0;
            if (effect.which === 'random') idx = Math.floor(rng() * from.length);
            to.push(from.splice(idx, 1)[0]);
          }
        });
        break;
      }
      case 'state.add': {
        const targets = resolveTargets(effect.target, ctx, opts);
        targets.forEach(function (t) {
          const existing = t.states.find(function (s) { return s.id === effect.state; });
          if (existing) { existing.magnitude = (existing.magnitude || 0) + (effect.amount || 1); if (effect.duration) existing.duration = effect.duration; }
          else t.states.push({ id: effect.state, magnitude: effect.amount || 1, duration: effect.duration || null });
          log({ type: 'state.add', state: effect.state, owner: t.id, amount: effect.amount || 1 });
        });
        break;
      }
      case 'state.remove': {
        const targets = resolveTargets(effect.target, ctx, opts);
        targets.forEach(function (t) {
          t.states = t.states.filter(function (s) { return s.id !== effect.state; });
        });
        break;
      }
      case 'effect.delay': {
        state.delayed.push({ turnsLeft: effect.turns || 1, effects: effect.effects || [], sourceId: ctx.source && ctx.source.id, target: effect.target || 'self' });
        break;
      }
      case 'flow.branch': {
        const branch = evalCondition(effect.if, ctx, opts) ? effect.then : effect.else;
        (branch || []).forEach(function (e) { applyEffect(e, ctx, opts, depth); });
        break;
      }
      case 'custom': {
        const handler = rules.handlers && rules.handlers[effect.handler];
        if (!handler) throw new Error('unknown custom handler: ' + effect.handler);
        handler(api, ctx, effect, opts);
        break;
      }
      default: throw new Error('unknown effect op: ' + effect.op);
    }
  }

  // A chain = all effects of one card (or one delayed batch). Win checks are
  // deferred until the outermost chain completes, then judged once.
  function applyChain(effects, ctx, opts) {
    state.deferWin = (state.deferWin || 0) + 1;
    try {
      (effects || []).forEach(function (e) { if (!state.over) applyEffect(e, ctx, opts || {}, 0); });
    } finally {
      state.deferWin -= 1;
      if (state.deferWin === 0) checkWin();
    }
  }

  function drawCards(player, n) {
    for (let i = 0; i < n; i++) {
      if (!player.zones.deck.length) {
        if (rules.hooks && rules.hooks.onDeckEmpty) rules.hooks.onDeckEmpty(api, player);
        if (!state.deferWin) checkWin();
        return;
      }
      const card = player.zones.deck.pop();
      player.zones.hand.push(card);
      if (rules.hooks && rules.hooks.onDraw) rules.hooks.onDraw(api, player, card);
      if (rules.handLimit != null && player.zones.hand.length > rules.handLimit) {
        if (rules.hooks && rules.hooks.onHandOverflow) rules.hooks.onHandOverflow(api, player);
        else while (player.zones.hand.length > rules.handLimit && player.zones.discard) {
          player.zones.discard.push(player.zones.hand.pop());
        }
      }
    }
  }

  // ---------- win conditions ----------
  function checkWin() {
    if (state.over) return;
    (rules.winConditions || []).forEach(function (cond) {
      if (state.over) return;
      if (typeof cond.check === 'function') {
        const result = cond.check(state, api);
        if (result) { state.winner = result.winner; state.over = true; log({ type: 'end', winner: result.winner, reason: cond.id }); }
        return;
      }
      // declarative form: { resource, scope:'shared'|'player', op, value, result:'allLose'|'win'|'lose' }
      if (cond.scope === 'shared') {
        const v = state.shared.resources[cond.resource];
        if (v != null && OPS[cond.op](v, cond.value)) {
          state.winner = cond.result === 'allLose' ? 'all-lose' : state.winner;
          state.over = true; log({ type: 'end', winner: state.winner, reason: cond.id });
        }
        return;
      }
      state.players.forEach(function (p) {
        if (state.over || p.eliminated) return;
        const v = p.resources[cond.resource];
        if (v == null || !OPS[cond.op](v, cond.value)) return;
        if (cond.result === 'win') { state.winner = p.id; state.over = true; }
        if (cond.result === 'lose') {
          p.eliminated = true; log({ type: 'eliminated', player: p.id, reason: cond.id });
          const alive = state.players.filter(function (x) { return !x.eliminated; });
          if (alive.length === 1) { state.winner = alive[0].id; state.over = true; }
        }
      });
    });
  }

  // ---------- turn / phase flow ----------
  function phases() { return rules.phases || [{ id: 'main', actor: 'current' }]; }
  function currentPhase() { return phases()[state.phaseIndex]; }

  function start() {
    state.turn = 1;
    state.players.forEach(function (p) { drawCards(p, rules.initialHand || 0); });
    state.phaseIndex = 0;
    log({ type: 'start' });
    runPhaseEnter();
  }

  function runPhaseEnter() {
    const phase = currentPhase();
    if (!phase) return;
    log({ type: 'phase', phase: phase.id, player: phase.actor === 'current' ? currentPlayer().id : phase.actor });
    // oncePerRound: an environment phase that fires only at the round's first player
    // (e.g. a disaster deck drawn once per round, not once per turn)
    if (phase.actor === 'environment' && !(phase.oncePerRound && state.currentPlayerIndex !== 0) && state.environment.zones.deck) {
      const card = state.environment.zones.deck.pop();
      if (card) {
        const def = cardDefs[card.defId];
        log({ type: 'environment.play', card: card.defId });
        const ctx = { source: null, actor: currentPlayer() };
        applyChain(def.effects, ctx, {});
        if (state.environment.zones.discard) state.environment.zones.discard.push(card);
      }
    }
    if (rules.hooks && rules.hooks.onPhaseEnter) rules.hooks.onPhaseEnter(api, phase);
  }

  function advancePhase() {
    if (state.over) return;
    const list = phases();
    if (rules.hooks && rules.hooks.onPhaseExit) rules.hooks.onPhaseExit(api, currentPhase());
    state.phaseIndex += 1;
    if (state.phaseIndex >= list.length) {
      endTurn();
      return;
    }
    runPhaseEnter();
  }

  function endTurn() {
    if (rules.hooks && rules.hooks.onTurnEnd) rules.hooks.onTurnEnd(api, currentPlayer());
    // states tick down
    state.players.forEach(function (p) {
      p.states.forEach(function (s) { if (s.duration != null) s.duration -= 1; });
      p.states = p.states.filter(function (s) { return s.duration == null || s.duration > 0; });
    });
    // delayed effects
    const ready = [];
    state.delayed = state.delayed.filter(function (d) {
      d.turnsLeft -= 1;
      if (d.turnsLeft <= 0) { ready.push(d); return false; }
      return true;
    });
    ready.forEach(function (d) {
      const source = playerById(d.sourceId) || currentPlayer();
      applyChain(d.effects, { source: source, actor: source }, {});
    });
    // next non-eliminated player
    let guard = 0;
    let wrapped = false;
    do {
      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      guard += 1;
      if (state.currentPlayerIndex === 0) { state.turn += 1; wrapped = true; }
    } while (currentPlayer().eliminated && guard <= state.players.length);
    // activity is counted per round: it resets only when the turn comes back
    // to the first player, so later players in the round can still see who
    // moved the most earlier in the same round (mostActive selector).
    if (wrapped) {
      Object.keys(state.activity).forEach(function (id) { state.activity[id] = { played: 0, resourceMoved: 0 }; });
    }
    state.phaseIndex = 0;
    checkWin();
    if (!state.over) runPhaseEnter();
  }

  // ---------- playing a card ----------
  function canPlay(player, instance) {
    const def = cardDefs[instance.defId];
    if (!def) return { ok: false, reason: 'unknown card' };
    if (player.eliminated) return { ok: false, reason: 'eliminated' };
    if (def.cost) {
      const owner = resourceDefs[def.cost.resource] && resourceDefs[def.cost.resource].scope === 'shared' ? null : player;
      const available = owner ? player.resources[def.cost.resource] : state.shared.resources[def.cost.resource];
      if (available < def.cost.amount) return { ok: false, reason: 'cannot pay cost' };
    }
    if (def.playCondition && !evalCondition(def.playCondition, { source: player, actor: player }, {})) {
      return { ok: false, reason: 'play condition not met' };
    }
    return { ok: true };
  }

  function playCard(playerId, uid, opts) {
    opts = opts || {};
    const player = playerById(playerId);
    if (!player) throw new Error('unknown player: ' + playerId);
    const handIndex = player.zones.hand.findIndex(function (c) { return c.uid === uid; });
    if (handIndex < 0) {
      // also allow playing from other zones listed in rules.playFromZones
      throw new Error('card not in hand: ' + uid);
    }
    const instance = player.zones.hand[handIndex];
    const def = cardDefs[instance.defId];
    const check = canPlay(player, instance);
    if (!check.ok) return { ok: false, reason: check.reason };
    if (def.cost) {
      const scope = resourceDefs[def.cost.resource].scope;
      if (scope === 'shared') setResource(player, def.cost.resource, state.shared.resources[def.cost.resource] - def.cost.amount, { source: player, actor: player }, 0);
      else setResource(player, def.cost.resource, player.resources[def.cost.resource] - def.cost.amount, { source: player, actor: player }, 0);
    }
    player.zones.hand.splice(handIndex, 1);
    state.activity[playerId].played += 1;
    log({ type: 'play', player: playerId, card: instance.defId });
    const ctx = { source: player, actor: player };
    // intercept: a rules hook may cancel the card's effects (e.g. a negation card).
    // The cost stays paid and the card still goes to its afterPlay zone.
    let cancelled = false;
    if (rules.hooks && rules.hooks.beforeCardEffects) {
      const verdict = rules.hooks.beforeCardEffects(api, player, instance, def);
      if (verdict && verdict.cancel) cancelled = true;
    }
    if (cancelled) log({ type: 'play.cancelled', player: playerId, card: instance.defId });
    else applyChain(def.effects, ctx, opts);
    const dest = def.afterPlay || 'discard';
    if (player.zones[dest]) player.zones[dest].push(instance);
    checkWin();
    return { ok: true };
  }

  function giveCard(playerId, defId, zone) {
    // test / setup helper: put a fresh instance straight into a zone
    const player = playerById(playerId);
    const instances = makeInstances([defId]);
    player.zones[zone || 'hand'].push(instances[0]);
    return instances[0];
  }

  const api = {
    state: state, rules: rules, cardDefs: cardDefs,
    rng: rng, // exposed so custom handlers stay seed-deterministic
    start: start, playCard: playCard, canPlay: canPlay,
    advancePhase: advancePhase, currentPhase: currentPhase, currentPlayer: currentPlayer,
    playerById: playerById, opponentsOf: opponentsOf,
    getResource: getResource,
    setResource: function (player, resourceId, value) { return setResource(player, resourceId, value, { source: player, actor: player }, 0); },
    addResource: function (player, resourceId, delta) { return setResource(player, resourceId, getResource(player, resourceId) + delta, { source: player, actor: player }, 0); },
    drawCards: drawCards, giveCard: giveCard,
    applyEffect: function (effect, player) { return applyEffect(effect, { source: player, actor: player }, {}, 0); },
    checkWin: checkWin,
  };
  return api;
}

const exported = { createGame: createGame, createRng: createRng };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.CardBattleEngine = exported;

})(typeof window !== 'undefined' ? window : globalThis);
