import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import api from '../worker/prof-api.mjs';
import site from '../worker/index.mjs';
import {legacyCatalog} from '../worker/legacy-resources.mjs';

test('all original PDFs are represented exactly once, with unchanged bytes and page counts',()=>{
 const original=JSON.parse(fs.readFileSync('courses.json','utf8'));
 assert.equal(legacyCatalog.length,original.length);
 assert.equal(new Set(legacyCatalog.map(r=>r.id)).size,original.length);
 for(const c of original){
  const r=legacyCatalog.find(r=>r.legacy_url==='/'+c.url);
  assert(r,c.url);assert.equal(r.title,c.title);assert.equal(r.pages,c.pages);
  const bytes=fs.readFileSync(c.url);
  assert.equal(r.bytes,bytes.length);
  assert.equal(r.sha256,createHash('sha256').update(bytes).digest('hex'));
 }
});

test('teacher can manage every historical PDF; masking and deletion cover both old and API links',async t=>{
 const objects=new Map();let version=0,role='teacher';
 const env={SUPABASE_URL:'https://db.invalid',SUPABASE_SECRET_KEY:'test-only',FILES:{
  get:async key=>{const o=objects.get(key);return o?{etag:o.etag,json:async()=>JSON.parse(o.value)}:null},
  put:async(key,value,{onlyIf})=>{const old=objects.get(key);if(old?old.etag!==onlyIf.etagMatches:onlyIf.etagDoesNotMatch!=='*')return null;const o={etag:String(++version),value};objects.set(key,o);return o},
 },ASSETS:{fetch:async()=>new Response('%PDF-original',{headers:{'Content-Type':'application/pdf'}})}};
 t.mock.method(globalThis,'fetch',async input=>{
  const path=new URL(input).pathname;
  if(path==='/auth/v1/user')return Response.json({id:'teacher'});
  if(path==='/rest/v1/pa_members')return Response.json([{user_id:'teacher',role}]);
  if(path==='/rest/v1/pa_resources'||path==='/rest/v1/pa_uploads')return Response.json([]);
  throw Error('Unexpected database write');
 });
 const r=legacyCatalog[0],base='https://site.invalid';
 const request=(path,method='GET',body,auth=false)=>api.fetch(new Request(base+path,{method,headers:{Origin:base,...(auth?{Cookie:'pa_access=test'}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
 const overview=await (await request('/api/admin/overview','GET',null,true)).json();
 assert.equal(overview.resources.length,26);assert.equal(overview.storage.used,0);
 let courses=await (await site.fetch(new Request(base+'/courses.json'),env)).json();
 assert.equal(courses.length,26);assert.equal(courses[0].pages,r.pages);
 const admin='/api/admin/resources/'+r.id,media='/api/media/'+r.id;
 assert.equal((await request(admin,'PATCH',{published:false})).status,401);
 assert.equal((await request(admin,'PATCH',{published:false},true)).status,200);
 assert.equal((await request(media)).status,401);
 assert.equal((await request(r.legacy_url)).status,401);
 assert.equal((await request(r.legacy_url.replace('/pdf/','/pdf//'))).status,401);
 assert.equal((await request(media,'GET',null,true)).status,200);
 courses=await (await site.fetch(new Request(base+'/courses.json'),env)).json();
 assert.equal(courses.length,25);assert(!courses.some(c=>c.id===r.id));
 assert.equal((await request(admin,'PATCH',{published:true},true)).status,200);
 assert.equal((await request(r.legacy_url)).status,200);
 role='student';assert.equal((await request(admin,'DELETE',null,true)).status,403);
 role='teacher';assert.equal((await request(admin,'DELETE',null,true)).status,200);
 assert.equal((await request(media,'GET',null,true)).status,404);
 assert.equal((await request(r.legacy_url)).status,404);
 const finalOverview=await (await request('/api/admin/overview','GET',null,true)).json();
 assert.equal(finalOverview.resources.length,25);
});
