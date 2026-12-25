// Optional actual parser smoke, with synthetic files and pinned CDN bytes provided locally.
// Usage: PARSER_FIXTURES=/tmp/material-parser NODE_PATH=... CHROME_PATH=... node test/platform-file-parser-local.cjs
// No file bytes leave the browser; no Firebase, actual student data, or publisher materials.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const dir=process.env.PARSER_FIXTURES,root=path.resolve(__dirname,'..');
if(!dir)throw Error('Set PARSER_FIXTURES to the synthetic fixture folder');
const urls={
 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.530/build/pdf.min.mjs':'pdf.min.mjs',
 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.530/build/pdf.worker.min.mjs':'pdf.worker.min.mjs',
 'https://cdn.jsdelivr.net/npm/@jose.espana/docstream@0.1.3/dist/docstream.browser@0.1.3.js':'docstream.js'
};
(async()=>{
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/'){res.setHeader('content-type','text/html');return res.end('<title>Local parser QA</title>');}if(!/^\/modules\/[a-z-]+\.js$/.test(u.pathname)){res.statusCode=404;return res.end();}res.setHeader('content-type','text/javascript');return fs.createReadStream(path.join(root,u.pathname)).pipe(res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{
  const page=await browser.newPage(),requests=[];
  await page.route('**/*',route=>{const u=route.request().url();if(u.startsWith(base+'/'))return route.continue();if(urls[u]){requests.push(u);return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(path.join(dir,urls[u]))});}throw Error('Unexpected network request');});
  await page.goto(base);
  for(const ext of ['pdf','doc','docx']){
   const bytes=[...fs.readFileSync(path.join(dir,'fixture.'+ext))];
   const out=await page.evaluate(async({bytes,ext})=>{const {readVocabularyFile}=await import('/modules/vocab-file-readers.js');return readVocabularyFile(new File([Uint8Array.from(bytes)],'fixture.'+ext));},{bytes,ext});
   const rows=out.flatMap(g=>g.rows).map(({en,zh})=>[en,zh]);
   assert.deepEqual(rows,[['apple','蘋果'],['banana','香蕉'],['orange','橘子']],ext+' preserves the actual source text');
   console.log(ext+' actual pinned parser: 3/3 source pairs');
  }
  assert.equal(new Set(requests).size,3);console.log('PASS actual PDF/DOC/DOCX parsers, pinned bytes, synthetic files');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e.message);process.exit(1)});
