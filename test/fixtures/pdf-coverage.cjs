const token=(x,y,str,width=12)=>({str,width,transform:[1,0,0,1,x,y]});
const row=(x,y,number,zh,en)=>[
  ...(number===null?[]:[token(x,y,number)]),
  token(x+22,y,zh),token(x+100,y,en)
];
const rulers=[635,605,575,545].map(y=>({l:16,r:220,y}));
const rows=[
  ...row(20,620,'1.','池塘','pond'),
  ...row(20,590,'2.','女人','woman / women'),
  ...row(300,500,'3.','背包','backpack')
];
const masked=[...rows,...row(20,559,null,'地圖','map')];
const gap=[...row(20,620,'1.','海洋','sea'),...row(20,590,'3.','山丘','hill')];
module.exports={token,row,rulers,rows,masked,gap};
