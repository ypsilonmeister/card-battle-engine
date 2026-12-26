// Optional: NODE_PATH with Playwright installed; CHROMIUM_EXECUTABLE may override its browser.
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict'), path = require('node:path'), {pathToFileURL} = require('node:url');
(async () => {
  const launch = process.env.CHROMIUM_EXECUTABLE ?
    {executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--disable-gpu']} : {};
  const browser = await chromium.launch({headless:true,...launch});
  try {
    for (const [w,h] of [[360,740],[390,844],[1363,936]]) {
      const page=await browser.newPage({viewport:{width:w,height:h},reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(() => {Math.random=()=>0.000056;localStorage.setItem('trump.sound','0');});
      await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
      await page.locator('#my-hand .card').first().waitFor();
      const checks=await page.evaluate(() => {
        const before=document.documentElement.scrollWidth;
        document.getElementById('restart').focus();
        const api=CardBattleFeedback.create({motion:()=>true});
        const message={title:'<img src=x onerror=alert(1)>',detail:'補足：対戦の流れを止めない',tone:'warning',changes:[{label:'数値',before:12,after:8}],major:true};
        api.show(message);const overlay=[...document.querySelectorAll('.cb-feedback')].at(-1);
        const rect=overlay.getBoundingClientRect(),panel=overlay.firstElementChild;
        const out={focus:document.activeElement.id, before, after:document.documentElement.scrollWidth,
          inside:rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight,
          pointer:getComputedStyle(overlay).pointerEvents,anim:getComputedStyle(panel).animationName,
          literal:overlay.querySelector('strong').textContent,imgs:overlay.querySelectorAll('img').length,
          clickThrough:!overlay.contains(document.elementFromPoint(rect.x+5,rect.y+5))};
        api.destroy();return out;
      });
      assert.equal(checks.focus,'restart');assert.equal(checks.before,checks.after);assert(checks.inside&&checks.clickThrough);
      assert.equal(checks.pointer,'none');assert.equal(checks.anim,'none');assert.equal(checks.imgs,0);
      assert.match(checks.literal,/^<img/);
      if (w===390) {
        // Real wall-clock expiry, not fake time. Both layers are nonmodal even
        // during their entire display period: operate a real board control.
        for(const [major,duration] of [[false,3000],[true,4400]]) {
          const started=await page.evaluate(major=>{
            window.testNotice=CardBattleFeedback.create();
            testNotice.show({title:major?'重要な局面':'通常の一手',detail:'検証',major});
            return performance.now();
          },major);
          const visible=page.locator('.cb-feedback:not([hidden])');
          assert.equal(await visible.count(),1);
          assert.equal(await visible.locator('.cb-feedback__panel').evaluate(e=>getComputedStyle(e).borderTopWidth),major?'3px':'1px');
          await page.locator('#motion-toggle').click();
          await visible.waitFor({state:'hidden',timeout:duration+2000});
          const elapsed=await page.evaluate(s=>performance.now()-s,started);
          assert(elapsed>=duration-50 && elapsed<duration+1500,JSON.stringify({duration,elapsed}));
          console.log('real expiry',major?'major':'normal',Math.round(elapsed)+'ms');
          await page.evaluate(()=>{testNotice.destroy();delete window.testNotice;});
        }
      }
      // Play the real seed-57 game through its UI. No direct state modification.
      if (w===360) {
        for(let guard=0;guard<240;guard++) {
          if(await page.locator('#stage').textContent().then(t=>/勝ちです|決着がつきました/.test(t))) break;
          if(await page.locator('#end-turn').isEnabled()){
            const hand=page.locator('#my-hand .card');
            if(await hand.count()){await hand.first().click();await page.locator('#preview-play').click();}else await page.locator('#end-turn').click();
          }else await page.waitForTimeout(80);
        }
        const ending=await page.locator('#stage').textContent();
        assert.match(ending,/HPが0|4枚そろった/);assert.equal(await page.locator('.cb-feedback:not([hidden])').count(),1);
        await page.locator('#restart').click();assert.equal(await page.locator('.cb-feedback:not([hidden])').count(),0);
        assert.match(await page.locator('#stage').textContent(),/対戦開始/);
        console.log('real game:',ending);
      }
      assert.deepEqual(errors,[]);await page.close();console.log('pass',w,h);
    }
  }finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
