// Source-derived teacher assessment pools; no recordings, no live student or teacher records.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const PIN='4d6c1c88be1754a8a3692a9379510ba213863afb',src=process.argv[2];
if(!src)throw Error('Usage: node tools/import-phonics-teacher-pools.cjs <bhcs-phonics clone> [--check]');
const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
if(git('rev-parse','HEAD').trim()!==PIN)throw Error('Source HEAD differs from pinned source');
const p12=JSON.parse(git('show',PIN+':src/p12/d.json')),beats=JSON.parse(git('show',PIN+':src/shared/beats.json')),p35={};
for(const line of git('show',PIN+':src/p35/data3.js').split('\n')){const m=/^const (\w+)=(.*);\s*$/.exec(line);if(m)p35[m[1]]=JSON.parse(m[2]);}
const uniq=a=>[...new Set(a)],teach=L=>(L.fam||[]).flatMap(x=>x[1]),ls=p35.LS3,by=new Map(ls.map(l=>[l.n,l])),taughtTo=n=>uniq(ls.filter(l=>l.n<=n).flatMap(teach)),tr=ns=>uniq(ns.flatMap(n=>by.get(n).trans||[]));
const stage1=Object.fromEntries(Object.entries(p12.B1W).map(([k,v])=>[k,uniq(v.map(w=>w[0]))]));
const stage2=uniq(p12.LS.filter(l=>l.b===2&&l.n<=15).flatMap(l=>[...teach(l),...(l.sets||[]).flat()]));
const stage3=taughtTo(23),stage4=uniq(by.get(32).review.flatMap(n=>teach(by.get(n)))),stage5=taughtTo(40);
const long=taughtTo(37).filter(w=>p35.LESSON[w]>=32&&p35.SYL3[w]);
const syll4=stage4.filter(w=>p35.SYL3[w]),syll5=[...long,...p35.UNL];
const syll=Object.fromEntries(uniq([...syll4,...syll5]).filter(w=>{const b=beats[w]?.split('-');return b&&b.join('').toLowerCase()===w.toLowerCase()&&b.length===p35.SYL3[w]?.p?.length&&Number.isInteger(p35.SYL3[w]?.s)&&p35.SYL3[w].s>=0&&p35.SYL3[w].s<b.length;}).map(w=>[w,{beatCount:beats[w].split('-').length,stress:p35.SYL3[w].s,spelling:p35.SPLIT[w]||''}]));
const data={stage1,stage2,transfer2:p12.POOL_TEST,stage3,transfer3:tr([17,18,19,20,21,22,23]),stage4,transfer4:tr([25,26,27,28,29,30,31,32]),stage5,long,unseen5:p35.UNL,syll4,syll5,syll};
const content='// Pinned original teacher assessment pools only, source '+PIN+'.\n// Synthetic teacher preview, not a server-confidential examination.\nexport const TEACHER_POOL_SOURCE='+JSON.stringify(PIN)+';\nexport const TEACHER_POOLS=Object.freeze({\n'+Object.entries(data).map(([k,v])=>'  '+k+':'+JSON.stringify(v)).join(',\n')+'\n});\n';
const dest=path.join(__dirname,'..','platform','data','phonics','teacher-pools.mjs');
if(process.argv.includes('--check')){if(fs.readFileSync(dest,'utf8')!==content)throw Error('Generated teacher pools differ');}else fs.writeFileSync(dest,content);
console.log('Original teacher pools: '+[stage2.length,stage3.length,stage4.length,stage5.length].join(', ')+' taught words; '+long.length+' taught long words; '+p35.UNL.length+' unseen long words');
