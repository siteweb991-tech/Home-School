import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const script=fs.readFileSync(new URL('../cours.js',import.meta.url),'utf8');
async function render(rows){
 const root={innerHTML:''};
 const context={document:{querySelector:()=>root},location:{search:'?level=Tronc+commun&subject=Math%C3%A9matiques'},URLSearchParams,
  levels:[['TC','Lycée','Tronc commun']],hasCourses:()=>true,revealElements:()=>{},courseCatalog:Promise.resolve(rows)};
 vm.runInNewContext(script,context);
 await new Promise(resolve=>setImmediate(resolve));
 return root.innerHTML;
}
const resource=(title,group,sort_order)=>({title,group,sort_order,level:'Tronc commun',subject:'Mathématiques',type:'Cours',url:'/sample.pdf'});
test('public cards follow numeric order across interleaved themes and matching chapter titles',async()=>{
 const html=await render([resource('Fonctions','Démo',4),resource('Vidéo carré','Démo',2),resource('Racine','Autre',3),resource('Résumé — Fonctions','Démo',5)]);
 const titles=[...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(m=>m[1]);
 assert.deepEqual(titles.slice(2,6),['Vidéo carré','Racine','Fonctions','Résumé — Fonctions']);
 assert(html.indexOf('>02</span>')<html.indexOf('>03</span>'));
 assert(html.indexOf('>03</span>')<html.indexOf('>04</span>'));
 assert(!html.includes('<h2>Démo</h2>'));
});
test('catalogues without custom orders retain their existing theme sections',async()=>{
 const html=await render([resource('Fonctions','Analyse',null),resource('Triangles','Géométrie',null)]);
 assert(html.includes('<h2>Analyse</h2>'));
 assert(html.includes('<h2>Géométrie</h2>'));
});
