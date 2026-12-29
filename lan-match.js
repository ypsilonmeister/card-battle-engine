// Optional authoritative two-seat LAN match. No DOM, WebRTC or title rules.
(function(global){
  'use strict';
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const scalar=v=>v===null||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v))||typeof v==='string';
  const fields=(source,names)=>Object.fromEntries(names.filter(k=>own(source,k)&&scalar(source[k])).map(k=>[k,source[k]]));
  const randomToken=()=> 'l'+Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
  function create({game,seats,policy={},project=ctx=>ctx,token=randomToken,actionPhase='main',
      playOptions=()=>({}),beforeAction=()=>{},afterAction=()=>{}}){
    if(!game||!Array.isArray(seats)||seats.length!==2||new Set(seats).size!==2||
       seats.some(id=>typeof id!=='string'||!game.playerById(id))||game.state.players.length!==2)
      throw Error('LAN match needs exactly two existing seats');
    const seatIds=seats.slice(), tokens=new Map(), used=new Set();
    const resources=[...(policy.resources||[])], meta=[...(policy.cardMeta||[])],
      publicZones=[...(policy.publicZones||[])], countZones=[...(policy.countZones||['deck','hand'])],
      stateFields=Object.fromEntries(Object.entries(policy.stateFields||{}).map(([id,keys])=>[id,[...keys]]));
    if(publicZones.some(z=>z==='hand'||z==='deck'))throw Error('hand and deck identities cannot be public LAN zones');
    let revision=0,lastPlay=null;
    function tokenFor(uid){
      if(!tokens.has(uid)){
        let value;
        for(let i=0;i<128;i++){
          value=token();
          if(typeof value==='string'&&value.length>0&&value.length<=128&&!used.has(value))break;
          value=null;
        }
        if(!value)throw Error('cannot allocate opaque LAN token');
        used.add(value);tokens.set(uid,value);
      }
      return tokens.get(uid);
    }
    function card(c,viewer,isOwnHand){
      return {id:c.defId,uid:tokenFor(c.uid),meta:fields(c.meta||{},meta),
        ...(isOwnHand?{playable:game.canPlay(viewer,c).ok}:{})};
    }
    function side(id,viewerId){
      const p=game.playerById(id),same=id===viewerId;
      return {
        resources:fields(p.resources,resources),
        states:p.states.filter(s=>own(stateFields,s.id)).map(s=>({id:s.id,...fields(s,stateFields[s.id].filter(k=>k!=='id'))})),
        zones:{
          ...Object.fromEntries(publicZones.map(z=>[z,(p.zones[z]||[]).map(c=>card(c,p,false))])),
          ...(same?{hand:p.zones.hand.map(c=>card(c,p,true))}:{})
        },
        counts:Object.fromEntries(countZones.map(z=>[z,(p.zones[z]||[]).length])),
      };
    }
    function view(seat){
      if(!seatIds.includes(seat))throw Error('unknown LAN viewer');
      const opponent=seatIds.find(x=>x!==seat);
      const ctx={revision,turn:game.state.turn,active:game.currentPlayer().id,over:game.state.over,
        winner:game.state.winner,seat,opponent,own:side(seat,seat),other:side(opponent,seat),
        lastPlay:lastPlay?{...lastPlay}:null};
      const result=project(ctx);
      if(!result||typeof result!=='object'||Array.isArray(result))throw Error('LAN projector must return an object');
      return {...result,revision};
    }
    function act(seat,action){
      if(!seatIds.includes(seat)||!action||typeof action!=='object'||Array.isArray(action)||
        action.revision!==revision||game.state.over||game.currentPlayer().id!==seat||
        game.currentPhase().id!==actionPhase)return false;
      const opponent=seatIds.find(x=>x!==seat);
      let selected=null, detail;
      if(action.kind==='play'){
        if(typeof action.uid!=='string'||action.uid.length>128)return false;
        const p=game.playerById(seat);
        // Avoid minting tokens for speculative inputs; only a UID already projected is eligible.
        selected=p.zones.hand.find(c=>tokens.get(c.uid)===action.uid);
        if(!selected||!game.canPlay(p,selected).ok)return false;
        detail={seat,opponent,kind:'play',card:card(selected,p,true)};
      } else if(action.kind==='end')detail={seat,opponent,kind:'end',card:null};
      else return false;
      beforeAction(detail);
      if(selected){
        const result=game.playCard(seat,selected.uid,playOptions(detail));
        if(!result.ok)throw Error('validated play unexpectedly rejected');
        lastPlay={id:selected.defId,seat,uid:tokenFor(selected.uid)};
      } else {
        lastPlay=null;
        // Titles opt into one principal action phase. Execute intervening
        // declared phases on the authority, never on the remote browser.
        let advances=0;
        do {
          game.advancePhase();game.checkWin();
          if(++advances>64)throw Error('LAN phase transition failed to settle');
        } while(!game.state.over&&(game.currentPhase().id!==actionPhase||game.currentPlayer().id===seat));
      }
      revision++;
      afterAction(detail);
      return true;
    }
    return Object.freeze({view,act,tokenFor,seats:Object.freeze(seatIds.slice())});
  }
  const api={create};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  global.CardBattleLanMatch=api;
})(typeof window!=='undefined'?window:globalThis);
