import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {exerciseLocalAnimations,exerciseReaderAnimations} from './local-animation-browser.mjs';

const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const fixture='https://reader.example/';
const base='https://talk.kakaocdn.net/';
const assetOrigin='https://assets.example';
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
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color='+color+":s=96x64,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,12),0,255)'",
      '-frames:v','1',frame],{stdio:'ignore'});
    return frame;
  });
  execFileSync('img2webp',['-loop','4','-d','260',...framesInput,'-o',animated],{stdio:'ignore'});
  const scope='b'.repeat(32),secret='a'.repeat(64),code='4448071.emot_003',reaction='1400731_001';
  const realAssets=process.env.LOCAL_ANIMATION_DIR?[
    ['4448071.emot_003',24,2136,360],['4449906.emot_007',20,1800,360],
    ['1400731_001',18,2142,180],['1400731_002',18,1800,180],
  ].map(([code,frames,duration,width])=>({code,frames,duration,width,file:join(process.env.LOCAL_ANIMATION_DIR,code+'.webp')})):[];
  const alias='9999999_001';
  const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const spki=pair.publicKey.export({format:'der',type:'spki'});
  const plan=join(fixtures,'plan.json'),trust=join(fixtures,'trust.json'),pem=join(fixtures,'key.pem'),readerKey=join(fixtures,'reader.key');
  const assets=realAssets.length?[...realAssets.map(({code,file})=>({code,file})),{code:alias,file:realAssets[0].file}]:
    [{code,file:animated},{code:reaction,file:animated}];
  writeFileSync(plan,JSON.stringify({assets,
    stickers:{['message_'+'9'.repeat(64)]:code}}));
  const generation='c'.repeat(32);
  writeFileSync(trust,JSON.stringify({dataset:scope,spki:spki.toString('hex'),
    digest:'d'.repeat(64),generation,revision:'1',end:'1',transitions:[{generation,revision:'1'}]}));
  writeFileSync(pem,pair.privateKey.export({format:'pem',type:'pkcs8'}));
  writeFileSync(readerKey,secret);
  const packaged=join(fixtures,'pack');
  const packer=fileURLToPath(new URL('../../public-platform/package-media-assets.mjs',import.meta.url));
  const packed=JSON.parse(execFileSync(process.execPath,[packer,plan,trust,pem,readerKey,packaged,new URL(fixture).origin,assetOrigin]));
  assert.equal(packed.objects,realAssets.length||1);
  if(realAssets.length){
    for(const [index,{frames,duration,width}] of realAssets.entries()){
      const asset=packed.assets[index];
      assert.deepEqual([asset.width,asset.height,asset.frames,asset.loop],[width,width,frames,4]);
      assert.ok(asset.frameMetadata.every(frame=>frame.alpha));
      assert.equal(asset.frameMetadata.reduce((total,frame)=>total+frame.duration,0),duration);
    }
  }else assert.ok(packed.assets.every(a=>a.frames===3&&a.loop===4&&a.width===96&&a.height===64&&
    a.frameMetadata.every(f=>f.alpha&&f.duration===260)));
  const configPath=join(packaged,'reader-config.json');
  const config=JSON.parse(readFileSync(configPath,'utf8'));
  const reusedOutput=join(fixtures,'reused');
  const reused=JSON.parse(execFileSync(process.execPath,[packer,plan,trust,pem,readerKey,reusedOutput,new URL(fixture).origin,assetOrigin],
    {env:{...process.env,KAKAO_MEDIA_PREVIOUS_PACKAGE:packaged}}));
  assert.equal(reused.objects,packed.objects);
  assert.ok(reused.assets.every(asset=>asset.reused));
  const reusedConfig=JSON.parse(readFileSync(join(reusedOutput,'reader-config.json'),'utf8'));
  assert.equal(reusedConfig.expectedManifest,config.expectedManifest,'repack must retain every unchanged object digest');
  if(!realAssets.length){
    const changedWebP=join(fixtures,'changed.webp'),changedPlan=join(fixtures,'changed-plan.json');
    execFileSync('img2webp',['-loop','3','-d','260',...framesInput,'-o',changedWebP],{stdio:'ignore'});
    writeFileSync(changedPlan,JSON.stringify({assets:[{code,file:changedWebP},{code:reaction,file:animated}]}));
    const changed=JSON.parse(execFileSync(process.execPath,[packer,changedPlan,trust,pem,readerKey,join(fixtures,'changed'),
      new URL(fixture).origin,assetOrigin],{env:{...process.env,KAKAO_MEDIA_PREVIOUS_PACKAGE:packaged}}));
    assert.equal(changed.objects,2);
    assert.deepEqual(changed.assets.map(asset=>asset.reused),[false,true]);
  }
  const product=fileURLToPath(new URL('../../',import.meta.url));
  const front=join(fixtures,'front');
  const packageReader=fileURLToPath(new URL('../../public-platform/package-reader.mjs',import.meta.url));
  execFileSync(process.execPath,[packageReader,product,trust,front,new URL(fixture).origin,
    'https://live.example','https://backup.example/data/','--root','--cloud-distribution','--reactions'],
    {env:{...process.env,KAKAO_MEDIA_ASSET_CONFIG:configPath}});
  const packagedHtml=readFileSync(join(front,'index.html'),'utf8');
  assert.match(packagedHtml,/connect-src[^;]* https:\/\/assets\.example;/);
  const frontConfig=JSON.parse(readFileSync(join(front,'live-settings.mjs'),'utf8').trim().match(/^export default (.+);$/)[1]);
  assert.deepEqual(frontConfig.mediaAssets,config);
  assert.equal(frontConfig.reactions,true);
  const assetObjects=new Map(JSON.parse(Buffer.from(config.manifest).toString('utf8')).map(([, , hash])=>{
    const path='/objects/'+hash;
    return [path,readFileSync(join(packaged,'site',path))];
  }));
  const assetHeaders=readFileSync(join(packaged,'site/_headers'),'utf8');
  assert.match(assetHeaders,/Access-Control-Allow-Origin: https:\/\/reader\.example/);
  const png=readFileSync(framesInput[0]);
  const readerFixture=join(fixtures,'reader-fixture');
  execFileSync(process.execPath,[join(product,'public-platform/package-fixture.mjs'),product,readerFixture,
    new URL(fixture).origin,'https://live.example','https://backup.example/data/'],
    {env:{...process.env,KAKAO_TEST_LOCAL_ANIMATION_PLAN:plan,KAKAO_TEST_CLOUD_DATASET:scope,KAKAO_TEST_REACTIONS:'1',KAKAO_TEST_ENTRY_MEDIA:'1'}});
  const engines={chromium,webkit};
  const selected=process.env.BROWSER_ENGINE?[process.env.BROWSER_ENGINE]:Object.keys(engines);
  for(const name of selected){
    const engine=engines[name];
    assert.ok(engine,'Expected chromium or webkit');
    const executablePath=engine===chromium?process.env.CHROMIUM_EXECUTABLE:undefined;
    const browser=await engine.launch({executablePath});
    try{
      await exerciseReaderAnimations(browser,readerFixture);
      const context=await browser.newContext({viewport:{width:390,height:844}});
      const requests=[];
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.protocol==='blob:')return route.continue();
        if(url.origin===new URL(fixture).origin){
          if(url.pathname==='/')return route.fulfill({
            headers:{'content-type':'text/html','referrer-policy':'no-referrer',
              'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' blob: "+assetOrigin+"; img-src blob: "+base+"; media-src "+base},
            body:'<meta name="viewport" content="width=device-width"><style>'+mediaCSS+'</style><main id="controls"></main>'});
          if(['/media-view.mjs','/media-reference.mjs','/media-assets.mjs'].includes(url.pathname))return route.fulfill({
            contentType:'text/javascript',body:readFileSync(new URL('..'+url.pathname,import.meta.url))});
          if(url.pathname==='/snapshot-v2/protocol.mjs')return route.fulfill({
            contentType:'text/javascript',body:readFileSync(new URL('../../snapshot-v2/protocol.mjs',import.meta.url))});
          return route.abort();
        }
        if(url.origin===assetOrigin&&assetObjects.has(url.pathname)){
          requests.push('/static');
          assert.equal(request.headers().referer,undefined);
          assert.equal(request.headers().origin,new URL(fixture).origin);
          return route.fulfill({headers:{'access-control-allow-origin':new URL(fixture).origin,
            'content-type':'application/octet-stream'},body:assetObjects.get(url.pathname)});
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
      if(realAssets.length){
        await exerciseLocalAnimations(page,{...config,scope,secret,spki:[...spki],codes:realAssets.map(({code})=>code),alias,
          width:realAssets.map(({width})=>width)},requests);
        console.log(engine.name()+': 4 local animations, 80 source frames, alpha, finite playback, ciphertext cache and final lease release passed');
        continue;
      }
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
      assert.ok(!requests.includes('/first'));
      const surface=page.locator('dialog[open] .photoViewerSurface');
      const picture=page.locator('dialog[open] .photoViewerPicture');
      const bounds=await surface.boundingBox();
      const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+20,y);
      assert.match(await picture.evaluate(node=>node.style.transform),/translateX\(20px\)/);
      await page.mouse.up();
      await page.waitForFunction(()=>!document.querySelector('dialog[open] .photoViewerPicture').getAnimations().length);
      assert.equal(await page.locator('dialog[open] .viewerPosition').textContent(),'2 / 2');
      assert.equal(await picture.evaluate(node=>node.style.transform),'');
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+75,y,{steps:4});
      await page.mouse.up();
      await page.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth>0);
      assert.equal(await page.locator('dialog[open] .viewerPosition').textContent(),'1 / 2');
      assert.ok(requests.includes('/first'));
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
        const library=await openAssetLibrary({origin:data.origin,scope:data.scope,secret:data.secret,publisher,
          manifest:new Uint8Array(data.manifest),signature:new Uint8Array(data.signature),expectedManifest:data.expectedManifest});
        const wrap=document.createElement('section');
        const spacer=document.createElement('div');
        spacer.style.height='2000px';
        const sticker=document.createElement('div');
        sticker.id='asset';
        wrap.id='animated-pair';
        const reaction=document.createElement('div');
        reaction.id='reaction';
        reaction.textContent='反應';
        wrap.append(sticker,reaction);
        document.querySelector('main').replaceChildren(spacer,wrap);
        window.verifyAsset=()=>library.get(data.code).then(b=>[b.size,b.type]).catch(e=>[e.name,e.message]);
        const mountSticker=()=>mountAsset(sticker,data.code,library,{target:wrap,alt:'貼圖',allow:()=>true});
        window.disposeAsset=mountSticker();
        window.disposeReaction=mountAsset(reaction,data.reaction,library,{allow:()=>true});
        window.remount=mountSticker;
        window.mountUnreadable=async()=>{
          const denied=await openAssetLibrary({origin:data.origin,scope:data.scope,secret:'f'.repeat(64),publisher,
            manifest:new Uint8Array(data.manifest),signature:new Uint8Array(data.signature),expectedManifest:data.expectedManifest});
          window.disposeAsset=mountAsset(sticker,data.code,denied,{target:wrap,alt:'貼圖',allow:()=>true,
            onUnavailable:()=>{sticker.dataset.unavailable='yes';}});
        };
      },{...config,scope,secret,code,reaction,spki:[...spki]});
      assert.equal(requests.filter(value=>value==='/static').length,0);
      const image=page.locator('#asset img');
      await page.locator('#animated-pair').scrollIntoViewIfNeeded();
      await image.waitFor({timeout:7000}).catch(async error=>{console.log(engine.name(),requests,await page.evaluate(()=>window.verifyAsset()));throw error;});
      const frames=new Set();
      for(let i=0;i<5;i++){
        frames.add((await image.screenshot()).toString('base64'));
        await new Promise(resolve=>setTimeout(resolve,180));
      }
      assert.ok(frames.size>1);
      const reactionImage=page.locator('#reaction img');
      await reactionImage.waitFor();
      const [stickerURL,reactionURL]=await Promise.all([image.getAttribute('src'),reactionImage.getAttribute('src')]);
      assert.equal(stickerURL,reactionURL);
      assert.equal(await page.evaluate(async url=>(await fetch(url)).ok,stickerURL),true);
      assert.equal(await image.evaluate(im=>{
        const canvas=document.createElement('canvas');
        canvas.width=im.naturalWidth;canvas.height=im.naturalHeight;
        const ctx=canvas.getContext('2d');ctx.drawImage(im,0,0);
        return ctx.getImageData(2,2,1,1).data[3];
      }),0);
      assert.equal(requests.filter(value=>value==='/static').length,1);
      await page.evaluate(()=>window.disposeAsset());
      assert.equal(await page.locator('#asset').textContent(),'');
      assert.equal(await reactionImage.evaluate(im=>im.complete&&im.naturalWidth>0),true);
      await page.evaluate(()=>window.disposeReaction());
      assert.equal(await page.evaluate(async url=>{
        try{await fetch(url);return false;}catch{return true;}
      },stickerURL),true);
      await page.evaluate(()=>{window.disposeAsset=window.remount();});
      await image.waitFor();
      assert.equal(requests.filter(value=>value==='/static').length,1);
      await page.evaluate(async()=>{window.disposeAsset();await window.mountUnreadable();});
      await page.waitForFunction(()=>document.querySelector('#asset').dataset.unavailable==='yes');
      assert.equal(await page.locator('#asset img').count(),0);
      assert.equal(requests.filter(value=>value==='/static').length,1);
      await page.evaluate(()=>window.disposeAsset());
      console.log(engine.name()+': signed cross-origin animated sticker/reaction, alpha, lazy load, shared URL and encrypted cache passed');
    }finally{await browser.close();}
  }
}finally{rmSync(fixtures,{recursive:true,force:true});}
