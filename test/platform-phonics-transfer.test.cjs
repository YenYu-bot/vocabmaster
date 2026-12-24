const test=require('node:test'),assert=require('node:assert/strict');
test('原教案16張遷移句只出於第16/24堂，與399句一般教材無重疊、無跨課',async()=>{
 const {TRANSFER_SENTENCES,TRANSFER_SOURCE}=await import('../platform/data/phonics/transfer-sentences.mjs'),{SENTENCES}=await import('../platform/data/phonics/sentences.mjs'),{transferSentences,transferRound}=await import('../platform/features/phonics-transfer.mjs'),{PHONICS_DATA}=await import('../platform/data/phonics-lessons.mjs');
 assert.equal(TRANSFER_SOURCE,'4d6c1c88be1754a8a3692a9379510ba213863afb');assert.deepEqual(Object.keys(TRANSFER_SENTENCES),['16','24']);assert.equal(TRANSFER_SENTENCES[16].length,9);assert.equal(TRANSFER_SENTENCES[24].length,7);
 const teaching=new Set(Object.values(SENTENCES).flat());
 for(let n=1;n<=40;n++){const L={n,data:PHONICS_DATA[n-1],set:{}};const rows=transferSentences(L);assert.equal(rows.length,n===16?9:n===24?7:0);assert.ok(rows.every(s=>!teaching.has(s)));assert.equal(new Set(rows).size,rows.length);const round=transferRound(L,()=>.5);assert.deepEqual([...round].sort(),[...rows].sort());assert.deepEqual(transferSentences({...L,set:null}),[]);}
});
