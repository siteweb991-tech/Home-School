import fs from 'node:fs';
import {createHash} from 'node:crypto';

const levels={'Tronc commun':'tc','1re Bac':'1bac','2e Bac':'2bac'};
const subjects={'Mathématiques':'math','Physique-Chimie':'physics'};
const catalog=JSON.parse(fs.readFileSync('courses.json','utf8'));
const resources=catalog.map(c=>{
 const file=fs.readFileSync(c.url);
 if(file.subarray(0,5).toString()!=='%PDF-')throw Error('Invalid historical PDF: '+c.url);
 if(!levels[c.level]||!subjects[c.subject])throw Error('Unknown classification: '+c.title);
 const hash=createHash('sha256').update('home-school:'+c.url).digest('hex');
 const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
 return {id,title:c.title,description:'',level:levels[c.level],subject:subjects[c.subject],kind:c.type==='Résumé'?'revision':'cours',track:c.group,bytes:file.length,pages:c.pages,mime:'application/pdf',published:true,legacy_url:'/'+c.url,sha256:createHash('sha256').update(file).digest('hex')};
});
if(new Set(resources.map(r=>r.id)).size!==catalog.length)throw Error('Duplicate historical PDF');
fs.writeFileSync('worker/legacy-catalog.json',JSON.stringify(resources,null,2)+'\n');
console.log(`Verified ${resources.length} historical PDFs for professor management.`);
