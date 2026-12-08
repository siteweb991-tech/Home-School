import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/prof-api.mjs';
import {compressVideo} from '../compress.js';

const origin='https://unit.invalid';
const id='11111111-1111-4111-8111-111111111111';
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve}};

// No network, credentials, storage bindings, or production database are used.
function mockWorker(t,{complete,resource,uploadState='pending'}={}){
 let pending={id,object_key:'unit-only/upload',upload_id:'unit-only',bytes:5,state:uploadState,metadata:{kind:'cours'}};
 let object=null;
 const resources=resource?[resource]:[];
 const calls={complete:0,abort:0,deleted:0};
 const env={SUPABASE_URL:'https://supabase.invalid',SUPABASE_SECRET_KEY:'unit-only',FILES:{
  head:async()=>object,
  get:async key=>key.startsWith('settings/')?null:({...object,body:new Uint8Array([37,80,68,70,45]),httpEtag:'unit-etag'}),
  delete:async()=>{calls.deleted++;object=null},
  resumeMultipartUpload:()=>({
   complete:async()=>{calls.complete++;if(complete)return complete(state);object={size:5}},
   abort:async()=>{calls.abort++},
  }),
 }};
 const state={env,calls,resources,get pending(){return pending},get object(){return object},set object(value){object=value}};
 t.mock.method(console,'error',()=>{});
 t.mock.method(globalThis,'fetch',async(input,options={})=>{
  const url=new URL(String(input)),path=url.pathname,method=options.method??'GET';
  if(path==='/auth/v1/user')return json({id});
  if(path==='/rest/v1/pa_members')return json([{user_id:id,role:'teacher',active:true}]);
  if(path==='/rest/v1/pa_resources')return json(resources);
  if(path==='/rest/v1/pa_uploads'){
   if(method==='GET')return json(pending?[structuredClone(pending)]:[]);
   if(method==='PATCH'){
    const matches=pending&&url.searchParams.get('state')==='eq.'+pending.state;
    if(!matches)return json([]);
    Object.assign(pending,JSON.parse(options.body));
    return json(options.headers?.Prefer==='return=representation'?[structuredClone(pending)]:null);
   }
   if(method==='DELETE'){pending=null;return json(null)}
  }
  if(path==='/rest/v1/rpc/pa_claim_upload'){
   const {p_action}=JSON.parse(options.body);
   if(!pending||(pending.state!=='pending'&&pending.state!==p_action))return json(false);
   pending.state=p_action;return json(true);
  }
  if(path==='/rest/v1/rpc/pa_commit_upload'){
   if(pending){resources.push({id,bytes:pending.bytes});pending=null}
   return json(id);
  }
  throw Error('Unexpected mock request: '+method+' '+url.pathname);
 });
 state.request=(suffix,method='POST',body={parts:[{partNumber:1,etag:'unit-part'}]},authenticated=true)=>worker.fetch(new Request(origin+'/api'+suffix,{method,headers:{Origin:origin,...(authenticated?{Cookie:'pa_access=unit-only'}:{}),'Content-Type':'application/json'},...(!['GET','HEAD'].includes(method)&&body!==undefined?{body:JSON.stringify(body)}:{})}),env);
 state.finish=()=>state.request('/admin/uploads/'+id+'/complete');
 state.cancel=()=>state.request('/admin/uploads/'+id,'DELETE');
 return state;
}

test('failed R2 finalization retains its reservation and can be cancelled',async t=>{
 const s=mockWorker(t,{complete:async()=>{throw Error('R2 transient error')}});
 assert.equal((await s.finish()).status,500);
 assert.equal(s.pending.state,'pending');
 assert.equal(s.pending.bytes,5);
 assert.equal(s.resources.length,0);
 assert.equal((await s.cancel()).status,200);
 assert.equal(s.pending,null);
 assert.equal(s.calls.abort,1);
 assert.equal(s.calls.deleted,1);
});

test('a lost R2 acknowledgement reconciles the object and publishes exactly once',async t=>{
 const s=mockWorker(t,{complete:async s=>{s.object={size:5};throw Error('Lost acknowledgement')}});
 assert.equal((await s.finish()).status,200);
 assert.equal(s.pending,null);
 assert.deepEqual(s.resources,[{id,bytes:5}]);
 assert.equal(s.calls.complete,1);
 assert.equal(s.calls.abort,0);
});

test('an incorrect final size stays unpublished and can be removed',async t=>{
 const s=mockWorker(t,{complete:async s=>{s.object={size:6}}});
 assert.equal((await s.finish()).status,400);
 assert.equal(s.resources.length,0);
 assert.equal(s.pending.state,'pending');
 assert.equal(s.pending.bytes,5);
 assert.equal((await s.cancel()).status,200);
 assert.equal(s.object,null);
});

test('an unavailable R2 HEAD never publishes or releases reserved bytes',async t=>{
 const s=mockWorker(t);
 s.env.FILES.head=async()=>{throw Error('R2 unavailable')};
 assert.equal((await s.finish()).status,500);
 assert.equal(s.pending.state,'pending');
 assert.equal(s.pending.bytes,5);
 assert.equal(s.resources.length,0);
 assert.equal(s.calls.complete,0);
 s.env.FILES.head=async()=>null;
 assert.equal((await s.cancel()).status,200);
});

test('simultaneous finalization and cancellation cannot steal an active claim',async t=>{
 const started=deferred(),release=deferred();
 const s=mockWorker(t,{complete:async s=>{started.resolve();await release.promise;s.object={size:5}}});
 const first=s.finish();
 try{
  await started.promise;
  assert.equal(s.pending.state,'completing');
  assert.equal((await s.finish()).status,409);
  assert.equal((await s.cancel()).status,409);
  assert.equal(s.calls.complete,1);
  assert.equal(s.calls.abort,0);
  assert.equal(s.calls.deleted,0);
  assert.equal(s.pending.bytes,5);
 }finally{release.resolve()}
 assert.equal((await first).status,200);
 assert.equal(s.resources.length,1);
 assert.equal(s.pending,null);
});

test('a retry recovers an already completed object without another R2 completion',async t=>{
 const s=mockWorker(t,{uploadState:'completing'});s.object={size:5};
 assert.equal((await s.finish()).status,200);
 assert.equal(s.resources.length,1);
 assert.equal(s.calls.complete,0);
 assert.equal(s.pending,null);
});

test('hidden PDFs are authenticated and never publicly cacheable; published PDFs stay public',async t=>{
 const resource={id,kind:'cours',published:false,mime:'application/pdf',title:'Unit draft',object_key:'unit-draft'};
 const s=mockWorker(t,{resource});s.object={size:5};
 assert.equal((await s.request('/media/'+id,'GET',undefined,false)).status,401);
 const draft=await s.request('/media/'+id,'GET',undefined);
 assert.equal(draft.status,200);
 assert.equal(draft.headers.get('Cache-Control'),'private, no-store');
 resource.published=true;
 const published=await s.request('/media/'+id,'GET',undefined,false);
 assert.equal(published.status,200);
 assert.equal(published.headers.get('Cache-Control'),'public, max-age=300');
});

test('anonymous users cannot finalize or cancel an upload',async t=>{
 const s=mockWorker(t);
 assert.equal((await s.request('/admin/uploads/'+id+'/complete','POST',{parts:[{partNumber:1,etag:'unit-part'}]},false)).status,401);
 assert.equal((await s.request('/admin/uploads/'+id,'DELETE',undefined,false)).status,401);
 assert.equal(s.pending.state,'pending');
 assert.equal(s.calls.complete,0);
 assert.equal(s.calls.abort,0);
});

test('the teacher overview paginates students instead of imposing a 1000 account ceiling',async t=>{
 const offsets=[];
 t.mock.method(console,'error',()=>{});
 t.mock.method(globalThis,'fetch',async(input,options={})=>{
  const url=new URL(String(input));
  if(url.pathname==='/auth/v1/user')return json({id});
  if(url.pathname==='/rest/v1/pa_members'&&url.searchParams.has('user_id'))return json([{user_id:id,role:'teacher',active:true}]);
  if(url.pathname==='/rest/v1/pa_members'&&url.searchParams.get('role')==='eq.student'){
   const offset=Number(url.searchParams.get('offset')||0);offsets.push(offset);
   const length=offset===0?1000:3;
   return json(Array.from({length},(_,index)=>({user_id:crypto.randomUUID(),email:`student-${offset+index}@unit.invalid`,name:'Élève',active:true})));
  }
  if(url.pathname==='/rest/v1/pa_resources'||url.pathname==='/rest/v1/pa_uploads')return json([]);
  throw Error('Unexpected mock request: '+url.pathname+url.search);
 });
 const response=await worker.fetch(new Request(origin+'/api/admin/overview',{headers:{Cookie:'pa_access=unit-only'}}),{SUPABASE_URL:'https://supabase.invalid',SUPABASE_SECRET_KEY:'unit-only',FILES:{get:async()=>null}});
 assert.equal(response.status,200);const data=await response.json();
 assert.equal(data.students.length,1003);assert.deepEqual(offsets,[0,1000]);
 assert.deepEqual(data.studentAccounts,{limit:null,total:1003});
});

test('login throttling is isolated per account for pupils sharing one IP address',async t=>{
 const keys=[];
 t.mock.method(console,'error',()=>{});
 t.mock.method(globalThis,'fetch',async(input,options={})=>{
  const url=new URL(String(input));
  if(url.pathname==='/rest/v1/rpc/pa_take_login'){keys.push(JSON.parse(options.body).p_key);return json(true)}
  if(url.pathname==='/auth/v1/token')return json({access_token:'unit-access',refresh_token:'unit-refresh',expires_in:3600,user:{id}});
  if(url.pathname==='/rest/v1/pa_members')return json([{user_id:id,email:'unit@invalid.test',name:'Élève',role:'student'}]);
  throw Error('Unexpected mock request: '+url.pathname);
 });
 const env={SUPABASE_URL:'https://supabase.invalid',SUPABASE_SECRET_KEY:'unit-only'};
 for(const email of ['one@unit.invalid','two@unit.invalid']){
  const response=await worker.fetch(new Request(origin+'/api/login',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'203.0.113.8','Content-Type':'application/json'},body:JSON.stringify({email,password:'long-enough-password'})}),env);
  assert.equal(response.status,200);
 }
 assert.equal(keys.length,4);assert.equal(new Set(keys).size,4);
});

function mockCompression(t,{metadata=true,resume=true,play=true,autoEnd=false,outputBytes=1}={}){
 const old=new Map();
 const install=(key,value)=>{old.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})};
 t.after(()=>{for(const[key,descriptor]of old){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}});
 const started=deferred(),resuming=deferred();
 const state={started,resuming,starts:0,stops:0,trackStops:0,closed:0,revoked:0,frames:0,created:0};
 class FakeRecorder{
  static isTypeSupported(){return true}
  constructor(){this.state='inactive';state.recorder=this}
  start(){this.state='recording';state.starts++;started.resolve()}
  stop(){this.state='inactive';state.stops++;this.ondataavailable?.({data:new Blob([new Uint8Array(outputBytes)])});this.onstop?.()}
 }
 install('MediaRecorder',FakeRecorder);install('window',{MediaRecorder:FakeRecorder});
 install('HTMLCanvasElement',class{});HTMLCanvasElement.prototype.captureStream=()=>{};
 install('AudioContext',class{
  createMediaElementSource(){return{connect(){}}}
  createMediaStreamDestination(){return{stream:{getAudioTracks:()=>[]}}}
  async resume(){resuming.resolve();if(!resume)return new Promise(()=>{})}
  async close(){state.closed++}
 });
 install('requestAnimationFrame',()=>{state.frames++;return 1});install('cancelAnimationFrame',()=>{});
 install('document',{createElement(tag){
  state.created++;
  if(tag==='canvas')return{getContext:()=>({drawImage(){}}),captureStream:()=>({addTrack(){},getTracks:()=>[{stop(){state.trackStops++}}]})};
  state.video={duration:1,videoWidth:1280,videoHeight:720,currentTime:0,ended:false,
   set src(value){this.url=value;if(metadata)queueMicrotask(()=>this.onloadedmetadata?.())},get src(){return this.url},
   async play(){if(!play)return new Promise(()=>{});if(autoEnd)queueMicrotask(()=>{this.ended=true;this.onended?.()})},
   pause(){},removeAttribute(){},load(){},
  };
  return state.video;
 }});
 t.mock.method(URL,'createObjectURL',()=> 'blob:unit-only');
 t.mock.method(URL,'revokeObjectURL',()=>{state.revoked++});
 return state;
}

const inputFile=()=>new File(['unit-video-data'],'unit-video.mp4',{type:'video/mp4'});

test('compression rejects an already cancelled signal without creating media',async t=>{
 const s=mockCompression(t),controller=new AbortController();controller.abort();
 await assert.rejects(compressVideo(inputFile(),()=>{},controller.signal),{name:'AbortError'});
 assert.equal(s.created,0);assert.equal(s.starts,0);
});

test('cancelling compression while metadata is pending releases the object URL',async t=>{
 const s=mockCompression(t,{metadata:false}),controller=new AbortController();
 const result=compressVideo(inputFile(),()=>{},controller.signal);controller.abort();
 await assert.rejects(result,{name:'AbortError'});
 assert.equal(s.starts,0);assert.equal(s.revoked,1);
 assert.equal(s.video.onloadedmetadata,null);
});

test('cancelling while Web Audio is resuming stops tracks without starting recording',async t=>{
 const s=mockCompression(t,{resume:false}),controller=new AbortController();
 const result=compressVideo(inputFile(),()=>{},controller.signal);
 await s.resuming.promise;controller.abort();
 await assert.rejects(result,{name:'AbortError'});
 assert.equal(s.starts,0);assert.equal(s.trackStops,1);assert.equal(s.closed,1);assert.equal(s.revoked,1);
});

test('cancelling while playback is waiting stops the recorder and all tracks',async t=>{
 const s=mockCompression(t,{play:false}),controller=new AbortController();
 const result=compressVideo(inputFile(),()=>{},controller.signal);
 await s.started.promise;controller.abort();
 await assert.rejects(result,{name:'AbortError'});
 assert.equal(s.starts,1);assert.equal(s.stops,1);assert.equal(s.trackStops,1);assert.equal(s.closed,1);assert.equal(s.revoked,1);
});

test('successful compression produces a smaller WebM and finishes progress',async t=>{
 const s=mockCompression(t,{autoEnd:true}),progress=[];
 const result=await compressVideo(inputFile(),p=>progress.push(p),new AbortController().signal);
 assert.equal(result.type,'video/webm');assert.equal(result.size,1);assert.equal(result.name,'unit-video-720p.webm');
 assert.equal(progress.at(-1),100);assert.equal(s.closed,1);assert.equal(s.trackStops,1);assert.equal(s.revoked,1);
});

test('compression preserves the original if transcoding produces a larger file',async t=>{
 mockCompression(t,{autoEnd:true,outputBytes:100});const original=inputFile();
 assert.equal(await compressVideo(original,()=>{},new AbortController().signal),original);
});
