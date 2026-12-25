const fs=require('node:fs'),path=require('node:path');
const pinned={
 '/npm/pdfjs-dist@5.4.530/build/pdf.min.mjs':'pdf.min.mjs',
 '/npm/pdfjs-dist@5.4.530/build/pdf.worker.min.mjs':'pdf.worker.min.mjs',
 '/npm/@jose.espana/docstream@0.1.3/dist/docstream.browser@0.1.3.js':'docstream.js'
};
function pinnedAsset(u,route){
 const file=process.env.PARSER_FIXTURES&&u.hostname==='cdn.jsdelivr.net'&&pinned[u.pathname];
 return file?route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(path.join(process.env.PARSER_FIXTURES,file))}):null;
}
function serveParserFixture(req,res,p){
 if(p!=='/modules/vocab-file-readers.js'||req.url.endsWith('?real'))return false;
 res.setHeader('content-type','text/javascript');
 res.end(`import {readVocabularyFile as real,readGrammarWordText as grammarReal} from './vocab-file-readers.js?real';
   export const readGrammarWordText=file=>file.name.startsWith('synthetic-grammar')?Promise.resolve(${JSON.stringify("（　）You ＿＿ kind.\n（A）are（B）is（C）am\n答案：（A）\n解析：You 用 are。")}):grammarReal(file);
   export async function readVocabularyFile(file){if(!file.name.startsWith('synthetic-'))return real(file);
   return [{title:'合成 '+file.name,rows:[{en:'orchard',zh:'果園',source:'第 1 題'},{en:'',zh:'燈籠',source:'第 2 題',note:'答案有缺漏'}],pdfCoverage:{page:1,unpaired:[{column:1,number:'3'}],numberingGap:true}},{title:'合成 Unit 2',rows:[{en:'harbor',zh:'港口',source:'第 1 題'}]}];}`);
 return true;
}
module.exports={pinnedAsset,serveParserFixture};
