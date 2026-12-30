'use strict';
// Real WebRTC data channels between two independent browser contexts. No peer,
// host, session, or projector is mocked; deterministic seed only for the deal.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname,'..');
function serve(req,res) {
  const file = path.resolve(root,'.'+(new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html')));
  if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css'})[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}
async function snapshot(p) {
  return p.evaluate(()=>{
    const $ = s=>document.querySelector(s);
    const player = (self) => {
      const panel = self?'my':'cpu', id = self?'you':'cpu';
      return {
        hp:$('[data-metric="'+id+':hp"]').textContent, fate:$('[data-metric="'+id+':fate"]').textContent,
        deck:$('#'+panel+'-deck').textContent, hand:$('#'+panel+'-hand').children.length,
        field:[...$('#'+panel+'-field').querySelectorAll('.cb-card-title')].map(n=>n.textContent),
        poison:$('#'+panel+'-states').textContent,
      };
    };
    return {me:player(true), other:player(false),turn:$('#turn-badge').textContent,
      rev:Number(document.body.dataset.revision),canEnd:!$('#end-turn').disabled,
      hidden:[...$('#cpu-hand').children].every(n=>n.textContent==='?'&&n.classList.contains('back')),
      finished:/勝ちです|決着がつきました/.test($('#stage').textContent),
      won:$('#stage').textContent.includes('あなたの勝ち'),status:$('#status').textContent};
  });
}
async function main() {
  const server=http.createServer(serve);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try {
    const url='http://127.0.0.1:'+server.address().port+'/';
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
    const errors=[];
    async function newPage(mobile) {
      const c=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1366,height:800},isMobile:mobile,hasTouch:mobile});
      await c.addInitScript(()=>{
        localStorage.setItem('trump.sound','0'); Math.random=()=>0.000056;
        const rng=crypto.getRandomValues.bind(crypto);
        crypto.getRandomValues=a=>{if(a instanceof Uint32Array && a.length===1){a[0]=57;return a;}return rng(a);};
        const send=RTCDataChannel.prototype.send;window.__frames=[];
        RTCDataChannel.prototype.send=function(data){window.__frames.push(JSON.parse(data));return send.call(this,data);};
      });
      const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url);await p.locator('#my-hand button').first().waitFor();
      assert.equal(await p.locator('#panel-cpu .pname').textContent(),'CPU');
      return p;
    }
    const a=await newPage(false), b=await newPage(true);
    const connect=async(a,b,qr=false)=>{
      if(qr){await a.setViewportSize({width:390,height:844});await b.setViewportSize({width:320,height:568});}
      for (const p of [a,b]) await p.locator('#lanOpenBtn').click();
      await a.locator('#lanHost').click();await b.locator('#lanJoin').click();
      const code=async p=>{await p.waitForFunction(()=>document.querySelector('#lanOutput').value.length>20);
        return p.locator('#lanOutput').inputValue();};
      if(qr){
        // Only the hardware camera is simulated: encode a real WebRTC offer,
        // feed its rendered pixels through a MediaStream and the normal scanner.
        const transfer=async(src,dst,wrongType=false)=>{
          const pic=src.locator('#lanQrPicture canvas');await pic.waitFor();
          await pic.scrollIntoViewIfNeeded();
          const box=await pic.boundingBox();assert.ok(box.width<=await src.evaluate(()=>innerWidth));
          // Feed the visible CSS-size QR, not the high-resolution backing canvas.
          const png='data:image/png;base64,'+(await pic.screenshot()).toString('base64');
          console.log('displayed QR width',Math.round(box.width),'viewport',await src.evaluate(()=>innerWidth));
          await dst.evaluate(async png=>{
            const img=new Image();img.src=png;await img.decode();
            const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
            const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
            ctx.drawImage(img,0,0);
            Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
              const stream=canvas.captureStream(12);window.__cameraTrack=stream.getVideoTracks()[0];
              const tick=()=>{if(window.__cameraTrack.readyState!=='ended'){ctx.drawImage(img,0,0);setTimeout(tick,90);}};tick();
              return stream;
            }});
          },png);
          await dst.locator('#lanScan').click();
          if(wrongType){
            await dst.waitForFunction(()=>document.querySelector('#lanStatus').textContent.includes('このQRは返答用ではありません') && window.__cameraTrack?.readyState==='live');
            await dst.locator('#lanStopCamera').click();assert.equal(await dst.locator('#lanInput').inputValue(),'');
          }
          await dst.waitForFunction(()=>window.__cameraTrack?.readyState==='ended');
        };
        await code(a);
        await b.evaluate(()=>Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{throw Error('denied');}}));
        await b.locator('#lanScan').click();await b.waitForFunction(()=>document.querySelector('#lanStatus').textContent.includes('許可'));
        assert.ok(await b.locator('#lanInput').isVisible());
        await b.evaluate(()=>{window.__wrongCodeResult=false;try{CardBattleLanQr.unpack('xxx','offer');}catch{window.__wrongCodeResult=true;}});
        assert.ok(await b.evaluate(()=>__wrongCodeResult));
        await transfer(a,a,true);
        await transfer(a,b);await code(b);await transfer(b,a);
        console.log('offer/answer manual code lengths:',(await code(a)).length,(await code(b)).length);
      }else{
        await b.locator('#lanInput').fill(await code(a));await b.locator('#lanApply').click();
        await a.locator('#lanInput').fill(await code(b));await a.locator('#lanApply').click();
      }
      for (const p of [a,b]) {
        await p.waitForFunction(()=>document.body.dataset.mode==='lan');
        assert.equal(await p.locator('#lanDialog').isVisible(),false);
        assert.equal(await p.locator('#panel-cpu .pname').innerText(),'対戦相手');
      }
    };
    await connect(a,b,true);
    await a.setViewportSize({width:1366,height:800});await b.setViewportSize({width:390,height:844});
    let aPlays=0,bPlays=0,steps=0,turns=0;
    for(;steps<220;steps++) {
      const x=await snapshot(a),y=await snapshot(b);
      assert.deepEqual(x.me,y.other);assert.deepEqual(x.other,y.me);
      assert.equal(x.turn,y.turn);assert.equal(x.finished,y.finished);assert.equal(x.rev,y.rev);
      assert.ok(x.hidden&&y.hidden);
      // Assert on DATA SENT by the host: exact safe top-level and zone keys,
      // not just invisible DOM; card identities cannot be tucked into counts.
      const guest=await a.evaluate(()=>__frames.filter(f=>f.type==='view').at(-1).view);
      assert.deepEqual(Object.keys(guest).sort(),['active','lastPlay','other','over','revision','turn','winner','you']);
      for (const [name,side] of [['you',guest.you],['other',guest.other]]) {
        assert.deepEqual(Object.keys(side.zones).sort(),name==='you'?['field','hand']:['field']);
        assert.deepEqual(Object.keys(side.counts).sort(),['deck','hand']);
        for(const n of Object.values(side.counts)) assert.ok(Number.isInteger(n));
      }
      assert.equal(guest.you.zones.hand.length,y.me.hand);
      assert.equal(guest.other.counts.hand,x.me.hand);
      if(x.finished) {assert.notEqual(x.won,y.won);break;}
      assert.notEqual(x.canEnd,y.canEnd);
      const p=x.canEnd?a:b;
      // Let both seats act on the first turn before resolving all later cards.
      const hand=p.locator('#my-hand button');
      if(await hand.count() && !(turns<2 && (p===a?aPlays:bPlays)>0)){
        await hand.first().click();await p.locator('#preview-play').click();
        if(p===a)aPlays++;else bPlays++;
      } else {await p.locator('#end-turn').click();turns++;}
      for(const q of [a,b]) await q.waitForFunction(r=>Number(document.body.dataset.revision)>r,x.rev);
    }
    assert.ok(steps<220&&aPlays&&bPlays&&turns,'both seats played to a result');
    assert.ok(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile width');
    await b.locator('#restart').click();
    await b.waitForFunction(()=>document.body.dataset.mode==='cpu');
    await a.locator('#lanDialog').waitFor({state:'visible'});await a.locator('#lanBack').click();
    await a.waitForFunction(()=>document.body.dataset.mode==='cpu');
    // A canceled lobby must not reset an ongoing CPU game.
    const solo=await snapshot(a);
    await a.locator('#lanOpenBtn').click();await a.locator('#lanBack').click();
    assert.deepEqual((await snapshot(a)).me,solo.me);
    // Disconnect during play must freeze the board, not award victory.
    await connect(a,b);await b.context().close();
    // ICE can take tens of seconds to report an abrupt peer disappearance.
    await a.locator('#lanDialog').waitFor({state:'visible',timeout:65000});
    assert.equal((await snapshot(a)).finished,false);
    assert.equal(await a.locator('#end-turn').isDisabled(),true);
    await a.locator('#lanBack').click();await a.waitForFunction(()=>document.body.dataset.mode==='cpu');
    await a.locator('#end-turn').click();
    await a.waitForFunction(()=>document.querySelector('#turn-badge').textContent!=='TURN 1' &&
      (!document.querySelector('#end-turn').disabled||document.querySelector('#stage').textContent.includes('勝ち')));
    assert.deepEqual(errors,[]);console.log({steps,turns,aPlays,bPlays,complete:true,privacy:'actual wire',cpu:'restored',errors});
  }finally {if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
