import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sealAsset,sealAssetManifest} from '../media-assets.mjs';
import {sha} from '../../snapshot-v2/protocol.mjs';

const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const fixture='https://reader.example/';
const base='https://talk.kakaocdn.net/';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const mediaCSS=html.slice(html.indexOf('#app .bubble.mediaSurface'),html.indexOf('.nativeAssets:empty'));
const fixtures=mkdtempSync(join(tmpdir(),'reader-media-fixture-'));
try{
  const video=join(fixtures,'test.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=12','-t','3',
    '-c:v','libx264','-movflags','+faststart',video],{stdio:'ignore'});
  const videoBytes=readFileSync(video);
  const animated=join(fixtures,'test.webp');
  const framesInput=['red','blue','green'].map(color=>{
    const frame=join(fixtures,color+'.png');
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color='+color+':s=96x64',
      '-frames:v','1',frame],{stdio:'ignore'});
    return frame;
  });
  execFileSync('img2webp',['-loop','0','-d','260',...framesInput,'-o',animated],{stdio:'ignore'});
  const scope='synthetic',secret='a'.repeat(64),mime='image/webp',code='4449906.emot_007';
  const asset=await sealAsset(readFileSync(animated),{scope,secret,mime}),assetHash=await sha(asset);
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const spki=new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey));
  const sealed=await sealAssetManifest([[code,mime,assetHash,asset.length]],{scope,privateKey:pair.privateKey});
  const png=readFileSync(framesInput[0]);
  const engines={chromium,webkit};
  const selected=process.env.BROWSER_ENGINE?[process.env.BROWSER_ENGINE]:Object.keys(engines);
  for(const name of selected){
    const engine=engines[name];
    assert.ok(engine,'Expected chromium or webkit');
    const executablePath=engine===chromium?process.env.CHROMIUM_EXECUTABLE:undefined;
    const browser=await engine.launch({executablePath});
    try{
      const context=await browser.newContext({viewport:{width:390,height:844}});
      const requests=[];
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.protocol==='blob:')return route.continue();
        if(url.origin===new URL(fixture).origin){
          if(url.pathname==='/')return route.fulfill({
            headers:{'content-type':'text/html','referrer-policy':'no-referrer',
              'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob: "+base+"; media-src "+base},
            body:'<meta name="viewport" content="width=device-width"><style>'+mediaCSS+'</style><main id="controls"></main>'});
          if(['/media-view.mjs','/media-reference.mjs','/media-assets.mjs'].includes(url.pathname))return route.fulfill({
            contentType:'text/javascript',body:readFileSync(new URL('..'+url.pathname,import.meta.url))});
          if(url.pathname==='/snapshot-v2/protocol.mjs')return route.fulfill({
            contentType:'text/javascript',body:readFileSync(new URL('../../snapshot-v2/protocol.mjs',import.meta.url))});
          if(url.pathname==='/objects/'+assetHash){
            requests.push('/static');
            return route.fulfill({contentType:'application/octet-stream',body:Buffer.from(asset)});
          }
          return route.abort();
        }
        if(url.origin!==new URL(base).origin)return route.abort();
        assert.equal(request.headers().referer,undefined);
        requests.push(url.pathname);
        if(url.pathname!=='/clip')return route.fulfill({contentType:'image/png',body:png});
        const range=request.headers().range?.match(/^bytes=(\d+)-(\d*)$/);
        if(!range)return route.fulfill({contentType:'video/mp4',body:videoBytes,headers:{'accept-ranges':'bytes'}});
        const start=Number(range[1]);
        const end=range[2]?Math.min(Number(range[2]),videoBytes.length-1):videoBytes.length-1;
        return route.fulfill({status:206,contentType:'video/mp4',body:videoBytes.subarray(start,end+1),
          headers:{'accept-ranges':'bytes','content-range':'bytes '+start+'-'+end+'/'+videoBytes.length}});
      });
      const page=await context.newPage();
      await page.goto(fixture);
      await page.evaluate(async base=>{
        const {mountMedia}=await import('/media-view.mjs');
        const {approvedMedia}=await import('/media-reference.mjs');
        const url=path=>base+path+'?credential=synthetic&expires=1900000000&signature=synthetic';
        const expired=base+'expired?credential=synthetic&expires=1700000000&signature=synthetic';
        const controls=document.querySelector('#controls');
        const mount=(kind,raw)=>{
          const node=document.createElement('section');
          controls.append(node);
          return mountMedia(node,kind,approvedMedia(kind,raw),{allow:()=>true});
        };
        window.cleanImage=mount('image',{imageUrls:[url('first'),url('second')],thumbnailUrls:[url('thumb1'),url('thumb2')],thumbnailWidths:[640,640],thumbnailHeights:[480,480]});
        window.cleanVideo=mount('video',{url:url('clip')});
        mount('image',{url:expired});
      },base);
      await page.waitForFunction(()=>document.querySelectorAll('section:first-child img[src]').length===2);
      assert.ok(!requests.includes('/first')&&!requests.includes('/second')&&!requests.includes('/clip')&&!requests.includes('/expired'));
      assert.deepEqual(await page.locator('section:first-child img').evaluateAll(imgs=>imgs.map(im=>new URL(im.src).pathname)),['/thumb1','/thumb2']);
      assert.equal(await page.getByText('已過期',{exact:true}).count(),1);
      await page.getByRole('button',{name:'開啟圖片 2'}).click();
      await page.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth>0);
      assert.ok(requests.includes('/second'));
      await page.getByRole('button',{name:'關閉'}).click();
      await page.getByRole('button',{name:'播放影片'}).click();
      await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2);
      assert.ok(await page.locator('video').evaluate(async v=>{
        v.pause();
        return new Promise(resolve=>{v.onseeked=()=>resolve(v.currentTime>1);v.currentTime=1.6;});
      }));
      await page.evaluate(()=>{window.cleanVideo();window.cleanImage();});
      assert.equal(await page.locator('video,img').count(),0);
      assert.equal(requests.includes('/static'),false);
      await page.evaluate(async data=>{
        const {openAssetLibrary,mountAsset}=await import('/media-assets.mjs');
        const publisher=await crypto.subtle.importKey('spki',new Uint8Array(data.spki),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
        const library=await openAssetLibrary({origin:location.origin,scope:data.scope,secret:data.secret,publisher,
          manifest:new Uint8Array(data.manifest),signature:new Uint8Array(data.signature),expectedManifest:data.hash});
        const section=document.createElement('div');
        section.id='asset';
        section.textContent='貼圖';
        document.querySelector('main').prepend(section);
        window.verifyAsset=()=>library.get(data.code).then(b=>[b.size,b.type]).catch(e=>[e.name,e.message]);
        window.disposeAsset=mountAsset(section,data.code,library,{allow:()=>true});
      },{scope,secret,code,spki:[...spki],hash:sealed.hash,manifest:[...sealed.manifest],
        signature:[...new Uint8Array(sealed.signature)]});
      const image=page.locator('#asset img');
      await page.locator('#asset').scrollIntoViewIfNeeded();
      await image.waitFor({timeout:7000}).catch(async error=>{console.log(engine.name(),requests,await page.evaluate(()=>window.verifyAsset()));throw error;});
      const frames=new Set();
      for(let i=0;i<5;i++){
        frames.add((await image.screenshot()).toString('base64'));
        await new Promise(resolve=>setTimeout(resolve,180));
      }
      assert.ok(frames.size>1);
      assert.equal(requests.filter(value=>value==='/static').length,1);
      await page.evaluate(()=>window.disposeAsset());
      assert.equal(await page.locator('#asset').textContent(),'貼圖');
      console.log(engine.name()+': thumbnails/order/original/expiry/video seek/unload/asset animation passed');
    }finally{await browser.close();}
  }
}finally{rmSync(fixtures,{recursive:true,force:true});}
