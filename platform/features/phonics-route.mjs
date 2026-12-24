// 自然拼讀 40 堂的路線（純資料和純函式）。堂次、名稱照百宏自然拼讀課程（YenYu-bot/bhcs-phonics shared/lessons.js）。
// 每一堂教的字是百宏自然拼讀課程的字表（data/phonics-lessons.mjs），放在 VocabMaster 的 5 本課程裡（每堂一個單元 unit.lesson），
// 所以同一個字在今日任務、課程練習、自然拼讀是同一筆資料（英文、中文、唸音節、圖卡都一樣）。
import { phonicsLesson, deckIds } from '../data/phonics-lessons.mjs';
import { courseUnits, unitIds } from './course-select.mjs';

export const SEGMENTS = Object.freeze(['字母大小寫與常見發音', '短母音 CVC', '長母音、字尾 e、CVVC、CVCV', '混合子音、字尾整塊、CVC 翻回', '總複習、長字聽寫']);

const T = ['A B C D', 'E F G H', 'I J K L', 'M N O P', 'Q R S T', 'U V W X', 'Y Z 與大小寫、易混字母', '複習與第 1 段過關',
  '短 a', '短 e', '短 i', '短 o', '短 u', '五個短母音對比、字尾加 -s', '-ll、-ss、-ff、-ck 與 c、k、ck', '高頻字、句子與第 2 段過關',
  'a_e、i_e：字尾 e', 'o_e、u_e、e_e', '軟 c、軟 g', 'ai、ay', 'ee、ea', 'oa、ow、ie、igh', '開音節與 y 當母音', '第 3 段複習與高頻字',
  'l、r 開頭組合', 's 開頭組合與字尾組合', 'sh、ch、th、wh、tch', '-ng、-nk', '-all、-ild、-ind、-old、-dge、-le', 'ar、or、er、ir、ur', 'oo、ou、ow、oi、oy、au、aw', 'VC|V 翻回、弱讀與第 4 段過關',
  '兩個子音中間切（VC|CV）', '字尾 -s、-es、-ed、-ing', '雙音節閉音節長字', '不同音節類型組合字', '三音節長字', '總複習一：一個音節的字', '總複習二：長字聽寫', '期末過關'];
export const LESSONS = Object.freeze(T.map((t, i) => Object.freeze({ n: i + 1, seg: Math.floor(i / 8), title: t })));
export const lessonOf = n => LESSONS[n - 1] || null;
export const segLessons = seg => LESSONS.filter(l => l.seg === seg);

// 拼讀技能（站）。每一堂只開適合那一堂教學目的的站（data/phonics-lessons.mjs 的 skills），沒有的站寫原因（off）。
//   字母名還是字母音、字母音辨識、拼讀列車、陌生字救援用到字母音／子音組合／母音拼法的聲音，只走授權錄音（沒確認就不計分）；
//   換音列車、拼法分類、拆音節（聽到幾拍）、聽寫只用整個字（瀏覽器語音），拼字切塊（照拼讀規則切）不用聲音，可以計分。
export const SKILLS = Object.freeze([
  Object.freeze({ id: 'name', name: '字母名還是字母音', desc: '聽兩個聲音，選出字母音', icon: '🔤' }),
  Object.freeze({ id: 'listen', name: '字母音辨識', desc: '聽字，選出開頭（或結尾）的音', icon: '👂' }),
  Object.freeze({ id: 'blend', name: '拼讀列車', desc: '聽一塊一塊拼字切塊的音（sh、a_e…），把字母裝進車廂', icon: '🚂' }),
  Object.freeze({ id: 'swap', name: '換音列車', desc: '換一個字母變成新字', icon: '🔁' }),
  Object.freeze({ id: 'sort', name: '拼法分類', desc: '這個字用哪一種拼法、唸哪一種音', icon: '🗂️' }),
  Object.freeze({ id: 'syll', name: '拆音節', desc: '聽整個字，數一數有幾拍（口語音節）', icon: '👏' }),
  Object.freeze({ id: 'cut', name: '拼字切塊', desc: '照拼讀規則切開，判斷每一塊的母音唸長還是短（不是唸的拍子）', icon: '✂️' }),
  Object.freeze({ id: 'dict', name: '聽寫', desc: '聽整個字，自己拼出來', icon: '✍️' }),
  Object.freeze({ id: 'check', name: '陌生字救援', desc: '沒教過的字，聽一塊一塊拼字切塊的音自己拼', icon: '🛟' }),
]);
export const SKILL_IDS = Object.freeze(SKILLS.map(s => s.id));
export const skillOf = id => SKILLS.find(s => s.id === id) || null;
// 這一堂開的站、沒開的站和原因
export const lessonSkills = n => { const d = phonicsLesson(n); return d ? SKILLS.filter(s => d.skills[s.id]) : []; };
export const lessonOff = n => { const d = phonicsLesson(n); return d ? SKILLS.filter(s => !d.skills[s.id] && d.off[s.id]).map(s => ({ ...s, why: d.off[s.id] })) : []; };

// 這個班看得到的課程裡，哪個單元接到第 n 堂（百宏自然拼讀那 5 本的單元 lesson＝堂次）。
// ids：這一堂的字卡（必教字，可能有前幾堂的字——同一個 ID）；all：這個單元的全部字（單元引用的字也算，和課程練習看到的同一批）。
// courses 只能是這班看得到的課程（visibleCourses），所以沒分派給這班的那一段不會被接進來；找不到回 null。
export function lessonSet(n, courses, words) {
  for (const c of courses) {
    const u = (c.units || []).find(x => Number(x.lesson) === Number(n));
    if (!u) continue;
    const have = new Set(words.map(w => w.id));
    const all = unitIds(courseUnits(c, words).find(x => x.id === u.id) || { groups: [] });
    const deck = deckIds(n).filter(id => have.has(id));
    const ids = deck.length ? deck : all;
    if (ids.length) return { course: c, unit: u, ids, all };
  }
  return null;
}

// 首頁、路線用：這個班有放字的堂次
export const loadedLessons = (courses, words) => LESSONS.filter(l => lessonSet(l.n, courses, words)).map(l => l.n);
