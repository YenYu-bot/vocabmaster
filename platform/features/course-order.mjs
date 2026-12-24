// 舊 VocabMaster 相容：每班 classOrder 優先，未排的課程留在後面；相同值維持原順序。
export const courseOrderCmp=cid=>(a,b)=>{
  const x=a.classOrder?.[cid],y=b.classOrder?.[cid];
  const ax=Number.isFinite(x),by=Number.isFinite(y);
  if(ax&&by)return x-y;if(ax)return -1;if(by)return 1;
  return (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0);
};
export const classCourseIds=(courses,cid)=>courses.filter(c=>(c.classIds||(c.classId?[c.classId]:[])).includes(cid)).slice().sort(courseOrderCmp(cid)).map(c=>c.id);
export const orderedSubset=(wanted,live)=>Array.from(new Set([...(wanted||[]).filter(id=>live.includes(id)),...live]));
export const sameIdSet=(a,b)=>Array.isArray(a)&&a.length===b.length&&new Set(a).size===a.length&&a.every(id=>b.includes(id));
