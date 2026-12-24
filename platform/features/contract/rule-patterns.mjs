// 第 1～40 堂每一組規則能不能用正規表示式檢查（platform-12 資料契約的測試、盤點用）：必學字要符合這一組的規則。
//   null＝不能用拼法檢查（高頻字、複習課、複合字、三音節這類要看意思或唸法），測試會列出來。
//   這不是教學用的規則說明，只是「必學字的拼法有沒有這一組的拼法」的粗檢查。
const V = '[aeiou]', C = '[^aeiou]';
const ends = x => new RegExp(x + '$');
const RULES = {
  其他: new RegExp(`^${C}*e${C}+$`), 常用小字: new RegExp(`^${C}*o${C}+$`),
  '加 -s 唸 /s/': /[ptkf]s$/, '加 -s 唸 /z/': /[^ptkfs]s$/,
  a_e: /a[^aeiou]e$/, i_e: /i[^aeiou]e$/, o_e: /o[^aeiou]e$/, 'u_e 唸 /juː/': /u[^aeiou]e$/, 'u_e 唸 /uː/': /u[^aeiou]e$/, e_e: /e[^aeiou]e$/,
  '軟 c 唸 /s/': /c[eiy]/, '軟 g 唸 /dʒ/': /g[eiy]/,
  ai: /ai/, ay: /ay/, ee: /ee/, ea: /ea/, oa: /oa/, 'ow 唸 /oʊ/': /ow/, ie: /ie/, igh: /igh/,
  '一個音節：母音在最後': new RegExp(`^${C}+${V}$`), '兩個音節：第一個音節開著': new RegExp(`^${C}*${V}${C}[aeiouy]`),
  'y 唸 /aɪ/': /[^aeiou]y$/, 'y 唸 /i/': /[^aeiou]y$/,
  'bl cl fl gl pl sl': /^s?(bl|cl|fl|gl|pl|sl)/, 'br cr dr fr gr pr tr': /^[st]?(br|cr|dr|fr|gr|pr|tr)/,
  'st sp sk sn sw sm': /^(st|sp|sk|sn|sw|sm)/, '字尾 -nd -nt -mp -st -ft -lt -sk': /(nd|nt|mp|st|ft|lt|sk)$/,
  sh: /sh/, ch: /ch/, tch: /tch/, th: /th/, wh: /^wh/,
  '-ang -ing -ung': /(ang|ing|ong|ung)$/, '-ank -ink -unk': /(ank|ink|onk|unk)$/,
  '-all': /all/, '-ild -ind': /(ild|ind)$/, '-old -ost': /old$/, '-dge': /dge$/, '-le': /le$/,
  ar: /ar/, or: /or/, 'er ir ur': /(er|ir|ur)/,
  'oo 唸 /uː/': /oo/, 'oo 唸 /ʊ/': /oo/, 'ou ow 唸 /aʊ/': /(ou|ow)/, 'oi oy': /(oi|oy)/, 'au aw': /(au|aw)/,
  '第一個母音短音（VC|V）': new RegExp(`^${C}*${V}${C}[aeiouy]`),
  '中間兩個子音一樣': /([b-df-hj-np-tv-z])\1/, '中間兩個子音不一樣': new RegExp(`${V}${C}{2,}${V}`),
  '-s、-es': /s$/, '-ed 唸 /t/': /ed$/, '-ed 唸 /d/': /ed$/, '-ed 唸 /ɪd/': /(t|d)ed$/, '-ing': /ing$/,
  '兩個子音中間切': new RegExp(`${V}${C}{2,}${V}`), 'ck、tch 在前面的音節': /(ck|tch)[aeiou]/,
  '閉音節 + 字尾 e 或母音組合': /([aeiou][^aeiou]e$|ai|ea|ee|oa|ay)/,
};
// 這一堂這一組的檢查（沒有就 null）
export function rulePattern(n, rule) {
  if (/^字母 [a-z]$/.test(rule)) return rule === '字母 x' ? /x/ : new RegExp('^' + rule.slice(3));   // x 的圖卡字是 fox、box（x 在字尾）
  if (/^-[a-z]+$/.test(rule)) return n <= 13 ? new RegExp(`^${C}*${rule.slice(1)}$`) : ends(rule.slice(1));
  if (n === 14 && rule === '對比') return new RegExp(`^${C}+${V}${C}+$`);
  return RULES[rule] || null;
}
