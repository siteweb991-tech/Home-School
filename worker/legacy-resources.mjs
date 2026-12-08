import catalog from './legacy-catalog.json' with {type:'json'};
import {ApiError} from './validation.mjs';
export const legacyCatalog=catalog;
export const legacyById=new Map(catalog.map(r=>[r.id,r]));
export const legacyByPath=new Map(catalog.map(r=>[r.legacy_url,r]));
const key='settings/legacy-resources.json';
async function readState(bucket){
 const object=await bucket.get(key);
 const state=object?await object.json():{};
 if(!state||typeof state!=='object'||Array.isArray(state))throw Error('Invalid legacy resource state');
 return {state,etag:object?.etag};
}
export async function legacyResources(bucket){
 const {state}=await readState(bucket);
 return catalog.filter(r=>!state[r.id]?.deleted).map(r=>({...r,published:state[r.id]?.published!==false}));
}
export async function legacyStatus(bucket,id){return (await readState(bucket)).state[id]??{};}
export async function changeLegacy(bucket,id,patch){
 for(let attempt=0;attempt<4;attempt++){
  const {state,etag}=await readState(bucket);
  state[id]={...state[id],...patch};
  if(await bucket.put(key,JSON.stringify(state),{onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}}))return;
 }
 throw new ApiError(409,'Le document a été modifié en parallèle. Réessayez.');
}
