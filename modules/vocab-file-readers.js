import {wordGroups,pdfGroup,pdfRulers} from './vocab-import.js?v=81dec7316b';

// Pinned bytes and SHA-384 checks; only the loaders use the network, never the selected file.
const PDF_CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.530/build/';
const DOC_SCRIPT='https://cdn.jsdelivr.net/npm/@jose.espana/docstream@0.1.3/dist/docstream.browser@0.1.3.js';
const PDF_HASH='sha384-Z7Ep/V2Kp9DHDrwUTREmGc/k0PmMKFgUZRyIRECkBy5/hBBQqQUOe55eTKglYkeb';
const WORKER_HASH='sha384-0czJ+dcnZwI9OrX8Ch3ljSwyFTfapz33UklB+od0U1OIT7BIy9Wh/8tCxpEc74vy';
const DOC_HASH='sha384-/rtyQB/6J3v9IcgyOWpTbVmZxZQRB2sUNQ+u1bXg0Zh+B54RpTehKb0OC6A7QCTT';
const MAX_BYTES=10*1024*1024;
const MAX_PAGES=60;
let pdfPromise,docPromise;
async function pdfScript(file,integrity){
  const response=await fetch(PDF_CDN+file,{integrity,credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('PDF 辨識元件載入失敗，請檢查網路後重試。');
  return URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:'text/javascript'}));
}
async function pdfLibrary(){
  const path=await pdfScript('pdf.min.mjs',PDF_HASH);
  try{
    const pdf=await import(path);
    pdf.GlobalWorkerOptions.workerSrc=await pdfScript('pdf.worker.min.mjs',WORKER_HASH);
    return pdf;
  }finally{URL.revokeObjectURL(path);}
}
function docLibrary(){
  if(!docPromise)docPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const fail=()=>{clearTimeout(timer);script.remove();reject(new Error('Word 辨識元件載入失敗，請檢查網路後重試。'));};
    const timer=setTimeout(fail,20000);
    script.src=DOC_SCRIPT;script.crossOrigin='anonymous';script.integrity=DOC_HASH;script.referrerPolicy='no-referrer';
    script.onload=()=>{clearTimeout(timer);const parse=globalThis.officeParser?.parseOffice||globalThis.officeParser?.OfficeParser?.parseOffice;
      if(typeof parse==='function')resolve((file,opts)=>parse.call(globalThis.officeParser.OfficeParser||globalThis.officeParser,file,opts));
      else fail();};
    script.onerror=fail;document.head.appendChild(script);
  }).catch(e=>{docPromise=null;throw e;});
  return docPromise;
}
export async function readVocabularyFile(file){
  if(!file.size||file.size>MAX_BYTES)throw new Error('請選 10 MB 以內、不是空白的檔案。');
  const ext=file.name.toLowerCase().split('.').pop();
  const start=Array.from(new Uint8Array(await file.slice(0,8).arrayBuffer()));
  const signature=sign=>sign.every((byte,i)=>start[i]===byte);
  if(ext==='pdf'&&signature([37,80,68,70,45])){
    pdfPromise??=pdfLibrary().catch(e=>{pdfPromise=null;throw e;});
    let task,groups=[];
    try{
      const lib=await pdfPromise;
      task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
        enableXfa:false,disableFontFace:true,useSystemFonts:false,useWorkerFetch:false});
      const doc=await task.promise;
      if(doc.numPages>MAX_PAGES)throw new Error('一次最多辨識 60 頁，請分批選檔。');
      for(let i=1;i<=doc.numPages;i++){
        const page=await doc.getPage(i);
        if(page.rotate){groups.push({title:'第 '+i+' 頁',rows:[],unreadable:true});continue;}
        const rulers=pdfRulers(await page.getOperatorList(),lib.OPS);
        groups.push(pdfGroup((await page.getTextContent()).items,i,rulers));
        page.cleanup();
      }
      return groups;
    }catch(e){
      if(e.name==='PasswordException')throw new Error('這份 PDF 有密碼，無法辨識。');
      throw e;
    }finally{if(task)await task.destroy().catch(()=>{});}
  }
  if((ext==='doc'&&signature([208,207,17,224,161,177,26,225])) || (ext==='docx'&&signature([80,75,3,4]))){
    const parse=await docLibrary();
    const ast=await parse(await file.arrayBuffer(),{ocr:false,extractAttachments:false,outputErrorToConsole:false});
    const groups=wordGroups(ast.content);if(groups.length)return groups;
    throw new Error('找不到可配對的 Word 表格，請確認是含中英文答案的教用版。');
  }
  throw new Error('無法辨識檔案格式，請選原始的 PDF、DOC 或 DOCX。');
}

// Grammar needs raw paragraphs, not vocabulary table pairing.
// Reuse the pinned Word parser, with the original file retained only on this device.
export async function readGrammarWordText(file){
  if(!file.size||file.size>MAX_BYTES)throw new Error('請選 10 MB 以內、不是空白的 Word 文件。');
  const ext=file.name.toLowerCase().split('.').pop(), start=Array.from(new Uint8Array(await file.slice(0,8).arrayBuffer()));
  const signature=sign=>sign.every((b,i)=>start[i]===b);
  if(!((ext==='doc'&&signature([208,207,17,224,161,177,26,225]))||(ext==='docx'&&signature([80,75,3,4]))))throw new Error('請選原始 DOC 或 DOCX 文件。');
  const parse=await docLibrary(),ast=await parse(await file.arrayBuffer(),{ocr:false,extractAttachments:false,outputErrorToConsole:false});
  const lines=[];
  function walk(nodes){for(const n of nodes||[]){if(n.type==='paragraph'){if(typeof n.text==='string'&&n.text.trim())lines.push(n.text);}else if(n.children?.length)walk(n.children);}}
  walk(ast.content);
  const text=lines.join('\n').trim();
  if(!text)throw new Error('找不到可讀文字，請改貼上解析卷文字。');
  if(text.length>300000)throw new Error('文件文字過多，請分批選檔。');
  return text;
}
