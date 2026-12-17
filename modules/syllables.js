// 切音節：只做畫面上的提示（字卡上色、背誦卡的「・」、音節積木題），不影響判分。
// 規則：片語逐字切；字尾 -s/-es/-ed/-ing/-ly/-ful/-ment… 先拿掉再切字根；
// magic e、字母組合（th、sh、gh、igh、ow…）不拆；開頭的 y 當子音；複合字從兩個常用字中間切。
// 規則切不準的字放在 EX（例外表）。改規則後跑 node --test test/syllables.test.cjs（含 Smart English 545 筆）。

const EX = {
    'through':'through','though':'though','thought':'thought','brought':'brought',
    'friend':'friend','straight':'straight','clothes':'clothes','rhythm':'rhythm',
    'strength':'strength','laugh':'laugh','bread':'bread','health':'health',
    'wealth':'wealth','breath':'breath','death':'death','rough':'rough',
    'tough':'tough','enough':'e-nough','cough':'cough',
    'water':'wa-ter','paper':'pa-per','over':'o-ver','open':'o-pen','even':'e-ven',
    'river':'riv-er','never':'nev-er','seven':'sev-en','human':'hu-man',
    'sister':'sis-ter','tiger':'ti-ger','spider':'spi-der','garden':'gar-den',
    'winter':'win-ter','summer':'sum-mer','butter':'but-ter','better':'bet-ter',
    'letter':'let-ter','matter':'mat-ter','pattern':'pat-tern','happen':'hap-pen',
    'chicken':'chick-en','kitchen':'kitch-en','often':'of-ten','listen':'lis-ten',
    'button':'but-ton','cotton':'cot-ton','kitten':'kit-ten','sudden':'sud-den',
    'hidden':'hid-den','modern':'mod-ern','system':'sys-tem','special':'spe-cial',
    'people':'peo-ple','science':'sci-ence','machine':'ma-chine','country':'coun-try',
    'money':'mon-ey','honey':'hon-ey','monkey':'mon-key','turkey':'tur-key',
    'journey':'jour-ney','weather':'weath-er','teacher':'teach-er',
    'mother':'moth-er','father':'fa-ther','brother':'broth-er','enter':'en-ter',
    'table':'ta-ble','cable':'ca-ble','stable':'sta-ble','maple':'ma-ple',
    'fable':'fa-ble','able':'a-ble','apple':'ap-ple','simple':'sim-ple',
    'purple':'pur-ple','circle':'cir-cle','uncle':'un-cle','jungle':'jun-gle',
    'handle':'han-dle','candle':'can-dle','gentle':'gen-tle','little':'lit-tle',
    'bottle':'bot-tle','cattle':'cat-tle','battle':'bat-tle','settle':'set-tle',
    'middle':'mid-dle','riddle':'rid-dle','puzzle':'puz-zle','dazzle':'daz-zle',
    'nature':'na-ture','future':'fu-ture','culture':'cul-ture','picture':'pic-ture',
    'mixture':'mix-ture','texture':'tex-ture','measure':'meas-ure',
    'treasure':'treas-ure','pleasure':'pleas-ure','leisure':'lei-sure',
    'mountain':'moun-tain','captain':'cap-tain','certain':'cer-tain',
    'curtain':'cur-tain','fountain':'foun-tain','lantern':'lan-tern',
    'number':'num-ber','center':'cen-ter','hundred':'hun-dred',
    'student':'stu-dent','problem':'prob-lem','program':'pro-gram',
    'station':'sta-tion','nation':'na-tion','action':'ac-tion','ocean':'o-cean',
    'lesson':'les-son','season':'sea-son','reason':'rea-son','person':'per-son',
    'vision':'vi-sion','fashion':'fash-ion','passion':'pas-sion','mission':'mis-sion',
    'begin':'be-gin','belong':'be-long','beyond':'be-yond','behind':'be-hind',
    'below':'be-low','beside':'be-side','because':'be-cause','create':'cre-ate',
    'ancient':'an-cient',
    'harvest':'har-vest','prosper':'pros-per','master':'mas-ter','faster':'fast-er',
    'basket':'bas-ket','blanket':'blan-ket','market':'mar-ket','pocket':'pock-et',
    'rocket':'rock-et','ticket':'tick-et','jacket':'jack-et','racket':'rack-et',
    'insect':'in-sect','object':'ob-ject','subject':'sub-ject','project':'pro-ject',
    'protect':'pro-tect','perfect':'per-fect','collect':'col-lect','connect':'con-nect',
    'correct':'cor-rect','select':'se-lect','expect':'ex-pect','respect':'re-spect',
    'inspect':'in-spect','district':'dis-trict','instinct':'in-stinct',
    'distinct':'dis-tinct','extinct':'ex-tinct','contract':'con-tract',
    'contrast':'con-trast','construct':'con-struct','abstract':'ab-stract',
    'substance':'sub-stance','constant':'con-stant','content':'con-tent',
    'context':'con-text','contest':'con-test','control':'con-trol',
    'consist':'con-sist','congress':'con-gress','concept':'con-cept',
    'concern':'con-cern','confirm':'con-firm','conflict':'con-flict',
    'conquer':'con-quer','consent':'con-sent','consider':'con-sid-er',
    'consist':'con-sist','contact':'con-tact','contain':'con-tain',
    'continue':'con-tin-ue','contribute':'con-trib-ute','convince':'con-vince',
    'instant':'in-stant','instance':'in-stance','instead':'in-stead',
    'install':'in-stall','inspire':'in-spire','express':'ex-press',
    'explore':'ex-plore','explain':'ex-plain','extreme':'ex-treme',
    'multiply':'mul-ti-ply','satisfy':'sat-is-fy','identify':'i-den-ti-fy',
    'classify':'clas-si-fy','simplify':'sim-pli-fy','justify':'jus-ti-fy',
    'magnify':'mag-ni-fy','qualify':'qual-i-fy','modify':'mod-i-fy',
    'family':'fam-i-ly','animal':'an-i-mal','natural':'nat-u-ral',
    'popular':'pop-u-lar','regular':'reg-u-lar','similar':'sim-i-lar',
    'general':'gen-er-al','camera':'cam-er-a','memory':'mem-o-ry',
    'energy':'en-er-gy','history':'his-to-ry','library':'li-brar-y',
    'mystery':'mys-ter-y','victory':'vic-to-ry','battery':'bat-ter-y',
    'together':'to-geth-er','another':'an-oth-er','computer':'com-pu-ter',
    'tomorrow':'to-mor-row','umbrella':'um-brel-la','remember':'re-mem-ber',
    'important':'im-por-tant','adventure':'ad-ven-ture','fantastic':'fan-tas-tic',
    'example':'ex-am-ple','complete':'com-plete','hospital':'hos-pi-tal',
    'beautiful':'beau-ti-ful','chocolate':'choc-o-late','restaurant':'res-tau-rant',
    'vegetable':'veg-e-ta-ble','comfortable':'com-for-ta-ble',
    'interesting':'in-ter-est-ing','different':'dif-fer-ent',
    'between':'be-tween','before':'be-fore','about':'a-bout','above':'a-bove',
    'across':'a-cross','again':'a-gain','agree':'a-gree','alone':'a-lone',
    'along':'a-long','away':'a-way','enjoy':'en-joy','entire':'en-tire',
    'attention':'at-ten-tion','intention':'in-ten-tion','direction':'di-rec-tion',
    'condition':'con-di-tion','position':'po-si-tion','tradition':'tra-di-tion',
    'suggestion':'sug-ges-tion','question':'ques-tion','permission':'per-mis-sion',
    'extension':'ex-ten-sion','section':'sec-tion','mention':'men-tion',
    'information':'in-for-ma-tion','education':'ed-u-ca-tion',
    'situation':'sit-u-a-tion','population':'pop-u-la-tion',
    'competition':'com-pe-ti-tion','celebration':'cel-e-bra-tion',
    'environment':'en-vi-ron-ment','experiment':'ex-per-i-ment',
    'development':'de-vel-op-ment','government':'gov-ern-ment',
    'communication':'com-mu-ni-ca-tion','imagination':'i-mag-i-na-tion',
    'particular':'par-tic-u-lar','familiar':'fa-mil-iar',
    'classmate':'class-mate','homework':'home-work','birthday':'birth-day',
    'complain':'com-plain','classroom':'class-room','alphabet':'al-pha-bet',
    'although':'al-though','answer':'an-swer','apply':'ap-ply',
    'improve':'im-prove','surprise':'sur-prise','translate':'trans-late',
    'understand':'un-der-stand','supply':'sup-ply','employ':'em-ploy',
    'destroy':'de-stroy','display':'dis-play',
    'explain':'ex-plain','explore':'ex-plore','express':'ex-press',
    'extreme':'ex-treme','exclude':'ex-clude','exchange':'ex-change',
    'everything':'ev-ery-thing','somewhere':'some-where','anywhere':'any-where',
    'every':'ev-ery',
    // -age family
    'damage':'dam-age','manage':'man-age','village':'vil-lage','message':'mes-sage',
    'passage':'pas-sage','cabbage':'cab-bage','garbage':'gar-bage','courage':'cour-age',
    'average':'av-er-age','beverage':'bev-er-age','language':'lan-guage',
    'package':'pack-age','storage':'stor-age','shortage':'short-age',
    'marriage':'mar-riage','carriage':'car-riage','luggage':'lug-gage',
    'baggage':'bag-gage','cottage':'cot-tage','advantage':'ad-van-tage',
    'disadvantage':'dis-ad-van-tage','percentage':'per-cent-age',
    'orange':'or-ange','palace':'pal-ace',
    // -ance/-ence
    'distance':'dis-tance','sentence':'sen-tence','absence':'ab-sence',
    'ambulance':'am-bu-lance','entrance':'en-trance','romance':'ro-mance',
    'advance':'ad-vance','finance':'fi-nance','announce':'an-nounce',
    'pronounce':'pro-nounce','influence':'in-flu-ence','difference':'dif-fer-ence',
    'reference':'ref-er-ence','conference':'con-fer-ence','experience':'ex-pe-ri-ence',
    'evidence':'ev-i-dence','presence':'pres-ence','audience':'au-di-ence',
    'silence':'si-lence','violence':'vi-o-lence','patience':'pa-tience',
    'importance':'im-por-tance','performance':'per-for-mance',
    'appearance':'ap-pear-ance','insurance':'in-sur-ance',
    'tolerance':'tol-er-ance','guidance':'guid-ance',
    'residence':'res-i-dence','confidence':'con-fi-dence',
    'independence':'in-de-pend-ence','dependence':'de-pend-ence',
    'occurrence':'oc-cur-rence','convenience':'con-ven-ience',
    'intelligence':'in-tel-li-gence','significance':'sig-nif-i-cance',
    // -ble/-ple/-cle family
    'possible':'pos-si-ble','responsible':'re-spon-si-ble','impossible':'im-pos-si-ble',
    'flexible':'flex-i-ble','terrible':'ter-ri-ble','horrible':'hor-ri-ble',
    'visible':'vis-i-ble','sensible':'sen-si-ble',
    'capable':'ca-pa-ble','suitable':'suit-a-ble','valuable':'val-u-a-ble',
    'available':'a-vail-a-ble','reliable':'re-li-a-ble','remarkable':'re-mark-a-ble',
    'inevitable':'in-ev-i-ta-ble','accessible':'ac-ces-si-ble',
    'compatible':'com-pat-i-ble','incredible':'in-cred-i-ble',
    'acceptable':'ac-cept-a-ble','favorable':'fa-vor-a-ble',
    'reasonable':'rea-son-a-ble','considerable':'con-sid-er-a-ble',
    'memorable':'mem-o-ra-ble','adorable':'a-dor-a-ble',
    'bicycle':'bi-cy-cle','recycle':'re-cy-cle','article':'ar-ti-cle',
    'particle':'par-ti-cle','obstacle':'ob-sta-cle','spectacle':'spec-ta-cle',
    'miracle':'mir-a-cle','vehicle':'ve-hi-cle','schedule':'sched-ule',
    'module':'mod-ule','capsule':'cap-sule',
    // -ture (additional)
    'temperature':'tem-per-a-ture','literature':'lit-er-a-ture',
    'architecture':'ar-chi-tec-ture','manufacture':'man-u-fac-ture',
    'agriculture':'ag-ri-cul-ture','signature':'sig-na-ture',
    'miniature':'min-i-a-ture','overture':'o-ver-ture',
    // -phone/-sphere
    'telephone':'tel-e-phone','microphone':'mi-cro-phone',
    'atmosphere':'at-mos-phere','hemisphere':'hem-i-sphere',
    'saxophone':'sax-o-phone',
    // -ful
    'helpful':'help-ful','thankful':'thank-ful','successful':'suc-cess-ful',
    'powerful':'pow-er-ful','colorful':'col-or-ful','careful':'care-ful',
    'hopeful':'hope-ful','graceful':'grace-ful','wasteful':'waste-ful',
    'faithful':'faith-ful','peaceful':'peace-ful','useful':'use-ful',
    'wonderful':'won-der-ful','harmful':'harm-ful','fearful':'fear-ful',
    'cheerful':'cheer-ful','skillful':'skill-ful','restful':'rest-ful',
    'playful':'play-ful','joyful':'joy-ful','meaningful':'mean-ing-ful',
    'thoughtful':'thought-ful','truthful':'truth-ful','youthful':'youth-ful',
    'delightful':'de-light-ful','insightful':'in-sight-ful',
    // -ony/-ody patterns
    'colony':'col-o-ny','melody':'mel-o-dy','agony':'ag-o-ny',
    'ceremony':'cer-e-mo-ny','matrimony':'mat-ri-mo-ny',
    'testimony':'tes-ti-mo-ny','comedy':'com-e-dy','tragedy':'trag-e-dy',
    'remedy':'rem-e-dy','strategy':'strat-e-gy',
    'category':'cat-e-go-ry','territory':'ter-ri-to-ry','inventory':'in-ven-to-ry',
    // VCV corrections
    'talent':'tal-ent','present':'pres-ent','resident':'res-i-dent',
    'president':'pres-i-dent','evident':'ev-i-dent','continent':'con-ti-nent',
    'prominent':'prom-i-nent','dominant':'dom-i-nant','permanent':'per-ma-nent',
    'appointment':'ap-point-ment','department':'de-part-ment',
    'convenient':'con-ven-ient','absent':'ab-sent','silent':'si-lent',
    'violent':'vi-o-lent','excellent':'ex-cel-lent','innocent':'in-no-cent',
    'accident':'ac-ci-dent','incident':'in-ci-dent',
    'confident':'con-fi-dent','efficient':'ef-fi-cient',
    'sufficient':'suf-fi-cient','patient':'pa-tient',
    'celebrate':'cel-e-brate','generate':'gen-er-ate','separate':'sep-a-rate',
    'desperate':'des-per-ate','operate':'op-er-ate','tolerate':'tol-er-ate',
  // 2026-12：Smart English 實測後補的字（規則容易切錯或各家切法不同的字）
  'museum':'mu-se-um','video':'vid-e-o','radio':'ra-di-o','piano':'pi-an-o','idea':'i-de-a','area':'ar-e-a',
  'react':'re-act','real':'re-al','really':'re-al-ly','quiet':'qui-et','diet':'di-et','poem':'po-em','poet':'po-et',
  'magic':'mag-ic','comic':'com-ic','comics':'com-ics','visit':'vis-it','closet':'clos-et','model':'mod-el',
  'finish':'fin-ish','taxi':'tax-i','melon':'mel-on','melons':'mel-ons','lemon':'lem-on','lemonade':'lem-on-ade',
  'eleven':'e-lev-en','seventeen':'sev-en-teen','seventy':'sev-en-ty','refrigerator':'re-frig-er-a-tor',
  'cookie':'cook-ie','cookies':'cook-ies','sweater':'sweat-er','angel':'an-gel','oranges':'or-ang-es',
  'erasers':'e-ras-ers','eraser':'e-ras-er','pineapple':'pine-ap-ple','dangerous':'dan-ger-ous',
  'naked':'na-ked','wicked':'wick-ed','crooked':'crook-ed','beloved':'be-lov-ed','sacred':'sa-cred',
  'onion':'on-ion','very':'ver-y','lion':'li-on','giant':'gi-ant','science':'sci-ence','scientist':'sci-en-tist',
  'elephant':'el-e-phant','telephone':'tel-e-phone','television':'tel-e-vi-sion','celebrate':'cel-e-brate',
  'police':'po-lice','office':'of-fice','notice':'no-tice','justice':'jus-tice','practice':'prac-tice',
  'cartoon':'car-toon','cartoons':'car-toons','balloon':'bal-loon','tomorrow':'to-mor-row','tonight':'to-night',
  'english':'eng-lish','noodle':'noo-dle','noodles':'noo-dles','hamburger':'ham-bur-ger',
  'astronaut':'as-tro-naut','dinosaur':'di-no-saur','spaghetti':'spa-ghet-ti','vacuum':'vac-u-um',
  'barbecue':'bar-be-cue','igloo':'ig-loo','volcano':'vol-ca-no','potato':'po-ta-to','tomato':'to-ma-to',
  'banana':'ba-nan-a','bananas':'ba-nan-as','hello':'hel-lo','party':'par-ty','early':'ear-ly','calendar':'cal-en-dar','dictionary':'dic-tion-ar-y','forest':'for-est','desert':'des-ert','holiday':'hol-i-day','festival':'fes-ti-val','minute':'min-ute','second':'sec-ond','honest':'hon-est','medicine':'med-i-cine','present':'pres-ent','product':'prod-uct','promise':'prom-ise','proper':'prop-er','especially':'es-pe-cial-ly','fever':'fe-ver','cabin':'cab-in','robin':'rob-in','wagon':'wag-on','dragon':'drag-on','planet':'plan-et','salad':'sal-ad','saturday':'sat-ur-day','january':'jan-u-ar-y','february':'feb-ru-ar-y','probably':'prob-a-bly','technology':'tech-nol-o-gy','necessary':'nec-es-sar-y','imagine':'i-mag-ine','responsibility':'re-spon-si-bil-i-ty','already':'al-read-y','evening':'eve-ning','cereal':'ce-re-al','computer':'com-put-er','grasshopper':'grass-hop-per','dumpling':'dump-ling','dumplings':'dump-lings','ability':'a-bil-i-ty','possibility':'pos-si-bil-i-ty','biology':'bi-ol-o-gy','geography':'ge-og-ra-phy','photography':'pho-tog-ra-phy','family':'fam-i-ly','animal':'an-i-mal','animals':'an-i-mals','several':'sev-er-al','finally':'fi-nal-ly','easily':'eas-i-ly','continue':'con-tin-ue','history':'his-to-ry','memory':'mem-o-ry','company':'com-pa-ny','energy':'en-er-gy','enemy':'en-e-my','nineteen':'nine-teen','ninety':'nine-ty','fourteen':'four-teen','fifteen':'fif-teen','sixteen':'six-teen','thirteen':'thir-teen','eighteen':'eigh-teen','eighty':'eigh-ty','zero':'ze-ro','hero':'he-ro',
};

// 常用的短字：複合字只在「左右兩半都是常用字」時才切（home-work、sea-shells、fire-works）。
const COMMON = new Set(`
air all arm art back bag ball band bank bar base bat bath bead beam bean bear bed bee bell belt bench bike bird
birth black blade block blood blow blue board boat body bone book boot bowl box boy brain bread brick bridge
brush bug bus bush cake call camp can cap car card care cart case cast cat chain chair chalk cheese chess chin
class clay clock cloud club coat cock cold comb cook corn court cow crab cream crow cup cut day dish dog doll door
down dream dress drink drive drop drum duck dust ear earth east eye face fall farm fast fault feed fight fire fish
flag flash flight floor flow fly foot fork fox frog fruit full game gate gift girl glass glove glue goal goat gold
golf good grand grape grass green ground guard hair hall hand hard hat head heart high hill home hood hook horse
hot house ice ink jam jump key kick kid kind king kite knee knife lace lamp land lead leaf left leg life light line
lip lock long look love mail make man mark mask match meal meat men milk mind mint moon mouse mouth mud nail name
neck net news night nose note nut oak oil pack page pain paint pan park part pass paw pea peace pen pet phone pie
pig pin pipe place plan plane plant play pool pop port post pot rain rest ride right road rock roof room root
rope rose round row rule run sail salt sand school sea seat see seed shell ship shirt shoe shop show side sign
skate skin sky sleep slide smoke snack snake snow soap sock soft song soup south space speak spoon sport spring
stair stand star stick stone stool stop store storm street string sun swim table tail talk tea team teeth tent
test thing time toast toe tool tooth top town toy track train tree truck tub turn wall war wash watch way weed
week well west wheel while white wind wing wolf wood wool word work world worm yard year
any some every with with out one ache over under water basket stomach castle melon summer winter butter paper
sun moon gun fun hen den ten rat mat map hip lid fan jet web van job pit bin cub hut log mop pad pal rag rib
fireman color colour made teen
`.trim().split(/\s+/));
// 右半邊是母音開頭時，只允許這幾個，避免 off-ice（office）、not-ice（notice）這種錯切
const VOWEL_RIGHT = new Set(['ache','aches','out','one','over','ever','under','any','art','eye','eyes','ear','ears','air']);

const VOWEL = new Set([...'aeiou']);
const isV = c => VOWEL.has(c);
const VTEAMS = ['eigh','augh','ough','igh','ai','ay','au','aw','ea','ee','ei','ey','eu','ew','ie','oa','oe','oi','oo','ou','ow','oy','ue','ui','uy'];
const CUNITS = ['tch','dge','sch','ch','sh','th','ph','wh','ck','gh','qu','gn','wr','kn'];
// 兩個子音合起來可以當下一拍的開頭（a·pron、ze·bra、se·cret）
const BLEND2 = new Set(['bl','br','cl','cr','dr','fl','fr','gl','gr','pl','pr','tr','thr','shr','chr','phr','wr']);
const BLEND_ANY = new Set([...BLEND2,'sc','sk','sl','sm','sn','sp','st','sw','tw','squ','str','spr','scr','spl','sch']);
const DIGRAPH_BREAK = ['th','sh','ch','ph','wh','ck','ng','gh'];

// 拆成字母單位：{t:'ea',v:true} 或 {t:'th',v:false}
function units(w){
  const out = [];
  let i = 0;
  while(i < w.length){
    const rest = w.slice(i);
    const prev = out[out.length-1];
    // y：字首且後面是母音、或在兩個母音之間 → 子音；接在 a/e/o/u 後面 → 併進母音組合
    if(rest[0] === 'y'){
      if(prev && prev.v && ['a','e','o','u'].includes(prev.t.slice(-1)) && prev.t.length === 1){ prev.t += 'y'; i++; continue; }
      const nextV = i+1 < w.length && isV(w[i+1]);
      out.push({ t:'y', v: !(nextV) }); i++; continue;
    }
    let u = VTEAMS.find(t => rest.startsWith(t));
    // gh 只有接在 i/ei/ou/au 後才算母音組合的一部分
    if(u){ out.push({ t:u, v:true }); i += u.length; continue; }
    if(rest.startsWith('qu')){ out.push({ t:'qu', v:false }); i += 2; continue; }
    // ng：後面接母音、l、r 時拆成 n|g（fin·ger、an·gel、jun·gle），其他情況是同一個單位（sing·er 由字尾處理）
    if(rest.startsWith('ng')){
      const nx = w[i+2];
      if(nx && (isV(nx) || nx === 'l' || nx === 'r' || nx === 'y')){ out.push({ t:'n', v:false }); i++; continue; }
      out.push({ t:'ng', v:false }); i += 2; continue;
    }
    u = CUNITS.find(t => rest.startsWith(t));
    if(u === 'gn' && i+2 < w.length && isV(w[i+2])) u = null;     // sig·nal：g 有發音
    if(u === 'kn' && i > 0) u = null;
    if(u === 'wr' && i > 0) u = null;
    if(u){ out.push({ t:u, v:false }); i += u.length; continue; }
    out.push({ t:rest[0], v:isV(rest[0]) }); i++;
  }
  return out;
}

// 不含字尾的字根：依母音單位切
function core(w){
  if(!w) return [];
  if(EX[w]) return EX[w].split('-');
  // 固定成一拍的字尾
  for(const [suf, tail] of [['tional','al'],['sional','al'],['cially','ly'],['tially','ly'],['tionally','ally']]){
    if(w.length > suf.length+1 && w.endsWith(suf)){
      const stem = w.slice(0, -tail.length);   // ...tion / ...cial
      const p = core(stem);
      return tail === 'ally' ? [...p, 'al', 'ly'] : [...p, tail];
    }
  }
  for(const suf of ['tion','sion','cian','cial','tial','ture','sure','tious','cious','geous','geon','cient']){
    if(w.length > suf.length+1 && w.endsWith(suf)){
      const stem = w.slice(0, -suf.length);
      if([...stem].some(isV)) return [...core(stem), suf];
    }
  }
  const us = units(w);
  const vIdx = us.map((u,i)=>u.v?i:-1).filter(i=>i>=0);
  if(vIdx.length <= 1) return [w];
  // 結尾的 e：子音+le 自成一拍（ta·ble），其他子音後的 e 不發音（併進前一拍）
  let last = vIdx[vIdx.length-1];
  const lastU = us[last];
  let silentE = false, leSyl = false;
  if(lastU.t === 'e' && last === us.length-1 && last > 0 && !us[last-1].v){
    if(us[last-1].t === 'l' && last >= 2 && !us[last-2].v && us[last-2].t !== 'l') leSyl = true;
    else silentE = true;
  }
  const vs = silentE ? vIdx.slice(0,-1) : vIdx;
  if(vs.length <= 1) return [w];
  // 切點：在 units 陣列中「新的一拍從哪個 unit 開始」
  const starts = [0];
  for(let k=0; k<vs.length-1; k++){
    const a = vs[k], b = vs[k+1];
    const cons = us.slice(a+1, b);
    let cut; // 新一拍的起點 index
    if(leSyl && k === vs.length-2 && b === us.length-1){
      // ...C le：l 前面那個子音跟 le 一起（ta·ble、lit·tle、cas·tle）；ck 留在前面（pick·le）
      const c = us[b-2];
      cut = (c && !c.v && c.t !== 'ck') ? b-2 : b-1;
      if(cut <= a) cut = a+1;
    } else if(cons.length === 0){
      cut = b;
    } else if(cons.length === 1){
      const c = cons[0].t;
      const shortStay = ['x','ck','v','th','sh','ch','tch','dge','ng'].includes(c);
      cut = (shortStay && us[a].t.length === 1) ? b : a+1;
    } else {
      const s = cons.map(c=>c.t);
      const two = s.slice(-2).join(''), three = s.slice(-3).join('');
      if(s.length >= 3 && BLEND_ANY.has(three)) cut = b-3;
      else if(s.length >= 3 && BLEND_ANY.has(two)) cut = b-2;
      else if(s.length >= 3) cut = b-1 - (s.length-2); // 三個子音、後兩個不是組合：前兩個留在前一拍（sand·wich、grand·ma）
      else if(BLEND2.has(two) && us[a].t.length === 1 && cons[0].t.length === 1) cut = a+1; // a·pron、se·cret
      else cut = a+2;
      if(s.length >= 3 && !BLEND_ANY.has(three) && !BLEND_ANY.has(two)) cut = a+3;
    }
    starts.push(cut);
  }
  const parts = [];
  for(let k=0; k<starts.length; k++){
    const from = starts[k], to = k+1<starts.length ? starts[k+1] : us.length;
    parts.push(us.slice(from,to).map(u=>u.t).join(''));
  }
  return parts.filter(Boolean);
}

const hasV = s => /[aeiouy]/.test(s);
function breaksDigraph(l, r){ if(/[^aeiou]e$/.test(l) && COMMON.has(l)) return DIGRAPH_BREAK.includes(l.slice(-1)+r[0]); return DIGRAPH_BREAK.includes(l.slice(-1)+r[0]) || VTEAMS.includes(l.slice(-1)+r[0]); }
function wordish(r){
  if(COMMON.has(r)) return true;
  for(const s of ['s','es','er','ers','ing','ed','y']) if(r.length > s.length+2 && r.endsWith(s) && COMMON.has(r.slice(0,-s.length))) return true;
  if(r.endsWith('s') && COMMON.has(r.slice(0,-1))) return true;
  return false;
}

// 一個字（只含英文字母）
const ER_STEMS = ['build','teach','report','design','fight','farm','sing','paint','speak','read','help','work','mark','play','lead','own','print','rock','skat','driv','writ','ride','danc','bak'];
function splitWord(w, depth=0){
  if(EX[w]) return EX[w].split('-');
  if(w.length <= 3) return [w];
  // 複合字
  if(depth < 2){
    for(let k=3; k<=w.length-3; k++){
      const l = w.slice(0,k), r = w.slice(k);
      if(!COMMON.has(l) && !(EX[l])) continue;
      if(!wordish(r)) continue;
      if(isV(r[0]) && !VOWEL_RIGHT.has(r)) continue;
      if(breaksDigraph(l, r)) continue;
      return [...splitWord(l, depth+1), ...splitWord(r, depth+1)];
    }
  }
  // -ing
  if(w.endsWith('ing') && w.length > 4){
    const stem = w.slice(0,-3);
    if(hasV(stem) && stem.length >= 2){
      const n = stem.length;
      if(n >= 3 && stem[n-1] === stem[n-2] && !isV(stem[n-1]) && !['l','s','f','z'].includes(stem[n-1])){
        const p = splitWord(stem.slice(0,-1), depth+1);
        return [...p, stem[n-1]+'ing'];   // run·ning、swim·ming、shop·ping
      }
      return [...splitWord(stem, depth+1), 'ing'];
    }
  }
  // -ed：t、d 結尾才多一拍
  if(w.endsWith('ed') && w.length > 4 && !isV(w[w.length-3])){
    const stem = w.slice(0,-2);
    if(hasV(stem)){
      if(w.endsWith('ied')){ const p = splitWord(stem.slice(0,-1)+'y', depth+1); p[p.length-1] = p[p.length-1].slice(0,-1)+'ied'; return p; }
      const lastC = stem[stem.length-1];
      if(lastC === 't' || lastC === 'd'){
        const n = stem.length;
        if(stem[n-2] === lastC){ const p = splitWord(stem.slice(0,-1), depth+1); return [...p, lastC+'ed']; }
        return [...splitWord(stem, depth+1), 'ed'];
      }
      const p = splitWord(stem, depth+1); p[p.length-1] += 'ed'; return p;
    }
  }
  // 原形就以 e 結尾再加 d（baked、scared、tired）
  if(w.endsWith('ed') && w.length > 4 && w[w.length-3] === 'e'){
    const base = w.slice(0,-1);   // bake
    const p = splitWord(base, depth+1);
    const lastC = base[base.length-2];
    if((lastC === 't' || lastC === 'd') && p.length >= 1){ p[p.length-1] = p[p.length-1].slice(0,-1); return [...p, 'ed']; }
    p[p.length-1] += 'd'; return p;
  }
  // -es / -s
  if(w.endsWith('s') && w.length > 3 && !/(ss|us|is|ous)$/.test(w)){
    if(/(ch|sh|ss|x|z)es$/.test(w)){
      const p = splitWord(w.slice(0,-2), depth+1); return [...p, 'es'];          // glass·es、dish·es
    }
    if(/[^aeiou](ce|ge|se|ze)s$/.test(w) || /[aeiou][^aeiou](ce|ge|se|ze)s$/.test(w)){
      const p = splitWord(w.slice(0,-1), depth+1);                                // hous·es、or·ang·es
      const lastP = p[p.length-1];
      p[p.length-1] = lastP.slice(0,-1); return [...p, 'es'];
    }
    const p = splitWord(w.slice(0,-1), depth+1); p[p.length-1] += 's'; return p;
  }
  // -y：前面是常用字或母音組合結尾的字根（rain·y、cloud·y、sleep·y）
  if(w.length > 4 && /[^aeiouy]y$/.test(w)){
    const stem = w.slice(0,-1);
    if(COMMON.has(stem) || /(ai|ea|ee|oa|oo|ou|ow|oi)[^aeiouy]+$/.test(stem)) return [...splitWord(stem, depth+1), 'y'];
  }
  // 其他常見字尾
  for(const suf of ['ful','less','ness','ment','ly','er']){
    if(w.length > suf.length+2 && w.endsWith(suf)){
      const stem = w.slice(0,-suf.length);
      if(!hasV(stem)) continue;
      const known = COMMON.has(stem) || COMMON.has(stem+'e') || EX[stem];
      const vce = /[aeiouy][^aeiouy]e$/.test(stem);
      const cluster = /[^aeiouy]{2}$/.test(stem) && !/(ll|ss|tt|nn|mm|pp|rr|ff|dd|gg|bb|zz|cc)$/.test(stem);
      if(suf === 'er' && !(COMMON.has(stem) || ER_STEMS.includes(stem))) continue;
      if(suf === 'ly' && !(known || vce || cluster)) continue;
      if(['ful','less','ness','ment'].includes(suf) && !(known || vce || stem.length >= 3)) continue;
      const p = splitWord(stem, depth+1);
      return [...p, suf];
    }
  }
  if(w.endsWith('ous') && /(er|or)ous$/.test(w)) return [...splitWord(w.slice(0,-3), depth+1), 'ous'];
  return core(w);
}

// 回傳逐段結果：[{w:'take', s:['take']}, {sep:' '}, …]，所有段落接起來＝原文
// ── 唸音切法（12/17 起）：照韋氏字典發音標示的音節來切，例如 ba-na-na、ca-bin、se-ven、tea-cher。──
// 先用下面的書面規則切好（字母組合、雙子音、-le 都已處理），再套一條規則：
// 母音開頭的那一拍，向前一拍借一個子音（th、sh、ch、ph、wh 算一個）：ban-an-a → ba-na-na、jump-ing → jum-ping。
// 不借的情況：
// 1. ck、tch、ng、x、gh 不會出現在音節開頭，留在前面：jack-et、kitch-en、sing-er、tax-i。
// 2. -tion、-sion 不拆：na-tion-al。
// 3. 第一拍結尾的 r 跟著前面的母音（字典這樣標）：ver-y、for-est、or-ange。
// 4. 字首 un-、dis-、mis- 和複合字（tooth-ache、check-out）不拆。
// 規則切不準的字放 SPOKEN_EX。
const SPOKEN_EX = {
  'onion':'on-ion','very':'ver-y','february':'fe-bru-a-ry','every':'ev-ery','wednesday':'wednes-day','camera':'ca-me-ra','library':'li-brar-y','america':'a-mer-i-ca',
  'american':'a-mer-i-can','evening':'eve-ning','family':'fa-mi-ly','several':'se-ve-ral','chocolate':'cho-co-late',
  'vegetable':'ve-ge-ta-ble','favorite':'fa-vo-rite','teenager':'teen-a-ger','koala':'ko-a-la','parent':'par-ent',
};
const NO_ONSET = ['tch','ck','ng','x','gh','gn'];
const PREFIXES = ['un','dis','mis','non'];
function spokenUnit(l){
  if(NO_ONSET.some(u => l.endsWith(u)) || /(tion|sion|cian|tian)$/.test(l)) return null;
  for(const d of ['th','sh','ch','ph','wh']) if(l.endsWith(d)) return /[aeiouy]/.test(l.slice(0, -2)) ? d : null;
  const c = l.slice(-1);
  if(!c || /[aeiouywh]/.test(c)) return null;
  return /[aeiouy]/.test(l.slice(0, -1)) ? c : null;
}
function toSpoken(parts){
  const out = [...parts];
  for(let i = 0; i < out.length - 1; i++){
    const l = out[i], r = out[i+1];
    if(!/^[aeiou]/.test(r) && r !== 'y' && !/^y[^aeiou]/.test(r)) continue;   // 下一拍是母音開頭才借
    const unit = spokenUnit(l);
    if(!unit) continue;
    if(unit === 'r' && i === 0) continue;                                          // ver-y、for-est
    const head = out.slice(0, i+1).join(''), rest = out.slice(i+1).join('');
    if(PREFIXES.includes(head) || VOWEL_RIGHT.has(rest)) continue;                // un-a-ble、tooth-ache
    out[i] = l.slice(0, -unit.length); out[i+1] = unit + r;
  }
  return out;
}
function spokenSplit(w){
  if(SPOKEN_EX[w]) return SPOKEN_EX[w].split('-');
  const m = w.match(/^(.+?)(es|s)$/);   // 複數跟著單數的切法
  if(m && SPOKEN_EX[m[1]]){ const p = SPOKEN_EX[m[1]].split('-'); p[p.length-1] += m[2]; return p; }
  return toSpoken(splitWord(w));
}

export function syllableSegments(text){
  const src = String(text ?? '');
  const out = [];
  const re = /[A-Za-z]+/g;
  let pos = 0, m;
  while((m = re.exec(src))){
    if(m.index > pos) out.push({ sep: src.slice(pos, m.index) });
    const word = m[0];
    let parts;
    try { parts = spokenSplit(word.toLowerCase()); } catch { parts = [word.toLowerCase()]; }
    if(parts.join('') !== word.toLowerCase()) parts = [word.toLowerCase()];
    // 還原大小寫
    let p = 0;
    out.push({ w: word, s: parts.map(x => { const o = word.slice(p, p + x.length); p += x.length; return o; }) });
    pos = m.index + word.length;
  }
  if(pos < src.length) out.push({ sep: src.slice(pos) });
  return out;
}

// 只有一個字時的音節陣列（給積木題用）；片語回傳每個字各自切好的平面陣列
export function wordSyllables(text){
  return syllableSegments(text).flatMap(seg => seg.s || []);
}

// 有沒有任何一個字超過一拍（沒有就不用上色）
export function hasMultiSyllable(text){
  return syllableSegments(text).some(seg => seg.s && seg.s.length > 1);
}

// 背誦卡用的文字版：ham・bur・ger、take a nap 不顯示（每個字都一拍）
export function syllableText(text, dot='・'){
  const segs = syllableSegments(text);
  if(!segs.some(seg => seg.s && seg.s.length > 1)) return '';
  return segs.map(seg => seg.sep ?? seg.s.join(dot)).join('');
}

// 音節積木題用：單一個字、2–6 拍才出題，回傳音節陣列；片語、一拍的字回傳 null
export function blockSyllables(text){
  const segs = syllableSegments(text);
  const words = segs.filter(seg => seg.s);
  if(words.length !== 1 || segs.length !== 1) return null;
  const s = words[0].s;
  return s.length >= 2 && s.length <= 6 ? s : null;
}

// 把音節打亂，保證和原本順序不同（排回原文才算對，所以只比對拼起來的字）
export function shuffleBlocks(parts, rand = Math.random){
  const target = parts.join('').toLowerCase();
  if(new Set(parts.map(p => p.toLowerCase())).size < 2) return null;
  for(let t = 0; t < 20; t++){
    const a = [...parts];
    for(let i = a.length - 1; i > 0; i--){ const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if(a.join('').toLowerCase() !== target) return a;
  }
  return [...parts.slice(1), parts[0]];
}

// 出題只使用這批已核對過切法的字（Smart English 課本的多音節字，和最早人工核對的例字）。
// 切法一律用上面的唸音切法，字卡上色、背誦卡和積木題都是同一種切法。舊字卡的自動上色不等於核定，不拿來判定出題。
const CHECKED_BLOCK_WORDS = new Set(`
apple apples architect artist astronaut baby balloon banana bananas baseball basket basketball behind
bookstore bottle brother builder cabin camera careful chicken circle circles cloudy crayon crayons dangerous
dirty doctor dolphins earache eighteen eighty eleven english erasers fever fifteen fifty firefighter foggy
forty fourteen friendly glasses grandma grandpa hamburger hamster happy headache hospital hungry jacket
jumping lemonade letter library lion little markers melon melons mittens music musician nineteen ninety
noodles notebooks orange oranges paintbrush panda parrot pasta pencil pencils people pillow pilot pizza planet
playing pocket purple quickly rabbit rainy rectangle rectangles reporter restaurant robot ruler running salad
sandals sandbox sandwich science scientist scissors seesaw seven seventeen seventy sister sixteen sixty
skateboard skiing snowboard snowy soccer soda spaghetti station stomachache student sunny supermarket sweater
swimming table teacher thirteen thirty tomato toothache triangle triangles turtles twenty umbrella walking
wallet water watermelon watermelons windy winter yellow
`.trim().split(/\s+/));

export function teachingSpellingBlocks(value){
  const word = String(value ?? '');
  const lower = word.toLowerCase();
  const cuts = CHECKED_BLOCK_WORDS.has(lower) ? spokenSplit(lower) : null;
  if(!cuts || cuts.length < 2 || cuts.length > 6 || cuts.some(c=>!c) || cuts.join('') !== lower) return null;
  // 若所有排序都長得一樣，不能用來出積木題。
  if(cuts.every((c,i)=>c === cuts[0] || c+cuts[0] === cuts[0]+c)) return null;
  let offset = 0;
  return cuts.map(c=>{const part=word.slice(offset,offset+c.length);offset+=c.length;return part;});
}

// 優先抽可用的積木；不足用同一課剩下的單字補。每題在開始前固定題型。
export function planBlockPractice(words, requested, canUseBlocks = w=>!!teachingSpellingBlocks(w.en)){
  const size = Number.isFinite(requested) ? Math.max(0,Math.floor(requested)) : 0;
  const blocks=[], fills=[];
  for(const word of words) (canUseBlocks(word)?blocks:fills).push(word);
  const chosenBlocks=blocks.slice(0,size);
  const chosenFills=fills.slice(0,size-chosenBlocks.length);
  return {blocks:chosenBlocks.length, fills:chosenFills.length, questions:[
    ...chosenBlocks.map(word=>({word,type:'blocks'})),
    ...chosenFills.map(word=>({word,type:'fill'})),
  ]};
}
