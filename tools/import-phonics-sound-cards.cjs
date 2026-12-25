// Import only educational text and example references from pinned original. Do not read or copy sound files, clips or recordings.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const PIN='4d6c1c88be1754a8a3692a9379510ba213863afb',src=process.argv[2];
if(!src)throw Error('Usage: node tools/import-phonics-sound-cards.cjs <bhcs-phonics clone> [--check]');
const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
if(git('rev-parse','HEAD').trim()!==PIN)throw Error('Source HEAD differs from pinned source');
const p={};for(const line of git('show',PIN+':src/p35/data3.js').split('\n')){const m=/^const (\w+)=(.*);\s*$/.exec(line);if(m)p[m[1]]=JSON.parse(m[2]);}
const out={};
for(const L of p.LS3){
 if(!L.acts.includes('sounds'))continue;
 out[L.n]=L.snd.map(id=>{const x=p.SOUNDS[id];if(!x||!x.ipa||!x.d||!x.m||!x.note||!x.kw?.length)throw Error('Incomplete sound card '+id);
   return {id,label:x.d,ipa:x.ipa,mouth:x.m,note:id==='schwa'?x.note.split('按「聽')[0].trim():x.note,examples:x.kw};});
}
const content='// Original BHCS sound-card teaching text, source '+PIN+'; no audio/clip references.\n// schwa removed obsolete original page comparison button instruction.\nexport const SOUND_CARD_SOURCE='+JSON.stringify(PIN)+';\nexport const SOUND_CARDS=Object.freeze({\n'+Object.entries(out).map(([n,rows])=>'  '+n+':Object.freeze('+JSON.stringify(rows)+')').join(',\n')+'\n});\n';
const dest=path.join(__dirname,'..','platform','data','phonics','sound-cards.mjs');
if(process.argv.includes('--check')){if(fs.readFileSync(dest,'utf8')!==content)throw Error('Generated sound-card text differs');}else fs.writeFileSync(dest,content);
console.log(Object.keys(out).length+' lessons, '+Object.values(out).reduce((s,x)=>s+x.length,0)+' textual sound cards');
