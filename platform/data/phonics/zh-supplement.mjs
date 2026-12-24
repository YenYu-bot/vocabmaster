// 陌生字救援（新字遷移）的中文：百宏自然拼讀課程本身沒給中文的 150 個字（171 題）。
// ※ 這些中文是 Claude 補的（2026-12-24），不是課程原本的資料，等 YenYu 審過再當正式資料。審完要改就直接改這個檔；
//   課程本身的資料（seg1～5.mjs，由 tools/import-phonics.cjs 產生）不動。
// 原則：小朋友最先會遇到的意思；有兩個常用意思用「；」分開。人名不收；古語、罕用字寫明（UNSURE 另列要特別看的字）。
// 用在：陌生字救援答完時顯示的中文（data/synthetic-seed.mjs PHONICS_LESSONS）。這些字不在字庫、單元、換音、拼法分類裡，別的地方沒有用到。
export const ZH_SUPPLEMENT_BY = 'Claude（待 YenYu 審）';
export const ZH_SUPPLEMENT = Object.freeze({
  // 第 9～15 堂（短母音 CVC、字尾 -ll、-ss、-ff、-ck）
  lad: '少年、小伙子', sap: '樹液', nag: '嘮叨', dam: '水壩', tab: '小標籤', den: '（野獸的）洞穴', beg: '乞求；拜託',
  fig: '無花果', nip: '輕咬；捏一下', rib: '肋骨', jig: '吉格舞（一種輕快的舞）', cop: '警察（口語）', jot: '快速記下', nod: '點頭', pod: '豆莢',
  hub: '中心；輪軸', sum: '總和；算術題', jug: '（有把手的）水壺', lug: '用力拖、拉（重東西）', rut: '車輪壓出的溝；老套', jut: '突出', fad: '一時的流行',
  wit: '機智、風趣', gut: '腸子；肚子', vat: '大桶', huff: '喘氣；生氣', tuck: '塞進去；把衣服紮好', dull: '無聊的；鈍的', pill: '藥丸', peck: '（鳥）啄', mock: '嘲笑；模仿',
  // 第 17～24 堂（字尾 e、軟 c 軟 g、母音組合、開音節）
  jade: '玉', daze: '發昏、恍神', haze: '薄霧', wipe: '擦', mite: '蟎（很小的蟲）', gale: '強風', sane: '神智清楚的', bide: '等待（時機）（罕用字）',
  cope: '應付、處理', tote: '手提袋；提著', lode: '礦脈（罕用字）', yoke: '牛軛（套在牛脖子上的木頭）', lobe: '耳垂', lice: '蝨子（很多隻）', vice: '壞習慣、惡習', mace: '權杖；狼牙棒', sage: '鼠尾草；智者', cite: '引用',
  vain: '愛慕虛榮的；白費的', wail: '哀號、大哭', raid: '突襲', bail: '保釋（金）', nay: '不（古語，等於 no）', maim: '使受重傷', reek: '發出臭味', wean: '（讓嬰兒）斷奶', peat: '泥炭',
  teal: '藍綠色；小水鴨', keel: '船的龍骨', meek: '溫順的', roam: '到處走、漫遊', foal: '小馬', loam: '肥沃的土壤', hoax: '惡作劇、騙局', nigh: '接近（古語）',
  halo: '光環', silo: '筒倉（存放穀物的高塔）', polo: '馬球', tofu: '豆腐', navy: '海軍；深藍色',
  // 第 25～32 堂（子音組合、字尾整塊、r 控制母音、母音組合）
  brim: '（帽子、杯子的）邊緣', clad: '穿著…的', plod: '吃力地慢慢走', grub: '幼蟲；食物（口語）', flit: '輕快地飛來飛去', prim: '拘謹的、一本正經的',
  snub: '故意冷落', spat: '小吵架；spit 的過去式', swig: '大口喝', damp: '潮濕的', lisp: '口齒不清（把 s 唸成 th）', stomp: '用力踩、跺腳',
  shun: '避開', chum: '好朋友', thud: '砰（重物落下的聲音）', whim: '一時興起的念頭', notch: '刻痕、缺口', gash: '又深又長的傷口',
  clang: '噹（金屬撞擊的聲音）', fling: '用力丟', sling: '吊帶；彈弓', plunk: '撥（弦）；撲通放下', clink: '叮（玻璃、金屬輕碰的聲音）', brink: '邊緣',
  rind: '（瓜、橘子的）厚皮', smudge: '污漬；弄髒', grudge: '怨恨', cradle: '搖籃', bundle: '一捆、一包',
  tart: '水果塔；酸的', dorm: '宿舍', swirl: '旋轉；漩渦', churn: '攪拌（牛奶做奶油）', spur: '馬刺；激勵', snort: '用鼻子噴氣',
  gloom: '陰暗；憂鬱', brook: '小溪', pout: '噘嘴', growl: '低吼', foil: '鋁箔', ploy: '計策、手段', flaw: '缺點、瑕疵',
  limit: '限制', chisel: '鑿子', relish: '享受；（加在食物上的）佐料醬', tenor: '男高音', panel: '一塊板子；（討論的）小組',
  // 第 33～40 堂（雙音節、字尾 -s -es -ed -ing、三音節長字）
  hammock: '吊床', pennant: '三角旗', common: '常見的；共同的', tunnel: '隧道', sudden: '突然的',
  hunted: '打獵（過去式）；找', shifted: '移動、換（過去式）', mashed: '搗成泥的', spilled: '灑出來（過去式）', jogging: '慢跑',
  bandit: '強盜', casket: '小盒子（裝首飾）；棺木', hobnob: '和（有地位的人）交際往來（罕用字）', musket: '火槍（舊式步槍）', goblet: '高腳杯',
  sunrise: '日出', pinecone: '松果', hailstorm: '下冰雹的暴風雨', roadside: '路邊', mainland: '大陸；本土',
  internet: '網際網路', hospital: '醫院', capital: '首都；大寫字母', pelican: '鵜鶘', underline: '畫底線',
  dismiss: '解散；讓…離開', expect: '期待；預料', insist: '堅持', subject: '科目；主題', admit: '承認；准許進入', modest: '謙虛的', public: '公共的；公開的',
});
// 補的時候不確定、或有好幾個常用意思要挑一個的字（請 YenYu 特別看）
export const ZH_SUPPLEMENT_UNSURE = Object.freeze(['bide', 'lode', 'nay', 'nigh', 'hobnob', 'jig', 'mace', 'sage', 'teal', 'vice', 'spat', 'plunk', 'relish', 'casket', 'tart', 'spur', 'panel', 'hunted', 'rut', 'grub']);
