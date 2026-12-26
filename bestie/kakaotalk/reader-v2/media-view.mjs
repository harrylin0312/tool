import {cdnReference} from './media-reference.mjs';

const unavailable='暫時無法載入';
const expired='已過期';
const paths={close:'M6 6l12 12M18 6 6 18',next:'m9 5 7 7-7 7',previous:'m15 5-7 7 7 7',
  play:'M9 5v14l11-7z',image:'M3 5h18v14H3z M3 17l6-6 4 4 3-3 5 5',video:'M3 6h13v12H3z M16 10l5-3v10l-5-3'};
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

function node(tag,className=''){
  const element=document.createElement(tag);
  element.className=className;
  return element;
}
function glyph(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[name]);
  svg.append(path);
  return svg;
}
function control(name,label,className=''){
  const button=node('button',className);
  button.type='button';
  button.setAttribute('aria-label',label);
  if(name)button.append(glyph(name));
  return button;
}

function pictureViewer(items,mountSource){
  const dialog=node('dialog','photoViewer');
  dialog.setAttribute('aria-label','圖片檢視器');
  const surface=node('div','photoViewerSurface');
  const picture=node('div','photoViewerPicture');
  const status=node('span','mediaState');
  status.setAttribute('role','status');
  picture.append(status);
  surface.append(picture);
  const chrome=node('div','photoViewerHeader');
  const close=control('close','關閉','viewerControl');
  const position=node('output','viewerPosition');
  position.setAttribute('aria-live','polite');
  chrome.append(position,close);
  const previous=control('previous','上一張','viewerControl viewerPrevious');
  const next=control('next','下一張','viewerControl viewerNext');
  previous.hidden=next.hidden=items.length<2;
  dialog.append(surface,chrome,previous,next);

  let selected=0,zoom=1,x=0,y=0,image=null,release=null,trigger=null,originTop=0,scrollport=null;
  let dragging=null,pinching=null,lastTap=null,lastTouchUp=-Infinity;
  const pointers=new Map();
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let slideOffset=0,slideMotion=null;
  function moveSlide(offset){
    slideMotion?.cancel();
    slideOffset=offset;
    picture.style.transform=offset?`translateX(${offset}px)`:'';
  }
  function settleSlide(offset){
    moveSlide(0);
    if(offset&&!reducedMotion.matches){
      slideMotion=picture.animate(
        [{transform:`translateX(${offset}px)`},{transform:'none'}],
        {duration:155,easing:'cubic-bezier(.2,.8,.25,1)'}
      );
    }
  }
  const transform=()=>{
    if(!image)return;
    const limitX=Math.max(0,(image.clientWidth*zoom-surface.clientWidth)/2);
    const limitY=Math.max(0,(image.clientHeight*zoom-surface.clientHeight)/2);
    x=clamp(x,-limitX,limitX);
    y=clamp(y,-limitY,limitY);
    image.style.transform=`translate(${x}px, ${y}px) scale(${zoom})`;
  };
  const focusZoom=(scale,cx=surface.clientWidth/2,cy=surface.clientHeight/2)=>{
    const next=clamp(scale,1,4),ratio=next/zoom;
    x=(cx-surface.clientWidth/2)*(1-ratio)+x*ratio;
    y=(cy-surface.clientHeight/2)*(1-ratio)+y*ratio;
    zoom=next;
    transform();
  };
  const local=e=>{
    const rect=surface.getBoundingClientRect();
    return {x:e.clientX-rect.left,y:e.clientY-rect.top};
  };
  function show(index,direction=0){
    if(index<0||index>=items.length)return;
    moveSlide(0);
    release?.();
    selected=index;
    zoom=1;x=0;y=0;lastTap=null;
    previous.disabled=index===0;
    next.disabled=index===items.length-1;
    position.textContent=`${index+1} / ${items.length}`;
    const item=items[index];
    status.textContent=item.expired?expired:'';
    image=node('img','viewerImage');
    image.alt=`第 ${index+1} 張照片`;
    image.draggable=false;
    image.referrerPolicy='no-referrer';
    const shownImage=image;
    image.addEventListener('load',()=>{
      if(image!==shownImage||!shownImage.isConnected)return;
      transform();
      if(direction&&!pointers.size&&zoom===1)settleSlide(direction*Math.min(48,surface.clientWidth*.12));
    });
    release=mountSource(image,item.original??item.thumbnail,status);
    if(release)picture.prepend(image);
    else if(!status.textContent)status.textContent=unavailable;
  }
  const toggleZoom=(point)=>focusZoom(zoom>1?1:2.5,point.x,point.y);
  close.onclick=()=>dialog.close();
  previous.onclick=()=>show(selected-1,-1);
  next.onclick=()=>show(selected+1,1);
  surface.addEventListener('dblclick',event=>{if(performance.now()-lastTouchUp>450)toggleZoom(local(event));});
  surface.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    const p=local(event);
    pointers.set(event.pointerId,p);
    surface.setPointerCapture(event.pointerId);
    if(pointers.size===1){
      moveSlide(0);
      dragging={start:p,last:p,pinched:false};
    }
    if(pointers.size===2){
      moveSlide(0);
      const [a,b]=pointers.values();
      pinching={distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),scale:zoom};
      dragging.pinched=true;
    }
  });
  surface.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId))return;
    const p=local(event);
    pointers.set(event.pointerId,p);
    if(pointers.size===2&&pinching){
      const [a,b]=pointers.values();
      focusZoom(pinching.scale*Math.hypot(b.x-a.x,b.y-a.y)/pinching.distance,(a.x+b.x)/2,(a.y+b.y)/2);
    }else if(pointers.size===1&&dragging&&!dragging.pinched&&zoom>1){
      x+=p.x-dragging.last.x;y+=p.y-dragging.last.y;
      transform();
      dragging.last=p;
    }else if(pointers.size===1&&dragging&&!dragging.pinched&&items.length>1){
      const dx=p.x-dragging.start.x,dy=p.y-dragging.start.y;
      const edge=dx<0?selected===items.length-1:selected===0;
      const limit=surface.clientWidth*.55;
      moveSlide(Math.abs(dx)>Math.abs(dy)*1.25?clamp(dx*(edge ? .22 : 1),-limit,limit):0);
    }
  });
  function end(event){
    if(event.pointerType==='touch')lastTouchUp=performance.now();
    if(!pointers.delete(event.pointerId)||pointers.size||!dragging)return;
    const p=local(event),dx=p.x-dragging.start.x,dy=p.y-dragging.start.y;
    let changed=false;
    if(event.type==='pointerup'&&!dragging.pinched){
      if(zoom===1&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.25){
        const direction=dx<0?1:-1;
        const index=selected+direction;
        if(index>=0&&index<items.length){
          changed=true;
          show(index,direction);
        }
      }else if(event.pointerType!=='mouse'&&Math.hypot(dx,dy)<12){
        const now=performance.now();
        if(lastTap&&now-lastTap.time<300&&Math.hypot(p.x-lastTap.x,p.y-lastTap.y)<28){
          toggleZoom(p);lastTap=null;
        }else lastTap={...p,time:now};
      }
    }
    if(!changed)settleSlide(slideOffset);
    dragging=null;pinching=null;
  }
  surface.addEventListener('pointerup',end);
  surface.addEventListener('pointercancel',end);
  surface.addEventListener('lostpointercapture',end);
  dialog.addEventListener('keydown',event=>{
    const {key}=event;
    if(key==='+'||key==='=')focusZoom(zoom+0.5);
    else if(key==='-')focusZoom(zoom-0.5);
    else if(key==='0')focusZoom(1);
    else if(key==='ArrowLeft'||key==='ArrowRight'){
      const direction=key==='ArrowLeft'?-1:1;
      if(zoom===1)show(selected+direction,direction);
      else{x+=(key==='ArrowLeft'?1:-1)*60;transform();}
    }else return;
    event.preventDefault();
    event.stopPropagation();
  });
  const resize=new ResizeObserver(transform);
  dialog.addEventListener('close',()=>{
    resize.disconnect();
    moveSlide(0);
    pointers.clear();
    dragging=null;pinching=null;
    release?.(); release=null;
    if(trigger?.isConnected){
      trigger.focus({preventScroll:true});
      if(scrollport)scrollport.scrollTop+=trigger.getBoundingClientRect().top-originTop;
    }
    trigger=null;
  });
  return {dialog,open(index,button){
    trigger=button;
    scrollport=button.closest('#stream');
    originTop=button.getBoundingClientRect().top;
    show(index);
    dialog.showModal();
    resize.observe(surface);
    close.focus({preventScroll:true});
  },dispose(){
    trigger=null;
    if(dialog.open)dialog.close();
    resize.disconnect();
    release?.();
  }};
}

export function mountMedia(container,kind,items,{allow=()=>false,now=Date.now,
    Observer=globalThis.IntersectionObserver,startupTask=()=>()=>{},rootMargin="0px"}={}){
  const active=new Map();
  const bubble=container.closest('.bubble');
  const album=kind==='image'&&items.length>1;
  const usable=items.some(item=>[item.original,item.thumbnail].some(url=>(cdnReference(url)?.expires??0)>now()));
  const initialRatio=items[0].width&&items[0].height?clamp(items[0].width/items[0].height,0.16,10):kind==='video'?16/9:4/3;
  container.classList.toggle('mediaGallery',album);
  bubble?.classList.toggle('mediaSurface',usable);
  if(usable)bubble?.style.setProperty('--media-width',Math.round(album?430:Math.min(420,510*initialRatio))+'px');

  let blocked=false,timer;
  function schedule(){
    clearTimeout(timer);
    const next=Math.min(...Array.from(active.values(),entry=>entry.expires));
    if(Number.isFinite(next))timer=setTimeout(()=>{
      for(const entry of active.values())if(entry.expires<=now())entry.fail(expired);
      schedule();
    },Math.min(2**31-1,Math.max(1,next-now())));
  }
  function mountSource(element,url,status,recover=null,onRemove=()=>{}){
    const reference=cdnReference(url);
    if(blocked||!allow()||!reference||reference.expires<=now())return null;
    const remove=()=>{
      if(!active.delete(element))return;
      element.removeEventListener('error',failed);
      if(element.tagName==='VIDEO')element.pause();
      element.removeAttribute('src');
      if(element.tagName==='VIDEO')element.load();
      element.remove();
      onRemove();
      schedule();
    };
    const fail=text=>{
      remove();
      if(!recover?.())status.textContent=text;
    };
    const failed=()=>fail(reference.expires<=now()?expired:unavailable);
    element.addEventListener('error',failed);
    active.set(element,{expires:reference.expires,fail,remove});
    element.src=reference.url;
    schedule();
    return remove;
  }

  const viewer=kind==='image'?pictureViewer(items,mountSource):null;
  const lazy=new Map();
  const observer=Observer?new Observer(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      observer.unobserve(entry.target);
      lazy.get(entry.target)?.();
      lazy.delete(entry.target);
    }
  },{threshold:0.05,rootMargin,root:rootMargin==="0px"?null:container.closest("#stream")}):null;
  let galleryRow=null,slots=0;
  for(const [index,item] of items.entries()){
    const row=node('div','mediaTile');
    const status=node('span','mediaState');
    status.setAttribute('role','status');
    const isVideo=kind==='video';
    const button=control(null,isVideo?'播放影片':`開啟圖片 ${index+1}`,'mediaTrigger');
    button.dataset.mediaTrigger='';
    const w=item.width??item.thumbnailWidth,h=item.height??item.thumbnailHeight;
    const ratio=w&&h?w/h:initialRatio;
    row.style.aspectRatio=String(ratio);
    row.append(button,status);
    if(album){
      if(slots===0){
        const remaining=items.length-index;
        slots=remaining===4?2:Math.min(3,remaining);
        galleryRow=node('div','mediaGalleryRow');
        container.append(galleryRow);
      }
      row.style.flexGrow=String(ratio);
      galleryRow.append(row);
      slots--;
    }else container.append(row);
    const valid=url=>(cdnReference(url)?.expires??0)>now();
    const canOpen=isVideo?valid(item.original):valid(item.original)||valid(item.thumbnail);
    button.disabled=!canOpen;
    if(!canOpen){
      const icon=glyph(isVideo?'video':'image');
      status.append(icon,document.createTextNode(item.expired||item.originalExpired?expired:unavailable));
      row.classList.add('mediaUnavailable');
      continue;
    }
    const loadImage=(url,recover=null)=>{
      const image=node('img','mediaTileImage');
      image.alt='';
      image.draggable=false;
      image.referrerPolicy='no-referrer';
      let dispose;
      const settle=startupTask(row,()=>{
        dispose?.();
        if(!button.querySelector('img')&&!isVideo)status.textContent=unavailable;
      });
      image.addEventListener('load',settle,{once:true});
      dispose=mountSource(image,url,status,recover,settle);
      if(!dispose){settle();return null;}
      button.prepend(image);
      return {image,dispose};
    };
    if(isVideo){
      const mark=node('span','mediaPlayMark');
      mark.append(glyph('play'));
      button.append(mark);
      if(item.durationSeconds){
        const seconds=item.durationSeconds;
        const badge=node('span','mediaDuration');
        badge.textContent=seconds>=3600?`${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`:
          `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
        button.append(badge);
      }
      if(valid(item.thumbnail))lazy.set(row,()=>loadImage(item.thumbnail,()=>true));
      button.onclick=()=>{
        const video=node('video','mediaPlayer');
        video.controls=true;video.playsInline=true;video.preload='none';
        if(!mountSource(video,item.original,status,()=>{button.hidden=false;return false;})){
          status.textContent=expired;return;
        }
        button.hidden=true;
        row.append(video);
        video.play().catch(()=>{});
      };
    }else{
      button.onclick=()=>{if(allow())viewer.open(index,button);};
      lazy.set(row,()=>{
        const dpr=Math.min(devicePixelRatio||1,2.5);
        const width=Math.min(row.clientWidth*dpr,item.width??Infinity);
        const height=Math.min(row.clientHeight*dpr,item.height??Infinity);
        const thumbOK=valid(item.thumbnail),originalOK=valid(item.original);
        const known=item.thumbnailWidth&&item.thumbnailHeight;
        if(originalOK&&(!thumbOK||known&&(item.thumbnailWidth<width*0.85||item.thumbnailHeight<height*0.85))){
          loadImage(item.original,()=>thumbOK&&Boolean(loadImage(item.thumbnail)));return;
        }
        if(thumbOK){
          const thumbnail=loadImage(item.thumbnail,()=>originalOK&&Boolean(loadImage(item.original)));
          if(thumbnail&&originalOK&&!known)thumbnail.image.addEventListener('load',()=>{
            if(thumbnail.image.naturalWidth<width*0.85||thumbnail.image.naturalHeight<height*0.85){
              const full=loadImage(item.original,()=>{status.textContent='';return true;});
              full?.image.addEventListener('load',thumbnail.dispose,{once:true});
            }
          },{once:true});
        }
      });
    }
    if(lazy.has(row)&&observer)observer.observe(row);
  }
  if(!observer)for(const load of lazy.values())load();
  if(viewer)container.append(viewer.dialog);
  return ()=>{
    blocked=true;observer?.disconnect();viewer?.dispose();
    for(const entry of active.values())entry.remove();
    clearTimeout(timer);
    bubble?.classList.remove('mediaSurface');
    bubble?.style.removeProperty('--media-width');
    container.classList.remove('mediaGallery');
    container.replaceChildren();
  };
}
