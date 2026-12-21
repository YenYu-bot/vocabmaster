// Conserve source text. Never translate an empty answer or infer a destination course.
const han = /\p{Script=Han}/u;
const section = /^(dialogue|word power|reading|vocabulary)$/i;
const num = /^\d{1,3}[.．、]?$/;
const inline = /^\d{1,3}(?:[.．、]\s*|\s+)(?=.*\p{Script=Han})/u;
const tidy = x => String(x ?? '').replace(/[\s\u200b]+/g, ' ').trim();
const wordKey = x => tidy(x).normalize('NFKC').toLowerCase();
const english = /^[a-zA-Z][a-zA-Z0-9 .,'’!?()/…&–\-]*$/;
const gloss = s => han.test(s) && !/[<>{}|"\uFFFD]/.test(s);
const answer = s => english.test(s) && !section.test(s);
const label = s => tidy(s).match(/\b(?:Unit|Lesson|Review|L)\s*\d{1,2}\b/i)?.[0] || '';
const makeRow = (raw, en, source) => ({zh:tidy(raw).replace(inline,''),en:tidy(en),source});
function leaves(c) {
  const lines = c?.children?.filter(n=>n.type==='paragraph').map(n=>tidy(n.text)).filter(s=>s&&!section.test(s));
  return lines?.length ? tidy(lines.join(' ')) : section.test(tidy(c?.text)) ? '' : tidy(c?.text);
}
function wordGroups(content) {
  const groups = [];
  let title = '', rows = [];
  for(const [index,node] of content.entries()){
    if(node.type==='paragraph'){
      const next = label(node.text);
      if(next && next!==title){
        if(rows.length) groups.push({title:title||'Word 文件',rows});
        title=next;rows=[];
      }
    }
    if(node.type!=='table') continue;
    for(const [i,tr] of (node.children||[]).entries()){
      const cells=(tr.children||[]).map(leaves);
      const source='表格 '+(index+1)+'，第 '+(i+1)+' 列';
      if(cells.some(c=>num.test(c))){
        // Legacy DOC may expose hard line breaks inside a Chinese cell as additional cells.
        for(let j=0;j<cells.length;){
          if(!num.test(cells[j])) {j++;continue;}
          const marker=cells[j++];
          const fields=[];
          while(j<cells.length&&!num.test(cells[j])) fields.push(cells[j++]);
          const e=fields.findIndex(answer);
          const meaning=fields.slice(0,e<0?fields.length:e).filter(s=>s).join('');
          if(meaning) rows.push(makeRow(meaning,e<0?'':fields.slice(e).filter(Boolean).join(' '),source+' · '+marker));
        }
      }else{
        // OOXML parallel tables use meaning/answer cell pairs, sometimes without a number.
        for(let j=0;j+1<cells.length;j+=2) if(gloss(cells[j])){
          rows.push(makeRow(cells[j],cells[j+1],source));
        }
      }
    }
  }
  if(rows.length)groups.push({title:title||'Word 文件',rows});
  return groups;
}
function lineText(tokens){
  let end=-Infinity, s='';
  for(const t of tokens.sort((a,b)=>a.x-b.x)){
    s += (s && t.x-end>1.8?' ':'') + t.s;
    end=t.x+t.w;
  }
  return tidy(s);
}
function pdfRulers(list, ops) {
  let m=[1,0,0,1,0,0];
  const stack=[], out=[];
  for(const [i,op] of list.fnArray.entries()){
    const a=list.argsArray[i];
    if(op===ops.save)stack.push(m);
    else if(op===ops.restore)m=stack.pop()||m;
    else if(op===ops.transform&&a){
      const [x,y,u,v,l,t]=a, [A,B,C,D,E,F]=m;
      m=[A*x+C*y,B*x+D*y,A*u+C*v,B*u+D*v,A*l+C*t+E,B*l+D*t+F];
    }else if(op===ops.constructPath&&a?.[2]?.length===4&&Math.abs(m[1])+Math.abs(m[2])<0.0001){
      const [x,y,x2,y2]=a[2], l=m[0]*x+m[4],r=m[0]*x2+m[4];
      if(Math.abs(r-l)>35&&Math.abs((y2-y)*m[3])<=1.5)out.push({l:Math.min(l,r),r:Math.max(l,r),y:(y+y2)/2*m[3]+m[5]});
    }
  }
  return out;
}
function pdfGroup(items, page, rulers=[]){
  const tokens = items.filter(t=>t.str?.trim()).map(t=>({s:tidy(t.str),x:t.transform[4],y:t.transform[5],w:t.width||0}));
  const marks=tokens.filter(t=>num.test(t.s)||inline.test(t.s));
  const cols=[];
  for(const m of marks.sort((a,b)=>a.x-b.x)){
    const c=cols.find(c=>m.x-c[0].x<14);
    if(c)c.push(m);else cols.push([m]);
  }
  // Keep source markers separate from the editable preview, including single-marker columns.
  const markerNumber=m=>m.s.match(/^\d+/)[0];
  for(const col of cols)col.sort((a,b)=>b.y-a.y);
  const paired=new Set();
  const reliable=cols.filter(c=>c.length>=2);
  const headerY = marks.length ? Math.max(...marks.map(m=>m.y))+22 : Infinity;
  const title=(label(lineText(tokens.filter(t=>t.y>headerY)))||'未辨識課次')+' · 第 '+page+' 頁';
  const rows=[];
  for(let c=0;c<reliable.length;c++){
    const anchors=reliable[c], column=cols.indexOf(anchors)+1;
    const starts=reliable.map(list=>Math.min(...list.map(m=>m.x)));
    const left=starts[c]-3,right=(starts[c+1]??Infinity)-3;
    const body=tokens.filter(t=>t.x>=left&&t.x<right&&t.y<headerY&&!section.test(t.s));
    const pack=(parts, marker, verifiedGrid)=> {
      const x=parts.filter(t=>!num.test(t.s));
      const zh=x.filter(t=>han.test(t.s));
      if(!zh.length&&!marker)return;
      // English snippets embedded within the Chinese explanation are usually left of
      // the first answer token. Preserve only consistently separated fields.
      const answerParts=x.filter(t=>!han.test(t.s)&&/[a-z]/i.test(t.s));
      const typical = answerParts.filter(t=>t.x>Math.min(...zh.map(z=>z.x))+20);
      const edge=Math.min(...typical.map(t=>t.x))-2;
      const en=typical;
      const meaning=x.filter(t=>han.test(t.s)||t.x<edge).sort((a,b)=>Math.abs(a.y-b.y)>4?b.y-a.y:a.x-b.x)
        .map(t=>t.s.replace(inline,'')).join('');
      const row=makeRow(meaning,lineText(en),'第 '+page+' 頁 · 第 '+column+' 欄'+(marker?' · '+marker.s:''));
      if(!verifiedGrid&&row.en)row.note='未辨識表格分隔線，請核對配對';
      if(/[嬍嬎嬏嬱]/.test(row.zh))row.note='PDF 字形疑似有誤，請比對原檔';
      rows.push(row);
      if(marker&&row.en&&row.zh)paired.add(marker);
    };
    const guide = rulers.filter(r=>r.r>=left+75&&r.l<left+50&&r.y<headerY+30)
      .map(r=>Math.round(r.y*2)/2);
    const lines=[...new Set(guide)].sort((a,b)=>b-a);
    const bands=lines.slice(1).flatMap((bottom,i)=>lines[i]-bottom>=9 && lines[i]-bottom<=90 ?
      [{top:lines[i],bottom}] : []);
    const bandOf=t=>bands.find(b=>t.y>b.bottom&&t.y<=b.top);
    if(anchors.filter(bandOf).length>=anchors.length*0.9){
      const handled=new Set();
      for(const band of bands){
        const here=body.filter(t=>bandOf(t)===band);
        const nums=anchors.filter(t=>bandOf(t)===band);
        if(nums.length>1)continue;
        if(nums.length||here.some(t=>han.test(t.s))&&here.some(t=>answer(t.s))){
          pack(here,nums[0],true);
          nums.forEach(m=>handled.add(m));
        }
      }
      for(const m of anchors)if(!handled.has(m)){
        const near=body.filter(t=>Math.abs(t.y-m.y)<=12 && !bandOf(t) && anchors.every(a=>Math.abs(t.y-m.y)<=Math.abs(t.y-a.y)));
        pack(near,m,false);
      }
    } else {
      // Unknown layout: proximity gives a draft, not a verified cell pair.
      for(const a of anchors){
        const here=body.filter(t=>Math.abs(t.y-a.y)<=12&&anchors.every(b=>Math.abs(t.y-a.y)<=Math.abs(t.y-b.y)));
        pack(here,a,false);
      }
    }
  }
  const unpaired=[];
  let numberingGap=false;
  for(const [column,col] of cols.entries()){
    const totals=new Map(), seen=new Map();
    for(const marker of col){
      const n=markerNumber(marker);
      totals.set(n,(totals.get(n)||0)+1);
    }
    for(const [i,marker] of col.entries()){
      const number=markerNumber(marker), occurrence=(seen.get(number)||0)+1;
      seen.set(number,occurrence);
      if(i>0&&Number(number)-Number(markerNumber(col[i-1]))>1)numberingGap=true;
      if(!paired.has(marker))unpaired.push({number,column:column+1,occurrence:totals.get(number)>1?occurrence:null});
    }
  }
  return {title,rows,unreadable:!rows.length,pdfCoverage:{page,unpaired,numberingGap}};
}
// 斜線分開的英文答案，例如 woman / women、color / colour。
const answerParts = en => tidy(en).split('/').map(tidy).filter(Boolean);
function quality({en,zh,note,multi}){
  if(note)return note;
  if(!en)return zh?'缺少英文答案':'未擷取到可配對的文字';
  if(!answer(en)||!gloss(zh)||en.length>160||zh.length>200||/[\uE000-\uF8FF\uFFFD]/u.test(zh))return '字形或配對需確認';
  if(en.includes('/')){
    const parts=answerParts(en);
    if(parts.length<2||parts.some(p=>!answer(p)))return '字形或配對需確認';
    // 單複數要拆成兩筆，拼法變體才同一題接受兩種拼法；由老師選，系統不猜。
    if(multi!=='variants')return '有 '+parts.length+' 個英文答案，請選擇拆成 '+parts.length+' 筆，或同一題接受這些拼法';
  }
  return '';
}
// 老師選「拆成多筆」：每個英文各一筆，中文先沿用，老師可再補註（例如單數／複數）。
function splitRow(row){
  return answerParts(row.en).map((en,i,all)=>({...row,en,multi:undefined,selected:false,
    source:row.source+' · 拆分 '+(i+1)+'/'+all.length}));
}
// 老師選「同一題接受這些拼法」：存成 color / colour，拼字題兩種都算對。
const variantAnswer = en => answerParts(en).join(' / ');
// 找出會被擋下、不會匯入的意思衝突，好在預覽裡逐筆列出來。和 planRows 用同一套判斷。
// 回傳 Map(row → {kind:'existing', zh} 或 {kind:'file', meanings})
function conflictNotes(rows, existing){
  const prior=new Map(existing.map(w=>[wordKey(w.en),tidy(w.zh)]));
  const same=new Map(), notes=new Map();
  for(const row of rows){
    if(!row.selected)continue;
    const clean={en:tidy(row.en),zh:tidy(row.zh)};
    if(quality({...clean,note:row.note,multi:row.multi}))continue;
    const k=wordKey(clean.en);
    if(prior.has(k)){
      if(prior.get(k)!==clean.zh)notes.set(row,{kind:'existing',zh:prior.get(k)});
      continue;
    }
    if(!same.has(k))same.set(k,[]);
    same.get(k).push(row);
  }
  for(const list of same.values()){
    const meanings=[...new Set(list.map(r=>tidy(r.zh)))];
    if(meanings.length>1)for(const r of list)notes.set(r,{kind:'file',meanings});
  }
  return notes;
}
function planRows(rows, existing){
  const prior=new Map(existing.map(w=>[wordKey(w.en),tidy(w.zh)]));
  const selected=new Map(), conflicting=new Set();
  const result={added:[],duplicates:0,conflicts:0,invalid:0};
  for(const row of rows){
    const clean={en:tidy(row.en),zh:tidy(row.zh)};
    if(quality({...clean,note:row.note,multi:row.multi})){result.invalid++;continue;}
    const k=wordKey(clean.en);
    if(prior.has(k)){
      if(prior.get(k)===clean.zh)result.duplicates++;else result.conflicts++;
    }else if(conflicting.has(k))result.conflicts++;
    else if(selected.has(k)){
      if(selected.get(k).zh===clean.zh)result.duplicates++;
      else {selected.delete(k);conflicting.add(k);result.conflicts+=2;}
    }else selected.set(k,clean);
  }
  result.added=[...selected.values()];
  return result;
}
export {wordGroups,pdfGroup,pdfRulers,quality,planRows,conflictNotes,splitRow,variantAnswer,tidy,wordKey};
