// 舊版支援從 Excel 貼姓名與座號；新平台先讓老師核對每列，絕不把現有正式學號自動重建為合成帳號。
const cloud=/(^|[^a-z0-9])(bhcs[0-9]{4,5})(?![0-9a-z])/i;
export const rosterNameKey=name=>String(name??'').normalize('NFKC').replace(/\s+/gu,'').trim().toLowerCase();
const headings=new Set(['姓名','學生姓名','座號','學號','班級','name','studentname']);
const numeric=x=>/^\d+\.?$/.test(x);
export function rosterRows(text){
  const rows=[];
  for(const [i,raw] of String(text||'').split(/\r?\n/).entries()){
    if(!raw.trim())continue;
    const id=raw.match(cloud)?.[2]||'';
    const cells=raw.replace(cloud,'$1').split(/[\t,，]/).map(s=>s.trim()).filter(Boolean);
    const name=cells.find(s=>!numeric(s)&&!headings.has(rosterNameKey(s)))||'';
    const header=cells.length>0&&cells.every(s=>headings.has(rosterNameKey(s)));
    if(header)continue;
    rows.push({line:i+1,name,id,multi:cells.filter(s=>!numeric(s)).length>1,selected:true});
  }
  return rows;
}
export function rosterProblems(rows,existing,classId){
  const seen=new Map(), prior=new Map();
  existing.filter(a=>a.classes.includes(classId)).forEach(a=>{const k=rosterNameKey(a.name);if(!prior.has(k))prior.set(k,[]);prior.get(k).push(a.id);});
  return rows.map((row)=>{
    const name=String(row.name||'').trim(),k=rosterNameKey(name);
    const errors=[],warnings=[];
    if(row.id)errors.push('含既有正式學號；請由正式帳號對應流程處理，不在試跑建立');
    if(!name||numeric(name)||headings.has(k)||name.length>40||/[@\t,，]/.test(name)||cloud.test(name))errors.push('姓名缺漏或格式不符（最多 40 字）');
    if(prior.has(k))warnings.push('此班已有同姓名帳號 '+prior.get(k).join('、')+'，請確認是否同名不同人');
    if(seen.has(k))warnings.push('與前面第 '+seen.get(k)+' 列同名，請確認是否同名不同人');
    if(k&&!seen.has(k))seen.set(k,row.line);
    if(row.multi)warnings.push('多欄資料，已取第一個非座號欄，請核對姓名');
    return {errors,warnings};
  });
}

// 只比較準備新增的班，絕不透過預覽透露其他班名冊。
export const rosterVersion=(existing,classId)=>JSON.stringify(existing.filter(a=>a.classes.includes(classId)).map(a=>[a.id,a.name]).sort((a,b)=>a[0].localeCompare(b[0])));
