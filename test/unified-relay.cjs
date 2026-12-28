// 打包好的檔案（正式專案的設定，一個字都不改）在瀏覽器裡跑：所有的網址都改接到這個轉接站，再轉進本機模擬器，沒有任何連線會到 Google。
//   專案代號在轉接時換成一樣長的 demo- 代號。site：{網域: 檔案}，把打包好的網頁當成放在那個網址。
//   相同的轉接站給 unified-check.e2e.cjs 和 unified-trial.e2e.cjs 用；connect 以後 seen 是每一次連線，cut 用來假裝登入後斷線。
const path = require('path'), F = require('fs'), os = require('os'), http = require('http'), https = require('https'), { execFileSync } = require('child_process');
module.exports = async function relay(X, REAL, site = {}) {
  // 轉接站：只有登入和資料庫三個網域會轉進模擬器，其他一律記下來、回 404
  const tmp = F.mkdtempSync(path.join(os.tmpdir(), 'ck-')), key = path.join(tmp, 'k.pem'), crt = path.join(tmp, 'c.pem'); execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  const S = { cut: null, seen: [] }, seen = S.seen, swap = (b, a, z) => Buffer.from(b.toString('latin1').replaceAll(a, z), 'latin1'), cors = q => ({ 'access-control-allow-origin': q.headers.origin || '*', 'access-control-allow-credentials': 'true', 'access-control-allow-methods': 'GET,POST', 'access-control-allow-headers': q.headers['access-control-request-headers'] || '*', 'access-control-expose-headers': '*' });
  // 回來的資料是一段一段的：代號剛好被切成兩半時，先留住前半，和下一段接起來再換
  const swapper = (r, a, z) => { let hold = Buffer.alloc(0), timer = null; const flush = () => { clearTimeout(timer); if (hold.length && !r.writableEnded) r.write(hold); hold = Buffer.alloc(0); }; return { flush, write(d) { clearTimeout(timer); let b = swap(Buffer.concat([hold, d]), a, z), n = a.length - 1; const s = b.toString('latin1'); while (n && !s.endsWith(a.slice(0, n))) n--; hold = b.subarray(b.length - n); b = b.subarray(0, b.length - n); if (b.length) r.write(b); if (n) timer = setTimeout(flush, 50); } }; };
  const srv = https.createServer({ key: F.readFileSync(key), cert: F.readFileSync(crt) }, (q, r) => {
    const host = q.headers.host.split(':')[0], u = new URL(q.url, 'https://x'); if (q.method === 'OPTIONS') { r.writeHead(200, cors(q)); return r.end(); } seen.push(`${q.method} ${host} ${u.pathname}`);
    if (site[host] && q.method === 'GET') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return r.end(F.readFileSync(site[host])); }
    const to = host === 'firestore.googleapis.com' ? [X.FS, ''] : /^(identitytoolkit|securetoken)\.googleapis\.com$/.test(host) ? [X.AU, '/' + host] : null; if (!to) { r.writeHead(404, cors(q)); return r.end(); }
    if (S.cut !== null && host === 'firestore.googleapis.com' && seen.slice(S.cut).some(s => /signInWithPassword/.test(s))) return q.socket.destroy(); const parts = []; q.on('data', d => parts.push(d)).on('end', () => { const body = swap(Buffer.concat(parts), REAL, X.PROJECT), [h, port] = to[0].split(':'), head = { ...q.headers, host: to[0] }; delete head['accept-encoding']; if (body.length) head['content-length'] = body.length;
      const up = http.request({ agent: false, host: h, port, method: q.method, path: to[1] + q.url.replaceAll(REAL, X.PROJECT), headers: head }, a => { const hd = { ...a.headers, ...cors(q) }; r.writeHead(a.statusCode, hd); r.flushHeaders(); const w = swapper(r, X.PROJECT, REAL); a.on('data', w.write).on('end', () => { w.flush(); r.end(); }).on('error', () => r.destroy()); }); up.on('error', () => r.destroy()); r.on('close', () => up.destroy()); up.end(body); });
  }); await new Promise(f => srv.listen(0, '127.0.0.1', f));
  return Object.assign(S, { args: [`--host-resolver-rules=MAP * 127.0.0.1:${srv.address().port}`, '--ignore-certificate-errors'], close() { srv.close(); srv.closeAllConnections(); F.rmSync(tmp, { recursive: true, force: true }); } });
};
