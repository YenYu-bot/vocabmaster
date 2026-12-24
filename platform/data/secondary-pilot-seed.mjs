// 國高中合成試跑：所有例句與單元編排皆為自編，不是出版社教材。
// 每冊故意有同名 u1/u2，以測試單元識別、選課、任務和獎勵的資料隔離。
const J='demo-C',H='demo-D';
const book=(id,name,level,classId,order,units)=>({id,name,gradeLevel:level,edition:'自編合成示例',volume:'試跑冊',classIds:[classId],sortOrder:order,units:units.map(([uid,title])=>({id:uid,name:title}))});
const rows=[
 {book:book('sec-j1','國中・日常英文','國中',J,0,[['u1','Unit 1 校園生活'],['u2','Unit 2 生活安排']]),units:{
  u1:[
   ['borrow','借入','v.','May I borrow your pencil?'],
   ['library','圖書館','n.','We read books in the library.'],
   ['subject','學科','n.','Math is my favorite subject.'],
   ['prepare','準備','v.','I prepare my schoolbag at night.'],
   ['practice','練習','v.','We practice English after class.'],
   ['quiet','安靜的','adj.','Please be quiet in class.']
  ],u2:[
   ['schedule','行程表','n.','Check the schedule before the trip.'],
   ['finish','完成','v.','I finish my homework before dinner.'],
   ['usually','通常','adv.','We usually walk to school.'],
   ['invite','邀請','v.','I will invite my friend to lunch.'],
   ['arrive','抵達','v.','The bus will arrive at eight.'],
   ['minute','分鐘','n.','Please wait one minute.']
  ]}},
 {book:book('sec-j2','國中・生活探索','國中',J,1,[['u1','Unit 1 戶外活動'],['u2','Unit 2 健康飲食']]),units:{
  u1:[
   ['forest','森林','n.','Many animals live in the forest.'],
   ['climb','攀爬','v.','They climb the hill together.'],
   ['weather','天氣','n.','The weather is sunny today.'],
   ['map','地圖','n.','Use a map to find the park.'],
   ['river','河流','n.','The river flows past the town.'],
   ['picnic','野餐','n.','We had a picnic by the lake.']
  ],u2:[
   ['vegetable','蔬菜','n.','A carrot is a vegetable.'],
   ['healthy','健康的','adj.','Walking every day is a healthy habit.'],
   ['meal','一餐','n.','Breakfast is my favorite meal.'],
   ['fresh','新鮮的','adj.','We buy fresh fruit at the market.'],
   ['water','水','n.','Drink enough water after exercise.'],
   ['energy','能量','n.','Food gives our bodies energy.']
  ]}},
 {book:book('sec-h1','高中・閱讀與思辨','高中',H,0,[['u1','Unit 1 論證與證據'],['u2','Unit 2 環境與科技']]),units:{
  u1:[
   ['evidence','證據','n.','The researchers collected evidence to support their claim.'],
   ['evaluate','評估','v.','Students evaluate the strengths of each argument.'],
   ['assumption','假設','n.','The argument rests on an assumption about human behavior.'],
   ['reliable','可靠的','adj.','A reliable source provides verifiable facts.'],
   ['interpret','詮釋','v.','Readers interpret the data in different ways.'],
   ['perspective','觀點','n.','The novel presents events from a different perspective.']
  ],u2:[
   ['sustainable','永續的','adj.','The city promotes sustainable transportation.'],
   ['conserve','節約','v.','Families can conserve water by repairing leaks.'],
   ['innovation','創新','n.','The new design is an innovation in recycling technology.'],
   ['consume','消耗','v.','Older machines consume more electricity.'],
   ['efficient','有效率的','adj.','The new system is more efficient than the old one.'],
   ['emission','排放物','n.','The report identifies each emission from the factory.']
  ]}}
];
export const SECONDARY_PILOT_CLASSES=Object.freeze({[H]:{id:H,level:'高中',grade:'合成 D 班',name:'合成 D 班'}});
export const SECONDARY_PILOT_SETTINGS=Object.freeze({[H]:{planTotal:10,planNewMax:4}});
export const SECONDARY_PILOT_ACCOUNTS=Object.freeze([
 {id:'demo-s6',name:'合成國中生',classes:[J]},
 {id:'demo-s7',name:'合成高中生',classes:[H]}
]);
export const SECONDARY_PILOT_STAFF=Object.freeze([
 {id:'demo-t3',name:'合成國中老師',role:'teacher',assignedClasses:[J]},
 {id:'demo-t4',name:'合成高中老師',role:'teacher',assignedClasses:[H]}
]);
export const SECONDARY_PILOT_COURSES=Object.freeze(rows.map(x=>x.book));
export const SECONDARY_PILOT_WORDS=Object.freeze(rows.flatMap(({book,units})=>Object.entries(units).flatMap(([unit,entries])=>entries.map(([en,zh,pos,ex])=>({id:'w-'+book.id+'-'+en,cid:book.id,unit,en,zh,pos,ex,rule:'本課單字'})))));
