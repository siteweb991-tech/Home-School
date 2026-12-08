/* Same-origin session cookies; privileged Supabase keys never enter the browser. */
const loginButtonMarkup=document.querySelector('.login-open').innerHTML;
const defaultLoginStatus='Les PDF sont publics. La connexion permet de regarder les vidéos.';
window.HS={user:null,refreshing:null,pendingVideo:null,sessionError:null};

const whatsapp=document.createElement('a');
whatsapp.className='whatsapp-float';
whatsapp.href='https://wa.me/212673268164?text=Bonjour%20Monsieur%20Amine%2C%20je%20vous%20contacte%20depuis%20Home%20School.';
whatsapp.target='_blank';whatsapp.rel='noopener noreferrer';
whatsapp.setAttribute('aria-label','Contacter Mohamed Amine Hdioud sur WhatsApp');
whatsapp.innerHTML='<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.6c-2.1 0-4.1-.6-5.8-1.7l-.4-.2-3.9 1 1-3.8-.2-.4A10.6 10.6 0 1 1 16 26.6Zm5.8-8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-.9 1.2-.2.2-.3.2-.7.1-1.8-.9-3-1.7-4.2-3.8-.3-.6.3-.5.9-1.8.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.6-.5-.9-.5h-.8c-.3 0-.7.1-1.1.5-.4.4-1.4 1.4-1.4 3.4s1.5 4 1.7 4.3c.2.3 2.9 4.4 7 6.2 2.6 1.1 3.6 1.2 4.9 1 1.5-.2 1.9-1.5 2.1-2.9.1-.3.1-.6-.1-.7-.1-.2-.3-.2-.6-.4Z"/></svg>';
document.body.append(whatsapp);

function apiError(message,status=0,authRequired=false){
 const error=new Error(message||'Service indisponible.');
 error.status=status;
 error.authRequired=authRequired;
 return error;
}
async function responseData(response){
 const text=await response.text();
 if(!text)return null;
 try{return JSON.parse(text)}catch{return null}
}
async function request(path,options={}){
 const isBinary=options.body instanceof Blob;
 return fetch('/api'+path,{...options,credentials:'same-origin',headers:{...(options.body&&!isBinary?{'Content-Type':'application/json'}:{}),...options.headers},body:options.body&&!isBinary?JSON.stringify(options.body):options.body});
}
async function finish(response){
 const data=await responseData(response);
 if(!response.ok)throw apiError(data?.error||'Service indisponible.',response.status,response.status===401);
 return data;
}

HS.refresh=async()=>{
 if(!HS.refreshing)HS.refreshing=(async()=>{
  const response=await request('/refresh',{method:'POST'});
  if(response.status===401||response.status===403){
   await response.body?.cancel().catch(()=>{});
   HS.user=null;HS.sessionError=null;HS.render();return null;
  }
  const data=await finish(response);
  HS.user=data.user;HS.sessionError=null;HS.render();return data.user;
 })().finally(()=>HS.refreshing=null);
 return HS.refreshing;
};

HS.api=async function(path,options={},retry=true){
 let response=await request(path,options);
 if(response.status===401&&retry&&!['/login','/refresh','/logout'].includes(path)){
  await response.body?.cancel().catch(()=>{});
  const user=await HS.refresh();
  if(!user)throw apiError('Votre session a expiré. Reconnectez-vous pour continuer.',401,true);
  response=await request(path,options);
 }
 return finish(response);
};

/* A one-byte range verifies a protected video without downloading it. */
HS.checkMedia=async function(id,retry=true){
 let response=await fetch('/api/media/'+encodeURIComponent(id),{credentials:'same-origin',headers:{Range:'bytes=0-0'}});
 if([401,403].includes(response.status)&&retry){
  const firstStatus=response.status;
  const firstData=await responseData(response);
  const user=await HS.refresh();
  if(!user)throw apiError(firstData?.error||'Votre session a expiré. Reconnectez-vous pour continuer.',firstStatus,true);
  response=await fetch('/api/media/'+encodeURIComponent(id),{credentials:'same-origin',headers:{Range:'bytes=0-0'}});
 }
 if(response.ok){await response.body?.cancel().catch(()=>{});return true;}
 const data=await responseData(response);
 throw apiError(data?.error||'Cette vidéo est momentanément indisponible.',response.status,response.status===401);
};

HS.render=()=>{
 const button=document.querySelector('.login-open');
 button.innerHTML=HS.user?loginButtonMarkup.replace('Connexion','Déconnexion'):loginButtonMarkup;
 button.setAttribute('aria-label',HS.user?'Se déconnecter':'Se connecter');
 let admin=document.querySelector('#teacher-link');
 if(HS.user?.role==='teacher'&&!admin){
  admin=document.createElement('a');admin.id='teacher-link';admin.href='admin';
  admin.innerHTML='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg><span>Administration</span>';
  button.before(admin);
 }
 if(HS.user?.role!=='teacher')admin?.remove();
 window.dispatchEvent(new Event('hs-session'));
};

const login=document.querySelector('#login'),form=document.querySelector('#login-form'),status=document.querySelector('#login-status');
HS.openLogin=()=>{status.textContent=defaultLoginStatus;if(!login.open)login.showModal();};
login.querySelector('.demo').remove();
login.querySelector('h2+p').textContent='Connectez-vous avec les identifiants remis par le professeur.';
status.textContent=defaultLoginStatus;
form.querySelector('[type=email]').autocomplete='username';
form.querySelector('[type=password]').autocomplete='current-password';

document.querySelector('.login-open').addEventListener('click',async()=>{
 if(!HS.user){HS.openLogin();return;}
 try{
  await HS.refreshing?.catch(()=>{});await HS.api('/logout',{method:'POST'});
  HS.user=null;HS.sessionError=null;HS.render();
  if(location.pathname.startsWith('/admin')||location.pathname.startsWith('/video'))location.href='/';
 }catch(error){status.textContent=error.message;HS.openLogin();}
});
login.querySelector('.close').addEventListener('click',()=>{if(!form.querySelector('button').disabled){HS.pendingVideo=null;login.close();}});
form.addEventListener('submit',async event=>{
 event.preventDefault();const submit=form.querySelector('button');submit.disabled=true;status.textContent='Connexion…';
 try{
  const data=await HS.api('/login',{method:'POST',body:{email:form.querySelector('[type=email]').value,password:form.querySelector('[type=password]').value}});
  HS.user=data.user;HS.sessionError=null;form.reset();HS.render();login.close();
  if(HS.pendingVideo){const target=HS.pendingVideo;HS.pendingVideo=null;location.href=target;}
 }catch(error){status.textContent=error.message;}
 finally{submit.disabled=false;}
});
login.addEventListener('cancel',event=>{if(form.querySelector('button').disabled)event.preventDefault();else HS.pendingVideo=null;});
document.addEventListener('click',event=>{
 const link=event.target.closest('a');if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 const url=new URL(link.href,location.href);
 if(url.origin===location.origin&&url.pathname==='/video'&&!HS.user){event.preventDefault();HS.pendingVideo=link.href;HS.openLogin();}
});

HS.ready=HS.refresh().catch(error=>{HS.user=null;HS.sessionError=error;HS.render();return null;});
