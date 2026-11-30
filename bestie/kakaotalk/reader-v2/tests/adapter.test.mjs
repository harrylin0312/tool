import {adapt} from '../adapter.mjs';
const ident=(k,n)=>k+"_"+n.toString(16).padStart(64,"0");
const ob=(k,n,native_id,data)=>({id:ident(k,n),kind:k,native_id,data,presence:"observed",input_version:"1"});
const author={"id":"author_0000000000000000000000000000000000000000000000000000000000000001","kind":"author","native_id":"9223372036854775807","data":{"name":"同名"},"presence":"observed","input_version":"1"},other={"id":"author_0000000000000000000000000000000000000000000000000000000000000002","kind":"author","native_id":"9223372036854775806","data":{"name":"同名"},"presence":"observed","input_version":"1"},root={"id":"message_0000000000000000000000000000000000000000000000000000000000000003","kind":"message","native_id":"9007199254740993","data":{"author":"9223372036854775807","type":"1","scope":"1","sent_at":"1795840000","body":"root"},"presence":"observed","input_version":"1"},child={"id":"message_0000000000000000000000000000000000000000000000000000000000000004","kind":"message","native_id":"9007199254740994","data":{"author":"9223372036854775806","type":"1","scope":"2","sent_at":"1795840001","body":"child"},"presence":"observed","input_version":"1"},both={"id":"message_0000000000000000000000000000000000000000000000000000000000000005","kind":"message","native_id":"9007199254740995","data":{"author":"9223372036854775807","type":"1","scope":"3","sent_at":"1795840001","body":"both"},"presence":"observed","input_version":"1"},event={"id":"message_0000000000000000000000000000000000000000000000000000000000000006","kind":"message","native_id":"9007199254740996","data":{"type":"0","scope":"1","body":"{\"feedType\":4}"},"presence":"observed","input_version":"1"},unknown={"id":"message_0000000000000000000000000000000000000000000000000000000000000007","kind":"message","native_id":"9007199254740997","data":{"type":"999","scope":"2","body":"unknown"},"presence":"observed","input_version":"1"};
const p={"event_schema_version":"2","objects":[{"id":"author_0000000000000000000000000000000000000000000000000000000000000001","kind":"author","native_id":"9223372036854775807","data":{"name":"同名"},"presence":"observed","input_version":"1"},{"id":"author_0000000000000000000000000000000000000000000000000000000000000002","kind":"author","native_id":"9223372036854775806","data":{"name":"同名"},"presence":"observed","input_version":"1"},{"id":"message_0000000000000000000000000000000000000000000000000000000000000003","kind":"message","native_id":"9007199254740993","data":{"author":"9223372036854775807","type":"1","scope":"1","sent_at":"1795840000","body":"root"},"presence":"observed","input_version":"1"},{"id":"message_0000000000000000000000000000000000000000000000000000000000000004","kind":"message","native_id":"9007199254740994","data":{"author":"9223372036854775806","type":"1","scope":"2","sent_at":"1795840001","body":"child"},"presence":"observed","input_version":"1"},{"id":"message_0000000000000000000000000000000000000000000000000000000000000005","kind":"message","native_id":"9007199254740995","data":{"author":"9223372036854775807","type":"1","scope":"3","sent_at":"1795840001","body":"both"},"presence":"observed","input_version":"1"},{"id":"message_0000000000000000000000000000000000000000000000000000000000000006","kind":"message","native_id":"9007199254740996","data":{"type":"0","scope":"1","body":"{\"feedType\":4}"},"presence":"observed","input_version":"1"},{"id":"message_0000000000000000000000000000000000000000000000000000000000000007","kind":"message","native_id":"9007199254740997","data":{"type":"999","scope":"2","body":"unknown"},"presence":"observed","input_version":"1"}],"replies":[{"child":"message_0000000000000000000000000000000000000000000000000000000000000004","target_native":"9007199254740993","preview":"old"}],"thread_members":[{"message":"message_0000000000000000000000000000000000000000000000000000000000000004","thread_native":"9007199254740993"},{"message":"message_0000000000000000000000000000000000000000000000000000000000000005","thread_native":"9007199254740993"},{"message":"message_0000000000000000000000000000000000000000000000000000000000000007","thread_native":"123"}],"translations":[{"message":"message_0000000000000000000000000000000000000000000000000000000000000003","original_version":"1","locale":"zh-Hant","text":"譯文"}],"legacy":[{"id":"history_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","data":{"body":"legacy","confidence":"reviewed","author":"historical author","precision":"unknown","timestamp":null}}],"legacy_assertions":[]};
const tests=[];
function test(name,fn){if(!fn())throw Error(name);tests.push(name)}
const v=adapt(p,{specialAuthorId:author.native_id}),m=id=>v.messages.find(x=>x.id===id);
test("64-bit IDs and order",()=>m(root.id).nativeId==="9007199254740993"&&v.messages.indexOf(m(child.id))<v.messages.indexOf(m(both.id)));
test("special author stable identity",()=>v.specialAuthor===author.id&&v.specialAuthor!==other.id);
test("scope 2 thread only",()=>m(child.id).main===false&&m(child.id).thread===root.id);
test("scope 3 main and thread",()=>m(both.id).main===true&&m(both.id).thread===root.id&&m(root.id).root);
test("reply preview and target",()=>m(child.id).reply===root.id&&m(child.id).replyPreview==="old");
test("valid translation",()=>m(root.id).t==="譯文"&&m(child.id).t==="");
test("unknown event never invent join/leave",()=>m(event.id).feedType===4&&!m(event.id).o.includes("加入"));
test("missing root not silently lost",()=>m(unknown.id).main&&m(unknown.id).thread===null&&v.diagnostics.some(x=>x.id===unknown.id));
test("unknown type and unknown timestamp",()=>m(unknown.id).type==="unknown"&&m(unknown.id).epoch===null);
test("legacy preserved",()=>v.legacy.length===1);
test("unverified presence not treated as deletion",()=>adapt({...p,objects:p.objects.map(x=>x.id===root.id?{...x,presence:"not_observed"}:x)}).messages.some(x=>x.id===root.id));
test("stale translation rejected",()=>(()=>{try{adapt({...p,translations:[{...p.translations[0],original_version:"0"}]});return false}catch{return true}})());
test('reviewed historical record visible without native identity',()=>v.messages.some(m=>m.historical&&m.nativeId===null&&m.legacyAuthor==='historical author'));

const recall=ob('message',8,'9007199254740998',{type:'0',status:'5',
  body:'{"feedType":14,"logId":9007199254740993,"hidden":true}'});
const withRecall=adapt({...p,objects:[...p.objects,recall]});
const recalledRoot=withRecall.messages.find(x=>x.id===root.id);
const quoted=withRecall.messages.find(x=>x.id===child.id);
test('recall preserves exact 64-bit target, stable ID and thread while removing body and translation',()=>
  recalledRoot.recalled&&recalledRoot.o==='這則訊息已收回'&&recalledRoot.t===''&&recalledRoot.root);
test('recall redacts existing quote preview and leaves other messages unaffected',()=>
  quoted.reply===root.id&&quoted.replyPreview==='這則訊息已收回'&&
  withRecall.messages.find(x=>x.id===both.id).o==='both');
test('unverified recall cannot hide a message',()=>[
  {...recall.data,status:'4'},
  {...recall.data,body:'{"feedType":14,"logId":"9007199254740993","hidden":true}'},
  {...recall.data,body:'{"feedType":14,"logId":9007199254740993,"hidden":false}'},
  {...recall.data,body:'{"feedType":14,"nested":{"logId":9007199254740993},"hidden":true}'},
].every(data=>adapt({...p,objects:[...p.objects,{...recall,data}]}).messages.find(x=>x.id===root.id).o==='root'));

console.log(tests.length+" tests passed");
