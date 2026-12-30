// Optional shared same-Wi-Fi invitation UI. The caller owns only its board adapter.
// One mount per document; styles in lan-lobby.css custom properties are overridable.
(function(global){
  'use strict';
  const qrUrl=new URL('lan-qr.js',document.currentScript.src).href;
  let qrModule;
  function loadQr(){
    if(global.CardBattleLanQr)return Promise.resolve(global.CardBattleLanQr);
    if(!qrModule)qrModule=new Promise((res,rej)=>{
      const script=document.createElement('script');script.src=qrUrl;
      script.onload=()=>global.CardBattleLanQr?res(global.CardBattleLanQr):rej(Error('QR機能を読み込めません。'));
      script.onerror=()=>rej(Error('QR機能を読み込めません。コード交換を使ってください。'));
      document.head.append(script);
    }).catch(e=>{qrModule=null;throw e;});
    return qrModule;
  }
  function mount({gameId,createAuthority,onView=()=>{},onDisconnect=()=>{},onLeave=()=>{},beforeOpen=()=>{},onPending=()=>{}}){
    if(document.getElementById('lanDialog'))throw Error('LAN lobby already mounted');
    const d=document.createElement('dialog');
    d.id='lanDialog';d.setAttribute('aria-labelledby','lanHeading');d.className='cb-lan-dialog lan-dialog';
    d.innerHTML=`
      <h2 id="lanHeading">ふたり対戦</h2>
      <p>同じWi-Fiに接続した2台で、片方がホスト、もう片方が参加者になります。</p>
      <p id="lanStatus" role="status" aria-live="polite"></p>
      <div id="lanChoose" class="lan-choose">
        <button type="button" id="lanHost">対戦をつくる（先攻）</button>
        <button type="button" id="lanJoin">対戦に参加（後攻）</button>
      </div>
      <div id="lanControls" hidden>
        <div id="lanOutputGroup" hidden>
          <label for="lanOutput" id="lanOutputLabel">招待コード</label>
          <div id="lanQrPicture" aria-live="polite"></div>
          <textarea readonly id="lanOutput" rows="3" spellcheck="false"></textarea>
          <button type="button" id="lanCopy">コードをコピー</button>
          <button type="button" id="lanShare" hidden>端末の共有メニュー</button>
        </div>
        <div id="lanInputGroup">
          <label for="lanInput" id="lanInputLabel">相手からのコード</label>
          <button type="button" id="lanScan">カメラでQRを読む</button>
          <div id="lanCamera" hidden>
            <video id="lanVideo" muted playsinline></video>
            <button type="button" id="lanStopCamera">カメラを閉じる</button>
          </div>
          <textarea id="lanInput" rows="3" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
          <button type="button" id="lanApply">接続する</button>
        </div>
      </div>
      <p class="lan-note">接続コードは相手だけに渡してください。サーバー不要。通信が切れたら対戦を終了します。</p>
      <button type="button" id="lanBack">閉じる</button>`;
    document.body.appendChild(d);
    const $=id=>d.querySelector('#'+id);
    let current=null,active=false,timer=null;
    const msg=text=>{$('lanStatus').textContent=text;};
    let qrTurn=0,scanTurn=0,scan=null;
    function stopScan(){
      scanTurn++; scan?.stop();scan=null;
      $('lanCamera').hidden=true;$('lanScan').hidden=false;
    }
    function resetQr(){
      qrTurn++;stopScan();$('lanQrPicture').replaceChildren();
    }
    function sizeQr(){
      const target=$('lanQrPicture'),c=target.querySelector('canvas');
      if (!c || !target.clientWidth) return;
      const modules=Number(c.dataset.modules);
      c.style.width=(modules*Math.max(1,Math.floor(Math.min(target.clientWidth,384)/modules)))+'px';
    }
    if (typeof ResizeObserver==='function')new ResizeObserver(sizeQr).observe($('lanQrPicture'));
    async function showQr(code,type){
      const turn=++qrTurn, target=$('lanQrPicture');
      target.textContent='QRを準備中…';
      try{const canvas=await (await loadQr()).picture(code,type);if(turn===qrTurn){target.replaceChildren(canvas);sizeQr();}}
      catch(e){if(turn===qrTurn)target.textContent=e.message;}
    }
    async function startScan(){
      stopScan();const turn=scanTurn, type=current?.role==='host'?'answer':'offer';
      $('lanCamera').hidden=false;$('lanScan').hidden=true;
      msg(type==='offer'?'ホストの招待QRを映してください。':'参加者の返答QRを映してください。');
      try{
        const qr=await loadQr();if(turn!==scanTurn)return;
        scan=qr.camera($('lanVideo'),type,code=>{
          if(turn!==scanTurn)return;
          stopScan();$('lanInput').value=code;apply();
        },text=>{if(turn===scanTurn)msg(text);});
        await scan.ready;
      }catch(e){if(turn===scanTurn){stopScan();msg(e.message);}}
    }
    function clear(){clearTimeout(timer);timer=null;}
    function leave(){
      resetQr();const old=current;current=null;active=false;clear();
      old?.session?.close();
      if(d.open)d.close();
    }
    function back(){
      const was=active;
      leave();
      onLeave(was);
    }
    function choose(){
      $('lanChoose').hidden=false;$('lanControls').hidden=true;
    }
    function disconnected(s,reason){
      if(current!==s)return;
      resetQr();clear();s.failed=true;
      if(active)onDisconnect(reason);
      msg(reason);choose();
      $('lanBack').textContent=active?'CPU戦に戻る':'閉じる';
      if(!d.open)d.showModal();
    }
    function newSession(role){
      const old=current;current=null;clear();old?.session?.close();
      const s={role,failed:false,session:null};current=s;
      s.session=global.CardBattleLanSession.create({
        role,gameId,createAuthority,
        onConnected(){if(current!==s)return;clear();if(role==='guest')msg('接続できました。盤面を待っています…');},
        onView(view,info){
          if(current!==s)return;
          active=true;clear();
          onView(view,info);
          if(info.first&&d.open){resetQr();d.close();}
        },
        onPending(v){if(current===s)onPending(v);},
        onClose(reason){disconnected(s,reason);},
      });
      return s;
    }
    function controls(role){
      resetQr();$('lanScan').disabled=role==='host';
      $('lanChoose').hidden=true;$('lanControls').hidden=false;
      $('lanInputLabel').textContent=role==='host'?'相手から届いた返答コード':'ホストから届いた招待コード';
      $('lanApply').textContent=role==='host'?'返答を受け取って接続':'招待に返答する';
      $('lanOutputLabel').textContent=role==='host'?'招待コード（相手に渡す）':'返答コード（ホストに渡す）';
      $('lanOutputGroup').hidden=true;$('lanInputGroup').hidden=false;
      $('lanInput').value='';$('lanOutput').value='';$('lanApply').disabled=false;
    }
    function waitForConnection(s,ms){clear();timer=setTimeout(()=>s.session.close('接続できませんでした。同じWi-Fiを確認して再試行してください。'),ms);}
    async function host(){
      if(typeof RTCPeerConnection==='undefined'){msg('このブラウザはWebRTCに対応していません。');return;}
      controls('host');$('lanApply').disabled=true;msg('招待コードを作成中…');
      let s;
      try{s=newSession('host');const code=await s.session.offer();if(current!==s||s.failed)return;
        $('lanOutput').value=code;$('lanOutputGroup').hidden=false;$('lanApply').disabled=false;
        $('lanScan').disabled=false;showQr(code,'offer');
        msg('参加者に招待QRを見せて、相手に出た返答QRを読みます。コードのコピーでも接続できます。');
      }catch(e){if(s&&current===s)s.session.close(e.message);else if(!s)msg(e.message);}
    }
    function join(){
      if(typeof RTCPeerConnection==='undefined'){msg('このブラウザはWebRTCに対応していません。');return;}
      const old=current;current=null;clear();old?.session?.close();
      controls('guest');msg('ホストの招待QRを読むか、招待コードを貼り付けてください。');
    }
    async function apply(){
      const code=$('lanInput').value.trim();if(!code){msg('コードを貼り付けてください。');return;}
      stopScan();$('lanApply').disabled=true;$('lanScan').disabled=true;let s=current;
      try{
        if(s?.role==='host'){
          global.CardBattleLanPeer.decode(code,'answer');
          await s.session.accept(code);if(current!==s||s.failed||s.session.isConnected())return;
          msg('接続を待っています。同じWi-Fiにつながっていることを確認してください。');waitForConnection(s,90000);
        }else{
          global.CardBattleLanPeer.decode(code,'offer');s=newSession('guest');msg('返答コードを作成中…');
          const answer=await s.session.answer(code);if(current!==s||s.failed||s.session.isConnected())return;
          $('lanOutput').value=answer;$('lanOutputGroup').hidden=false;$('lanInputGroup').hidden=true;
          showQr(answer,'answer');msg('この返答QRをホストに見せてください。コードのコピーでも渡せます。');waitForConnection(s,180000);
        }
      }catch(e){if(current===s||!s){msg(e.message);$('lanApply').disabled=false;$('lanScan').disabled=false;}}
    }
    function open(){
      leave();beforeOpen();choose();$('lanBack').textContent='閉じる';
      msg('同じWi-Fiの相手と招待・返答コードを交換します。');d.showModal();
    }
    $('lanScan').addEventListener('click',startScan);$('lanStopCamera').addEventListener('click',stopScan);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScan();});
    global.addEventListener('pagehide',stopScan);
    $('lanHost').addEventListener('click',host);$('lanJoin').addEventListener('click',join);
    $('lanApply').addEventListener('click',apply);$('lanBack').addEventListener('click',back);
    $('lanCopy').addEventListener('click',async()=>{
      $('lanOutput').select();
      try{await navigator.clipboard.writeText($('lanOutput').value);msg('コードをコピーしました。相手に渡してください。');}
      catch{msg('コードを選択しました。端末のコピー操作で相手に渡してください。');}
    });
    if(typeof navigator.share==='function'){
      $('lanShare').hidden=false;$('lanShare').addEventListener('click',async()=>{
        try{await navigator.share({title:'カードバトル 接続コード',text:$('lanOutput').value});}
        catch(e){if(e.name!=='AbortError')msg('共有できませんでした。コピーで相手に渡してください。');}
      });
    }
    d.addEventListener('cancel',e=>{e.preventDefault();back();});
    return Object.freeze({open,leave,act(kind,uid){return !!(active&&current&&!current.failed&&current.session.act(kind,uid));},isActive:()=>active});
  }
  global.CardBattleLanLobby={mount};
})(window);
