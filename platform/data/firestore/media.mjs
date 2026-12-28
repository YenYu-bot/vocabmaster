// 一課的圖片和錄音 ↔ 一段位元組；教材包檔案（.bhcs）的讀寫。純函式，瀏覽器和 Node 共用。
//   一段＝[標頭長度 4 bytes][標頭 JSON][圖、音的原始內容接在一起]。不用 base64 存，少四分之一的容量和下載量。
//   教材包＝'BHCSPK1\n' ＋ 同樣的格式；標頭是 { packs（字表…）, media:{課:[位置,長度,指紋]} }
const enc = new TextEncoder(), dec = new TextDecoder(), MAGIC = 'BHCSPK1\n';
export const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', typeof b === 'string' ? enc.encode(b) : b))].slice(0, 16).map(x => x.toString(16).padStart(2, '0')).join('');
const raw = s => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const b64 = u => { const o = []; for (let i = 0; i < u.length; i += 0x8000) o.push(String.fromCharCode.apply(null, u.subarray(i, i + 0x8000))); return btoa(o.join('')); };
export function join(list) { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of list) { o.set(x, i); i += x.length; } return o; }
function box(head, blobs) { const h = enc.encode(JSON.stringify(head)), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, h.length); return join([n, h, ...blobs]); }

// {g:{圖號:data URI}, f:{字:base64 音檔}} → 位元組
export function packMedia({ g = {}, f = {} }) {
  const blobs = []; let at = 0; const put = s => { let u; try { u = raw(s); } catch { return null; } if (b64(u) !== s) return null; const r = [at, u.length]; blobs.push(u); at += u.length; return r; };
  const G = Object.fromEntries(Object.entries(g).map(([k, v]) => { const m = /^data:([a-z0-9/+.-]+);base64,(.*)$/s.exec(v), r = m && put(m[2]); return [k, r ? [m[1], ...r] : v]; }));
  return box({ g: G, f: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' && put(v) || v])) }, blobs);
}
export function unpackMedia(u) {
  const n = new DataView(u.buffer, u.byteOffset, 4).getUint32(0), h = JSON.parse(dec.decode(u.subarray(4, 4 + n))), at = 4 + n, cut = (a, l) => b64(u.subarray(at + a, at + a + l));
  return { g: Object.fromEntries(Object.entries(h.g).map(([k, v]) => [k, Array.isArray(v) ? `data:${v[0]};base64,${cut(v[1], v[2])}` : v])), f: Object.fromEntries(Object.entries(h.f).map(([k, v]) => [k, Array.isArray(v) ? cut(v[0], v[1]) : v])) };
}

// 這一課有錄音的字（只看標頭）
export const soundsOf = u => Object.keys(JSON.parse(dec.decode(u.subarray(4, 4 + new DataView(u.buffer, u.byteOffset, 4).getUint32(0)))).f);

export async function writePackFile(packs, media) {
  const M = {}, blobs = []; let at = 0; for (const [k, u] of Object.entries(media)) { M[k] = [at, u.length, await sha(u)]; blobs.push(u); at += u.length; }
  return join([enc.encode(MAGIC), box({ packs, media: M }, blobs)]);
}
// file：瀏覽器的 File／Blob。圖音用到才讀，不會一次把整個檔案放進記憶體
export async function openPackFile(file) {
  const bad = () => { throw new Error('這不是教材包，或檔案不完整'); }, part = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());
  const p = await part(0, 12); if (p.length < 12 || dec.decode(p.subarray(0, 8)) !== MAGIC) bad(); const n = new DataView(p.buffer).getUint32(8); if (12 + n > file.size) bad();
  let h; try { h = JSON.parse(dec.decode(await part(12, 12 + n))); } catch { bad(); } const at = 12 + n; if (!h.media || Object.values(h.media).some(([a, l]) => !(a >= 0 && l > 0 && at + a + l <= file.size))) bad();
  return { packs: h.packs, media: h.media, read: async k => { const [a, l, x] = h.media[k], u = await part(at + a, at + a + l); if (await sha(u) !== x) bad(); return u; } };
}
