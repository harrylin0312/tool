import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export function sourceHealth({running,readable,writtenAt,health,now=Date.now()}){
  const captureAt=Date.parse(health.lastSuccessfulCaptureAt);
  const reportedAt=Date.parse(health.reportedAt);
  const fresh=(stamp,limit)=>Number.isFinite(stamp)&&now-stamp>=0&&now-stamp<=limit;
  const recentCapture=health.sourceCaptureReady===true&&fresh(captureAt,30000)&&fresh(reportedAt,10000);
  const sourceLagMs=readable&&Number.isFinite(captureAt)?Math.max(0,writtenAt-captureAt):null;
  const status=running===null?'source-process-unknown':!running?'source-app-stopped':!readable?'source-unreadable':!recentCapture?'capture-stale':
    sourceLagMs>5000?'source-ahead-of-capture':!fresh(writtenAt,15*60000)?'source-quiet-unconfirmed':'source-observed';
  return {kakaoTalkRunning:running,recentCapture,sourceLagMs,status,
    sourceLastWriteAt:readable?new Date(writtenAt).toISOString():null,
    lastSuccessfulCaptureAt:health.lastSuccessfulCaptureAt??null,
    lastTrustedRelease:health.lastTrustedRelease??null,remainingTranslations:health.remainingTranslations??null};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [captureRoot,liveState]=process.argv.slice(2);
  if(!liveState)throw Error('Usage: source-health.mjs CAPTURE_ROOT LIVE_STATE');
  const health=JSON.parse(readFileSync(join(liveState,'local-health.json')));
  const {capture}=JSON.parse(readFileSync(join(captureRoot,'settings.json')));
  let running=null;
  try{
    running=/^\d+/m.test(execFileSync('/usr/bin/pgrep',['-x','KakaoTalk'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
  }catch(error){if(error.status===1)running=false;}
  const stamps=[capture.database,capture.database+'-wal'].map(path=>{
    try{return statSync(path).mtimeMs;}catch{return null;}
  });
  console.log(JSON.stringify(sourceHealth({running,health,readable:stamps[0]!==null,writtenAt:Math.max(...stamps)})));
}
