// 自然拼讀 40 堂的路線（純資料和純函式）。堂次、名稱照百宏自然拼讀課程（YenYu-bot/bhcs-phonics shared/lessons.js）。
// 每一堂教的字不在這裡：一律用課程單元 unit.lesson 接過來的同一批單字 ID（見 data/adapter.mjs），
// 所以同一個字在今日任務、課程練習、自然拼讀是同一筆資料（英文、中文、音節、圖卡都一樣）。

export const SEGMENTS = Object.freeze(['字母大小寫與常見發音', '短母音 CVC', '長母音、字尾 e、CVVC、CVCV', '混合子音、字尾整塊、CVC 翻回', '總複習、長字聽寫']);

const T = ['A B C D', 'E F G H', 'I J K L', 'M N O P', 'Q R S T', 'U V W X', 'Y Z 與大小寫、易混字母', '複習與第 1 段過關',
  '短 a', '短 e', '短 i', '短 o', '短 u', '五個短母音對比、字尾加 -s', '-ll、-ss、-ff、-ck 與 c、k、ck', '高頻字、句子與第 2 段過關',
  'a_e、i_e：字尾 e', 'o_e、u_e、e_e', '軟 c、軟 g', 'ai、ay', 'ee、ea', 'oa、ow、ie、igh', '開音節與 y 當母音', '第 3 段複習與高頻字',
  'l、r 開頭組合', 's 開頭組合與字尾組合', 'sh、ch、th、wh、tch', '-ng、-nk', '-all、-ild、-ind、-old、-dge、-le', 'ar、or、er、ir、ur', 'oo、ou、ow、oi、oy、au、aw', 'VC|V 翻回、弱讀與第 4 段過關',
  '兩個子音中間切（VC|CV）', '字尾 -s、-es、-ed、-ing', '雙音節閉音節長字', '不同音節類型組合字', '三音節長字', '總複習一：一個音節的字', '總複習二：長字聽寫', '期末過關'];
export const LESSONS = Object.freeze(T.map((t, i) => Object.freeze({ n: i + 1, seg: Math.floor(i / 8), title: t })));
export const lessonOf = n => LESSONS[n - 1] || null;
export const segLessons = seg => LESSONS.filter(l => l.seg === seg);

// 四個拼讀技能（照第 5 版原型的 PHGAMES）。練習是字母音辨識、拼讀列車、換音列車；挑戰是陌生字救援。
export const SKILLS = Object.freeze([
  Object.freeze({ id: 'listen', name: '字母音辨識', desc: '聽字，選出第一個音', icon: '👂' }),
  Object.freeze({ id: 'blend', name: '拼讀列車', desc: '聽一節一節的音，把字母裝進車廂', icon: '🚂' }),
  Object.freeze({ id: 'swap', name: '換音列車', desc: '換一個字母變成新字', icon: '🔁' }),
  Object.freeze({ id: 'check', name: '陌生字救援', desc: '沒教過的字，聽一個一個的音自己拼', icon: '🛟' }),
]);
export const skillOf = id => SKILLS.find(s => s.id === id) || null;

// 這個班看得到的課程裡，哪個單元接到第 n 堂。找不到就是「這一堂的單字還沒載入」。
// courses 只能是這班看得到的課程（visibleCourses），所以別班的單元不會被接進來。
export function lessonSet(n, courses, words) {
  for (const c of courses) {
    const u = (c.units || []).find(x => Number(x.lesson) === Number(n));
    if (!u) continue;
    const ids = words.filter(w => w.cid === c.id && w.unit === u.id).map(w => w.id);
    if (ids.length) return { course: c, unit: u, ids };
  }
  return null;
}

// 首頁、路線用：這個班有放字的堂次
export const loadedLessons = (courses, words) => LESSONS.filter(l => lessonSet(l.n, courses, words)).map(l => l.n);
