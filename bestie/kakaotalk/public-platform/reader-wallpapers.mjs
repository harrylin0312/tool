// Production photos stay outside Git. Fail closed if the release pack is missing.
import {homedir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export const folder=process.env.READER_WALLPAPERS || join(homedir(),'Library/Application Support/KakaoTalkReaderV2/wallpapers-dec26');
export const presets=Array.from({length:22},(_,i)=>{
    const id='dec26-'+String(i+1).padStart(2,'0');
    return {id,full:'backgrounds/'+id+'.webp',thumb:'backgrounds/'+id+'-thumb.webp'};
});
export function replaceGallery(source){
    const result=source.replace(/^const presets=\[.*\];$/m,'const presets='+JSON.stringify(presets)+';')
        .replaceAll("Array.from({length:12},(_,i)=>'backgrounds/bg-'","Array.from({length:22},(_,i)=>'backgrounds/dec26-'")
        .replaceAll("Array.from({length:12},(_,i)=>new URL('backgrounds/bg-'","Array.from({length:22},(_,i)=>new URL('backgrounds/dec26-'");
    assert(result!==source && !result.includes('backgrounds/bg-') && result.includes('dec26-'));
    return result;
}
export function galleryFiles(ui){
    const files=new Map([['reader-v2/ui.mjs',replaceGallery(ui)],['reader-v2/backgrounds/manifest.json',JSON.stringify(presets)]]);
    for(const {full,thumb} of presets)for(const path of [full,thumb]){
        const bytes=readFileSync(join(folder,path.slice('backgrounds/'.length)));
        assert.equal(bytes.toString('ascii',8,12),'WEBP');
        files.set('reader-v2/'+path,bytes);
    }
    return files;
}
