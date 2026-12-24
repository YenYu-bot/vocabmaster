// Fast Phonics 教材盤點（第④A步；只有使用者提供的英文原始字表，尚不接正式課程或計分）。
// Word List, pp.1–12：每頁按印刷號碼 1–16 而非 PDF 文字抽取順序。原書沒有中文或活動目標，以下皆為教學規劃。
// 文字或語意尚待確認的字保留來源拼法，不把另一套 40 堂額外字混進來。
import { phonicsWords, phonicsWordId } from './phonics-lessons.mjs';

export const FAST_PHONICS_SOURCE = 'Fast Phonics_Word List_Eng.pdf';
const source = [
  "bag bat can cap cat dad ham jam man map rag sad bad fan hat lap".split(' '), // Unit 1
  "big fix hip hit kid lid lip pig pin sit six win bib chin in rib".split(' '), // Unit 2
  "bed cop dog hen hot log not pen pet red top wet box fox leg peg".split(' '), // Unit 3
  "bug bun cub cup cut gum hum hut jug pup run tub bud fun mud sun".split(' '), // Unit 4
  "cake cape case date gate lake name same save tape vase wave cane lane make take".split(' '), // Unit 5
  "bike bite dive five hide kite like lime line nine ride time pipe side wide wipe".split(' '), // Unit 6
  "bone cone dome hole home hope nose note pole rose slope vote hose phone role rope".split(' '), // Unit 7
  "cube cure cute dune fuse June mule mute pure rule tube use duke huge sure tune".split(' '), // Unit 8
  "black blue brown brush clap clock crab crown plant plate prince princess flag flute friend frog".split(' '), // Unit 9
  "chicken drink lunch pink ring ship sing snake snow swan swim wash thank three whale white".split(' '), // Unit 10
  "bee book cook cow house leaf moon mouse now seal spoon tree boil boy coin toy".split(' '), // Unit 11
  "afternoon bird corn desert farm girl hair hard horse hurt nurse pair car ruler star under".split(' '), // Unit 12
];
export const FAST_PHONICS_WORD_LISTS = Object.freeze(source.map(Object.freeze));

const asList = s => s ? s.split(' ') : [];
// 規則群組是每課教學重點，與「口語音節」不同；contrast 仍是課本字，非必須排除。
const lessons = [
  ['短母音 a · CVC', '辨認 a /æ/；拼讀、拼寫三音 CVC 字。', [
    ['short-a-cvc', 'CVC 短 a', source[0].join(' ')]
  ], 'change'],
  ['短母音 i', '辨認 i /ɪ/；由 CVC 延伸至 VC、ch 及字尾 x。', [
    ['short-i-cvc', 'CVC 短 i', 'big hip hit kid lid lip pig pin sit win bib rib'],
    ['short-i-x', '短 i＋字尾 x（/ks/）', 'fix six', 'contrast'],
    ['short-i-digraph', 'ch＋短 i', 'chin', 'contrast'],
    ['short-i-vc', 'VC 短 i', 'in', 'contrast']
  ], 'change'],
  ['短母音 e／o', '比較短 e 與短 o，依聲音和拼法區分兩組，不把它們當同一音。', [
    ['short-e-cvc', 'CVC 短 e', 'bed hen pen pet red wet leg peg'],
    ['short-o-cvc', 'CVC 短 o', 'cop dog hot log not top'],
    ['short-o-x', '短 o＋字尾 x（/ks/）', 'box fox', 'contrast']
  ], 'pattern-sort'],
  ['短母音 u · CVC', '辨認 u /ʌ/，拼讀、拼寫短 u 的 CVC 字。', [
    ['short-u-cvc', 'CVC 短 u', source[3].join(' ')]
  ], 'change'],
  ['長母音 a · a_e', '辨認字尾不發音 e 的 a_e，讀長 a /eɪ/。', [
    ['long-a-e', 'a_e', source[4].join(' ')]
  ], 'vowel-repair'],
  ['長母音 i · i_e', '辨認 i_e，讀長 i /aɪ/，不把字尾 e 當另一拍。', [
    ['long-i-e', 'i_e', source[5].join(' ')]
  ], 'vowel-repair'],
  ['長母音 o · o_e', '辨認 o_e，練習長 o；slope、phone 仍是原書延伸字。', [
    ['long-o-e', 'o_e', 'bone cone dome hole home hope nose note pole rose vote hose role rope'],
    ['long-o-e-extended', '子音群／組合＋o_e', 'slope phone', 'contrast']
  ], 'vowel-repair'],
  ['長母音 u · u_e 與對照', '練習 u_e 的 /juː/、/uː/；遇 r 前後的特殊讀法比較，不宣稱全部同一音。', [
    ['long-u-e', 'u_e（依字與口音 /juː/ 或 /uː/）', 'cube cute dune fuse June mule mute rule tube use duke huge tune'],
    ['u-r-contrast', 'ure 特殊讀法', 'cure pure sure', 'contrast']
  ], 'pattern-sort'],
  ['起首混合子音 · l／r', '保留起首各子音的聲音，從 bl、br 等組合延伸到長字；不再限制 CVC。', [
    ['blend-bl', 'bl', 'black blue'], ['blend-br', 'br', 'brown brush'],
    ['blend-cl', 'cl', 'clap clock'], ['blend-cr', 'cr', 'crab crown'],
    ['blend-pl', 'pl', 'plant plate'], ['blend-pr', 'pr', 'prince princess'],
    ['blend-fl', 'fl', 'flag flute'], ['blend-fr', 'fr', 'friend frog']
  ], 'pattern-sort'],
  ['子音組合與混合子音', '辨認 ch、sh、th、wh、ng、nk 與 sn、sw、dr、thr 等組合，區分拼法與聲音。', [
    ['digraph-ch', 'ch', 'chicken lunch'], ['cluster-dr-nk', 'dr／nk', 'drink'],
    ['final-nk', 'nk', 'pink'], ['final-ng', 'ng', 'ring sing'], ['digraph-sh', 'sh', 'ship wash'],
    ['blend-sn', 'sn', 'snake snow'], ['blend-sw', 'sw', 'swan swim'],
    ['digraph-th', 'th（可另有 nk）', 'thank'], ['cluster-thr', 'thr', 'three'],
    ['digraph-wh', 'wh', 'whale white']
  ], 'pattern-sort'],
  ['母音組合 · ee／ea、oo、ow／ou、oi／oy', '由字母組合辨認常見拼法；同一 oo 的 /ʊ/ 和 /uː/ 必須分開辨音。', [
    ['ee-ea', 'ee／ea', 'bee leaf seal tree'],
    ['oo-short', 'oo /ʊ/', 'book cook'],
    ['oo-long', 'oo /uː/', 'moon spoon'],
    ['ow-ou', 'ow／ou /aʊ/', 'cow house mouse now'],
    ['oi-oy', 'oi／oy /ɔɪ/', 'boil boy coin toy']
  ], 'pattern-sort'],
  ['r 控制母音與多音節延伸', '辨認 ar、or、ir／ur、air 與 er；分辨重讀與非重讀，多音節字用完整讀音與聽拍練習。', [
    ['r-ar', 'ar', 'farm hard car star'],
    ['r-or', 'or', 'corn horse'],
    ['r-ir-ur', 'ir／ur', 'bird girl hurt nurse'],
    ['r-air', 'air', 'hair pair'],
    ['r-er', 'er（非重讀字尾）', 'under'],
    ['r-extension', '多音節與字內其他規則', 'afternoon desert ruler', 'contrast']
  ], 'pattern-sort']
];

const notes = Object.freeze({
  use: { sense: '動詞使用 /juːz/；名詞用途 /juːs/', sound: 'sense-required' },
  desert: { sense: '名詞沙漠（前重音）；動詞拋棄（後重音）', sound: 'sense-required' },
  fuse: { sense: '需選定課程語意；同形可作名詞或動詞' },
  June: { display: 'June', sense: '月份名稱，保留首字大寫' },
  pure: { sound: 'accent-sensitive' }, cure: { sound: 'accent-sensitive' }, sure: { sound: 'accent-sensitive' },
  // 多音節不套 CVC 換單音規則；切塊與口語音節另外教學。
  afternoon: { syllables: 3 }, princess: { syllables: 2 }, chicken: { syllables: 2 },
  ruler: { syllables: 2 }, under: { syllables: 2 }
});
export const FAST_PHONICS_PILOT_ACTIVITY_PLAN = Object.freeze({
  meaning: '看中文選字（有已確認詞義才開）',
  listen: '聽整字辨認（需核對音源及排除同音答案）',
  build: '拼字組裝（依本課拼法切塊，非口語音節）',
  dictation: '聽寫（需核對音源及排除同音答案）',
  change: '換音列車（只用真正單音差的字對）',
  'pattern-sort': '拼法分類（不限於相同讀音）；音素分類須另設題型',
  'vowel-repair': '修補長母音拼法（依語音或詞義找正確拼字，非只按 e）',
  'context-cloze': '情境填字（有明確詞義，不靠未確認讀音）',
  'spelling-repair': '修正目標字草稿（依語境辨認、修正實際拼寫）',
});
// catalog 僅供下一批接課，不改現有 synthetic seed 或 Unit1 試跑。
// ID 已存在就借用；未存在先列缺口，不以英文當中文、也不自動造一個正式 ID。
const spellingFamilyFor = rule => ['oo-short', 'oo-long'].includes(rule) ? 'oo' : rule;
export function fastPhonicsCatalog(existingWords = phonicsWords()) {
  const byId = new Map(existingWords.map(w => [w.id, w]));
  return lessons.map(([title, goal, groups, lastActivity], i) => {
    const membership = new Map();
    for (const [rule, label, members, role = 'core'] of groups) {
      for (const en of asList(members)) {
        if (membership.has(en)) throw new Error('Duplicate Fast Phonics classification: ' + en);
        membership.set(en, { rule, label, role });
      }
    }
    const words = FAST_PHONICS_WORD_LISTS[i].map((en, j) => {
      const classification = membership.get(en);
      if (!classification) throw new Error('Unclassified Fast Phonics word: ' + en);
      const existing = byId.get(phonicsWordId(en));
      return { number: j + 1, en, ...classification, spellingFamily: spellingFamilyFor(classification.rule), wordId: existing?.id ?? null,
        meaningStatus: existing?.zh?.trim() ? 'existing-needs-context-review' : 'missing',
        ...notes[en] };
    });
    if (membership.size !== words.length) throw new Error('Fast Phonics group contains non-source words: ' + (i + 1));
    return { id: 'FP' + (i + 1), sourcePage: i + 1, name: 'Unit ' + (i + 1) + ' · ' + title, goal, words,
      plannedActivities: words.some(w=>w.sound) ? ['meaning','context-cloze','build','spelling-repair',lastActivity] : ['meaning', 'listen', 'build', 'dictation', lastActivity],
      soundScoring: 'not-enabled', meaningSource: 'word list contains English only' };
  });
}
// 本函式僅列缺口；活動尚未接到實際派題，不能把 existing 當作已核對語意。
export function fastPhonicsInventory(existingWords) {
  const units = fastPhonicsCatalog(existingWords);
  return units.map(u => ({ id: u.id, count: u.words.length, sourcePage: u.sourcePage,
    reused: u.words.filter(w => w.wordId).length,
    missing: u.words.filter(w => !w.wordId).map(w => w.en),
    meaningReview: u.words.filter(w => w.meaningStatus === 'missing' || w.sense).map(w => w.en) }));
}

