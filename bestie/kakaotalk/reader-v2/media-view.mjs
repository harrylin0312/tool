import {cdnReference} from './media-reference.mjs';

const unavailable='暫時無法載入';
const expired='已過期';

function unload(element){
  if(element.tagName==='VIDEO')element.pause();
  element.removeAttribute('src');
  if(element.tagName==='VIDEO')element.load();
  element.remove();
}

export function mountMedia(container,kind,items,{allow=()=>false,now=Date.now,
    Observer=globalThis.IntersectionObserver}={}){
  const active=new Set();
  const dialog=document.createElement('dialog');
  const close=document.createElement('button');
  close.type='button';
  close.textContent='關閉';
  close.onclick=()=>dialog.close();
  const album=kind==='image'&&items.length>1;
  const originalStatus=document.createElement('span');
  originalStatus.setAttribute('role','status');
  const controls=document.createElement('div');
  controls.className='mediaDialogControls';
  const previous=document.createElement('button'),next=document.createElement('button');
  previous.type=next.type='button';
  previous.textContent='上一張';
  next.textContent='下一張';
  const position=document.createElement('span');
  controls.append(close);
  if(album)controls.append(previous,position,next);
  dialog.append(controls,originalStatus);
  dialog.addEventListener('close',()=>{
    for(const element of dialog.querySelectorAll('img,video'))remove(element);
    scheduleExpiry();
  });
  container.append(dialog);
  let blocked=false;
  let expiryTimer;
  function remove(element){
    active.delete(element);
    unload(element);
  }
  function scheduleExpiry(){
    clearTimeout(expiryTimer);
    const soonest=Math.min(...Array.from(active,element=>Number(element.dataset.expires)));
    if(!Number.isFinite(soonest))return;
    expiryTimer=setTimeout(()=>{
      for(const element of active){
        if(Number(element.dataset.expires)<=now()){
          const status=element.parentElement?.querySelector('[role=status]');
          remove(element);
          if(status)status.textContent=expired;
        }
      }
      scheduleExpiry();
    },Math.min(2**31-1,Math.max(1,soonest-now())));
  }
  function setSource(element,value,status){
    if(blocked||!allow())return false;
    const reference=cdnReference(value);
    if(!reference||reference.expires<=now()){
      status.textContent=reference?expired:unavailable;
      return false;
    }
    element.dataset.expires=reference.expires;
    element.addEventListener('error',()=>{
      status.textContent=reference.expires<=now()?expired:unavailable;
      remove(element);
      scheduleExpiry();
    },{once:true});
    element.src=reference.url;
    active.add(element);
    scheduleExpiry();
    return true;
  }
  let selected=0,touchStart=null;
  function showOriginal(index){
    if(blocked||!allow()||index<0||index>=items.length)return;
    for(const image of dialog.querySelectorAll('img'))remove(image);
    selected=index;
    originalStatus.textContent=items[index].originalExpired?expired:'';
    position.textContent=`${index+1} / ${items.length}`;
    previous.disabled=index===0;
    next.disabled=index===items.length-1;
    const image=document.createElement('img');
    image.alt='原圖 '+(index+1);
    image.referrerPolicy='no-referrer';
    if(items[index].original&&setSource(image,items[index].original,originalStatus))dialog.append(image);
    else if(!originalStatus.textContent)originalStatus.textContent=unavailable;
    if(!dialog.open)dialog.showModal();
    scheduleExpiry();
  }
  if(album){
    container.classList.add('mediaAlbum');
    previous.onclick=()=>showOriginal(selected-1);
    next.onclick=()=>showOriginal(selected+1);
    dialog.addEventListener('touchstart',event=>{
      const touch=event.touches[0];
      touchStart=event.touches.length===1&&event.target.tagName==='IMG'?[touch.clientX,touch.clientY]:null;
    },{passive:true});
    dialog.addEventListener('touchcancel',()=>{touchStart=null;});
    dialog.addEventListener('touchend',event=>{
      if(!touchStart)return;
      const touch=event.changedTouches[0];
      const dx=touch.clientX-touchStart[0],dy=touch.clientY-touchStart[1];
      touchStart=null;
      if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.25)showOriginal(selected+(dx<0?1:-1));
    },{passive:true});
  }
  const observer=Observer?new Observer(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      observer.unobserve(entry.target);
      entry.target.loadThumbnail();
    }
  }):null;
  for(const [index,item] of items.entries()){
    const row=document.createElement('div');
    const status=document.createElement('span');
    status.setAttribute('role','status');
    const button=document.createElement('button');
    button.type='button';
    button.textContent=kind==='video'?'▶ 影片':'查看原圖 '+(index+1);
    status.textContent=item.expired||item.originalExpired?expired:'';
    row.append(button,status);
    container.append(row);
    button.disabled=!item.original;
    if(kind==='video'){
      const video=document.createElement('video');
      video.controls=true;
      video.playsInline=true;
      video.preload='none';
      button.onclick=()=>{
        button.disabled=true;
        if(setSource(video,item.original,status)){
          row.append(video);
          video.play().catch(()=>{});
        }
      };
    }else{
      const thumbnail=document.createElement('img');
      thumbnail.alt='';
      thumbnail.loading='lazy';
      thumbnail.referrerPolicy='no-referrer';
      if(item.thumbnailWidth&&item.thumbnailHeight){
        thumbnail.width=item.thumbnailWidth;
        thumbnail.height=item.thumbnailHeight;
      }
      row.loadThumbnail=()=>{
        if(item.thumbnail&&setSource(thumbnail,item.thumbnail,status))row.prepend(thumbnail);
      };
      if(item.thumbnail)observer?.observe(row);
      button.onclick=()=>showOriginal(index);
    }
  }
  return ()=>{
    blocked=true;
    observer?.disconnect();
    clearTimeout(expiryTimer);
    for(const element of active)remove(element);
    if(dialog.open)dialog.close();
    container.classList.remove('mediaAlbum');
    container.replaceChildren();
  };
}
