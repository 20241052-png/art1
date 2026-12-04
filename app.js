(function () {
  'use strict';

  /* ---------- 도구 ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pad2 = n => String(n).padStart(2, '0');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 저장 못 해도 괜찮아요 */ } };

  /* 로그인 없이 "나"를 구분하는 임의의 번호 (브라우저에만 저장돼요) */
  let cid = lsGet('cid');
  if (!cid || !/^[A-Za-z0-9_-]{16,64}$/.test(cid)) {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    cid = Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); lsSet('cid', cid);
  }
  let nick = (lsGet('nick') || '').slice(0, 12);

  async function api(path, method, body) {
    let r;
    try {
      r = await fetch(path, { method: method || 'GET', headers: Object.assign({ 'x-cid': cid }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw { message: '인터넷 연결을 확인해 주세요.' }; }
    let data = null; try { data = await r.json(); } catch (e) { /* 본문 없음 */ }
    if (!r.ok) throw { status: r.status, message: (data && data.error) || '문제가 생겼어요. 잠시 뒤에 다시 해 주세요.' };
    return data;
  }

  const rtf = new Intl.RelativeTimeFormat('ko', { numeric: 'auto' });
  function timeAgo(ts) {
    if (!ts) return '';
    const s = Math.round((ts - Date.now()) / 1000), a = Math.abs(s);
    if (a < 45) return '방금 전';
    if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
    return new Date(ts).toLocaleDateString('ko-KR');
  }
  let toastTimer;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3800); }

  /* 한 번 누르면 "확인", 한 번 더 누르면 실행 */
  function arm(btn, idle, ask, fn) {
    btn.textContent = idle;
    btn.addEventListener('click', () => {
      if (btn.dataset.arm !== '1') { btn.dataset.arm = '1'; btn.textContent = ask; setTimeout(() => { btn.dataset.arm = ''; btn.textContent = idle; }, 3500); return; }
      btn.dataset.arm = ''; btn.textContent = idle; fn();
    });
  }
  async function act(fn, okMsg) {
    try { await fn(); if (okMsg) toast(okMsg); refresh(true); }
    catch (e) { toast(e.message || '문제가 생겼어요.'); }
  }

  /* ---------- 전시 작품 15점 (이미지는 /art 폴더) ---------- */
  const ROOMS = [
    { id: 'line', word: '선', en: 'LINE', blurb: '점이 움직이면 선이 됩니다. 흘러내리는 선, 엉킨 선, 곧게 뻗은 선이 만든 다섯 장면.', works: [
      { f: 'line-1.jpg', w: 467, h: 386, t: '선으로부터', e: 'From Line', a: '이우환 (Lee Ufan)' },
      { f: 'line-2.jpg', w: 600, h: 473, t: '무제', e: 'Untitled', a: '사이 트웜블리 (Cy Twombly)' },
      { f: 'line-3.jpg', w: 903, h: 602, t: '벽화 118', e: 'Wall Drawing #118', a: '솔 르윗 (Sol LeWitt)' },
      { f: 'line-4.jpg', w: 618, h: 474, t: '콜드 마운틴', e: 'Cold Mountain', a: '브라이스 마든 (Brice Marden)' },
      { f: 'line-5.jpg', w: 508, h: 393, t: '부두와 바다', e: 'Pier and Ocean', a: '피에트 몬드리안 (Piet Mondrian)' }
    ] },
    { id: 'shape', word: '도형', en: 'SHAPE', blurb: '원, 사각, 삼각. 가장 기본이 되는 모양이 색과 만나 만드는 리듬.', works: [
      { f: 'shape-1.jpg', w: 443, h: 451, t: '빨강, 파랑, 노랑의 구성', e: 'Composition with Red, Blue, and Yellow', a: '피에트 몬드리안 (Piet Mondrian)' },
      { f: 'shape-2.jpg', w: 442, h: 452, t: '여러 개의 원', e: 'Several Circles', a: '바실리 칸딘스키 (Wassily Kandinsky)' },
      { f: 'shape-3.jpg', w: 494, h: 442, t: '리듬', e: 'Rhythm', a: '소니아 들로네 (Sonia Delaunay)' },
      { f: 'shape-4.jpg', w: 447, h: 447, t: '정사각형에 대한 오마주', e: 'Homage to the Square', a: '요제프 알베르스 (Josef Albers)' },
      { f: 'shape-5.jpg', w: 375, h: 533, t: '블랑', e: 'Blanc', a: '오귀스트 에르뱅 (Auguste Herbin)' }
    ] },
    { id: 'char', word: '캐릭터', en: 'CHARACTER', blurb: '선과 도형이 모이면 표정이 생깁니다. 이름을 불러 주고 싶어지는 다섯 캐릭터.', works: [
      { f: 'char-1.jpg', w: 498, h: 375, t: '강아지', e: 'The Dog / Le Chien', a: '파블로 피카소 (Pablo Picasso)' },
      { f: 'char-2.jpg', w: 410, h: 410, t: '페즈 디스펜서 [공룡]', e: 'Pez Dispenser', a: '장 미셸 바스키아 (Jean-Michel Basquiat)' },
      { f: 'char-3.jpg', w: 496, h: 403, t: '짖는 개', e: 'Barking Dog', a: '키스 해링 (Keith Haring)' },
      { f: 'char-4.jpg', w: 422, h: 473, t: '성난 얼굴의 소녀', e: 'Angry Little Girl', a: '요시토모 나라 (Yoshitomo Nara)' },
      { f: 'char-5.jpg', w: 447, h: 447, t: '웃는 꽃', e: 'Smiling Flowers', a: '무라카미 다카시 (Takashi Murakami)' }
    ] }
  ];

  /* ---------- 상태 ---------- */
  const EMOJI = [['❤️', '좋아요'], ['👏', '박수'], ['✨', '반짝'], ['😮', '놀라워요'], ['😂', '웃겨요']];
  const reg = new Map();     // 작품 key -> 화면 요소
  const vEls = new Map();    // 관람객 작품 key -> 화면 요소
  let counts = {}, mine = {}, cmByKey = new Map();
  let scrollToId = null, loaded = false;

  function setNick(v, from) {
    nick = String(v).slice(0, 12); lsSet('nick', nick);
    document.querySelectorAll('.nick').forEach(i => { if (i !== from) i.value = nick; });
  }
  document.addEventListener('input', e => { if (e.target.classList && e.target.classList.contains('nick')) setNick(e.target.value, e.target); });

  /* ---------- 작품 하나 ---------- */
  function buildWork(o) {
    const root = el('article', 'work'); root.dataset.key = o.key;
    const frame = el('div', 'frame'); frame.appendChild(o.media);
    const pl = el('div', 'plaque');
    const label = el('p', 'p-label', o.label || '');
    pl.append(label, el('h3', 'p-title', o.title));
    if (o.note) pl.appendChild(el('p', 'p-note', o.note));
    const spec = el('p', 'p-spec'); pl.appendChild(spec);

    const acts = el('div', 'acts'); const rx = {};
    EMOJI.forEach(([e, name]) => {
      const b = el('button', 'rx'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', name); b.title = name;
      b.append(el('span', 'e', e), el('span', 'n'));
      b.addEventListener('click', () => act(() => api('/api/react', 'POST', { key: o.key, emoji: e })));
      rx[e] = b; acts.appendChild(b);
    });
    const cb = el('button', 'rx'); cb.type = 'button'; cb.setAttribute('aria-expanded', 'false');
    const cbLabel = el('span', '', '댓글 달기'); cb.appendChild(cbLabel); acts.appendChild(cb);
    pl.appendChild(acts);

    const cm = el('div', 'cm'); cm.hidden = true;
    const list = el('ul', 'cm-list'); const empty = el('p', 'cm-empty', '첫 댓글을 남겨 보세요.');
    const form = el('form', 'cm-form');
    const nm = el('input', 'field nick'); nm.type = 'text'; nm.maxLength = 12; nm.placeholder = '별명'; nm.value = nick; nm.id = 'nm-' + o.key; nm.autocomplete = 'off'; nm.setAttribute('aria-label', '별명');
    const input = el('input', 'field txt'); input.type = 'text'; input.maxLength = 200; input.id = 'in-' + o.key; input.autocomplete = 'off'; input.setAttribute('aria-label', '댓글 입력'); input.placeholder = '이 작품에 한마디';
    const send = el('button', 'btn btn-small btn-primary', '남기기'); send.type = 'submit';
    form.append(nm, input, send); cm.append(list, empty, form); pl.appendChild(cm);
    cb.addEventListener('click', () => { cm.hidden = !cm.hidden; cb.setAttribute('aria-expanded', String(!cm.hidden)); });
    form.addEventListener('submit', async ev => {
      ev.preventDefault(); const t = input.value.trim(); if (!t) return;
      send.disabled = true;
      try { await api('/api/comments', 'POST', { key: o.key, name: nick, text: t }); input.value = ''; refresh(true); }
      catch (e) { toast(e.message); }
      finally { send.disabled = false; }
    });
    root.append(frame, pl);
    const r = { root, label, spec, plaque: pl, rx, cbLabel, list, empty, sig: '' };
    reg.set(o.key, r);
    paintReactionsFor(r, o.key); paintCommentsFor(r, o.key);
    return r;
  }

  function paintReactionsFor(r, key) {
    const c = counts[key] || {}, m = mine[key] || [];
    EMOJI.forEach(([e]) => {
      const b = r.rx[e], n = c[e] || 0;
      b.querySelector('.n').textContent = n ? String(n) : '';
      b.setAttribute('aria-pressed', String(m.includes(e)));
    });
  }
  function commentLi(c) {
    const li = el('li', 'cm-item'); const body = el('div', 'cm-body'); const who = el('div');
    who.append(el('span', 'cm-who', c.name), el('span', 'cm-time', timeAgo(c.at)));
    body.append(who, el('p', 'cm-text', c.text));
    const acts = el('div', 'cm-acts'); const b = el('button', 'cm-del'); b.type = 'button';
    if (c.mine) arm(b, '삭제', '한 번 더', () => act(() => api('/api/comments/' + c.id, 'DELETE')));
    else arm(b, '신고', '신고할까요?', () => act(() => api('/api/report', 'POST', { kind: 'comment', id: c.id }), '신고했어요. 확인할게요.'));
    acts.appendChild(b); li.append(body, acts); return li;
  }
  function paintCommentsFor(r, key) {
    const items = cmByKey.get(key) || [];
    r.cbLabel.textContent = items.length ? '댓글 ' + items.length : '댓글 달기';
    r.empty.hidden = items.length > 0;
    const sig = items.map(c => c.id + (c.mine ? 'm' : '')).join('|');
    if (sig === r.sig) return;
    r.sig = sig; r.list.replaceChildren(...items.map(commentLi));
  }

  /* ---------- 전시실 만들기 ---------- */
  const roomsEl = $('#rooms');
  ROOMS.forEach(room => {
    const sec = el('section', 'room'); sec.id = 'room-' + room.id; sec.setAttribute('aria-labelledby', 'h-' + room.id);
    const wrap = el('div', 'wrap');
    const head = el('div', 'room-head');
    const h = el('h2', 'room-word', room.word); h.id = 'h-' + room.id;
    const meta = el('div', 'room-meta');
    meta.append(el('p', 'room-en', room.en + ' · ' + room.works.length + '점'), el('p', 'room-blurb', room.blurb));
    head.append(h, meta); wrap.appendChild(head);
    room.works.forEach((w, i) => {
      const img = new Image(); img.src = '/art/' + w.f; img.width = w.w; img.height = w.h; img.alt = w.a + ', ' + w.t; img.decoding = 'async';
      if (room.id !== 'line' || i > 0) img.loading = 'lazy';
      const r = buildWork({ key: room.id + '-' + (i + 1), label: room.en + ' ' + pad2(i + 1), title: w.t, note: w.a, media: img });
      r.spec.textContent = w.e;
      wrap.appendChild(r.root);
    });
    sec.appendChild(wrap); roomsEl.appendChild(sec);
  });
  document.querySelectorAll('.nick').forEach(i => { i.value = nick; });

  /* ---------- 관람객 작품 ---------- */
  function setStatus(t) { const s = $('#visitor-status'); s.textContent = t; s.hidden = !t; }
  function makeVisitorWork(v, key) {
    const img = new Image(); img.src = v.img; img.alt = v.title || '관람객 작품'; img.loading = 'lazy'; img.decoding = 'async';
    const r = buildWork({ key, label: '', title: v.title || '제목 없는 작품', note: '', media: img });
    r.spec.textContent = '관람객 작품 · 올린 사람 ' + (v.name || '익명') + ' · ' + timeAgo(v.at);
    const b = el('button', 'link-del'); b.type = 'button';
    if (v.mine) arm(b, '내 작품 삭제', '정말 삭제할까요? 한 번 더 누르세요', () => act(() => api('/api/works/' + v.id, 'DELETE'), '작품을 내렸어요.'));
    else arm(b, '신고', '이 작품을 신고할까요?', () => act(() => api('/api/report', 'POST', { kind: 'work', id: v.id }), '신고했어요. 확인할게요.'));
    r.spec.after(b);
    return r;
  }
  function renderVisitors(works) {
    const list = $('#visitor-list');
    const items = works.slice().sort((a, b) => a.at - b.at);
    const present = new Set(items.map(v => 'v-' + v.id));
    vEls.forEach((r, k) => { if (!present.has(k)) { r.root.remove(); vEls.delete(k); reg.delete(k); } });
    items.forEach((v, i) => {
      const key = 'v-' + v.id; let r = vEls.get(key);
      if (!r) {
        r = makeVisitorWork(v, key); vEls.set(key, r);
        if (scrollToId === v.id) { scrollToId = null; requestAnimationFrame(() => r.root.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' })); }
      }
      r.label.textContent = 'VISITOR ' + pad2(i + 1);
      if (list.children[i] !== r.root) list.insertBefore(r.root, list.children[i] || null);
    });
    setStatus(items.length ? '' : '아직 걸린 그림이 없어요. 위의 “내 그림 추가하기”나 “그려서 추가하기”로 첫 번째 작품의 주인공이 되어 보세요.');
  }

  /* ---------- 서버에서 가져오기 (8초마다 새로 확인) ---------- */
  let ver = 0, busy = false, again = false;
  async function refresh(force) {
    if (busy) { if (force) again = true; return; }
    busy = true;
    try {
      const s = await api('/api/state' + (force || !ver ? '' : '?v=' + ver));
      if (!s.unchanged) {
        ver = s.v; counts = s.counts || {}; mine = s.mine || {};
        const by = new Map();
        (s.comments || []).forEach(c => { if (!by.has(c.key)) by.set(c.key, []); by.get(c.key).push(c); });
        by.forEach(a => a.sort((x, y) => x.at - y.at));
        cmByKey = by;
        renderVisitors(s.works || []);
        reg.forEach((r, k) => { paintReactionsFor(r, k); paintCommentsFor(r, k); });
      }
      loaded = true;
    } catch (e) {
      if (!loaded) setStatus('작품을 불러오지 못했어요. ' + (e.message || ''));
    } finally {
      busy = false;
      if (again) { again = false; refresh(true); }
    }
  }
  setInterval(() => { if (document.visibilityState === 'visible') refresh(false); }, 8000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(false); });
  refresh(true);

  /* ---------- 올리기 창 ---------- */
  const sheet = $('#sheet'); let pending = null;
  const msg = t => { $('#sheet-msg').textContent = t || ''; };
  const showStep = n => { ['pick', 'review', 'draw'].forEach(k => { $('#step-' + k).hidden = k !== n; }); };
  function resetPhoto() { pending = null; $('#work-title').value = ''; $('#file-cam').value = ''; $('#file-lib').value = ''; $('#btn-publish').disabled = false; }
  function openSheet(mode) {
    msg(''); resetPhoto(); resetDraw();
    $('#sheet-title').textContent = mode === 'draw' ? '그려서 추가하기' : '내 그림 추가하기';
    showStep(mode === 'draw' ? 'draw' : 'pick');
    sheet.hidden = false; document.body.style.overflow = 'hidden';
    (mode === 'draw' ? $('#tool-undo') : $('#pick-cam')).focus({ preventScroll: true });
  }
  function closeSheet() { sheet.hidden = true; document.body.style.overflow = ''; $('#add-btn').focus({ preventScroll: true }); }
  sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
  $('#add-btn').addEventListener('click', () => openSheet('photo'));
  $('#draw-btn').addEventListener('click', () => openSheet('draw'));
  $('#pick-cam').addEventListener('click', () => $('#file-cam').click());
  $('#pick-lib').addEventListener('click', () => $('#file-lib').click());
  $('#btn-retake').addEventListener('click', () => { resetPhoto(); showStep('pick'); msg(''); });
  ['#file-cam', '#file-lib'].forEach(s => $(s).addEventListener('change', e => onFile(e.target.files && e.target.files[0])));

  async function shrink(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      bmp = await new Promise((res, rej) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = rej; im.src = u; });
    }
    const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
    for (const maxSide of [1000, 820, 680, 560, 460]) {
      const sc = Math.min(1, maxSide / Math.max(w0, h0));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * sc)); c.height = Math.max(1, Math.round(h0 * sc));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [.8, .7, .6, .5, .42]) { const url = c.toDataURL('image/jpeg', q); if (url.length <= 600000) return url; }
    }
    throw new Error('too big');
  }
  async function onFile(file) {
    if (!file) return;
    msg('사진을 올리기 좋게 줄이는 중이에요…');
    try {
      pending = await shrink(file);
      $('#preview-img').src = pending; showStep('review'); msg('');
      $('#work-title').focus({ preventScroll: true });
    } catch (e) { msg('사진을 불러오지 못했어요. 다른 사진으로 다시 해 보세요.'); }
  }
  async function publishWork(img, title, btn) {
    if (!img) return;
    btn.disabled = true; msg('전시장에 거는 중이에요…');
    try {
      const res = await api('/api/works', 'POST', { title: (title || '').trim().slice(0, 24), name: nick, image: img });
      scrollToId = res.id; closeSheet(); toast('전시되었어요! 아래에서 확인해 보세요.'); refresh(true);
    } catch (e) { scrollToId = null; msg(e.message || '올리지 못했어요.'); btn.disabled = false; }
  }
  $('#btn-publish').addEventListener('click', () => publishWork(pending, $('#work-title').value, $('#btn-publish')));

  /* ---------- 그리기 ---------- */
  const cv = $('#draw-canvas'), cx = cv.getContext('2d');
  const COLORS = [['#15181B', '검정'], ['#E4402B', '빨강'], ['#F5B800', '노랑'], ['#1F9D6B', '초록'], ['#2B3FD6', '파랑'], ['#7A5CFA', '보라']];
  const SIZES = [['가늘게', 5], ['보통', 12], ['굵게', 28]];
  let strokes = [], cur = null; const tool = { color: COLORS[0][0], size: 12, erase: false };
  const swEls = [], szEls = [];
  COLORS.forEach(([c, name]) => {
    const b = el('button', 'sw'); b.type = 'button'; b.style.background = c; b.setAttribute('aria-label', name + '색'); b.title = name;
    b.addEventListener('click', () => { tool.color = c; tool.erase = false; syncTools(); });
    swEls.push([c, b]); $('#swatches').appendChild(b);
  });
  SIZES.forEach(([name, n]) => {
    const b = el('button', 'rx', name); b.type = 'button';
    b.addEventListener('click', () => { tool.size = n; syncTools(); });
    szEls.push([n, b]); $('#sizes').appendChild(b);
  });
  function syncTools() {
    swEls.forEach(([c, b]) => b.setAttribute('aria-pressed', String(!tool.erase && tool.color === c)));
    szEls.forEach(([n, b]) => b.setAttribute('aria-pressed', String(tool.size === n)));
    $('#tool-eraser').setAttribute('aria-pressed', String(tool.erase));
    $('#tool-undo').disabled = strokes.length === 0;
  }
  function setStyle(s) { const c = s.erase ? '#ffffff' : s.color; cx.strokeStyle = c; cx.fillStyle = c; cx.lineWidth = s.size; cx.lineCap = 'round'; cx.lineJoin = 'round'; }
  function paintStroke(s) {
    if (s.clear) { cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height); return; }
    setStyle(s); const p = s.pts;
    if (p.length === 1) { cx.beginPath(); cx.arc(p[0][0], p[0][1], s.size / 2, 0, Math.PI * 2); cx.fill(); return; }
    cx.beginPath(); cx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) cx.lineTo(p[i][0], p[i][1]);
    cx.stroke();
  }
  function redraw() { cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height); strokes.forEach(paintStroke); }
  function resetDraw() { strokes = []; cur = null; tool.erase = false; redraw(); $('#draw-title').value = ''; $('#btn-draw-publish').disabled = false; syncTools(); }
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* 괜찮아요 */ }
    cur = { color: tool.color, size: tool.size, erase: tool.erase, pts: [at(e)] }; paintStroke(cur);
  });
  cv.addEventListener('pointermove', e => {
    if (!cur) return; e.preventDefault();
    const p = at(e), l = cur.pts[cur.pts.length - 1];
    if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) < 1.5) return;
    cur.pts.push(p); setStyle(cur); cx.beginPath(); cx.moveTo(l[0], l[1]); cx.lineTo(p[0], p[1]); cx.stroke();
  });
  const endStroke = () => { if (!cur) return; strokes.push(cur); cur = null; if (strokes.length > 300) { strokes = [{ clear: true }].concat(strokes.slice(-200)); redraw(); } syncTools(); };
  cv.addEventListener('pointerup', endStroke); cv.addEventListener('pointercancel', endStroke);
  redraw(); syncTools();
  $('#tool-eraser').addEventListener('click', () => { tool.erase = !tool.erase; syncTools(); });
  $('#tool-undo').addEventListener('click', () => { strokes.pop(); redraw(); syncTools(); });
  $('#tool-clear').addEventListener('click', () => { if (!strokes.length) return; strokes.push({ clear: true }); redraw(); syncTools(); });
  function exportDrawing() {
    for (const w of [800, 640, 480]) {
      let c = cv;
      if (w !== cv.width) { c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * cv.height / cv.width); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(cv, 0, 0, c.width, c.height); }
      for (const q of [.85, .7, .55]) { const u = c.toDataURL('image/jpeg', q); if (u.length <= 600000) return u; }
    }
    throw new Error('too big');
  }
  $('#btn-draw-publish').addEventListener('click', () => {
    let last = -1; strokes.forEach((s, i) => { if (s.clear) last = i; });
    if (!strokes.slice(last + 1).some(s => !s.erase)) { msg('먼저 그림을 그려 주세요.'); return; }
    let img; try { img = exportDrawing(); } catch (e) { msg('그림이 너무 커요. 조금 단순하게 그려 보세요.'); return; }
    publishWork(img, $('#draw-title').value, $('#btn-draw-publish'));
  });
})();
