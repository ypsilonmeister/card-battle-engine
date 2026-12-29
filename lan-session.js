// Common LAN wire protocol and synchronization. Inject a peer factory for tests.
(function(global){
  'use strict';
  const VERSION=1;
  function create({role,gameId,createAuthority,onView=()=>{},onConnected=()=>{},onClose=()=>{},
      onPending=()=>{},peerFactory=opts=>global.CardBattleLanPeer.create(opts),responseTimeout=15000}){
    if(!['host','guest'].includes(role)||typeof gameId!=='string'||!gameId||gameId.length>80)
      throw Error('invalid LAN session');
    let authority=null, connected=false, closed=false, pending=false, revision=-1, timer=null;
    function clear(){clearTimeout(timer);timer=null;}
    function setPending(v){if(v!==pending){pending=v;onPending(v);}}
    function finish(reason){
      if(closed)return;closed=true;connected=false;clear();setPending(false);onClose(reason);
    }
    function close(reason='接続を終了しました。'){
      if(closed)return;
      try{peer.close(reason);}finally{finish(reason);}
    }
    function waitForResponse(reason){clear();timer=setTimeout(()=>close(reason),responseTimeout);}
    function present(v,rejected=false){
      if(!v||typeof v!=='object'||Array.isArray(v)||!Number.isSafeInteger(v.revision)||v.revision<0)
        throw Error('invalid LAN view revision');
      if(v.revision<revision)return;
      const first=revision<0;
      // A same-revision reply is meaningful when it rejects a pending request.
      if(v.revision===revision&&!pending&&!rejected)return;
      revision=v.revision;clear();setPending(false);
      onView(v,{role,rejected,first});
    }
    function send(type,fields){
      return peer.send({version:VERSION,gameId,type,...fields});
    }
    function publish(rejected=false){
      const [hostSeat,guestSeat]=authority.seats;
      const local=authority.view(hostSeat),remote=authority.view(guestSeat);
      present(local);
      if(!send('view',{view:remote,rejected}))close('相手に盤面を送信できませんでした。');
    }
    const peer=peerFactory({
      onOpen(){
        if(closed||connected)return;
        connected=true;onConnected();
        if(role==='host')waitForResponse('相手のゲームを確認できませんでした。');
        else {
          // Verify the same title/protocol before the host creates or sends a hidden-hand view.
          waitForResponse('盤面が届きませんでした。');
          if(!send('hello',{}))close('対戦相手を確認できませんでした。');
        }
      },
      onMessage(data){
        if(closed||!connected)return;
        if(!data||data.version!==VERSION||data.gameId!==gameId){close('ゲームまたは接続方式の版が違います。');return;}
        try{
          if(role==='host'){
            if(!authority){
              if(data.type!=='hello')throw Error('missing LAN hello');
              authority=createAuthority();clear();publish();return;
            }
            if(data.type!=='action')throw Error('invalid action packet');
            const ok=authority.act(authority.seats[1],data.action);
            publish(!ok);
          }else{
            if(data.type!=='view')throw Error('invalid view packet');
            present(data.view,data.rejected===true);
          }
        }catch{close('無効な通信または対戦処理エラーで終了しました。');}
      },
      onClose:finish,
    });
    function act(kind,uid){
      if(closed||!connected||revision<0||pending||!['play','end'].includes(kind))return false;
      if(kind==='play'&&(typeof uid!=='string'||uid.length>128))return false;
      const action={kind,revision,...(kind==='play'?{uid}:{})};
      if(role==='host'){
        try{if(!authority.act(authority.seats[0],action))return false;publish();return true;}
        catch{close('対戦処理に失敗しました。');return false;}
      }
      setPending(true);
      if(!send('action',{action})){close('操作を送信できませんでした。');return false;}
      // The peer may be a synchronous test double; do not arm after its reply.
      if(pending)waitForResponse('相手の応答がありません。');
      return true;
    }
    return Object.freeze({
      offer(){if(role!=='host')throw Error('not host');return peer.offer();},
      answer(code){if(role!=='guest')throw Error('not guest');return peer.answer(code);},
      accept(code){if(role!=='host')throw Error('not host');return peer.accept(code);},
      act,close,isConnected:()=>connected&&!closed,isPending:()=>pending,
    });
  }
  const api={create};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  global.CardBattleLanSession=api;
})(typeof window!=='undefined'?window:globalThis);
