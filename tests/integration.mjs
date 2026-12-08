import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
process.loadEnvFile('.env');const origin='https://home-school.siteweb991.workers.dev';
const teacher=JSON.parse(fs.readFileSync('C:/Users/moham/Desktop/prof-amine/private/demo-credentials.json','utf8')).teacher;
const cookies={};let uploadId,resourceId,studentId;let passed=0;
async function request(path,{who='',method='GET',body}={}){return fetch(origin+path,{method,headers:{...(method!=='GET'?{Origin:origin}:{}),...(cookies[who]?{Cookie:cookies[who]}:{}),...(body&&!(body instanceof Uint8Array)?{'Content-Type':'application/json'}:{})},body:body instanceof Uint8Array?body:body?JSON.stringify(body):undefined});}
async function api(path,options){const r=await request('/api'+path,options);assert(r.ok,`${path}: ${r.status}`);return r.json();}
async function login(who,credentials){const r=await request('/api/login',{method:'POST',body:credentials});assert.equal(r.status,200);cookies[who]=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');return r.json();}
function pass(s){console.log('PASS',s);passed++;}
try{
 for(const path of ['/','/cours','/examens','/admin','/video'])assert.equal((await request(path)).status,200);pass('Clean page URLs and assets are reachable');
 const catalog=await (await request('/courses.json')).json();assert(catalog.length>=33);assert(catalog.some(r=>r.url.startsWith('pdf/')));assert(catalog.some(r=>r.kind==='video'));pass('Existing PDFs and backend catalogue are combined');
 assert.equal((await request('/api/admin/overview')).status,401);const video=catalog.find(r=>r.kind==='video');assert.equal((await request('/api/media/'+video.id)).status,401);pass('Anonymous admin and video access refused');
 await login('teacher',teacher);const baseline=await api('/admin/overview',{who:'teacher'});assert.equal(baseline.storage.limit,15000000000);pass('Existing teacher account and storage quota work');
 const email=`hs-test-${crypto.randomUUID()}@jihawi.page`,password=crypto.randomBytes(18).toString('base64url')+'A7!';
 await api('/admin/students',{who:'teacher',method:'POST',body:{name:'Home School test',email,password}});let overview=await api('/admin/overview',{who:'teacher'});studentId=overview.students.find(s=>s.email===email).user_id;
 await login('student',{email,password});assert.equal((await request('/api/admin/overview',{who:'student'})).status,403);assert.equal((await request('/api/media/'+video.id,{who:'student'})).status,200);pass('Student created by teacher can view videos but not admin');
 await api('/admin/students/'+studentId,{who:'teacher',method:'PATCH',body:{active:false}});assert.equal((await request('/api/media/'+video.id,{who:'student'})).status,403);pass('Disabling a student immediately revokes video access');
 const file=fs.readFileSync('pdf/'+fs.readdirSync('pdf').find(f=>f.endsWith('.pdf')));const u=await api('/admin/uploads',{who:'teacher',method:'POST',body:{title:'Home School integration test',level:'tc',subject:'math',kind:'cours',mime:'application/pdf',bytes:file.length,published:false}});uploadId=u.id;
 const part=await api('/admin/uploads/'+u.id+'/parts/1',{who:'teacher',method:'PUT',body:file});await api('/admin/uploads/'+u.id+'/complete',{who:'teacher',method:'POST',body:{parts:[part]}});resourceId=u.id;uploadId=null;
 const media=await request('/api/media/'+resourceId,{who:'teacher'});assert.equal(media.status,200);assert.equal(media.headers.get('cache-control'),'private, no-store');assert.equal((await media.arrayBuffer()).byteLength,file.length);assert.equal((await request('/api/media/'+resourceId)).status,401);pass('Real private R2 PDF upload and exact size verified');
 await api('/admin/resources/'+resourceId,{who:'teacher',method:'PATCH',body:{published:true}});const combined=await (await request('/courses.json')).json();assert(combined.some(r=>r.id===resourceId&&r.level==='Tronc commun'));assert.equal((await request('/api/media/'+resourceId)).status,200);pass('Publishing an upload adds it to Home-School courses and public PDFs');
 const cross=await fetch(origin+'/api/admin/uploads',{method:'POST',headers:{Cookie:cookies.teacher,Origin:'https://other.invalid','Content-Type':'application/json'},body:'{}'});assert.equal(cross.status,403);pass('Cross-origin writes refused');
 for(const path of ['/.env','/worker/prof-api.mjs','/scripts/deploy.mjs'])assert.equal((await request(path)).status,404);pass('Server sources and secrets excluded from static hosting');
}finally{
 if(uploadId)await api('/admin/uploads/'+uploadId,{who:'teacher',method:'DELETE'});
 if(resourceId)await api('/admin/resources/'+resourceId,{who:'teacher',method:'DELETE'});
 if(studentId){const r=await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL+'/auth/v1/admin/users/'+studentId,{method:'DELETE',headers:{apikey:process.env.SUPABASE_SECRET_KEY,Authorization:'Bearer '+process.env.SUPABASE_SECRET_KEY}});assert(r.ok);}
 if(cookies.teacher)await api('/logout',{who:'teacher',method:'POST'});
}
console.log(`${passed} integration checks passed; temporary account and file removed.`);
