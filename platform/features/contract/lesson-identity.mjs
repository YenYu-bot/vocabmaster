// 通用教材的課 ID：課本與單元的原始 ID 決定，不受名稱、排序、年級、班級或教材字表更新影響。
// 舊 FP1～FP12 與 L1～L40 等識別碼不改；新鍵保留 unit- 前綴，完整 SHA-256 以 base32 表示。
const alphabet='abcdefghijklmnopqrstuvwxyz234567';
export const isUnitLessonId=id=>typeof id==='string'&&/^unit-[a-z2-7]{52}$/.test(id);
const validPart=id=>typeof id==='string'&&id.length>0&&id.length<=128;
function base32(bytes){
  let out='',buffer=0,bits=0;
  for(const b of bytes){
    buffer=(buffer<<8)|b;bits+=8;
    while(bits>=5){bits-=5;out+=alphabet[(buffer>>>bits)&31];}
    buffer&=(1<<bits)-1;
  }
  if(bits)out+=alphabet[(buffer<<(5-bits))&31];
  return out;
}
export async function unitLessonId(courseId,unitId){
  if(!validPart(courseId)||!validPart(unitId))throw new Error('課程或單元 ID 無效');
  if(!globalThis.crypto?.subtle)throw new Error('此瀏覽器無法安全產生單元識別碼');
  // JSON 陣列有明確邊界，避免連接字串時 ab/c 與 a/bc 混淆。
  const bytes=new TextEncoder().encode(JSON.stringify(['bhcs-unit-v1',courseId,unitId]));
  return 'unit-'+base32(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes)));
}
// 舊契約保持相容；新通用課 ID 必須恰好對應一個課本單元，不可拿別課的獎勵資格。
export async function matchesTaskLesson(task){
  if(task?.lessonId!==undefined&&typeof task.lessonId!=='string')return false;
  if(!task?.lessonId?.startsWith('unit-'))return true;
  const scope=task.scope;
  if(!isUnitLessonId(task.lessonId)||!['unit','words'].includes(scope?.type)||
    !Array.isArray(scope.unitIds)||scope.unitIds.length!==1)return false;
  try{return task.lessonId===await unitLessonId(scope.courseId,scope.unitIds[0]);}catch{return false;}
}
