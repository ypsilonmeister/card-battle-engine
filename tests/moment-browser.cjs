'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--disable-gpu']}:{headless:true});
 try{
  for(const [width,height] of [[360,740],[390,844],[1363,936]]){
   const page=await browser.newPage({viewport:{width,height},reducedMotion:width===360?'reduce':'no-preference'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(()=>{Math.random=()=>0.000056;localStorage.setItem('trump.sound','0')});
   await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
   await page.locator('#my-hand .card').first().waitFor();
   const r=await page.evaluate(()=>{
    const host=document.getElementById('sample-feedback'),api=CardBattleMoment.create({host,motion:true});
    document.getElementById('end-turn').focus();
    api.show({kind:'combo',title:'運命がつながった',detail:'7 → 14。次の手番で運命13を消費'});
    const panel=host.querySelector('.cb-moment:not([hidden])'),rect=panel.getBoundingClientRect();
    const cpu=document.getElementById('panel-cpu').getBoundingClientRect(),you=document.getElementById('panel-you').getBoundingClientRect();
    const output={nonoverlap:rect.top>=cpu.bottom&&rect.bottom<=you.top,scrollW:document.documentElement.scrollWidth,scrollH:document.documentElement.scrollHeight,
      pointer:getComputedStyle(panel).pointerEvents,anim:getComputedStyle(panel).animationName,focus:document.activeElement.id,visible:!panel.hidden,
      safeHit:!panel.contains(document.elementFromPoint(rect.x+5,rect.y+5))};
    api.destroy();return output;
   });
   assert(r.nonoverlap&&r.visible&&r.safeHit,JSON.stringify(r));assert.equal(r.pointer,'none');assert.equal(r.focus,'end-turn');assert(r.scrollW<=width&&r.scrollH<=height,JSON.stringify(r));
   assert.equal(r.anim,width===360?'none':'cb-moment-arrive');
   let achieved=false;
   for(let i=0;i<120;i++){
    const shown=page.locator('.cb-moment:not([hidden])');
    if(await shown.count()){
      achieved=true;console.log('actual game moment:',width,await shown.textContent());
      assert(await page.locator('#end-turn').isVisible());
      await page.locator('#restart').click();assert.equal(await shown.count(),0);break;
    }
    if(/勝ちです|決着がつきました/.test(await page.locator('#stage').textContent()))break;
    if(await page.locator('#end-turn').isEnabled()){
      const hand=page.locator('#my-hand .card');const count=await hand.count();
      if(count){await hand.first().click();await page.locator('#preview-play').click();}
      else await page.locator('#end-turn').click();
    }else await page.waitForTimeout(80);
   }
   console.log('viewport/motion',width,height,r,'natural moment',achieved);
   assert(achieved,'seed 57 should produce an actual game moment');assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
