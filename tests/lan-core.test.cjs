'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Engine=require('../engine.js');
const Match=require('../lan-match.js');
const Session=require('../lan-session.js');
const Peer=require('../lan-peer.js');
const pause=()=>new Promise(r=>setImmediate(r));
function fixture(){
  const defs={
    hit:{id:'hit',name:'Hit',effects:[{op:'resource.add',resource:'hp',amount:-2,target:'opponent'}],afterPlay:'discard'},
    ward:{id:'ward',name:'Ward',effects:[],afterPlay:'field'},
    costly:{id:'costly',name:'Costly',cost:{resource:'mana',amount:5},effects:[],afterPlay:'discard'},
  };
  const game=Engine.createGame({seed:31,players:[{id:'a'},{id:'b'}],cardDefs:defs,rules:{
    resources:[{id:'hp',scope:'player',initial:6,min:0,max:6},{id:'mana',scope:'player',initial:1},{id:'secret',scope:'player',initial:42}],
    playerZones:['deck','hand','field','discard'],
    deck:['hit','ward','costly','hit','ward','costly','hit','ward','costly'],
    initialHand:3,phases:[{id:'ready',actor:'current'},{id:'main',actor:'current'},{id:'end',actor:'current'}],
    hooks:{onPhaseEnter(api,phase){if(phase.id==='ready')api.drawCards(api.currentPlayer(),1);}},
    winConditions:[{id:'hp-zero',resource:'hp',op:'<=',value:0,result:'lose'}],
  }});
  game.start();game.advancePhase();game.playerById('a').states.push({id:'public',magnitude:1,hidden:'private'},{id:'secret'});
  for(const p of game.state.players)for(const c of p.zones.hand)c.meta={count:1,secret:99};
  let seq=0;
  const authority=Match.create({game,seats:['a','b'],token:()=> 'l'+(++seq).toString(16).padStart(24,'0'),policy:{
    resources:['hp','mana'],stateFields:{public:['magnitude']},publicZones:['field'],countZones:['deck','hand'],cardMeta:['count']
  }});
  return {game,authority};
}
test('common per-seat projection permits only explicit fields and own hand',()=>{
  const {game,authority}=fixture();const a=authority.view('a'),b=authority.view('b');
  assert.deepEqual(a.own.resources,{hp:6,mana:1});
  assert.deepEqual(a.own.states,[{id:'public',magnitude:1}]);
  assert.deepEqual(a.own.zones.hand[0].meta,{count:1});
  assert.equal(a.own.zones.hand.length,a.own.counts.hand);
  assert.equal(a.other.zones.hand,undefined);assert.equal(a.own.zones.deck,undefined);assert.equal(a.other.zones.deck,undefined);
  assert.equal(b.other.zones.hand,undefined);
  const wire=JSON.stringify(b);
  for(const c of a.own.zones.hand){assert.ok(!wire.includes(c.uid));}
  assert.ok(!wire.includes('secret')); assert.ok(!wire.includes('private'));assert.ok(!wire.includes('rng'));
  assert.throws(()=>Match.create({game,seats:['a','b'],policy:{publicZones:['deck']}}));
  assert.throws(()=>authority.view('c'));
});
test('host authority rejects stale/off-turn/foreign/illegal commands without mutating a view and advances phases',()=>{
  const {game,authority:m}=fixture();const a=m.view('a'),b=m.view('b'),rev=a.revision;
  assert.equal(m.act('b',{kind:'end',revision:rev}),false);
  assert.equal(m.act('a',{kind:'play',uid:b.own.zones.hand[0].uid,revision:rev}),false);
  assert.equal(m.act('a',{kind:'play',uid:game.playerById('a').zones.hand[0].uid,revision:rev}),false);
  const cost=a.own.zones.hand.find(c=>c.id==='costly');
  assert.ok(cost&&!cost.playable);assert.equal(m.act('a',{kind:'play',uid:cost.uid,revision:rev}),false);
  assert.deepEqual(m.view('a'),a);
  const playable=a.own.zones.hand.find(c=>c.playable);
  assert.ok(playable);
  assert.equal(m.act('a',{kind:'play',uid:playable.uid,revision:rev}),true);
  const next=m.view('a');assert.equal(next.revision,rev+1);
  assert.deepEqual(next.lastPlay,{id:playable.id,seat:'a',uid:playable.uid});
  assert.equal(m.act('a',{kind:'end',revision:rev}),false);assert.deepEqual(m.view('a'),next);
  assert.equal(m.act('a',{kind:'end',revision:next.revision}),true);
  assert.equal(m.view('b').active,'b');assert.equal(game.currentPhase().id,'main');
  assert.equal(m.act('a',{kind:'end',revision:m.view('a').revision}),false);
});
function wirePair(){
  const peers={},wire=[];
  const factory=role=>opts=>{
    const p={opts,send(data){
      wire.push({role,data:JSON.parse(JSON.stringify(data))});
      const other=peers[role==='host'?'guest':'host'];
      if(!other||p.closed||other.closed)return false;
      queueMicrotask(()=>{if(!other.closed)other.opts.onMessage(data)});return true;
    },close(reason){if(p.closed)return;p.closed=true;opts.onClose(reason);
      const other=peers[role==='host'?'guest':'host'];if(other&&!other.closed){other.closed=true;other.opts.onClose('remote closed');}},
      offer:async()=> 'offer',answer:async()=> 'answer',accept:async()=>{}};
    peers[role]=p;return p;
  };
  return {factory,wire,peers,open(){peers.host.opts.onOpen();peers.guest.opts.onOpen();}};
}
test('wire hello checks title, guest replies are revisioned, pending resolves, privacy and disconnect',async()=>{
  const pair=wirePair(),{authority}=fixture(),views={host:[],guest:[]},pending=[],closed=[];
  const host=Session.create({role:'host',gameId:'test',peerFactory:pair.factory('host'),createAuthority:()=>authority,onView:(v,i)=>views.host.push([v,i]),onClose:x=>closed.push(x)});
  const guest=Session.create({role:'guest',gameId:'test',peerFactory:pair.factory('guest'),onView:(v,i)=>views.guest.push([v,i]),onPending:x=>pending.push(x),onClose:x=>closed.push(x)});
  pair.open(); await pause();assert.equal(views.host.length,1);assert.equal(views.guest.length,1);assert.equal(pair.wire[0].data.type,'hello');
  assert.ok(!('hand' in pair.wire[1].data.view.other.zones));
  const original=views.guest.at(-1)[0].revision;
  assert.equal(host.act('end'),true);await pause();assert.equal(views.guest.at(-1)[0].revision,original+1);
  assert.equal(guest.act('end'),true);assert.equal(guest.act('end'),false);await pause();assert.deepEqual(pending,[true,false]);
  const latest=views.guest.at(-1)[0].revision;
  pair.peers.guest.send({version:1,gameId:'test',type:'action',action:{kind:'end',revision:latest-1}});await pause();
  assert.equal(views.guest.at(-1)[1].rejected,true);assert.equal(views.guest.at(-1)[0].revision,latest);
  guest.close();assert.equal(closed.length,2);assert.equal(host.act('end'),false);
});
test('mismatched titles close before creating or transmitting a private view',async()=>{
  const pair=wirePair();let created=0,errors=[];
  const h=Session.create({role:'host',gameId:'a',peerFactory:pair.factory('host'),createAuthority:()=>{created++;return fixture().authority;},onClose:r=>errors.push(r)});
  const g=Session.create({role:'guest',gameId:'b',peerFactory:pair.factory('guest'),onClose:r=>errors.push(r)});
  pair.open();await pause();assert.equal(created,0);assert.equal(pair.wire.some(x=>x.data.type==='view'),false);assert.equal(errors.length,2);
  h.close();g.close();
});
test('no reply terminates session instead of locking it indefinitely',async()=>{
  const pair=wirePair();let closed=[];
  const h=Session.create({role:'host',gameId:'a',peerFactory:pair.factory('host'),createAuthority:()=>fixture().authority,responseTimeout:25,onClose:r=>closed.push(r)});
  const g=Session.create({role:'guest',gameId:'a',peerFactory:pair.factory('guest')});
  pair.peers.host.opts.onOpen();
  await new Promise(r=>setTimeout(r,60));assert.match(closed[0],/確認/);h.close();g.close();
});
test('manual WebRTC code round-trip and validation',()=>{
  const v={type:'offer',sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'};
  assert.deepEqual(Peer.decode(Peer.encode(v),'offer'),v);
  assert.throws(()=>Peer.decode(Peer.encode(v),'answer'));assert.throws(()=>Peer.decode('CB-LAN1.bad!','offer'));
});
