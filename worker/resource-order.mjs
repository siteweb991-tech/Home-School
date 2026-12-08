import {ApiError} from './validation.mjs';

// Separate from media objects: no database migration or file rewrite is needed.
const key='settings/resource-order.json';
export function validateOrder(value){
 if(value!==null&&(!Number.isSafeInteger(value)||value<1||value>1000000))throw new ApiError(400,'L’ordre doit être un entier entre 1 et 1 000 000, ou vide pour le classement automatique.');
 return value;
}
export async function readOrders(bucket){
 const object=await bucket.get(key);
 if(!object)return {orders:{},etag:null};
 const orders=await object.json();
 if(!orders||typeof orders!=='object'||Array.isArray(orders))throw new Error('Invalid resource order settings');
 return {orders,etag:object.etag};
}
export async function saveOrder(bucket,id,value){
 validateOrder(value);
 for(let attempt=0;attempt<4;attempt++){
  const {orders,etag}=await readOrders(bucket);
  if(value===null)delete orders[id];else orders[id]=value;
  const result=await bucket.put(key,JSON.stringify(orders),{
   onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'},
   httpMetadata:{contentType:'application/json'},
  });
  if(result)return;
 }
 throw new ApiError(409,'Le classement a été modifié en parallèle. Réessayez.');
}
export function compareOrder(a,b){return (a.sort_order??Infinity)-(b.sort_order??Infinity)||0;}
export async function orderedResources(bucket,resources){
 if(!resources.length)return resources;
 const {orders}=await readOrders(bucket);
 return resources.map(r=>({...r,sort_order:Number.isSafeInteger(orders[r.id])&&orders[r.id]>0?orders[r.id]:null})).sort(compareOrder);
}
