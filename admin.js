(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* 괜찮아요 */ } }, del: k => { try { sessionStorage.removeItem(k); } catch (e) { /* 괜찮아요 */ } } };
  let key = ss.get('adm') || '';

  async function call(path, method, body) {
    const r = await fetch(path, { method: method || 'GET', headers: Object.assign({ 'x-admin-key': key }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch (e) { /* 본문 없음 */ }
    if (!r.ok) throw new Error((d && d.error) || '문제가 생겼어요.');
    return d;
  }
  const when = ts => new Date(ts).toLocaleString('ko-KR');
  const act = async (fn) => { try { await fn(); await load(); } catch (e) { $('#msg').textContent = e.message; } };

  function badge(item, hideAt) {
    const b = el('span', 'a-badge' + (item.hidden ? ' hidden' : ''), item.hidden ? '숨김됨 (신고 ' + item.reports + ')' : (item.reports ? '신고 ' + item.reports + '/' + hideAt : '정상'));
    return b;
  }

  async function load() {
    $('#msg').textContent = '';
    let s;
    try { s = await call('/api/admin/state'); }
    catch (e) { $('#panel').hidden = true; $('#login').hidden = false; ss.del('adm'); $('#msg').textContent = e.message; return; }
    $('#login').hidden = true; $('#panel').hidden = false;
    const hiddenN = s.works.filter(w => w.hidden).length + s.comments.filter(c => c.hidden).length;
    $('#summary').textContent = '작품 ' + s.works.length + '점, 댓글 ' + s.comments.length + '개 · 신고로 숨겨진 항목 ' + hiddenN + '개 (신고 ' + s.reportHide + '번이면 숨김)';

    const works = $('#works'); works.replaceChildren();
    s.works.slice().sort((a, b) => b.reports - a.reports || b.at - a.at).forEach(w => {
      const c = el('div', 'a-card'); const img = el('img'); img.src = w.img; img.alt = w.title || '관람객 작품'; img.loading = 'lazy';
      const t = el('b', '', w.title || '제목 없음');
      const m = el('span', 'a-meta', w.name + ' · ' + when(w.at));
      const btns = el('div', 'a-btns');
      const del = el('button', 'danger', '삭제'); del.type = 'button';
      del.addEventListener('click', () => { if (del.dataset.arm !== '1') { del.dataset.arm = '1'; del.textContent = '정말 삭제?'; setTimeout(() => { del.dataset.arm = ''; del.textContent = '삭제'; }, 3000); return; } act(() => call('/api/admin/works/' + w.id, 'DELETE')); });
      btns.appendChild(del);
      if (w.reports) { const rs = el('button', '', '신고 지우기'); rs.type = 'button'; rs.addEventListener('click', () => act(() => call('/api/admin/restore', 'POST', { kind: 'work', id: w.id }))); btns.appendChild(rs); }
      c.append(img, t, m, badge(w, s.reportHide), btns); works.appendChild(c);
    });
    if (!s.works.length) works.appendChild(el('p', 'a-meta', '아직 작품이 없어요.'));

    const list = $('#comments'); list.replaceChildren();
    s.comments.slice().sort((a, b) => b.reports - a.reports || b.at - a.at).forEach(cm => {
      const li = el('li', 'a-item'); const left = el('div');
      left.append(el('p', '', cm.text), el('span', 'a-meta', cm.name + ' · ' + cm.key + ' · ' + when(cm.at) + ' '), badge(cm, s.reportHide));
      const btns = el('div', 'a-btns');
      const del = el('button', 'danger', '삭제'); del.type = 'button';
      del.addEventListener('click', () => act(() => call('/api/admin/comments/' + cm.id, 'DELETE')));
      btns.appendChild(del);
      if (cm.reports) { const rs = el('button', '', '신고 지우기'); rs.type = 'button'; rs.addEventListener('click', () => act(() => call('/api/admin/restore', 'POST', { kind: 'comment', id: cm.id }))); btns.appendChild(rs); }
      li.append(left, btns); list.appendChild(li);
    });
    if (!s.comments.length) list.appendChild(el('li', 'a-meta', '아직 댓글이 없어요.'));
  }

  $('#login').addEventListener('submit', e => { e.preventDefault(); key = $('#pw').value; ss.set('adm', key); $('#pw').value = ''; load(); });
  $('#reload').addEventListener('click', load);
  $('#logout').addEventListener('click', () => { key = ''; ss.del('adm'); $('#panel').hidden = true; $('#login').hidden = false; });
  if (key) load();
})();
