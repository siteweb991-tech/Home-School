import {legacyResources,legacyById,legacyByPath,legacyStatus,changeLegacy} from './legacy-resources.mjs';
import {orderedResources,saveOrder,validateOrder} from './resource-order.mjs';
import {ApiError,LIMIT,PART,validateUpload,expectedPartSize,validateParts} from './validation.mjs';
const cookieOpts='Path=/; HttpOnly; Secure; SameSite=Strict';
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});}
function cookies(request){return Object.fromEntries((request.headers.get('Cookie')??'').split(';').map(s=>s.trim().split(/=(.*)/s)).filter(v=>v[0]));}
function setSession(response,data){response.headers.append('Set-Cookie',`pa_access=${data.access_token}; ${cookieOpts}; Max-Age=${data.expires_in??3600}`);response.headers.append('Set-Cookie',`pa_refresh=${data.refresh_token}; ${cookieOpts}; Max-Age=604800`);return response;}
function clearSession(response){for(const n of ['pa_access','pa_refresh'])response.headers.append('Set-Cookie',`${n}=; ${cookieOpts}; Max-Age=0`);return response;}
async function sb(env,path,options={}){
 const r=await fetch(env.SUPABASE_URL+path,{...options,headers:{apikey:env.SUPABASE_SECRET_KEY,Authorization:`Bearer ${env.SUPABASE_SECRET_KEY}`,'Content-Type':'application/json',...options.headers}});
 const d=await r.json().catch(()=>null);
 if(!r.ok){if(d?.message?.includes('QUOTA_EXCEEDED'))throw new ApiError(413,'La limite de stockage de 15 Go serait dépassée. Supprimez des fichiers ou compressez la vidéo.');console.error('Supabase failure',r.status,d?.code??'');throw new ApiError(503,'Le service est momentanément indisponible. Réessayez dans un instant.');}return d;
}
async function sbAll(env,path,pageSize=1000){
 const rows=[];let offset=0;
 for(;;){
  const page=await sb(env,`${path}${path.includes('?')?'&':'?'}limit=${pageSize}&offset=${offset}`);
  if(!Array.isArray(page))throw new ApiError(503,'Le service est momentanément indisponible. Réessayez dans un instant.');
  rows.push(...page);if(page.length<pageSize)return rows;offset+=page.length;
 }
}
async function body(request,limit=20000){const t=await request.text();if(t.length>limit)throw new ApiError(413,'Requête trop volumineuse.');try{return JSON.parse(t)}catch{throw new ApiError(400,'Données invalides.');}}
async function member(request,env,role){const token=cookies(request).pa_access;if(!token)throw new ApiError(401,'Connectez-vous pour continuer.');const r=await fetch(env.SUPABASE_URL+'/auth/v1/user',{headers:{apikey:env.SUPABASE_SECRET_KEY,Authorization:`Bearer ${token}`}});if(!r.ok)throw new ApiError(401,'Votre session a expiré. Reconnectez-vous.');const user=await r.json();const rows=await sb(env,`/rest/v1/pa_members?user_id=eq.${user.id}&active=eq.true&select=user_id,email,name,role`);const m=rows?.[0];if(!m||(role&&m.role!==role))throw new ApiError(403,'Vous ne disposez pas des droits nécessaires.');return m;}
async function upload(env,id){if(!/^[0-9a-f-]{36}$/.test(id))throw new ApiError(404,'Envoi introuvable.');const rows=await sb(env,`/rest/v1/pa_uploads?id=eq.${id}`);if(!rows?.[0])throw new ApiError(404,'Envoi introuvable.');return rows[0];}
async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join('');}
const publicFields='id,title,description,level,subject,kind,track,bytes,published,created_at';
async function serveLegacy(request,env,resource){
 const state=await legacyStatus(env.FILES,resource.id);
 if(state.deleted)throw new ApiError(404,'Document supprimé.');
 if(state.published===false)await member(request,env,'teacher');
 const url=new URL(resource.legacy_url,request.url);
 const response=await env.ASSETS.fetch(new Request(url,{method:request.method,headers:request.headers}));
 const headers=new Headers(response.headers);
 headers.set('Cache-Control','private, no-store');
 if(new URL(request.url).searchParams.has('download'))headers.set('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(resource.title+'.pdf')}`);
 return new Response(response.body,{status:response.status,headers});
}
async function route(request,env){
 const url=new URL(request.url),path=url.pathname,method=request.method;
 if(path.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(method)){
  if(request.headers.get('Origin')!==url.origin)throw new ApiError(403,'Origine de requête refusée.');
  if(Number(request.headers.get('Content-Length')??0)>PART+1024)throw new ApiError(413,'Segment trop volumineux.');
 }
 let decodedPath;try{decodedPath='/'+decodeURIComponent(path).split('/').filter(Boolean).join('/');}catch{throw new ApiError(400,'Adresse invalide.');}
 const legacyPath=legacyByPath.get(decodedPath);
 if(legacyPath&&['GET','HEAD'].includes(method))return serveLegacy(request,env,legacyPath);
 if(decodedPath.startsWith('/pdf/'))throw new ApiError(404,'Document introuvable.');
 if(path==='/api/health')return json({ok:true,service:'prof-amine'});
 if(path==='/api/catalog'&&method==='GET'){const rows=await sb(env,`/rest/v1/pa_resources?published=eq.true&select=${publicFields}&order=created_at.desc`);return json({resources:await orderedResources(env.FILES,[...(await legacyResources(env.FILES)).filter(r=>r.published),...rows])});}
 if(path==='/api/login'&&method==='POST'){
  const d=await body(request);if(typeof d.email!=='string'||typeof d.password!=='string'||d.email.length>254||d.password.length>200)throw new ApiError(400,'E-mail ou mot de passe invalide.');
  const email=d.email.trim().toLowerCase(),ip=request.headers.get('CF-Connecting-IP')??'local';
  // Each account has its own bucket. Pupils sharing a school or home network
  // no longer consume a single global IP allowance.
  for(const key of [await digest('pa:email:'+email),await digest('pa:pair:'+ip+':'+email)])if(!await sb(env,'/rest/v1/rpc/pa_take_login',{method:'POST',body:JSON.stringify({p_key:key})}))throw new ApiError(429,'Trop de tentatives pour ce compte. Réessayez dans 15 minutes.');
  const r=await fetch(env.SUPABASE_URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:d.email.trim(),password:d.password})});
  if(!r.ok)throw new ApiError(401,'E-mail ou mot de passe incorrect.');const data=await r.json();
  const rows=await sb(env,`/rest/v1/pa_members?user_id=eq.${data.user.id}&active=eq.true&select=user_id,email,name,role`);if(!rows?.[0])throw new ApiError(403,'Votre accès à Prof Amine est désactivé. Contactez le professeur.');
  return setSession(json({user:rows[0]}),data);
 }
 if(path==='/api/session'&&method==='GET'){try{return json({user:await member(request,env)})}catch(e){if(e.status===401)return json({user:null});throw e;}}
 if(path==='/api/refresh'&&method==='POST'){
  const token=cookies(request).pa_refresh;if(!token)return clearSession(json({user:null},401));
  const r=await fetch(env.SUPABASE_URL+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:token})});if(!r.ok)return clearSession(json({user:null},401));const data=await r.json();
  const rows=await sb(env,`/rest/v1/pa_members?user_id=eq.${data.user.id}&active=eq.true&select=user_id,email,name,role`);if(!rows?.[0])return clearSession(json({user:null},403));return setSession(json({user:rows[0]}),data);
 }
 if(path==='/api/logout'&&method==='POST'){const token=cookies(request).pa_access;if(token)await fetch(env.SUPABASE_URL+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:env.SUPABASE_SECRET_KEY,Authorization:`Bearer ${token}`}});return clearSession(json({ok:true}));}
 if(path==='/api/password'&&method==='POST'){await member(request,env);const d=await body(request);if(typeof d.password!=='string'||d.password.length<12||d.password.length>128)throw new ApiError(400,'Choisissez un mot de passe de 12 à 128 caractères.');const r=await fetch(env.SUPABASE_URL+'/auth/v1/user',{method:'PUT',headers:{apikey:env.SUPABASE_SECRET_KEY,Authorization:`Bearer ${cookies(request).pa_access}`,'Content-Type':'application/json'},body:JSON.stringify({password:d.password})});if(!r.ok)throw new ApiError(400,'Le mot de passe n’a pas pu être modifié.');return json({ok:true});}
 if(path.startsWith('/api/media/')&&['GET','HEAD'].includes(method)){
  const id=path.split('/')[3];if(!/^[0-9a-f-]{36}$/.test(id))throw new ApiError(404,'Fichier introuvable.');
  if(legacyById.has(id))return serveLegacy(request,env,legacyById.get(id));
  const rows=await sb(env,`/rest/v1/pa_resources?id=eq.${id}`);const resource=rows?.[0];if(!resource)throw new ApiError(404,'Fichier introuvable.');
  if(!resource.published)await member(request,env,'teacher');else if(resource.kind==='video')await member(request,env);
  const object=method==='HEAD'?await env.FILES.head(resource.object_key):await env.FILES.get(resource.object_key,{range:request.headers});if(!object)throw new ApiError(404,'Fichier introuvable.');
  const headers=new Headers({'Content-Type':resource.mime,'Accept-Ranges':'bytes','Cache-Control':!resource.published||resource.kind==='video'?'private, no-store':'public, max-age=300','X-Content-Type-Options':'nosniff','Content-Disposition':`${resource.kind==='video'?'inline':url.searchParams.has('download')?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(resource.title.replace(/[\r\n]/g,'')+(resource.kind==='video'?'':'.pdf'))}`});
  headers.set('ETag',object.httpEtag);let status=200;
  if(request.headers.has('Range')&&object.range&&'offset'in object.range){status=206;headers.set('Content-Range',`bytes ${object.range.offset}-${object.range.offset+object.range.length-1}/${object.size}`);headers.set('Content-Length',String(object.range.length));}else headers.set('Content-Length',String(object.size));
  return new Response(method==='HEAD'?null:object.body,{status,headers});
 }
 if(path.startsWith('/api/admin/')){
  await member(request,env,'teacher');
  if(path==='/api/admin/overview'&&method==='GET'){
   const [resources,students,pending]=await Promise.all([sb(env,`/rest/v1/pa_resources?select=${publicFields}&order=created_at.desc`),sbAll(env,'/rest/v1/pa_members?role=eq.student&select=user_id,email,name,active,created_at&order=created_at.desc'),sb(env,'/rest/v1/pa_uploads?select=id,bytes,metadata,created_at')]);
   return json({resources:await orderedResources(env.FILES,[...await legacyResources(env.FILES),...resources]),students,pending,studentAccounts:{limit:null,total:students.length},storage:{used:resources.reduce((s,r)=>s+Number(r.bytes),0),reserved:pending.reduce((s,r)=>s+Number(r.bytes),0),limit:LIMIT}});
  }
  if(path==='/api/admin/students'&&method==='POST'){
   const d=await body(request);const email=String(d.email??'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof d.password!=='string'||d.password.length<12||d.password.length>128)throw new ApiError(400,'Indiquez un e-mail valide et un mot de passe de 12 caractères minimum.');
   const r=await fetch(env.SUPABASE_URL+'/auth/v1/admin/users',{method:'POST',headers:{apikey:env.SUPABASE_SECRET_KEY,Authorization:`Bearer ${env.SUPABASE_SECRET_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({email,password:d.password,email_confirm:true})});
   if(!r.ok){const failure=await r.json().catch(()=>null);if(r.status===429)throw new ApiError(429,'Supabase reçoit trop de créations à la fois. Patientez un instant puis réessayez.');if(['email_exists','user_already_exists'].includes(failure?.code))throw new ApiError(409,'Cette adresse e-mail possède déjà un compte.');if(r.status>=500)throw new ApiError(503,'Supabase est momentanément indisponible. Réessayez dans un instant.');throw new ApiError(400,'Impossible de créer cet accès. Vérifiez l’adresse et le mot de passe.');}const user=await r.json();
   try{await sb(env,'/rest/v1/pa_members',{method:'POST',body:JSON.stringify({user_id:user.id,email,name:String(d.name??'').slice(0,100),role:'student'})})}catch(e){await sb(env,`/auth/v1/admin/users/${user.id}`,{method:'DELETE'});throw e;}
   return json({ok:true});
  }
  const studentMatch=path.match(/^\/api\/admin\/students\/([0-9a-f-]{36})$/);
  if(studentMatch&&method==='PATCH'){
   const d=await body(request),id=studentMatch[1];const rows=await sb(env,`/rest/v1/pa_members?user_id=eq.${id}&role=eq.student`);if(!rows?.[0])throw new ApiError(404,'Élève introuvable.');
   if(typeof d.active==='boolean')await sb(env,`/rest/v1/pa_members?user_id=eq.${id}&role=eq.student`,{method:'PATCH',body:JSON.stringify({active:d.active})});
   if(d.password!==undefined){if(typeof d.password!=='string'||d.password.length<12||d.password.length>128)throw new ApiError(400,'Le mot de passe doit contenir au moins 12 caractères.');await sb(env,`/auth/v1/admin/users/${id}`,{method:'PUT',body:JSON.stringify({password:d.password})});}return json({ok:true});
  }
  const resourceMatch=path.match(/^\/api\/admin\/resources\/([0-9a-f-]{36})$/);
  if(resourceMatch&&['DELETE','PATCH'].includes(method)){
   const id=resourceMatch[1];
   if(legacyById.has(id)){
    if((await legacyStatus(env.FILES,id)).deleted)throw new ApiError(404,'Ressource introuvable.');
    if(method==='DELETE')await changeLegacy(env.FILES,id,{deleted:true});
    else{const d=await body(request);if(Object.hasOwn(d,'sort_order'))await saveOrder(env.FILES,id,validateOrder(d.sort_order));else{if(typeof d.published!=='boolean')throw new ApiError(400,'Publication invalide.');await changeLegacy(env.FILES,id,{published:d.published});}}
    return json({ok:true});
   }
   const rows=await sb(env,`/rest/v1/pa_resources?id=eq.${id}`);if(!rows?.[0])throw new ApiError(404,'Ressource introuvable.');
   if(method==='DELETE'){await env.FILES.delete(rows[0].object_key);await sb(env,`/rest/v1/pa_resources?id=eq.${id}`,{method:'DELETE'});}else{const d=await body(request);if(Object.hasOwn(d,'sort_order')){validateOrder(d.sort_order);await saveOrder(env.FILES,id,d.sort_order);}else{if(typeof d.published!=='boolean')throw new ApiError(400,'Publication invalide.');await sb(env,`/rest/v1/pa_resources?id=eq.${id}`,{method:'PATCH',body:JSON.stringify({published:d.published})});}}return json({ok:true});
  }
  if(path==='/api/admin/uploads'&&method==='POST'){
   const d=await body(request),metadata=validateUpload(d),id=crypto.randomUUID(),key=`resources/${id}`;
   const mp=await env.FILES.createMultipartUpload(key,{httpMetadata:{contentType:metadata.mime}});
   try{await sb(env,'/rest/v1/rpc/pa_reserve_upload',{method:'POST',body:JSON.stringify({p_id:id,p_key:key,p_upload:mp.uploadId,p_bytes:d.bytes,p_metadata:metadata})})}catch(e){await mp.abort();throw e;}
   return json({id,partSize:PART});
  }
  const partMatch=path.match(/^\/api\/admin\/uploads\/([0-9a-f-]{36})\/parts\/(\d+)$/);
  if(partMatch&&method==='PUT'){
   const u=await upload(env,partMatch[1]),number=Number(partMatch[2]),size=expectedPartSize(Number(u.bytes),number);
   if(Number(request.headers.get('Content-Length'))!==size)throw new ApiError(400,'Taille du segment incorrecte.');
   const data=await request.arrayBuffer();if(data.byteLength!==size)throw new ApiError(400,'Segment incomplet.');
   if(number===1&&u.metadata.kind!=='video'&&new TextDecoder().decode(data.slice(0,5))!=='%PDF-')throw new ApiError(400,'Ce fichier n’est pas un document PDF valide.');
   const part=await env.FILES.resumeMultipartUpload(u.object_key,u.upload_id).uploadPart(number,data);return json(part);
  }
  const completeMatch=path.match(/^\/api\/admin\/uploads\/([0-9a-f-]{36})\/complete$/);
  if(completeMatch&&method==='POST'){
   const u=await upload(env,completeMatch[1]),d=await body(request,500000);validateParts(Number(u.bytes),d.parts);
   // Only one request may finalize an upload. A retry must not reset another
   // request's active claim if its own R2 operation fails.
   const claimed=await sb(env,`/rest/v1/pa_uploads?id=eq.${u.id}&state=eq.pending`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({state:'completing'})});
   if(!claimed?.length){
    const current=await upload(env,u.id),object=current.state==='completing'?await env.FILES.head(u.object_key):null;
    if(object&&object.size===Number(u.bytes)){await sb(env,'/rest/v1/rpc/pa_commit_upload',{method:'POST',body:JSON.stringify({p_id:u.id})});return json({ok:true,id:u.id});}
    throw new ApiError(409,'Cet envoi est déjà en cours de publication ou d’annulation.');
   }
   try{
    let object=await env.FILES.head(u.object_key);if(!object){await env.FILES.resumeMultipartUpload(u.object_key,u.upload_id).complete(d.parts);object=await env.FILES.head(u.object_key);}
    if(!object||object.size!==Number(u.bytes))throw new ApiError(400,'La taille reçue ne correspond pas au fichier annoncé.');
    await sb(env,'/rest/v1/rpc/pa_commit_upload',{method:'POST',body:JSON.stringify({p_id:u.id})});return json({ok:true,id:u.id});
   }catch(error){
    // A failed acknowledgement can still mean R2 completed the object. Reconcile
    // before reopening the reservation; keep its bytes reserved until cleanup.
    let object;try{object=await env.FILES.head(u.object_key)}catch{}
    if(object&&object.size===Number(u.bytes)){await sb(env,'/rest/v1/rpc/pa_commit_upload',{method:'POST',body:JSON.stringify({p_id:u.id})});return json({ok:true,id:u.id});}
    await sb(env,`/rest/v1/pa_uploads?id=eq.${u.id}&state=eq.completing`,{method:'PATCH',body:JSON.stringify({state:'pending'})});
    throw error;
   }
  }
  const cancelMatch=path.match(/^\/api\/admin\/uploads\/([0-9a-f-]{36})$/);
  if(cancelMatch&&method==='DELETE'){
   const u=await upload(env,cancelMatch[1]);
   if(!await sb(env,'/rest/v1/rpc/pa_claim_upload',{method:'POST',body:JSON.stringify({p_id:u.id,p_action:'cancelling'})})){
    // Finalization already started. Finish it instead of racing a deletion.
    const object=await env.FILES.head(u.object_key);if(object&&object.size===Number(u.bytes)){await sb(env,'/rest/v1/rpc/pa_commit_upload',{method:'POST',body:JSON.stringify({p_id:u.id})});return json({ok:true,completed:true});}
    throw new ApiError(409,'La publication est en cours. Patientez puis actualisez la page.');
   }
   try{await env.FILES.resumeMultipartUpload(u.object_key,u.upload_id).abort()}catch{}await env.FILES.delete(u.object_key);await sb(env,`/rest/v1/pa_uploads?id=eq.${u.id}`,{method:'DELETE'});return json({ok:true});
  }
 }
 if(path.startsWith('/api/'))throw new ApiError(404,'Page introuvable.');
 return env.ASSETS.fetch(request);
}
export default {async fetch(request,env){let response;try{response=await route(request,env)}catch(e){if(!e.status)console.error('Request failed',e.name);response=json({error:e.status?e.message:'Une erreur est survenue. Réessayez dans un instant.'},e.status??500);}
 response=new Response(response.body,response);const h=response.headers;
 h.set('X-Content-Type-Options','nosniff');h.set('X-Frame-Options','SAMEORIGIN');h.set('Referrer-Policy','strict-origin-when-cross-origin');h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');h.set('Strict-Transport-Security','max-age=31536000');
 h.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data:; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; frame-src https://www.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'");return response;
}};
