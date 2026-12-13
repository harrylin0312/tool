export const ranges=Object.freeze({
  blend:['背景色彩融合',0,100,90],
  saturation:['色彩飽和度',0,100,70],
  toolbar:['頂部工具列不透明度',0,100,90],
  bubble:['訊息氣泡不透明度',0,100,90],
  reaction:['Reaction 膠囊不透明度',0,100,70],
  thread:['回覆串按鈕不透明度',0,100,80],
  notice:['日期與系統通知不透明度',0,100,50],
  floating:['其他浮動按鈕不透明度',0,100,50],
  panel:['面板不透明度',0,100,99],
  shade:['背景遮罩深度',0,80,0],
  blur:['磨砂模糊',0,16,0,'px'],
  wallpaperBlur:['背景圖片模糊',0,20,0,'px'],
});

export const defaults=Object.freeze({
  schemaVersion:1,rules:'background-palette-v1',adaptive:true,tone:'auto',protectContrast:false,
  ...Object.fromEntries(Object.entries(ranges).map(([key,[,,,initial]])=>[key,initial])),
});

export function readAppearance(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||
     Object.keys(value).length!==Object.keys(defaults).length||
     !Object.keys(defaults).every(key=>Object.hasOwn(value,key))||
     value.schemaVersion!==1||value.rules!==defaults.rules||
     !['auto','light','dark'].includes(value.tone)||
     typeof value.adaptive!=='boolean'||typeof value.protectContrast!=='boolean'||
     !Object.entries(ranges).every(([key,[,min,max]])=>
       Number.isInteger(value[key])&&value[key]>=min&&value[key]<=max)){
    throw Error('外觀設定格式或數值不符');
  }
  return Object.fromEntries(Object.keys(defaults).map(key=>[key,value[key]]));
}

const mix=(from,to,amount)=>from.map((channel,index)=>channel+(to[index]-channel)*amount);
const luminance=rgb=>rgb.reduce((total,channel,index)=>{
  const value=channel/255;
  return total+[.2126,.7152,.0722][index]*(value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
},0);
const black=[0,0,0],white=[255,255,255];
const color=(rgb,alpha=1)=>'rgba('+rgb.map(Math.round).join(',')+','+alpha+')';
const contrast=(a,b)=>{
  const first=luminance(a),second=luminance(b);
  return (Math.max(first,second)+.05)/(Math.min(first,second)+.05);
};

export function analyzePixels(pixels,base){
  const buckets=new Map();
  const total=[0,0,0];
  for(let offset=0;offset<pixels.length;offset+=4){
    const rgb=mix(base,[pixels[offset],pixels[offset+1],pixels[offset+2]],pixels[offset+3]/255);
    const [red,green,blue]=rgb;
    const high=Math.max(...rgb),delta=high-Math.min(...rgb);
    for(let channel=0;channel<3;channel++)total[channel]+=rgb[channel];
    if(delta<14)continue;
    const angle=high===red?(green-blue)/delta:high===green?2+(blue-red)/delta:4+(red-green)/delta;
    const key=Math.floor(((angle+6)%6)*2);
    if(!buckets.has(key))buckets.set(key,{score:0,total:[0,0,0]});
    const bucket=buckets.get(key),weight=delta/255;
    bucket.score+=weight;
    for(let channel=0;channel<3;channel++)bucket.total[channel]+=rgb[channel]*weight;
  }
  const average=total.map(value=>value*4/pixels.length);
  const dominant=[...buckets.values()].sort((a,b)=>b.score-a.score)[0];
  return {average,accent:dominant?dominant.total.map(value=>value/dominant.score):average};
}

export function palette(sample,options,systemDark){
  const shade=options.shade/100;
  const dark=options.tone==='dark'||(options.tone==='auto'&&
    (options.adaptive?luminance(mix(sample.average,black,shade))<.31:systemDark));
  const foreground=dark?[249,248,247]:[23,22,22];
  const secondary=dark?[220,217,215]:[50,48,48];
  const opposite=dark?mix(white,black,shade):black;
  const levels=dark?{toolbar:24,bubble:34,reaction:23,thread:33,notice:29,floating:39,panel:27}:
    {toolbar:249,bubble:248,reaction:249,thread:246,notice:246,floating:247,panel:249};
  const chroma=mix(Array(3).fill(sample.accent.reduce((sum,value)=>sum+value,0)/3),sample.accent,options.saturation/100);
  const blend=options.adaptive?options.blend/100:0;
  const tint=level=>mix(Array(3).fill(level),chroma,dark?blend*.23:blend*.19);
  const effective={};
  const tokens={
    text:color(foreground),secondary:color(secondary),
    border:color(foreground,.24),divider:color(foreground,.18),
    control:color(tint(dark?52:236)),accent:color(mix(foreground,chroma,blend*.12)),
    base:color(tint(dark?18:248)),shade:color(black,shade),blur:options.blur+'px',
  };
  for(const [key,level] of Object.entries(levels)){
    const rgb=tint(level);
    let opacity=options[key]/100;
    if(options.protectContrast){
      while(opacity<1&&contrast(secondary,mix(opposite,rgb,opacity))<4.55){
        opacity=Math.min(1,Math.round(opacity*100+1)/100);
      }
    }
    effective[key]=Math.round(opacity*100);
    tokens[key]=color(rgb,opacity);
  }
  tokens.metadata=options.protectContrast?color(dark?black:white,dark?.78:.87):'transparent';
  tokens.metadataText=color(options.protectContrast?foreground:secondary);
  return {tone:dark?'dark':'light',tokens,effective};
}

export const solidSample=value=>{
  const rgb=/^#[0-9a-f]{6}$/i.test(value)
    ?value.slice(1).match(/../g).map(channel=>parseInt(channel,16)):[22,22,22];
  return {average:rgb,accent:rgb};
};

export function createWallpaperSampler(){
  const cache=new Map();
  let customSource=null;
  return (url,color)=>{
    const fallback=solidSample(color);
    if(!url)return Promise.resolve(fallback);
    const key=url+'|'+color;
    if(url.startsWith('blob:')&&key!==customSource){
      cache.delete(customSource);
      customSource=key;
    }
    if(!cache.has(key)){
      if(cache.size>=24)cache.delete(cache.keys().next().value);
      cache.set(key,new Promise(resolve=>{
        const image=new Image();
        const fail=()=>{cache.delete(key);resolve(fallback);};
        image.onerror=fail;
        image.onload=()=>{
          try{
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=48;
            const context=canvas.getContext('2d',{willReadFrequently:true});
            context.drawImage(image,0,0,48,48);
            resolve(analyzePixels(context.getImageData(0,0,48,48).data,fallback.average));
          }catch{fail();}
        };
        image.src=url;
      }));
    }
    return cache.get(key);
  };
}

const generalRanges=['bubble','reaction','shade','wallpaperBlur'];
function rangeControls(keys){
  return keys.map(key=>{
    const [label,min,max]=ranges[key];
    return `<label class="setting">
      <span class="settingText">${label}<output data-value="${key}" aria-hidden="true"></output></span>
      <input type="range" aria-label="${label}" name="${key}" min="${min}" max="${max}" step="1">
    </label>`;
  }).join('');
}

export function mountAppearanceSettings(container,{options,toneField,advanced,preview,onPreview,onChange,onCopy}){
  const panel=container.closest('.panel');
  container.innerHTML=`
    <h2>外觀與自適應配色</h2>
    <button type="button" class="action" data-preview aria-pressed="${preview}">${preview?'關閉即時預覽':'即時預覽聊天室'}</button>
    <label class="setting">自適應配色 <input type="checkbox" name="adaptive"></label>
    ${rangeControls(generalRanges)}
    <details class="appearanceAdvanced"${advanced?' open':''}>
    <summary class="setting">進階外觀設定</summary>
    ${rangeControls(Object.keys(ranges).filter(key=>!generalRanges.includes(key)))}
    <label class="setting">自動文字對比度保護 <input type="checkbox" name="protectContrast"></label>
    <div class="appearanceActions">
      <button type="button" class="action" data-export>輸出設定</button>
      <button type="button" class="action" data-import>匯入設定</button>
    </div>
    <div data-import-box hidden>
      <textarea class="field" aria-label="外觀設定 JSON" placeholder="貼上外觀設定 JSON" rows="4" maxlength="4096" spellcheck="false"></textarea>
      <button type="button" class="action" data-apply>套用外觀設定</button>
    </div>
    </details>
    <button type="button" class="action" data-reset>恢復預設外觀設定</button>
    <div class="note" role="status"></div>`;
  const field=key=>container.querySelector('[name="'+key+'"]');
  const status=container.querySelector('[role=status]');
  let current=options;
  let drag=null;
  function finishDrag(){
    if(!drag)return;
    drag.events.abort();
    drag.row.classList.remove('appearanceDragControl');
    panel.classList.remove('appearanceHolding');
    drag=null;
  }
  container.addEventListener('pointerdown',event=>{
    const range=event.target.closest('input[type=range]');
    if(!range||event.button!==0||!event.isPrimary||drag)return;
    const row=range.closest('.setting');
    const events=new AbortController();
    const options={capture:true,signal:events.signal};
    const finishPointer=end=>{if(end.pointerId===event.pointerId)finishDrag();};
    drag={events,row};
    row.classList.add('appearanceDragControl');
    panel.classList.add('appearanceHolding');
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      window.addEventListener(type,finishPointer,options);
    }
    window.addEventListener('pointermove',move=>{
      if(move.pointerId===event.pointerId&&move.pointerType==='mouse'&&!(move.buttons&1))finishDrag();
    },options);
    window.addEventListener('blur',finishDrag,{signal:events.signal});
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)finishDrag();
    },options);
  });
  function update(next,effective){
    current=next;
    for(const key of ['adaptive','protectContrast'])field(key).checked=next[key];
    toneField.value=next.tone;
    for(const [key,[,,,,unit='%']] of Object.entries(ranges)){
      const input=field(key);
      if(input.valueAsNumber!==next[key])input.value=next[key];
      const configured=next[key]+unit;
      const protectedValue=effective?.[key];
      container.querySelector('[data-value="'+key+'"]').textContent=protectedValue>next[key]
        ?configured+' · 對比保護 '+protectedValue+unit:configured;
    }
  }
  container.addEventListener('input',event=>{
    const input=event.target,key=input.name;
    if(!Object.hasOwn(current,key))return;
    const value=input.type==='checkbox'?input.checked:input.type==='range'?input.valueAsNumber:input.value;
    status.textContent='';
    onChange(readAppearance({...current,[key]:value}));
  });
  toneField.onchange=()=>onChange(readAppearance({...current,tone:toneField.value}));
  const previewButton=container.querySelector('[data-preview]');
  previewButton.onclick=()=>{
    preview=!preview;
    previewButton.textContent=preview?'關閉即時預覽':'即時預覽聊天室';
    previewButton.setAttribute('aria-pressed',String(preview));
    onPreview(preview);
  };
  const importBox=container.querySelector('[data-import-box]');
  const textarea=importBox.querySelector('textarea');
  container.querySelector('[data-export]').onclick=()=>onCopy(JSON.stringify(current,null,2));
  container.querySelector('[data-import]').onclick=()=>{
    importBox.hidden=!importBox.hidden;
    if(!importBox.hidden)textarea.focus();
  };
  container.querySelector('[data-apply]').onclick=()=>{
    try{
      const next=readAppearance(JSON.parse(textarea.value));
      onChange(next);
      textarea.value='';
      importBox.hidden=true;
      status.textContent='已套用外觀設定';
    }catch{status.textContent='外觀設定 JSON 格式或數值不符';}
  };
  container.querySelector('[data-reset]').onclick=()=>{
    onChange({...defaults});
    status.textContent='已恢復預設外觀設定';
  };
  update(options);
  return {update,finishDrag};
}
