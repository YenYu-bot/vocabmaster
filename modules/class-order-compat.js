// A managed order becomes effective on its Taiwan date, without rewriting course metadata.
export const PLATFORM_ORDER='platformOrder';
export const LEGACY_ORDER_MESSAGE='本班課本順序由新版管理，請到新版調整明日順序。';
const isIds=x=>Array.isArray(x)&&x.length<=1000&&new Set(x).size===x.length&&x.every(id=>typeof id==='string'&&id.length>0);
const dateOk=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
export function orderRecord(raw={}){
  const r=raw?.[PLATFORM_ORDER];
  if(r===undefined)return {revision:0,currentIds:null};
  if(!r||!Number.isSafeInteger(r.revision)||r.revision<1||!(r.currentIds===null||isIds(r.currentIds))||!isIds(r.pending?.ids)||!dateOk(r.pending?.effectiveDate))throw Object.assign(Error('新版課本順序不完整，請主管確認'),{code:'invalid-platform-order'});
  return r;
}
export function effectiveOrderIds(raw,date){
  const r=orderRecord(raw);return r.pending?.effectiveDate<=date?r.pending.ids:r.currentIds;
}
export function managedCourseComparator(raw,date,fallback){
  const ids=effectiveOrderIds(raw,date);
  if(!ids)return fallback;
  const rank=new Map(ids.map((id,i)=>[id,i]));
  return (a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity)||fallback(a,b);
}
export function assertLegacyOrderWritable(raw){if(orderRecord(raw).revision)throw Object.assign(Error(LEGACY_ORDER_MESSAGE),{code:'legacy-class-order'});}
