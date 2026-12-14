// Capability URLs must stay in memory and inside authenticated ciphertext.
const CDN='https://talk.kakaocdn.net';
export const MAX_MEDIA_ITEMS=30;

export function cdnReference(value){
  if(typeof value!=='string'||value.length>2048||!/^[\x21-\x7e]+$/.test(value)||value.includes('\\'))return null;
  if(!value.startsWith(CDN+'/'))return null;
  try{
    const url=new URL(value);
    if(url.origin!==CDN||url.href!==value||url.hash||url.username||url.password||url.pathname==='/')return null;
    const expires=url.searchParams.getAll('expires');
    if(expires.length!==1||!/^\d{10}$/.test(expires[0]))return null;
    for(const name of ['credential','signature']){
      const values=url.searchParams.getAll(name);
      if(values.length!==1||!values[0])return null;
    }
    return {url:value,expires:Number(expires[0])*1000};
  }catch{return null;}
}

export function partState(value,now=Date.now()){
  const reference=cdnReference(value);
  return !reference?'unavailable':reference.expires<=now?'expired':'ready';
}

const dimension=value=>Number.isInteger(value)&&value>0&&value<=32768?value:null;

export function approvedMedia(kind,attachment,now=Date.now(),{videoPreview=false}={}){
  if(!attachment||!['image','video'].includes(kind))return null;
  const part=(value)=>partState(value,now)==='ready'?value:null;
  const item=(thumbnail,original,width,height,thumbnailWidth,thumbnailHeight)=>{
    const expires=[thumbnail,original].filter(value=>cdnReference(value));
    return {thumbnail:part(thumbnail),original:part(original),width:dimension(width),height:dimension(height),
      thumbnailWidth:dimension(thumbnailWidth),thumbnailHeight:dimension(thumbnailHeight),
      thumbnailExpired:partState(thumbnail,now)==='expired',originalExpired:partState(original,now)==='expired',
      expired:expires.length>0&&expires.every(value=>partState(value,now)==='expired')};
  };
  if(kind==='video'){
    // urlh is a second video rendition. Only a separately identified thumbnail is eligible.
    const preview=item(videoPreview?attachment.thumbnailUrl:null,attachment.url,attachment.w,attachment.h,
      videoPreview?attachment.thumbnailWidth:null,videoPreview?attachment.thumbnailHeight:null);
    if(videoPreview&&Number.isInteger(attachment.d)&&attachment.d>0&&attachment.d<=86400)
      preview.durationSeconds=attachment.d;
    return [preview];
  }
  const {imageUrls,thumbnailUrls}=attachment;
  if(imageUrls!==undefined||thumbnailUrls!==undefined){
    if(!Array.isArray(imageUrls)||!Array.isArray(thumbnailUrls)||!imageUrls.length||
       imageUrls.length!==thumbnailUrls.length||imageUrls.length>MAX_MEDIA_ITEMS)return null;
    return imageUrls.map((original,i)=>item(thumbnailUrls[i],original,attachment.wl?.[i],attachment.hl?.[i],
      attachment.thumbnailWidths?.[i],attachment.thumbnailHeights?.[i]));
  }
  return [item(attachment.thumbnailUrl,attachment.url,attachment.w,attachment.h,
    attachment.thumbnailWidth,attachment.thumbnailHeight)];
}

export function mediaItemsFor(message,records,{verifiedOnline=false}={}){
  if(!verifiedOnline||message.recalled||message.mediaRestricted||message.presence!=='observed')return null;
  const record=records.get(message.id);
  if(record?.inputVersion!==message.inputVersion||record.kind!==message.type)return null;
  return record.items;
}
