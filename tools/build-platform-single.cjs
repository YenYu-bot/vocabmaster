#!/usr/bin/env node
// 把新平台（platform/）打包成「一個」自己就能開的 HTML：JavaScript（platform/main.mjs 和它 import 的 modules/）和全部 CSS 都放進同一個檔案，
// 下載後直接用瀏覽器開（file://）也能用，不需要伺服器、不讀任何旁邊的檔案、不連網路。給 ChatGPT 獨立驗收用；不是正式網站，不部署。
// esbuild 不放進 repo 的套件清單：先 npm install --no-save esbuild（CI 也是這樣裝）。
// 用法：node tools/build-platform-single.cjs [輸出路徑]   預設 dist/platform-single.html
const fs = require('fs'), path = require('path');
let esbuild;
try { esbuild = require('esbuild'); } catch { console.error('需要 esbuild：npm install --no-save esbuild'); process.exit(2); }

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'platform');
const out = path.resolve(process.argv[2] || path.join(REPO, 'dist', 'platform-single.html'));

const built = esbuild.buildSync({
  entryPoints: [path.join(SRC, 'main.mjs')], bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2020'],
  charset: 'utf8', legalComments: 'none', logLevel: 'error',   // modules/syllables.js 有重複的 key（舊檔，不在這裡改），警告不印
});
const js = built.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

let html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
if(process.env.PLATFORM_DEMO_ORIGINAL==='1')html=html.replace('<body>','<body data-original-demo="true">');
else if(process.env.PLATFORM_DEMO_INTEGRATED==='1')html=html.replace('<body>','<body data-integrated-demo="true">');
// CSS：照 index.html 的順序串起來，放進一個 <style>
const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/(styles\/[\w-]+\.css)">\n?/g)];
if (!links.length) throw new Error('index.html 找不到 CSS');
const css = links.map(m => fs.readFileSync(path.join(SRC, m[1]), 'utf8').trim()).join('\n');
if (/url\(\s*['"]?(?!data:)/.test(css)) throw new Error('CSS 有外部 url()，單一檔案開不到');
// 取代用函式：字串裡的 $`、$'、$& 不會被當成特殊的取代記號（程式碼裡的正規式、範本字串常有）
const style = `<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>\n`;
html = html.replace(links[0][0], () => style);
links.slice(1).forEach(m => { html = html.replace(m[0], ''); });
// JavaScript：換掉 module 入口，放在 </body> 前（iife 一載入就跑，畫面要先在）
const entry = '<script type="module" src="./main.mjs"></script>\n';
if (!html.includes(entry)) throw new Error('index.html 找不到 main.mjs 入口');
html = html.replace(entry, '');
html = html.replace('<script type="module" src="./file-reader-init.mjs"></script>\n', ''); // offline file demo: no CDN readers

// 頁面本身（不算 JavaScript 裡的範本字串）不能留下任何相對路徑的資源
const rel = html.match(/<(?:link|script|img|source)\b[^>]*(?:src|href)="(?!#|data:|https?:)[^"]+"/g);
if (rel) throw new Error('還有相對路徑：' + rel.join(', '));
if (/\bimport\s*\(|^\s*import\s|^\s*export\s/m.test(js)) throw new Error('打包結果還有 import/export');
html = html.replace('</body>', () => `<script>\n${js}</script>\n</body>`);

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`${out}  ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
