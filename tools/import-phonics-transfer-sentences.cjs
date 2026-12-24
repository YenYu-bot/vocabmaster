// Original unseen-sentence practice, separate from teaching sentences. No audio or examinations imported.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const PIN='4d6c1c88be1754a8a3692a9379510ba213863afb',src=process.argv[2];
if(!src)throw Error('Usage: node tools/import-phonics-transfer-sentences.cjs <bhcs-phonics clone> [--check]');
const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
if(git('rev-parse','HEAD').trim()!==PIN)throw Error('Source HEAD differs from pinned source');
const p12=JSON.parse(git('show',PIN+':src/p12/d.json')),p35={};
for(const line of git('show',PIN+':src/p35/data3.js').split('\n')){const m=/^const (\w+)=(.*);\s*$/.exec(line);if(m)p35[m[1]]=JSON.parse(m[2]);}
const all=[...p12.LS,...p35.LS3],teaching=new Set(all.flatMap(l=>l.sents||[])),out={};
for(const L of all){if(!L.transS?.length)continue;if(!L.acts.includes('transfer')||L.transS.some(x=>typeof x!=='string'||!x.trim()||teaching.has(x)))throw Error('Unseen source overlaps or not enabled '+L.n);out[L.n]=L.transS;}
const content='// Original BHCS transS only, source '+PIN+'. Do not include in normal teaching sentences.\nexport const TRANSFER_SOURCE='+JSON.stringify(PIN)+';\nexport const TRANSFER_SENTENCES=Object.freeze({\n'+Object.entries(out).map(([n,rows])=>'  '+n+':Object.freeze('+JSON.stringify(rows)+')').join(',\n')+'\n});\n';
const dest=path.join(__dirname,'..','platform','data','phonics','transfer-sentences.mjs');
if(process.argv.includes('--check')){if(fs.readFileSync(dest,'utf8')!==content)throw Error('Generated transfer sentences differ');}else fs.writeFileSync(dest,content);
console.log(Object.keys(out).length+' lessons, '+Object.values(out).reduce((s,x)=>s+x.length,0)+' unseen-sentence practice cards');
