// 陌生字救援（新字遷移）的中文：百宏自然拼讀課程本身沒給中文的 150 個字（171 題）。
// 來源：Claude 初稿（2026-12-24），YenYu 12/24 審定（150 個字：108 個照初稿、42 個改寫或補充，用 YenYu 審過的版本；全形標點、彎引號照寫）。
//   這不是課程原本的資料，所以另外放一個檔；課程本身的資料（seg1～5.mjs，由 tools/import-phonics.cjs 產生）不動。以後要改就直接改這個檔。
// 原則：小朋友最先會遇到的意思；有兩個常用意思用「；」分開。人名不收。
// 用在：陌生字救援答完時顯示的中文（data/synthetic-seed.mjs PHONICS_LESSONS、data/firestore/content.mjs）。這些字不在字庫、單元、換音、拼法分類裡，別的地方沒有用到。
export const ZH_SUPPLEMENT_BY = 'Claude 初稿，YenYu 12/24 審定';
export const ZH_SUPPLEMENT = Object.freeze({
  // 第 9～15 堂（短母音 CVC、字尾 -ll、-ss、-ff、-ck）
  lad: '男孩、少年（常見於英式英語）', sap: '樹液', nag: '嘮叨', dam: '水壩', tab: '小標籤；（瀏覽器的）分頁', den: '（野獸的）洞穴', beg: '乞求；拜託',
  fig: '無花果', nip: '輕咬；捏一下', rib: '肋骨', jig: '吉格舞（節奏輕快的傳統舞蹈）', cop: '警察（口語）', jot: '快速記下', nod: '點頭', pod: '豆莢',
  hub: '中心；輪軸', sum: '總和；算術題', jug: '有把手的壺', lug: '費力地搬運、拖拉', rut: '車轍（車輪在地上壓出的溝）；一成不變的生活', jut: '突出', fad: '一時的流行',
  wit: '機智、風趣', gut: '腸子；肚子', vat: '大桶', huff: '氣呼呼地喘氣；生氣', tuck: '塞進去；把衣服紮好', dull: '無聊的；鈍的', pill: '藥丸', peck: '（鳥）啄', mock: '嘲笑；模仿',
  // 第 17～24 堂（字尾 e、軟 c 軟 g、母音組合、開音節）
  jade: '玉', daze: '發昏、恍神', haze: '薄霧', wipe: '擦', mite: '蟎（很小的蟲）', gale: '強風', sane: '神智清楚的', bide: '等待（時機）；常見於 bide one’s time',
  cope: '應付、處理', tote: '手提袋；提著', lode: '礦脈（岩石中的礦物帶）', yoke: '牛軛（套在牛脖子上的木頭）', lobe: '圓形突出部（如耳垂）', lice: '蝨子（louse 的複數）', vice: '壞習慣、惡習', mace: '權杖；古代的棍棒武器', sage: '鼠尾草（一種香草）；智者', cite: '引用',
  vain: '愛慕虛榮的；白費的', wail: '哀號、大哭', raid: '突襲', bail: '保釋金；保釋', nay: '不；反對（古語或正式投票用語）', maim: '使人受到嚴重且永久的身體傷害', reek: '發出臭味', wean: '使斷奶；逐漸戒除依賴', peat: '泥炭',
  teal: '深藍綠色；小型野鴨', keel: '船的龍骨', meek: '溫順的', roam: '到處走、漫遊', foal: '小馬（幼馬）', loam: '壤土（沙、粉砂與黏土混合的土壤）', hoax: '惡作劇、騙局', nigh: '接近、將近（較舊的用法）',
  halo: '光環（如頭頂的光圈）', silo: '筒倉（存放穀物的高塔）', polo: '馬球', tofu: '豆腐', navy: '海軍；深藍色',
  // 第 25～32 堂（子音組合、字尾整塊、r 控制母音、母音組合）
  brim: '（帽子、杯子的）邊緣', clad: '穿著…的', plod: '吃力地慢慢走', grub: '幼蟲；食物（口語）', flit: '輕快地飛來飛去', prim: '拘謹的、一本正經的',
  snub: '故意冷落', spat: '小爭吵；吐出（spit 的過去式或過去分詞）', swig: '大口喝', damp: '潮濕的', lisp: '咬舌音（例如把 s、z 唸成類似 th 的音）', stomp: '用力踩、跺腳',
  shun: '避開', chum: '好朋友', thud: '砰（重物落下的聲音）', whim: '一時興起的念頭', notch: '刻痕、缺口', gash: '又深又長的傷口',
  clang: '噹（金屬撞擊的聲音）', fling: '用力丟', sling: '吊帶；彈弓', plunk: '重重放下；彈奏（常指不熟練地彈奏）', clink: '叮（玻璃、金屬輕碰的聲音）', brink: '邊緣',
  rind: '（瓜、橘子的）厚皮', smudge: '污漬；弄髒', grudge: '怨恨', cradle: '搖籃', bundle: '一捆、一包',
  tart: '塔類點心（如水果塔）；酸的', dorm: '宿舍', swirl: '旋轉；漩渦', churn: '攪動；（把鮮奶油）攪打成奶油', spur: '馬刺；促使、激勵', snort: '用鼻子噴氣',
  gloom: '陰暗；憂鬱', brook: '小溪', pout: '噘嘴', growl: '低吼', foil: '薄金屬箔（如鋁箔）；阻撓', ploy: '計策、手段', flaw: '缺點、瑕疵',
  limit: '限制', chisel: '鑿子', relish: '很享受；調味醬', tenor: '男高音', panel: '面板；專家小組',
  // 第 33～40 堂（雙音節、字尾 -s -es -ed -ing、三音節長字）
  hammock: '吊床', pennant: '三角旗', common: '常見的；共同的', tunnel: '隧道', sudden: '突然的',
  hunted: '獵捕了、搜尋了（hunt 的過去式）；被追捕的', shifted: '移動了、改變了（shift 的過去式或過去分詞）', mashed: '搗成泥（mash 的過去式或過去分詞）', spilled: '灑了、溢出了（spill 的過去式或過去分詞）', jogging: '慢跑（jog 的 -ing 形式）',
  bandit: '強盜', casket: '小裝飾盒；棺木（美式用法）', hobnob: '與人親近交往（尤指有名望的人，非正式用語）', musket: '滑膛長槍（舊式火槍）', goblet: '高腳杯',
  sunrise: '日出', pinecone: '松果', hailstorm: '冰雹暴風雨', roadside: '路邊', mainland: '大陸；本土（相對於離島）',
  internet: '網際網路', hospital: '醫院', capital: '首都；大寫字母；資本（依語境）', pelican: '鵜鶘', underline: '畫底線',
  dismiss: '解散；讓…離開', expect: '期待；預料', insist: '堅持', subject: '科目；主題', admit: '承認；准許進入', modest: '謙虛的', public: '公共的；公開的',
});
// YenYu 12/24 審定時改寫或補充的字（其他 108 個照 Claude 初稿）。審定前列的 20 個「不確定」的字都審完了：18 個改寫、vice、grub 照初稿。
export const ZH_SUPPLEMENT_CHANGED = Object.freeze(['jig', 'rut', 'bide', 'lode', 'mace', 'sage', 'nay', 'teal', 'nigh', 'spat', 'plunk', 'tart', 'spur', 'relish', 'panel', 'hunted', 'casket', 'hobnob', 'lad', 'tab', 'jug', 'lug', 'huff', 'lobe', 'lice', 'bail', 'maim', 'wean', 'foal', 'loam', 'halo', 'lisp', 'churn', 'foil', 'shifted', 'mashed', 'spilled', 'jogging', 'musket', 'hailstorm', 'mainland', 'capital']);
