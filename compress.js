// Browser-native transcoding. Processing stays on the teacher's device.
function abortError(){return new DOMException('Annulé','AbortError');}
function checkAbort(signal){if(signal?.aborted)throw abortError();}
function abortable(promise,signal){
 if(!signal)return promise;
 return new Promise((resolve,reject)=>{
  let settled=false;
  const finish=(callback,value)=>{if(settled)return;settled=true;signal.removeEventListener('abort',cancel);callback(value)};
  const cancel=()=>finish(reject,abortError());
  signal.addEventListener('abort',cancel,{once:true});
  Promise.resolve(promise).then(value=>finish(resolve,value),error=>finish(reject,error));
  if(signal.aborted)cancel();
 });
}
export async function compressVideo(file,onProgress,signal){
 checkAbort(signal);
 if(!HTMLCanvasElement.prototype.captureStream||!window.MediaRecorder)throw new Error('La compression n’est pas disponible dans ce navigateur. Essayez Chrome ou Edge.');
 const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));if(!mime)throw new Error('Votre navigateur ne prend pas en charge la compression WebM.');
 const video=document.createElement('video'),sourceUrl=URL.createObjectURL(file);video.playsInline=true;video.preload='auto';
 let audio,recorder,frame,stream;const chunks=[];
 try{
  await abortable(new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(new Error('Cette vidéo ne peut pas être lue.'));video.src=sourceUrl}),signal);
  checkAbort(signal);
  if(!Number.isFinite(video.duration)||video.duration<=0)throw new Error('Durée de vidéo inconnue. Utilisez le fichier original.');
  const scale=Math.min(1,1280/video.videoWidth,720/video.videoHeight),canvas=document.createElement('canvas');canvas.width=Math.max(2,Math.floor(video.videoWidth*scale/2)*2);canvas.height=Math.max(2,Math.floor(video.videoHeight*scale/2)*2);const ctx=canvas.getContext('2d');stream=canvas.captureStream(25);
  audio=new AudioContext();const source=audio.createMediaElementSource(video),dest=audio.createMediaStreamDestination();source.connect(dest);dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));await abortable(audio.resume(),signal);
  checkAbort(signal);
  recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1_100_000,audioBitsPerSecond:96_000});
  const done=new Promise((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onerror=()=>reject(new Error('La compression a échoué.'));recorder.onstop=resolve;video.onerror=()=>reject(new Error('La lecture de cette vidéo a échoué.'));video.onended=()=>{if(recorder.state!=='inactive')recorder.stop()};});
  const draw=()=>{if(signal?.aborted)return;ctx.drawImage(video,0,0,canvas.width,canvas.height);onProgress(Math.round(Math.min(99,video.currentTime/video.duration*100)));if(!video.ended)frame=requestAnimationFrame(draw)};
  recorder.start(1000);const playing=video.play().then(()=>{checkAbort(signal);draw()});await abortable(Promise.all([playing,done]),signal);checkAbort(signal);onProgress(100);
  const blob=new File(chunks,file.name.replace(/\.[^.]+$/,'')+'-720p.webm',{type:'video/webm'});return blob.size<file.size?blob:file;
 }finally{if(recorder&&recorder.state!=='inactive')recorder.stop();cancelAnimationFrame(frame);video.pause();stream?.getTracks().forEach(t=>t.stop());if(audio)await audio.close();URL.revokeObjectURL(sourceUrl);video.onloadedmetadata=video.onerror=video.onended=null;video.removeAttribute('src');video.load();}
}
