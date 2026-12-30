'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const peer=require('../lan-peer.js'), qrcode=require('../vendor/lan-qr/qrcode.js'), jsQR=require('../vendor/lan-qr/jsQR.js');
const source=fs.readFileSync(path.join(__dirname,'../lan-qr.js'),'utf8');
function setup(){
 const window={CardBattleLanPeer:peer,qrcode,jsQR},navigator={mediaDevices:{}};
 const document={currentScript:{src:'https://example.test/engine/lan-qr.js'},createElement:()=>{
   const c={dataset:{},setAttribute(){},getContext(){
     const bytes=c.bytes=new Uint8ClampedArray(c.width*c.height*4);
     return {fillStyle:'',fillRect(x,y,w,h){const v=this.fillStyle==='white'?255:0;
       for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){const p=4*(j*c.width+i);bytes[p]=bytes[p+1]=bytes[p+2]=v;bytes[p+3]=255;}
     }};
   }};return c;
 }};
 vm.runInNewContext(source,{URL,window,document,navigator,setTimeout,clearTimeout});
 return {qr:window.CardBattleLanQr,navigator};
}
for(const type of ['offer','answer'])test(type+' QR pixels decode to the exact copy/share code',async()=>{
 const {qr}=setup(), code=peer.encode({type,sdp:'v=0\r\ns=-\r\na=ice-ufrag:abcd\r\n'});
 const c=await qr.picture(code,type), scanned=jsQR(c.bytes,c.width,c.height);
 assert.ok(scanned);assert.equal(qr.unpack(scanned.data,type),code);
 const other=type==='offer'?'answer':'offer';
 assert.throws(()=>qr.unpack(scanned.data,other));assert.throws(()=>qr.unpack('https://example.com/',type));
});
test('long SDP falls back without clipping or changing the manual code',async()=>{
 const {qr}=setup(),desc={type:'offer',sdp:'v=0\r\na='+('z'.repeat(2200))},code=peer.encode(desc);
 await assert.rejects(qr.picture(code,'offer'),/コピー/);assert.deepEqual(peer.decode(code,'offer'),desc);
});
test('leaving while camera permission is pending stops the eventually acquired tracks',async()=>{
 const {qr,navigator}=setup();let grant,stops=0;
 const pending=new Promise(r=>navigator.mediaDevices.getUserMedia=()=>{r();return new Promise(resolve=>{grant=resolve;});});
 const video={play(){throw Error('canceled scan must not display video');}};
 const scan=qr.camera(video,'offer',()=>assert.fail('unexpected scan'),()=>{});
 await pending;scan.stop();grant({getTracks:()=>[{stop(){stops++;}}]});await scan.ready;
 assert.equal(stops,1);assert.equal(video.srcObject,undefined);
});

