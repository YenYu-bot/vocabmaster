// Reproducible import of original lesson sentences only; never import audio, transfer test sentences or personal records.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const PIN='4d6c1c88be1754a8a3692a9379510ba213863afb';
const src=process.argv[2];if(!src)throw Error('Usage: node tools/import-phonics-sentences.cjs <bhcs-phonics clone> [--check]');
const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
if(git('rev-parse','HEAD').trim()!==PIN)throw Error('Source HEAD differs from pinned source');
const p12=JSON.parse(git('show',PIN+':src/p12/d.json')),p35={};
for(const line of git('show',PIN+':src/p35/data3.js').split('\n')){const m=/^const (\w+)=(.*);\s*$/.exec(line);if(m)p35[m[1]]=JSON.parse(m[2]);}
const lessons=[...p12.LS,...p35.LS3],out={};
for(const L of lessons){
 if(!L.acts.includes('sents'))continue;
 if(!Array.isArray(L.sents)||!L.sents.length||L.sents.some(x=>typeof x!=='string'||!x.trim()))throw Error('Missing original lesson sentences '+L.n);
 out[L.n]=L.sents;
}
const content='// Original BHCS lesson sentences, source '+PIN+'; generated with tools/import-phonics-sentences.cjs.\n// No unseen transfer sentences or recordings.\nexport const SENTENCE_SOURCE='+JSON.stringify(PIN)+';\nexport const SENTENCES=Object.freeze({\n'+Object.entries(out).map(([n,list])=>'  '+n+':Object.freeze('+JSON.stringify(list)+')').join(',\n')+'\n});\nexport const SIGHT_FROM=Object.freeze('+JSON.stringify(p35.SIGHTN)+');\n';
const dest=path.join(__dirname,'..','platform','data','phonics','sentences.mjs');
if(process.argv.includes('--check')){if(fs.readFileSync(dest,'utf8')!==content)throw Error('Generated sentences differ');}else fs.writeFileSync(dest,content);
console.log(Object.keys(out).length+' lessons, '+Object.values(out).reduce((s,x)=>s+x.length,0)+' original sentences');
