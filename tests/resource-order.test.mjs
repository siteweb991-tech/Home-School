import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOrder,saveOrder,orderedResources} from '../worker/resource-order.mjs';
import api from '../worker/prof-api.mjs';
import site from '../worker/index.mjs';

function bucket(){
 let value=null,version=0;
 return {
  async get(key){return key?.includes('legacy-resources')||value===null?null:{etag:String(version),json:async()=>JSON.parse(value)}},
  async put(key,next,{onlyIf}){
   if(value===null?onlyIf.etagDoesNotMatch!=='*':onlyIf.etagMatches!==String(version))return null;
   value=next;version++;return {etag:String(version)};
  },
 };
}
test('orders reject invalid values and accept automatic reset',()=>{
 for(const value of [0,-1,1.5,'2',undefined,Infinity,1000001])assert.throws(()=>validateOrder(value),{status:400});
 for(const value of [1,1000000,null])assert.equal(validateOrder(value),value);
});
test('persistent ordering preserves ties and automatic resources; reset works',async()=>{
 const files=bucket(),rows=[{id:'new'},{id:'b'},{id:'a'},{id:'old'}];
 assert.deepEqual((await orderedResources(files,rows)).map(r=>r.id),['new','b','a','old']);
 await saveOrder(files,'a',1);await saveOrder(files,'b',1);
 assert.deepEqual((await orderedResources(files,rows)).map(r=>r.id),['b','a','new','old']);
 await saveOrder(files,'b',null);
 assert.deepEqual((await orderedResources(files,rows)).map(r=>r.id),['a','new','b','old']);
});
test('concurrent changes to different resources survive conditional-write retry',async()=>{
 const files=bucket();await Promise.all([saveOrder(files,'a',2),saveOrder(files,'b',1)]);
 assert.deepEqual(await (await files.get()).json(),{a:2,b:1});
});
test('repeated concurrent-write conflicts return a retryable error',async()=>{
 const files={get:async()=>null,put:async()=>null};
 await assert.rejects(saveOrder(files,'a',1),{status:409});
});
test('teacher can update order, public catalogue reflects it; anonymous cannot',async t=>{
 const id='11111111-1111-4111-8111-111111111111',files=bucket();
 let role='teacher';
 const env={FILES:files,SUPABASE_URL:'https://db.invalid',SUPABASE_SECRET_KEY:'test-only',ASSETS:{fetch:async()=>Response.json([{id:'static',title:'Historical course'}])}};
 t.mock.method(globalThis,'fetch',async input=>{
  const path=new URL(input).pathname;
  if(path==='/auth/v1/user')return Response.json({id});
  if(path==='/rest/v1/pa_members')return Response.json([{role,user_id:id}]);
  if(path==='/rest/v1/pa_resources')return Response.json([{id:'other'},{id}]);
  throw Error('Unexpected request');
 });
 const request=(auth,value)=>api.fetch(new Request('https://site.invalid/api/admin/resources/'+id,{method:'PATCH',headers:{Origin:'https://site.invalid','Content-Type':'application/json',...(auth?{Cookie:'pa_access=test'}:{})},body:JSON.stringify({sort_order:value})}),env);
 assert.equal((await request(false,1)).status,401);
 assert.equal((await request(true,0)).status,400);
 assert.equal((await request(true,1)).status,200);
 const response=await api.fetch(new Request('https://site.invalid/api/catalog'),env);
 assert.equal(response.status,200);
 assert.equal((await response.json()).resources[0].id,id);
 const courses=await site.fetch(new Request('https://site.invalid/courses.json'),env);
 const published=await courses.json();assert.equal(published[0].id,id);assert.equal(published.at(-1).id,'other');assert.equal(published.length,28);
 role='student';
 assert.equal((await request(true,2)).status,403);
});
