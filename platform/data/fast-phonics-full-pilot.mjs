// 第④B1步：12課合成資料的單一字庫／班級配課，不接正式資料或新計分 UI。
// 27 個新詞的中文是編寫給試跑的常用詞義，不是原書翻譯；正式前需覆核。
// 原有165個字不改義、不改所有者、不新增副本。FP1 保留既有課程和單元 ID。
import { FAST_PHONICS_PILOT_ID } from './fast-phonics-pilot.mjs';
import { fastPhonicsCatalog } from './fast-phonics-catalog.mjs';
import { phonicsWordId } from './phonics-lessons.mjs';

const DRAFT_MEANINGS = Object.freeze({
  bib:['圍兜','n.'], rib:['肋骨','n.'], cop:['警察（口語）','n.'], log:['原木','n.'],
  jug:['有把手的水壺','n.'], case:['盒子；容器','n.'], wipe:['擦拭','v.'],
  slope:['斜坡','n.'], phone:['電話','n.'], role:['角色','n.'],
  cure:['治療；治癒','v.'], fuse:['保險絲','n.'], June:['六月','n.'], pure:['純淨的','adj.'], sure:['確定的','adj.'],
  blue:['藍色','adj.'], prince:['王子','n.'], princess:['公主','n.'], flute:['長笛','n.'],
  swan:['天鵝','n.'], wash:['清洗','v.'],
  afternoon:['下午','n.'], desert:['沙漠（名詞）','n.'], hair:['頭髮','n.'], pair:['一對','n.'], ruler:['尺','n.'], under:['在…下方','prep.']
});

export function buildFastPhonicsFullPilot(existingWords) {
  const catalog = fastPhonicsCatalog(existingWords);
  const existing = new Map(existingWords.map(w=>[w.id,w]));
  const newWords = [];
  const units = catalog.map(u=>{
    const ids = u.words.map(w=>{
      if (w.wordId) return w.wordId;
      const id=phonicsWordId(w.en), d=DRAFT_MEANINGS[w.en];
      if(!d || existing.has(id) || newWords.some(x=>x.id===id)) throw new Error('Fast Phonics pilot word conflict or missing draft: '+w.en);
      newWords.push({id, en:w.en, zh:d[0], pos:d[1], cid:FAST_PHONICS_PILOT_ID, unit:u.id, rule:w.label, zhBy:'pilot-draft-needs-review'});
      return id;
    });
    // 這個群組是課本順序而非單一語音規則；詳細逐字規則保存在 metadata，給下一批活動使用。
    // 不讓 courseUnits 把同標籤合併重排，老師選前8字時必須是原書編號1–8。
    return {id:u.id,name:u.name,goal:u.goal,groups:[{rule:'原書順序',wordIds:ids}],
      roles:Object.fromEntries(ids.map((id,i)=>[id,u.words[i].role])),
      pilotWordRules:Object.fromEntries(ids.map((id,i)=>[id,{group:u.words[i].rule,spellingFamily:u.words[i].spellingFamily,label:u.words[i].label,...(u.words[i].sound?{sound:u.words[i].sound}:{}),...(u.words[i].sense?{sense:u.words[i].sense}:{})}])),
      plannedActivities:u.plannedActivities.slice(), soundScoring:'not-enabled'};
  });
  return {course:{id:FAST_PHONICS_PILOT_ID,name:'Fast Phonics（12 課合成試跑）',classIds:['demo-A'],sortOrder:-1,gradeLevel:'國小',units},newWords};
}
