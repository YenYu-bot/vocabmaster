import { courseMetaProblems } from './contract/answers.mjs';
export const COURSE_META_KEYS=Object.freeze(['category','gradeLevel','edition','volume']);
// Same inference as existing VocabMaster; clear category to fall back to the name.
export function courseCategory(course){
  if(typeof course?.category==='string'&&course.category.trim())return course.category.trim();
  const name=String(course?.name||'').trim();
  const marker=name.match(/\s*(?:[LU]\d|Unit\s*\d|Lesson\s*\d|第\s*\d+\s*課)/i);
  if(marker&&marker.index>0)return name.slice(0,marker.index).trim();
  return name.match(/^[\u4e00-\u9fa5A-Za-z0-9]{2,8}/)?.[0]||'其他';
}
export function cleanCourseMeta(patch){
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!COURSE_META_KEYS.includes(k)))return {errors:['課程資料欄位不受支援']};
  const next={};
  for(const [k,v] of Object.entries(patch)){
    if(v===null||v===''){next[k]=null;continue;}
    if(typeof v!=='string')return {errors:['課程資料必須為文字']};
    next[k]=v.trim()||null;
  }
  const values=Object.fromEntries(Object.entries(next).filter(([,v])=>v!==null));
  const errors=courseMetaProblems(values);
  if(values.category?.length>40)errors.push('教材分類最多 40 字');
  return {next,errors};
}
export function removeClearedMeta(c){
  const result={...c};for(const k of COURSE_META_KEYS)if(result[k]===null)delete result[k];return result;
}
export function courseMetaVersion(c){return JSON.stringify(COURSE_META_KEYS.map(k=>c?.[k]??null));}
export function filterCourses(courses,{category='',grade='',query=''}={}){
  const q=String(query).trim().toLowerCase();
  return courses.filter(c=>(!category||courseCategory(c)===category)&&(!grade||c.gradeLevel===grade)&&(!q||[c.name,courseCategory(c),c.gradeLevel,c.edition,c.volume].filter(Boolean).some(v=>String(v).toLowerCase().includes(q))));
}
