import './generate-legacy.mjs';
import fs from 'node:fs';
fs.mkdirSync('dist',{recursive:true});
for(const name of ['assets','pdf','public'])fs.cpSync(name,'dist/'+name,{recursive:true});
for(const entry of fs.readdirSync('.'))if(/\.(html|css|js|json)$/.test(entry)&&!['package.json','package-lock.json','vercel.json'].includes(entry))fs.copyFileSync(entry,'dist/'+entry);
console.log('Static Home-School pages packaged; server code and secrets excluded.');
