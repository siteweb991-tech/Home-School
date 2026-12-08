export const LIMIT=15_000_000_000;
export const PART=8*1024*1024;
export class ApiError extends Error { constructor(status,message){super(message);this.status=status;} }
export function validateUpload(d){
 if(!d||typeof d.title!=='string'||!d.title.trim()||d.title.length>180)throw new ApiError(400,'Indiquez un titre (180 caractères maximum).');
 if(!['tc','1bac','2bac'].includes(d.level)||!['math','physics'].includes(d.subject)||!['cours','exercices','revision','video'].includes(d.kind))throw new ApiError(400,'Classement invalide.');
 if(!Number.isSafeInteger(d.bytes)||d.bytes<=0||d.bytes>LIMIT)throw new ApiError(400,'Le fichier doit faire entre 1 octet et 15 Go.');
 const mime=d.kind==='video'?d.mime:'application/pdf';
 if(d.kind==='video'&&!['video/mp4','video/webm','video/quicktime'].includes(mime))throw new ApiError(400,'Utilisez une vidéo MP4, WebM ou MOV.');
 if(d.kind!=='video'&&d.mime!=='application/pdf')throw new ApiError(400,'Seuls les fichiers PDF sont acceptés pour cette catégorie.');
 return {title:d.title.trim(),description:String(d.description??'').slice(0,2000),level:d.level,subject:d.subject,kind:d.kind,track:String(d.track??'Toutes les filières').slice(0,100),mime,published:d.published!==false};
}
export function expectedPartSize(bytes,number){const count=Math.ceil(bytes/PART);if(!Number.isInteger(number)||number<1||number>count)throw new ApiError(400,'Numéro de segment invalide.');return number===count?bytes-(count-1)*PART:PART;}
export function validateParts(bytes,parts){const count=Math.ceil(bytes/PART);if(!Array.isArray(parts)||parts.length!==count||parts.some((p,i)=>p.partNumber!==i+1||typeof p.etag!=='string'||!p.etag))throw new ApiError(400,'La vidéo est incomplète. Reprenez son envoi.');}
