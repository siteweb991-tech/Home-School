import {compareOrder} from './resource-order.mjs';
import api from './prof-api.mjs';
const levels={tc:'Tronc commun','1bac':'1re Bac','2bac':'2e Bac'},subjects={math:'Mathématiques',physics:'Physique-Chimie'},types={cours:'Cours',exercices:'Exercices',revision:'Résumé',video:'Vidéo'};
export function toCourse(r){return {id:r.id,sort_order:r.sort_order??null,title:r.title,group:r.track||types[r.kind],type:types[r.kind],kind:r.kind,level:levels[r.level],subject:subjects[r.subject],url:r.kind==='video'?`video?id=${r.id}`:`/api/media/${r.id}`,downloadUrl:`/api/media/${r.id}?download`,pages:null};}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname==='/courses.json'){
  const response=await api.fetch(new Request(new URL('/api/catalog',url)),env);
  if(!response.ok)return new Response(JSON.stringify({error:'Le catalogue est indisponible.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  const remote=await response.json(),local=await env.ASSETS.fetch(new Request(new URL('/courses.json',url))),existing=await local.json();
  return new Response(JSON.stringify([...existing,...remote.resources.map(toCourse)].sort(compareOrder)),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 const pages={'/':'/index.html','/cours':'/cours.html','/examens':'/examens.html','/lecteur':'/lecteur.html','/admin':'/admin.html','/video':'/video.html'};
 if(pages[url.pathname]){url.pathname=pages[url.pathname];return api.fetch(new Request(url,request),env);}
 return api.fetch(request,env);
}};
