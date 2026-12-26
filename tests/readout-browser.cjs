'use strict';
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const base=path.resolve(__dirname,'..'), counts=new Map();let active=0,peak=0;
 const server=http.createServer((req,res)=>{
   const url=new URL(req.url,'http://localhost');counts.set(url.pathname,(counts.get(url.pathname)||0)+1);
   if(url.pathname.startsWith('/fixture-')) {
     active++;peak=Math.max(peak,active);
     setTimeout(()=>{active--;if(url.pathname.endsWith('bad.svg')){res.writeHead(404);res.end();}else{res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});res.end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>');}},70);return;
   }
   try{const file=path.resolve(base,'.'+url.pathname);if(!file.startsWith(base+'/'))throw Error('outside');res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(fs.readFileSync(file));}catch{res.writeHead(404);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const launch=process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--disable-gpu']}:{};
 const browser=await chromium.launch({headless:true,...launch});
 try{
   for(const [width,height] of [[360,740],[390,844],[1363,936]]){
     const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
     await p.addInitScript(()=>{Math.random=()=>0.000056;localStorage.setItem('trump.sound','0')});
     await p.goto('http://127.0.0.1:'+server.address().port+'/index.html');
     const h=p.locator('#my-hand .card').first();await h.click();
     assert(await p.locator('#preview-dialog').isVisible());
     assert(await p.locator('#preview-readout .cb-readout__change, #preview-readout .cb-readout__effect, #preview-readout .cb-readout__note').count()>0);
     await p.locator('#preview-cancel').click();assert(!(await p.locator('#preview-dialog').isVisible()));
     await h.click();await p.locator('#preview-play').click();
     const check=await p.evaluate(()=>{
       const host=document.getElementById('sample-feedback'),api=CardBattleFeedback.create({host,motion:false});
       api.show({title:'次の手番',detail:'毒のダメージ',changes:[{label:'HP',before:30,after:20}],major:true});
       const r=host.lastElementChild.getBoundingClientRect(), cpu=document.getElementById('panel-cpu').getBoundingClientRect(),you=document.getElementById('panel-you').getBoundingClientRect();
       const ops=document.querySelector('.ops').getBoundingClientRect();
       const o={width:document.documentElement.scrollWidth, height:document.documentElement.scrollHeight, nonoverlap:r.top>=cpu.bottom&&r.bottom<=you.top, opsVisible:ops.bottom<=innerHeight};api.destroy();return o;
     });
     assert(check.nonoverlap&&check.opsVisible,JSON.stringify(check));
     assert(check.width<=width&&check.height<=height,JSON.stringify(check));
     if(width===390){
       const x=await p.evaluate(async()=>{
         const urls=Array.from({length:9},(_,i)=>'/fixture-'+i+'.svg').concat(['/fixture-bad.svg','/fixture-0.svg','https://example.invalid/leak.svg','javascript:foo']);
         const a=await CardBattleReadout.preload(urls);
         const b=await CardBattleReadout.preload(['/fixture-0.svg','/fixture-1.svg']);
         return [a,b];
       });
       assert.equal(x[0].filter(Boolean).length,9);assert.equal(x[0].length,10);assert.deepEqual(x[1],[true,true]);
       assert.equal(counts.get('/fixture-0.svg'),1);assert(peak<=4,peak);
     }
     console.log('preview / inline non-overlap / dimensions',width,height,check);await p.close();
   }
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
