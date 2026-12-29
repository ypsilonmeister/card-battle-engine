// The Trump pack opts into two seats. The host alone owns the actual engine;
// both screens, including the host's, render this same seat-relative projection.
(function (global) {
  'use strict';
  const defs = TrumpCards.buildCards();
  const side = (ctx, player) => player === ctx.seat ? 'you' : 'cpu';

  function createAuthority(game) {
    return CardBattleLanMatch.create({
      game, seats: ['you', 'cpu'],
      policy: {
        resources: ['hp', 'fate'], stateFields: { poison: ['magnitude'] },
        publicZones: ['field'], countZones: ['deck', 'hand'], cardMeta: [],
      },
      playOptions: ({opponent}) => ({targetPlayerId:opponent}),
      project: ctx => ({
        turn: ctx.turn, active: side(ctx,ctx.active), over: ctx.over,
        winner: ctx.winner == null ? null : side(ctx,ctx.winner),
        you: ctx.own, other: ctx.other,
        lastPlay: ctx.lastPlay ? { id:ctx.lastPlay.id, side:side(ctx,ctx.lastPlay.seat) } : null,
      }),
    });
  }

  function number(n,max) {
    if (!Number.isSafeInteger(n) || n < 0 || n > max) throw Error('invalid Trump counter');
    return n;
  }
  function listed(id) {
    if (typeof id !== 'string' || !Object.hasOwn(defs,id)) throw Error('invalid Trump card');
    return id;
  }
  function mapSide(source, isSelf) {
    function card(c) {
      // Tokens have no meaning to the view model and never double as DOM HTML.
      if (!c || typeof c.uid !== 'string' || !c.uid.length || c.uid.length > 128) throw Error('invalid Trump token');
      return {defId:listed(c.id), uid:c.uid, playable:c.playable !== false};
    }
    const count = n => number(n,52);
    if (!Array.isArray(source.zones.field) || source.zones.field.length > 52) throw Error('invalid field');
    const handCount = count(source.counts.hand);
    if (isSelf && (!Array.isArray(source.zones.hand) || source.zones.hand.length !== handCount)) throw Error('invalid hand');
    if (!Array.isArray(source.states) || source.states.length > 1) throw Error('invalid states');
    return {
      resources: { hp:number(source.resources.hp,30), fate:number(source.resources.fate,99) },
      states:source.states.map(s=>{
        if (s.id !== 'poison') throw Error('invalid Trump state');
        return {id:'poison', magnitude:number(s.magnitude,1000)};
      }),
      zones: {
        field:source.zones.field.map(card),
        hand:isSelf ? source.zones.hand.map(card) : Array(handCount).fill(null),
        deck:Array(count(source.counts.deck)).fill(null),
      },
    };
  }
  function readView(v) {
    if (!['you','cpu'].includes(v.active) || typeof v.over !== 'boolean' ||
        ![null,'you','cpu'].includes(v.winner)) throw Error('invalid Trump turn');
    const you = mapSide(v.you,true), cpu = mapSide(v.other,false);
    const lastPlay = v.lastPlay == null ? null : {id:listed(v.lastPlay.id), side:v.lastPlay.side};
    if (lastPlay && !['you','cpu'].includes(lastPlay.side)) throw Error('invalid last player');
    return {
      cardDefs:defs,
      state:{turn:number(v.turn,Number.MAX_SAFE_INTEGER),over:v.over,winner:v.winner,log:[]},
      currentPlayer:()=>({id:v.active}), playerById:id=>id==='you'?you:cpu, lastPlay,
    };
  }
  global.TrumpLan = {createAuthority,readView};
})(window);
