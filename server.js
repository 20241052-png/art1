'use strict';
/*
 * <선으로 시작된 예술> 공개 미술관 서버
 * 외부 패키지 없이 Node.js 18 이상만 있으면 돌아가요.
 *
 * 환경 변수
 *   PORT              서버 포트 (기본 3000)
 *   DATA_DIR          데이터 저장 폴더 (기본 ./data) — 호스팅에서는 "계속 남는 디스크" 경로로 지정하세요
 *   ADMIN_PASSWORD    관리자 비밀번호 (비워 두면 관리자 페이지가 꺼져요)
 *   REPORT_HIDE       신고가 이 횟수 이상 쌓이면 자동으로 숨김 (기본 3)
 *   MAX_WORKS         관람객 작품 최대 개수 (기본 300)
 *   TRUST_PROXY_HOPS  서버 앞에 있는 프록시 단계 수 (기본 1, 직접 노출이면 0)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const IMG_DIR = path.join(DATA_DIR, 'img');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const REPORT_HIDE = Number(process.env.REPORT_HIDE) || 3;
const MAX_WORKS = Number(process.env.MAX_WORKS) || 300;
const HOPS = process.env.TRUST_PROXY_HOPS === undefined ? 1 : Number(process.env.TRUST_PROXY_HOPS);
const MAX_IMG_BYTES = 600 * 1024;
const MAX_COMMENTS_PER_KEY = 200;
const EMOJIS = ['❤️', '👏', '✨', '😮', '😂'];
const CURATED = new Set(['line', 'shape', 'char'].flatMap(r => [1, 2, 3, 4, 5].map(i => r + '-' + i)));

fs.mkdirSync(IMG_DIR, { recursive: true });

/* ---------- 저장소 (JSON 파일 하나 + 사진 파일) ---------- */
let db = { v: 1, works: [], reactions: {}, comments: [] };
try {
  const loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  db = Object.assign(db, loaded);
} catch (e) { /* 처음 켠 경우 */ }

let saveTimer = null;
function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function touch() {
  db.v++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { save(); } catch (e) { console.error('save failed', e); } }, 300);
}
function flush() { clearTimeout(saveTimer); try { save(); } catch (e) { console.error(e); } }
process.on('SIGTERM', () => { flush(); process.exit(0); });
process.on('SIGINT', () => { flush(); process.exit(0); });

/* ---------- 도구 ---------- */
const hid = cid => crypto.createHash('sha256').update('gallery:' + cid).digest('hex').slice(0, 24);
const newId = () => crypto.randomBytes(6).toString('hex');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return true; }
  arr.push(now); hits.set(key, arr); return false;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) { if (!a.length || now - a[a.length - 1] > 3600e3) hits.delete(k); } }, 600e3).unref();

function ipOf(req) {
  const xs = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  const i = xs.length - HOPS;
  if (HOPS > 0 && i >= 0) return xs[i];
  return req.socket.remoteAddress || 'unknown';
}
function cidOf(req) {
  const c = req.headers['x-cid'];
  return typeof c === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(c) ? c : null;
}
function isAdmin(req) {
  if (!ADMIN_PASSWORD) return false;
  const k = String(req.headers['x-admin-key'] || '');
  const a = crypto.createHash('sha256').update(k).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function send(res, status, body, headers) {
  const buf = Buffer.from(JSON.stringify(body));
  res.writeHead(status, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'content-length': buf.length, 'cache-control': 'no-store' }, headers));
  res.end(buf);
}
function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, '파일이 너무 커요.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new HttpError(400, '잘못된 요청이에요.')); } });
    req.on('error', reject);
  });
}

const workKey = w => 'v-' + w.id;
const workVisible = w => (w.reports || []).length < REPORT_HIDE;
const commentVisible = c => (c.reports || []).length < REPORT_HIDE;
const keyExists = k => CURATED.has(k) || db.works.some(w => workKey(w) === k);

function removeWork(w) {
  const k = workKey(w);
  db.works = db.works.filter(x => x !== w);
  db.comments = db.comments.filter(c => c.key !== k);
  delete db.reactions[k];
  try { fs.unlinkSync(path.join(IMG_DIR, w.id + '.jpg')); } catch (e) { /* 이미 없음 */ }
}

/* ---------- API ---------- */
function publicState(req) {
  const cid = cidOf(req), me = cid ? hid(cid) : null;
  const works = db.works.filter(workVisible).map(w => ({ id: w.id, title: w.title, name: w.name, at: w.at, img: '/img/' + w.id + '.jpg', mine: !!me && w.h === me }));
  const visibleKeys = new Set([...CURATED, ...works.map(w => 'v-' + w.id)]);
  const counts = {}, mine = {};
  for (const [key, byEmoji] of Object.entries(db.reactions)) {
    if (!visibleKeys.has(key)) continue;
    for (const [e, list] of Object.entries(byEmoji)) {
      if (!list.length) continue;
      (counts[key] = counts[key] || {})[e] = list.length;
      if (me && list.includes(me)) (mine[key] = mine[key] || []).push(e);
    }
  }
  const comments = db.comments.filter(c => commentVisible(c) && visibleKeys.has(c.key))
    .map(c => ({ id: c.id, key: c.key, name: c.name, text: c.text, at: c.at, mine: !!me && c.h === me }));
  return { v: db.v, works, counts, mine, comments };
}

async function api(req, res, url) {
  const method = req.method, p = url.pathname, ip = ipOf(req);

  if (method === 'GET' && p === '/api/state') {
    if (url.searchParams.get('v') === String(db.v)) return send(res, 200, { v: db.v, unchanged: true });
    return send(res, 200, publicState(req));
  }

  /* 관리자 */
  if (p.startsWith('/api/admin/')) {
    if (!ADMIN_PASSWORD) throw new HttpError(503, '관리자 비밀번호가 설정되지 않았어요.');
    if (limited('adm:' + ip, 20, 10 * 60e3)) throw new HttpError(429, '잠시 뒤에 다시 해 주세요.');
    if (!isAdmin(req)) throw new HttpError(401, '비밀번호가 맞지 않아요.');
    if (method === 'GET' && p === '/api/admin/state') {
      return send(res, 200, {
        reportHide: REPORT_HIDE,
        works: db.works.map(w => ({ id: w.id, title: w.title, name: w.name, at: w.at, img: '/img/' + w.id + '.jpg', reports: (w.reports || []).length, hidden: !workVisible(w) })),
        comments: db.comments.map(c => ({ id: c.id, key: c.key, name: c.name, text: c.text, at: c.at, reports: (c.reports || []).length, hidden: !commentVisible(c) }))
      });
    }
    if (method === 'POST' && p === '/api/admin/restore') {
      const b = await readJson(req, 2000);
      const item = (b.kind === 'work' ? db.works : db.comments).find(x => x.id === b.id);
      if (!item) throw new HttpError(404, '찾을 수 없어요.');
      item.reports = []; touch(); return send(res, 200, { ok: true });
    }
    let m;
    if (method === 'DELETE' && (m = p.match(/^\/api\/admin\/(works|comments)\/([a-f0-9]{12})$/))) {
      if (m[1] === 'works') { const w = db.works.find(x => x.id === m[2]); if (w) removeWork(w); }
      else db.comments = db.comments.filter(c => c.id !== m[2]);
      touch(); return send(res, 200, { ok: true });
    }
    throw new HttpError(404, '없는 주소예요.');
  }

  const cid = cidOf(req);
  if (method !== 'GET' && !cid) throw new HttpError(400, '브라우저 정보를 확인할 수 없어요. 새로고침 해 주세요.');
  const me = cid ? hid(cid) : null;

  if (method === 'POST' && p === '/api/works') {
    if (limited('w:' + ip, 6, 10 * 60e3) || limited('w:' + me, 6, 10 * 60e3)) throw new HttpError(429, '너무 자주 올리고 있어요. 조금 뒤에 다시 해 주세요.');
    if (db.works.length >= MAX_WORKS) throw new HttpError(507, '전시장이 가득 찼어요. 관리자에게 알려 주세요.');
    const b = await readJson(req, MAX_IMG_BYTES * 1.5);
    const prefix = 'data:image/jpeg;base64,';
    if (typeof b.image !== 'string' || !b.image.startsWith(prefix)) throw new HttpError(400, 'JPEG 사진만 올릴 수 있어요.');
    const buf = Buffer.from(b.image.slice(prefix.length), 'base64');
    if (buf.length < 500 || buf.length > MAX_IMG_BYTES) throw new HttpError(413, '사진이 너무 크거나 작아요.');
    if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) throw new HttpError(400, 'JPEG 사진이 아니에요.');
    const id = newId();
    fs.writeFileSync(path.join(IMG_DIR, id + '.jpg'), buf);
    db.works.push({ id, title: clean(b.title, 24), name: clean(b.name, 12) || '익명', at: Date.now(), h: me, reports: [] });
    touch();
    return send(res, 201, { id });
  }

  if (method === 'POST' && p === '/api/react') {
    if (limited('r:' + ip, 90, 60e3)) throw new HttpError(429, '잠시 뒤에 다시 해 주세요.');
    const b = await readJson(req, 2000);
    if (!EMOJIS.includes(b.emoji) || typeof b.key !== 'string' || !keyExists(b.key)) throw new HttpError(400, '잘못된 요청이에요.');
    const byEmoji = (db.reactions[b.key] = db.reactions[b.key] || {});
    const list = (byEmoji[b.emoji] = byEmoji[b.emoji] || []);
    const i = list.indexOf(me);
    if (i >= 0) list.splice(i, 1); else list.push(me);
    touch();
    return send(res, 200, { ok: true });
  }

  if (method === 'POST' && p === '/api/comments') {
    if (limited('c:' + ip, 12, 60e3) || limited('c:' + me, 12, 60e3)) throw new HttpError(429, '댓글을 너무 빨리 달고 있어요. 잠시 뒤에 해 주세요.');
    const b = await readJson(req, 4000);
    const text = clean(b.text, 200);
    if (!text) throw new HttpError(400, '댓글 내용을 적어 주세요.');
    if (typeof b.key !== 'string' || !keyExists(b.key)) throw new HttpError(400, '없는 작품이에요.');
    if (db.comments.filter(c => c.key === b.key).length >= MAX_COMMENTS_PER_KEY) throw new HttpError(507, '이 작품의 댓글이 가득 찼어요.');
    db.comments.push({ id: newId(), key: b.key, name: clean(b.name, 12) || '익명', text, at: Date.now(), h: me, reports: [] });
    touch();
    return send(res, 201, { ok: true });
  }

  if (method === 'POST' && p === '/api/report') {
    if (limited('p:' + ip, 20, 10 * 60e3)) throw new HttpError(429, '잠시 뒤에 다시 해 주세요.');
    const b = await readJson(req, 2000);
    const item = (b.kind === 'work' ? db.works : b.kind === 'comment' ? db.comments : []).find(x => x.id === b.id);
    if (!item) throw new HttpError(404, '이미 없는 항목이에요.');
    item.reports = item.reports || [];
    if (!item.reports.includes(me)) { item.reports.push(me); touch(); }
    return send(res, 200, { ok: true });
  }

  let m;
  if (method === 'DELETE' && (m = p.match(/^\/api\/(works|comments)\/([a-f0-9]{12})$/))) {
    if (limited('d:' + ip, 30, 10 * 60e3)) throw new HttpError(429, '잠시 뒤에 다시 해 주세요.');
    if (m[1] === 'works') {
      const w = db.works.find(x => x.id === m[2]);
      if (w && w.h === me) { removeWork(w); touch(); } else if (w) throw new HttpError(403, '내가 올린 작품만 지울 수 있어요.');
    } else {
      const c = db.comments.find(x => x.id === m[2]);
      if (c && c.h === me) { db.comments = db.comments.filter(x => x !== c); touch(); } else if (c) throw new HttpError(403, '내가 쓴 댓글만 지울 수 있어요.');
    }
    return send(res, 200, { ok: true });
  }

  throw new HttpError(404, '없는 주소예요.');
}

/* ---------- 정적 파일 ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

/* 폴더 없이 파일이 한 줄로 올라간 경우(FLAT)도 읽을 수 있어요. 이때는 아래 목록의 파일만 내보내요. */
const FLAT = !fs.existsSync(path.join(PUBLIC_DIR, 'index.html'));
const FLAT_FILES = new Set(['index.html', 'app.js', 'style.css', 'admin.html', 'admin.js', 'admin.css']);
function staticPath(rel) {
  if (!FLAT) { const f = path.resolve(PUBLIC_DIR, rel); return f.startsWith(PUBLIC_DIR + path.sep) ? f : null; }
  if (FLAT_FILES.has(rel)) return path.join(__dirname, rel);
  const m = rel.match(/^art\/((?:line|shape|char)-[1-5]\.jpg)$/);
  return m ? path.join(__dirname, m[1]) : null;
}

function serveFile(res, file, cache, extra) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    res.writeHead(200, Object.assign({ 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': buf.length, 'cache-control': cache }, extra));
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('content-security-policy', CSP);
  let url;
  try { url = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); return res.end(); }
  try {
    if (url.pathname === '/healthz') return send(res, 200, { ok: true });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '허용되지 않는 요청이에요.');
    let m;
    if ((m = url.pathname.match(/^\/img\/([a-f0-9]{12})\.jpg$/))) return serveFile(res, path.join(IMG_DIR, m[1] + '.jpg'), 'public, max-age=31536000, immutable');
    if (url.pathname === '/admin') return serveFile(res, staticPath('admin.html'), 'no-store', { 'x-robots-tag': 'noindex' });
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = staticPath(rel);
    if (!file) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    return serveFile(res, file, rel.startsWith('art/') ? 'public, max-age=86400' : 'no-cache');
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    return send(res, 500, { error: '서버에 문제가 생겼어요. 잠시 뒤에 다시 해 주세요.' });
  }
});

server.listen(PORT, () => {
  console.log('미술관 서버가 켜졌어요: http://localhost:' + PORT);
  if (!ADMIN_PASSWORD) console.log('알림: ADMIN_PASSWORD가 없어서 관리자 페이지(/admin)가 꺼져 있어요.');
  console.log('데이터 폴더:', DATA_DIR);
  if (FLAT) console.log('알림: public 폴더가 없어서 저장소 맨 위의 파일을 화면 파일로 쓰고 있어요.');
});
