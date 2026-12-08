const state=document.querySelector('#state'),root=document.querySelector('#workspace'),id=new URLSearchParams(location.search).get('id');
let timer,renderVersion=0,wasUser;

function signInState(message='Connectez-vous pour regarder ce cours.'){
 state.textContent=message;root.replaceChildren();
 const button=document.createElement('button');button.className='gold';button.textContent='Se connecter';button.onclick=HS.openLogin;root.append(button);
}
async function show(){
 const version=++renderVersion;clearInterval(timer);root.replaceChildren();
 if(!/^[0-9a-f-]{36}$/.test(id)){state.textContent='Vidéo introuvable.';return;}
 if(!HS.user){signInState(HS.sessionError?'Impossible de vérifier votre session. Réessayez dans un instant.':undefined);return;}
 try{
  const data=await HS.api('/catalog');if(version!==renderVersion)return;
  const resource=data.resources.find(item=>item.id===id&&item.kind==='video');if(!resource)throw Error('Vidéo indisponible.');
  await HS.checkMedia(id);if(version!==renderVersion)return;
  document.querySelector('h1').textContent=resource.title;state.textContent=resource.description;
  const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.src='/api/media/'+id;
  video.onplaying=()=>state.textContent=resource.description;
  video.onerror=async()=>{
   try{await HS.checkMedia(id);state.textContent='La lecture a été interrompue. Appuyez sur lecture pour réessayer.';}
   catch(error){if(error.authRequired){HS.user=null;HS.render();signInState(error.message);}else state.textContent=error.message;}
  };
  root.append(video);
  timer=setInterval(async()=>{try{const user=await HS.refresh();if(!user)show();}catch{state.textContent='La vidéo continue, mais la vérification de session est temporairement indisponible.';}},10*60*1000);
 }catch(error){
  if(error.authRequired){HS.user=null;HS.render();signInState(error.message);}
  else state.textContent=error.message;
 }
}

/* Successful token renewals do not restart a video that is already playing. */
window.addEventListener('hs-session',()=>{if(HS.user?.user_id!==wasUser){wasUser=HS.user?.user_id;show();}});
await HS.ready;wasUser=HS.user?.user_id;await show();
