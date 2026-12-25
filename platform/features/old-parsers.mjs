// 由 tools/port-old-parsers.cjs 從 VocabMaster app.js 照原樣搬過來（只當文字讀，不執行 app.js）。不要手改：app.js 改了就重新產生。
// test/platform-grammar.test.cjs 會檢查這個檔和 app.js 一致。
/* eslint-disable */

// 文法題庫匯入（app.js parseGrammarText）：回傳 [{q, opts, ans, analysis, difficulty}]
export function parseGrammarText(text){
  const questions = [];
  
  // Normalize text: unify spaces, remove zero-width chars
  let t = text.replace(/\r/g,'').replace(/[\u200b\u200c\u200d\ufeff]/g,'');
  
  // Strategy: split by 答案： which reliably marks end of each question
  // Each chunk before 答案： contains the question + options
  // Each chunk after 答案： contains the answer letter + possibly 解析 + 難易度
  
  // First, split the whole text into question blocks
  // A block starts with a line containing ( ) or （ ） at the start (question marker)
  // We use 答案 as the reliable anchor
  
  const answerSplit = t.split(/答案[：:]/);
  // answerSplit[0] = preamble (title etc)
  // answerSplit[1+] = answer + 解析 + 難易度 + next question...
  
  if(answerSplit.length < 2) return questions;
  
  // Collect question texts: question n's text is the LAST paragraph of answerSplit[n]
  // (because after the prev answer comes the next question text)
  for(let i = 0; i < answerSplit.length - 1; i++){
    // The question text for question i+1 is at the END of answerSplit[i]
    // The answer for question i+1 is at the START of answerSplit[i+1]
    
    const chunkBefore = answerSplit[i];
    const chunkAfter = answerSplit[i+1];
    
    // Extract answer letter from start of chunkAfter
    const ansMat = chunkAfter.match(/^\s*[（(]([ＡＢＣＤABCDａｂｃｄabcd])[）)]/);
    if(!ansMat) continue;
    const ansChar = ansMat[1];
    const ansIdx = 'ＡＢＣＤABCDａｂｃｄabcd'.indexOf(ansChar) % 4;
    
    // Extract 解析 from chunkAfter
    const analysisMat = chunkAfter.match(/解析[：:]\s*([^\n難]+)/);
    const analysis = analysisMat ? analysisMat[1].trim() : '';
    
    // Extract 難易度
    const diffMat = chunkAfter.match(/難易度[：:]\s*([易中難]+)/);
    const difficulty = diffMat ? diffMat[1].trim() : '中';
    
    // Extract question+options from END of chunkBefore
    // Find lines that contain question markers or option patterns
    const lines = chunkBefore.split('\n').map(l=>l.trim()).filter(l=>l);
    
    // Find the last block that looks like a question (contains （ ） or ( ) marker, OR contains options)
    // Walk backwards from end to find options line and question line
    let optLine = '', qLines = [];
    for(let j = lines.length-1; j >= 0; j--){
      const l = lines[j];
      if(/[（(][ＡＢＣＤABCDａｂｃｄabcd][）)]/.test(l) && !optLine){
        optLine = l; // this line has options
      } else if(optLine && /[（(][\s　]*[）)]/.test(l)){
        qLines.unshift(l.replace(/^[-－]\s*[（(][\s　]*[）)]\s*/,'').trim());
        break;
      } else if(optLine && l && !/^(解析|難易度|\[)/.test(l)){
        // This might be part of question text
        qLines.unshift(l);
      }
    }
    
    // If we didn't find separate qLine, the question might be in the same line as options
    let qLine = qLines.join(' ').trim();
    if(!qLine && optLine){
      // Try to extract question from beginning of optLine before first option
      const beforeFirst = optLine.replace(/^[-－]?\s*[（(][\s　]*[）)]\s*/,'');
      const firstOptIdx = beforeFirst.search(/[（(][ＡAａa][）)]/);
      if(firstOptIdx > 0) qLine = beforeFirst.slice(0, firstOptIdx).trim();
    }
    
    if(!qLine || !optLine) continue;
    
    // Parse options
    const opts = [];
    const optPattern = /[（(][ＡＢＣＤABCDａｂｃｄabcd][）)]\s*([^（(）)\n]+)/g;
    let m;
    while((m = optPattern.exec(optLine)) !== null){
      const val = m[1].trim().replace(/\s+$/,'');
      if(val) opts.push(val);
    }
    if(opts.length < 2) continue;
    
    qLine = qLine.replace(/^[-－]?\s*[（(][\s　]*[）)]\s*/, '').trim();
    questions.push({ q: qLine, opts, ans: ansIdx, analysis, difficulty });
  }
  
  return questions;
}

// 單字貼上匯入（app.js window.importWords 裡算 rows 的那一段）：回傳 [{id, en, zh, pos, ex, phonetic?, cid, createdAt}]（cid＝要匯入的課程）
export function parsePastedWords(text, cid = ''){
  text=String(text||'').trim();
  const rows=[];
  const isPipe=text.includes('|');
  const isContinuous=/\d+[a-zA-Z]/.test(text)&&!text.includes('\n');
  if(isContinuous){
    text.split(/(?=\d+[a-zA-Z(（])/).forEach(part=>{
      if(!part.trim())return;
      const noNum=part.replace(/^\d+/,'').trim();
      const posMatch=noNum.match(/((?:vi\.|vt\.|n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|int\.)[^　\u4e00-\u9fff]*)/);
      if(posMatch){const posIdx=noNum.indexOf(posMatch[0]);const en=noNum.slice(0,posIdx).trim();const pos=posMatch[0].trim();const zh=noNum.slice(posIdx+posMatch[0].length).trim();if(en&&zh)rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en,zh,pos,ex:'',cid,createdAt:Date.now()});}
      else{const zhStart=noNum.search(/[\u4e00-\u9fff（(]/);if(zhStart>0){const en=noNum.slice(0,zhStart).trim();const zh=noNum.slice(zhStart).trim();if(en&&zh)rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en,zh,pos:'',ex:'',cid,createdAt:Date.now()});}}
    });
  } else if(isPipe){
    text.split('\n').forEach(line=>{if(!line.trim())return;const p=line.split('|').map(s=>s.trim());if(p.length<2||!p[0])return;rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en:p[0],zh:p[1],pos:p[2]||'',ex:p[3]||'',phonetic:p[4]||'',cid,createdAt:Date.now()});});
  } else {
    text.split('\n').forEach(line=>{const p=line.split(',').map(s=>s.trim());if(p.length<2||!p[0])return;const ex=p.slice(3).join(',').trim();rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en:p[0],zh:p[1],pos:p[2]||'',ex,cid,createdAt:Date.now()});});
  }
  return rows;
}
