import {execFileSync} from 'node:child_process';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {initialize,atomic} from '../snapshot-v2/publisher.mjs';
import {check} from '../snapshot-v2/protocol.mjs';
import {trustFingerprint} from '../reader-v2/authenticity.mjs';
import {backup} from './backup.mjs';

const worker=fileURLToPath(new URL('./worker.py',import.meta.url));
const gateway=fileURLToPath(new URL('../public-platform/public-gateway.mjs',import.meta.url));
const repository=fileURLToPath(new URL('../../../',import.meta.url));
const [command,directory,argument]=process.argv.slice(2);
const execute=(file,args,options={})=>execFileSync(file,args,{stdio:'inherit',...options});
const privateMode={mode:0o600,flag:'wx'};
const xml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');

async function main(){
  check(directory&&isAbsolute(directory),'Provide an absolute private state directory');
  const base=command==='init'?join(realpathSync(dirname(directory)),directory.split(sep).at(-1)):realpathSync(directory);
  check(base!==repository.slice(0,-1)&&!base.startsWith(repository)&&base!==homedir(),'Use a new private directory outside the repo');
  const write=(file,data)=>writeFileSync(join(base,file),data,privateMode);
  const read=name=>readFileSync(join(base,name));
  if(command==='init'){
    const config=JSON.parse(readFileSync(argument));
    check(typeof config.repo==='string'&&isAbsolute(config.repo)&&statSync(config.repo).isFile(),'Initialize P2 first');
    check(!realpathSync(config.repo).startsWith(repository)&&
      (!config.witness||isAbsolute(config.witness)&&!realpathSync(config.witness).startsWith(repository)),
      'Keep P2 state outside the checkout');
    if(config.capture)check(config.capture.expectedChatId&&config.capture.expectedLinkId,'Configure both approved native IDs');
    mkdirSync(base,{mode:0o700});
    const settings=initialize(join(base,'publisher'),join(base,'encrypted'),config.repo,config.witness,config.policy);
    write('settings.json',JSON.stringify(config,null,2));
    const kp=generateKeyPairSync('ec',{namedCurve:'prime256v1',privateKeyEncoding:{type:'pkcs8',format:'pem'},
      publicKeyEncoding:{type:'spki',format:'pem'}});
    write('publisher.pem',kp.privateKey);
    for(const file of ['access.key','reader.key'])write(file,randomBytes(32).toString('hex')+'\n');
    if(config.tlsKey&&config.tlsCertificate){
      write('tls.key',readFileSync(config.tlsKey));write('tls.crt',readFileSync(config.tlsCertificate));
    }else{
      execute('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-days','30',
        '-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',join(base,'tls.key'),'-out',join(base,'tls.crt')],
      {stdio:'ignore'});
    }
    console.log(JSON.stringify({...settings,initialized:true}));
    return;
  }
  check((statSync(base).mode&0o777)===0o700,'Invalid state permissions');
  const settings=JSON.parse(read('settings.json'));
  const agentCommands=['install','start','stop','restart','status'];
  const role=agentCommands.includes(command)?argument??'live':'live';
  check(['live','backup','gateway'].includes(role),'Invalid LaunchAgent role');
  const label='local.kakaotalk-reader-v2.'+JSON.parse(read('publisher/config.json')).dataset+
    (role==='live'?'':'.'+role);
  const plist=join(homedir(),'Library/LaunchAgents',label+'.plist');
  const domain='gui/'+process.getuid(),target=domain+'/'+label;
  if(command==='run'||command==='once'){
    execute('python3',[worker,command==='run'?'serve':'once',base]);
  }else if(command==='backup-export'||command==='backup-confirm'){
    const publisher=JSON.parse(read('publisher/config.json'));
    const pin=JSON.parse(read('trust.json'));
    check(argument&&(command!=='backup-export'||isAbsolute(argument)),'Missing backup destination');
    console.log(JSON.stringify(await backup(base,publisher,read('reader.key').toString().trim(),pin,command,argument)));
  }else if(command==='sync'){
    atomic(base,'sync.request','');
  }else if(command==='url'){
    // Explicitly requested output. Never call from a service or a log collector.
    const origin=new URL(settings.readerOrigin??('https://localhost:'+(settings.port??8443)));
    check(origin.protocol==='https:'&&!origin.username&&!origin.password,'Invalid Reader origin');
    const pin=JSON.parse(read('trust.json'));
    const fragment=read('reader.key').toString().trim()+'.'+await trustFingerprint(pin);
    console.log(new URL('/reader-v2/?dataset='+pin.dataset+'#'+fragment,origin).href);
  }else if(command==='install'){
    check(process.platform==='darwin','LaunchAgent requires macOS');
    const path=[dirname(process.execPath),dirname(execFileSync('/usr/bin/which',['python3'],{encoding:'utf8'}).trim()),
      '/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin'].join(':');
    if(role==='backup')check(settings.backupURL&&Array.isArray(settings.backupDeploy),'Configure approved backup deployment first');
    if(role==='gateway'){
      check(settings.readerOrigin&&settings.gatewayPort,'Configure the gateway before installation');
      write('public-gateway.mjs',readFileSync(gateway));
    }
    const parameters=role==='gateway'?[process.execPath,join(base,'public-gateway.mjs'),base,String(settings.port??8443),
      settings.readerOrigin,String(settings.gatewayPort)]:
      ['/usr/bin/env','python3',worker,role==='backup'?'backup-auto':'serve',base];
    const args=parameters.map(value=>'<string>'+xml(value)+'</string>').join('');
    const log=role==='live'?'service':role;
    for(const file of [log+'.log',log+'.error.log']){
      const name=join(base,file);
      writeFileSync(name,'',{mode:0o600,flag:'a'});
    }
    writeFileSync(plist,`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string><key>ProgramArguments</key><array>${args}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(path)}</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>${xml(join(base,log+'.log'))}</string>
<key>StandardErrorPath</key><string>${xml(join(base,log+'.error.log'))}</string>
</dict></plist>\n`,privateMode);
  }else if(command==='start'){
    execute('launchctl',['bootstrap',domain,plist]);
  }else if(command==='stop'){
    execute('launchctl',['bootout',target]);
  }else if(command==='restart'){
    execute('launchctl',['kickstart','-k',target]);
  }else if(command==='status'){
    execute('launchctl',['print',target]);
  }else{
    throw Error('Unknown command');
  }
}

main().catch(()=>{console.error('Live command failed. Check the selected operation, private state and service logs.');process.exitCode=1;});
