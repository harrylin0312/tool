import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

const [baseline,fixtures,output]=process.argv.slice(2).map(path=>resolve(path));
const product=new URL('../',import.meta.url).pathname;
const engines=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const dimensions=[[320,760],[390,844],[430,932],[1200,920]];
const origin='https://reader.example';
const cdn='https://talk.kakaocdn.net';
const video=join(output,'fixture.mp4');
mkdirSync(output,{recursive:true});
execFileSync('ffmpeg',['-v','error','-y','-loop','1','-i',join(fixtures,'second.jpg'),
  '-vf','scale=640:-2,setsar=1','-t','8','-r','12','-pix_fmt','yuv420p','-c:v','libx264','-movflags','+faststart',video]);
const movie=readFileSync(video);
const suite=process.env.BROWSER_ENGINE?[process.env.BROWSER_ENGINE]:['chromium','webkit'];

for(const engine of suite){
  const browser=await engines[engine].launch(engine==='chromium'?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
  try{
    for(const [width,height] of dimensions)for(const [version,source] of [['before',baseline],['after',product]]){
      const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:width<500?2:1,hasTouch:width<500});
      try{
        const requests=[];
        const image=readFileSync(join(source,'index.html'),'utf8').replace(/<script type="module" src="\.\/ui\.mjs"><\/script>/,'');
        await context.route('**/*',async route=>{
          const {pathname,origin:urlOrigin}=new URL(route.request().url());
          if(urlOrigin===origin){
            if(pathname==='/')return route.fulfill({contentType:'text/html',body:image});
            if(['/media-view.mjs','/media-reference.mjs','/appearance.css'].includes(pathname)){
              return route.fulfill({path:join(source,pathname.slice(1)),contentType:pathname.endsWith('.css')?'text/css':'text/javascript'});
            }
            return route.abort();
          }
          if(urlOrigin!==cdn)return route.abort();
          requests.push(pathname);
          if(pathname==='/clip'){
            const range=route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
            if(!range)return route.fulfill({contentType:'video/mp4',body:movie,headers:{'accept-ranges':'bytes'}});
            const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),movie.length-1):movie.length-1;
            return route.fulfill({status:206,contentType:'video/mp4',body:movie.subarray(start,end+1),
              headers:{'accept-ranges':'bytes','content-range':`bytes ${start}-${end}/${movie.length}`}});
          }
          if(!/^\/(single|second|portrait)(-thumb)?$/.test(pathname))return route.abort();
          return route.fulfill({path:join(fixtures,pathname.slice(1)+'.jpg'),contentType:'image/jpeg'});
        });
        const page=await context.newPage();
        await page.goto(origin);
        await page.evaluate(async after=>{
          const {mountMedia}=await import('/media-view.mjs');
          const ref=path=>'https://talk.kakaocdn.net/'+path+'?credential=fixture&expires=1900000000&signature=fixture';
          const item=(path,w,h)=>({original:ref(path),thumbnail:ref(path+'-thumb'),width:w,height:h,
            thumbnailWidth:180,thumbnailHeight:Math.round(180*h/w)});
          const video={original:ref('clip'),width:640,height:480,durationSeconds:8};
          const fallback={...video,original:ref('not-visible')};
          const stream=document.querySelector('#stream');
          document.querySelector('#title').textContent='山間散步';
          document.querySelector('#status').textContent='已驗證版本 42';
          document.querySelector('#app').style.background='#1c2020';
          const art={search:'M9.5 3a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zm5 12 5 5',
            bookmark:'M6 3h12v18l-6-5-6 5z',calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
            settings:'M12 2l3 3 4 1 1 4 2 2-2 2-1 4-4 1-3 3-3-3-4-1-1-4-2-2 2-2 1-4 4-1zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'};
          for(const button of document.querySelectorAll('header [data-panel]')){
            button.innerHTML='<svg viewBox="0 0 24 24"><path d="'+art[button.dataset.panel]+'"/></svg>';
          }
          const add=(id,name,label,stamp)=>{
            const row=document.createElement('article');
            row.className='msg';row.id=id;
            row.innerHTML='<div class="avatar" style="background:#427069">'+name[0]+'</div><div class="body">'+
              '<div class="author">'+name+'</div><div class="line"><div class="bubble" data-message="'+id+'"><div class="media">'+label+
              '</div><div class="nativeMedia"></div></div><span class="time">'+stamp+'</span></div>'+
              '<div class="reactionRow"><span class="reactionChip">♥ 4</span><span class="reactionChip">☻ 2</span></div>'+
              (id==='album'?'<button class="thread" aria-label="討論串">↳ 3</button>':'')+'</div>';
            stream.append(row);
            return row.querySelector('.nativeMedia');
          };
          const single=add('single','小青','圖片','13:08');
          const album=add('album','山友','圖片','13:12');
          const clip=add('clip','小青','影片','13:17');
          const offscreen=add('offscreen','山友','影片','13:40');
          offscreen.closest('article').style.marginTop='110vh';
          mountMedia(single,'image',[item('single',1920,1280)],{allow:()=>true});
          mountMedia(album,'image',[item('second',1656,1242),item('portrait',960,1280)],{allow:()=>true});
          window.disposeVideo=mountMedia(clip,'video',[after?{...video,thumbnail:ref('second')}:video],{allow:()=>true});
          mountMedia(offscreen,'video',[fallback],{allow:()=>true});
        },version==='after');
        const pair=(which)=>join(output,`${engine}-${width}-${version}-${which}.png`);
        const target=(which,index=1)=>version==='after'?`開啟圖片 ${index}`:`查看原圖 ${index}`;
        const single=page.locator('#single'),album=page.locator('#album'),clip=page.locator('#clip');
        await page.waitForFunction(()=>[...document.querySelectorAll('#single img,#album img')].filter(img=>img.naturalWidth>0).length>=3);
        if(version==='after'){
          assert.equal(await page.locator('.bubble.mediaSurface').count(),4);
          assert.equal(await single.locator('.media').isVisible(),false);
          assert.equal(await album.locator('.thread').isVisible(),true);
          assert.ok(await album.locator('.mediaTile').evaluateAll(tiles=>
            Math.abs(tiles[0].getBoundingClientRect().height-tiles[1].getBoundingClientRect().height)<2));
          assert.equal(await single.locator('.time').isVisible(),true);
          assert.ok(await single.locator('.nativeMedia img').first().evaluate(img=>img.naturalWidth>=1000));
          assert.equal(await page.evaluate(()=>document.querySelector('#stream').scrollWidth>document.querySelector('#stream').clientWidth),false);
        }
        await page.screenshot({path:pair('chat'),scale:'css'});
        const open=album.getByRole('button',{name:target('album')});
        await open.click();
        const dialog=page.locator('dialog[open]');
        await page.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth>0);
        await page.screenshot({path:pair('lightbox'),scale:'css'});
        if(version==='after'){
          const count=dialog.locator('.viewerPosition');
          await page.setViewportSize({width,height:height-64});
          assert.equal(Math.round((await dialog.boundingBox()).height),height-64);
          await page.setViewportSize({width,height});
          const before=await page.locator('#stream').evaluate(el=>el.scrollTop);
          await page.keyboard.press('ArrowRight');
          assert.equal(await count.textContent(),'2 / 2');
          await page.keyboard.press('ArrowLeft');
          await dialog.locator('.photoViewerSurface').dblclick();
          assert.match(await dialog.locator('img').evaluate(img=>img.style.transform),/scale\(2.5\)/);
          await page.keyboard.press('ArrowRight');
          assert.equal(await count.textContent(),'1 / 2');
          await page.keyboard.press('0');
          await dialog.locator('.photoViewerSurface').evaluate(el=>{
            el.setPointerCapture=()=>{};
            const send=(type,pointerId,clientX,clientY)=>el.dispatchEvent(new PointerEvent(type,
              {pointerId,pointerType:'touch',clientX,clientY,button:0,bubbles:true}));
            send('pointerdown',1,170,230);send('pointerdown',2,210,230);
            send('pointermove',1,135,230);send('pointermove',2,245,230);
            send('pointerup',1,135,230);send('pointerup',2,245,230);
          });
          assert.equal(await count.textContent(),'1 / 2');
          assert.ok(await dialog.locator('img').evaluate(img=>/scale\(([\d.]+)/.exec(img.style.transform)[1]>1));
          await page.keyboard.press('0');
          await dialog.locator('.photoViewerSurface').evaluate(el=>{
            for(const [type,x] of [['pointerdown',180],['pointermove',90],['pointerup',80]])
              el.dispatchEvent(new PointerEvent(type,{pointerId:3,pointerType:'touch',clientX:x,clientY:260,button:0,bubbles:true}));
          });
          assert.equal(await count.textContent(),'2 / 2');
          await page.keyboard.press('Escape');
          await dialog.waitFor({state:'hidden'});
          await page.waitForFunction(n=>Math.abs(document.querySelector('#stream').scrollTop-n)<2,before);
        }else await dialog.getByRole('button',{name:'關閉'}).click();

        const play=clip.getByRole('button',{name:version==='after'?'播放影片':'▶ 影片'});
        await play.scrollIntoViewIfNeeded();
        await page.screenshot({path:pair('video-before'),scale:'css'});
        assert.equal(requests.includes('/clip'),false);
        assert.equal(requests.includes('/not-visible'),false);
        await play.click();
        const player=clip.locator('video');
        await player.evaluate(v=>new Promise((resolve,reject)=>{
          if(v.readyState>=2)return resolve();
          v.addEventListener('loadeddata',resolve,{once:true});
          v.addEventListener('error',()=>reject(Error('Fixture video failed')),{once:true});
        }));
        await player.evaluate(v=>v.pause());
        await player.evaluate(v=>new Promise(resolve=>{v.addEventListener('seeked',resolve,{once:true});v.currentTime=3.5;}));
        await page.screenshot({path:pair('video-playing'),scale:'css'});
        await page.evaluate(()=>window.disposeVideo());
        assert.equal(await player.count(),0);
        if(version==='after'){
          const fallback=page.locator('#offscreen .mediaTrigger');
          await fallback.scrollIntoViewIfNeeded();
          assert.equal(await fallback.locator('img').count(),0);
          assert.equal(await fallback.locator('.mediaDuration').textContent(),'0:08');
          assert.equal(requests.includes('/not-visible'),false);
          await page.locator('#offscreen').screenshot({path:pair('video-without-cover'),scale:'css'});
        }
        console.log(`${engine} ${width} ${version} passed`);
      }finally{await context.close();}
    }
  }finally{await browser.close();}
}
