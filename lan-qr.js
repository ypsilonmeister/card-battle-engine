// Optional local-only QR exchange. Loaded beside lan-lobby.js on first use.
(function (global) {
  'use strict';
  const base = document.currentScript.src;
  const loaded = new Map();
  function vendor(file, symbol) {
    if (global[symbol]) return Promise.resolve(global[symbol]);
    if (!loaded.has(file)) loaded.set(file, new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = new URL('vendor/lan-qr/' + file, base).href;
      el.onload = () => global[symbol] ? resolve(global[symbol]) : reject(Error('QR機能を読み込めません。'));
      el.onerror = () => reject(Error('QR機能を読み込めません。コードの貼り付けを使えます。'));
      document.head.append(el);
    }).catch(error => { loaded.delete(file); throw error; }));
    return loaded.get(file);
  }
  // Remove only the redundant JSON/base64 envelope. Do not drop or rewrite any SDP lines.
  const MAX = 1150; // practical ceiling for a phone screen; copy/share supports larger codes.
  function pack(code, type) {
    const {sdp} = global.CardBattleLanPeer.decode(code, type);
    const value = 'CBQ1:' + (type === 'offer' ? 'O:' : 'A:') + sdp;
    if (!/^[\x09\x0a\x0d\x20-\x7e]+$/.test(value) || value.length > MAX)
      throw Error('接続情報が大きいためQRを表示できません。コードのコピー・共有を使ってください。');
    return value;
  }
  function unpack(value, type) {
    const prefix = 'CBQ1:' + (type === 'offer' ? 'O:' : 'A:');
    if (typeof value !== 'string' || value.length > MAX || !value.startsWith(prefix) || !value.slice(prefix.length).startsWith('v=0'))
      throw Error(type === 'offer' ? 'このQRは招待用ではありません。ホストの招待QRを映してください。' : 'このQRは返答用ではありません。参加者の返答QRを映してください。');
    const code = global.CardBattleLanPeer.encode({type, sdp:value.slice(prefix.length)});
    global.CardBattleLanPeer.decode(code,type);
    return code;
  }
  async function picture(code, type) {
    const value = pack(code, type);
    const qr = (await vendor('qrcode.js','qrcode'))(0, 'M');
    qr.addData(value,'Byte'); qr.make();
    const n=qr.getModuleCount(), scale=6, border=4;
    const canvas=document.createElement('canvas'); canvas.width=canvas.height=(n+2*border)*scale;
    const ctx=canvas.getContext('2d'); ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='black';
    for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(qr.isDark(y,x))ctx.fillRect((border+x)*scale,(border+y)*scale,scale,scale);
    canvas.dataset.modules=String(n+2*border);
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label',type==='offer'?'招待QRコード':'返答QRコード');
    return canvas;
  }
  function camera(video, type, success, status) {
    let closed=false, stream=null, timer=null;
    function stop() {
      closed=true; clearTimeout(timer);
      if(stream){ for(const t of stream.getTracks()) t.stop(); }
      if(stream && video.srcObject===stream){video.pause();video.srcObject=null;}
    }
    const ready=(async()=>{
      if (!navigator.mediaDevices?.getUserMedia) throw Error('カメラを使えません。HTTPSで開くかコードを貼り付けてください。');
      const decode=await vendor('jsQR.js','jsQR'); if(closed)return;
      try {stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});}
      catch {throw Error('カメラを開けません。カメラの許可を確認するか、コードを貼り付けてください。');}
      if(closed){stop();return;}
      video.muted=true;video.playsInline=true;video.srcObject=stream; await video.play();
      if(closed)return;
      const frame=document.createElement('canvas'), ctx=frame.getContext('2d',{willReadFrequently:true});
      const tick=()=>{
        if(closed)return;
        try{
          const w=video.videoWidth,h=video.videoHeight;
          if(w && h && video.readyState>=2){
            const ratio=Math.min(1,960/Math.max(w,h));
            frame.width=Math.max(1,Math.round(w*ratio));frame.height=Math.max(1,Math.round(h*ratio));
            ctx.drawImage(video,0,0,frame.width,frame.height);
            const im=ctx.getImageData(0,0,frame.width,frame.height);
            const result=decode(im.data,im.width,im.height,{inversionAttempts:'dontInvert'});
            if(result){
              let code;try{code=unpack(result.data,type);}catch(e){status(e.message);}
              if(code){stop();success(code);return;}
            }
          }
        }catch{stop();status('読み取りを続けられません。カメラを閉じてコードを貼り付けてください。');return;}
        timer=setTimeout(tick,190);
      };
      tick();
    })().catch(error=>{stop();throw error;});
    return {ready,stop};
  }
  global.CardBattleLanQr=Object.freeze({picture,camera,pack,unpack});
})(window);

