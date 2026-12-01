import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';

const [captureRoot,liveState]=process.argv.slice(2);
if(!liveState)throw Error('Usage: source-health.mjs CAPTURE_ROOT LIVE_STATE');
const health=JSON.parse(readFileSync(join(liveState,'local-health.json')));
const {capture}=JSON.parse(readFileSync(join(captureRoot,'settings.json')));
let running=false;
try{running=/^\d+/m.test(execFileSync('/usr/bin/pgrep',['-x','KakaoTalk'],{encoding:'utf8'}));}catch{}
const updated=Math.max(...[capture.database,capture.database+'-wal'].map(path=>{
  try{return statSync(path).mtimeMs;}catch{return 0;}
}));
const now=Date.now();
const recentCapture=health.sourceCaptureReady===true&&now-Date.parse(health.lastSuccessfulCaptureAt)<30000&&
    now-Date.parse(health.reportedAt)<10000;
console.log(JSON.stringify({kakaoTalkRunning:running,recentCapture,
    sourceLastWriteAt:updated?new Date(updated).toISOString():null,
    sourceUnchangedMinutes:updated?Math.floor((now-updated)/60000):null,
    status:!running?'source-app-stopped':!recentCapture?'capture-stale':
      !updated||now-updated>15*60000?'source-quiet-unconfirmed':'source-observed',
    lastTrustedRelease:health.lastTrustedRelease??null,remainingTranslations:health.remainingTranslations??null}));
