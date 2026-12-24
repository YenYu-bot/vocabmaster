// 自編語境，不是原書例句或原書翻譯。U8/U12 先以文字語境消除詞性／重音歧義，不使用未確認的音源。
// 每列＝目標字、中文提示、例句（挖空）、待修字草稿（可能是別的真字，並非宣稱它在所有情境都錯）。
import { phonicsWordId } from '../data/phonics-lessons.mjs';
const lessons=Object.freeze({
  FP8:[
    ['cube','立方塊','An ice ____ melts in my glass.','cueb'],
    ['cure','治癒（動詞）','The doctor hopes to ____ the illness.','crue'],
    ['cute','可愛的','The tiny kitten is very ____.','cuet'],
    ['dune','沙丘','The wind made a sand ____.','duen'],
    ['fuse','保險絲','The electrician replaced a blown ____.','fues'],
    ['June','六月（月份首字母大寫）','The month after May is ____.','june'],
    ['mule','騾子','A ____ carried bags up the hill.','muel'],
    ['mute','把聲音關掉','Please ____ the video during class.','muet'],
    ['pure','純淨的','The bottle contains ____ water.','puer'],
    ['rule','規則','Our class has a ____ about sharing.','ruel'],
    ['tube','管狀容器','Toothpaste comes in a ____.','tueb'],
    ['use','使用（動詞）','I ____ a pencil to write my name.','ues'],
    ['duke','公爵','In the story, the ____ lives in a castle.','duek'],
    ['huge','巨大的','The elephant is ____.','hgue'],
    ['sure','確定的','Are you ____ this is your bag?','suer'],
    ['tune','曲調','She hummed a happy ____.','tuen']
  ],
  FP12:[
    ['afternoon','下午','We play after lunch in the ____.','afternon'],
    ['bird','鳥','A ____ built a nest in the tree.','brid'],
    ['corn','玉米','We ate sweet ____ with dinner.','cron'],
    ['desert','沙漠（名詞）','A camel walks across the ____.','desret'],
    ['farm','農場','My uncle grows vegetables on a ____.','fram'],
    ['girl','女孩','The ____ is reading a book.','gril'],
    ['hair','頭髮','She brushes her ____ before school.','hiar'],
    ['hard','堅硬的','This rock is very ____.','hadr'],
    ['horse','馬','The farmer rides a ____.','hosre'],
    ['hurt','弄傷','I fell and ____ my knee.','hutr'],
    ['nurse','護理師','The ____ took my temperature.','nures'],
    ['pair','一雙；一對','I bought a ____ of socks.','piar'],
    ['car','汽車','We go to school by ____.','cra'],
    ['ruler','尺','We draw a straight line with a ____.','rulre'],
    ['star','星星','One bright ____ shines in the sky.','satr'],
    ['under','在……下方','The cat is hiding ____ the table.','udner']
  ]
});
export function pilotContext(unitId,wordId){
  const row=lessons[unitId]?.find(([en])=>phonicsWordId(en)===wordId);
  if(!row)return null;
  const [en,zh,sentence,typo]=row;
  return {en,zh,sentence,typo,capital:en==='June'};
}
export function contextQuestion(unitId,wordId,wordIds,index=0){
  const q=pilotContext(unitId,wordId);if(!q)return null;
  const others=wordIds.filter(id=>id!==wordId).map(id=>pilotContext(unitId,id)?.en).filter(Boolean);
  const unique=[...new Set(others)],first=index%Math.max(1,unique.length);
  // 同日只派1個字時，不提供「只有唯一答案」的四選一，改成填寫目標字。
  const opts=[q.en,...unique.slice(first).concat(unique.slice(0,first)).slice(0,3)];
  const n=index%opts.length;
  return {...q,options:opts.length>=2?opts.slice(n).concat(opts.slice(0,n)):[]};
}
