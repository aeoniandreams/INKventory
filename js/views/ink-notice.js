// 잉팔잉사 알림창과 안내 수정창. ink-owned.js 가 쓴다.
//   · INKNOTICE.open({ mode:'info', html }) = 처음 접속 때 자동으로 뜨는 안내창 (안내 글만). 오른쪽 아래 "확인"을 눌러야 닫힌다.
//   · INKNOTICE.open({ mode:'exch', exchange, editable, onExchange }) = 상단 바의 교환 창 (교환 희망 잉크 표만: 브랜드·잉크명·비고 세 열, 관리자는 그 자리에서 고침).
//   · INKNOTICE.edit({ html, onSave }) = 관리자 전용 안내 수정창 (연필 버튼은 화면의 안내 카드 제목 칸에 있음): 위쪽 바(회색 글씨 / 굵게 / 취소선 / 교환 아이콘) + 글 입력칸.
//   · INKNOTICE.render(el, html, emptyMessage) = 안내 글을 el 에 그린다 (화면의 안내 카드와 안내창이 같이 씀).
//   · 안내 내용은 안전한 HTML 조각으로만 저장한다: <div> 한 줄씩, 그 안에 <b> <s> <span class="gray"> <i class="ex-icon"> 만 허용 (sanitize). 보여 줄 때도 한 번 더 거른다.
(() => {
  'use strict';

  const GRAY = '#8892ab';
  const ICON_BOLD = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/></svg>';
  const ICON_STRIKE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/></svg>';
  const ICON_EXCH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>';
  const ICON_GRAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16"/><path d="m6 16 6-12 6 12"/><path d="M8 12h8"/></svg>';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 글 한 줄씩 → <div> 묶음 (기본 알림글을 만들 때도 사용)
  function linesToHtml(lines) {
    return lines.map((ln) => `<div>${ln === '' ? '<br>' : esc(ln)}</div>`).join('');
  }

  const isGray = (v) => {
    const c = String(v || '').replace(/\s+/g, '').toLowerCase();
    return c === GRAY || c === 'rgb(136,146,171)';
  };

  // 어떤 HTML 이 들어와도 <div>줄</div> 묶음(안에는 b / s / span.gray 만)으로 정리한다.
  function sanitize(html) {
    const doc = new DOMParser().parseFromString(`<div id="r">${html || ''}</div>`, 'text/html');
    const root = doc.getElementById('r');
    let buf = '';
    const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TABLE|TR)$/;
    const nl = () => { buf += '\n'; };
    const walk = (node, fmt) => {
      node.childNodes.forEach((ch) => {
        if (ch.nodeType === 3) {
          const t = ch.nodeValue.replace(/\u200b/g, '').replace(/ /g, ' ');
          t.split('\n').forEach((part, i) => {
            if (i > 0) nl();
            if (!part) return;
            let h = esc(part);
            if (fmt.gray) h = `<span class="gray">${h}</span>`;
            if (fmt.s) h = `<s>${h}</s>`;
            if (fmt.b) h = `<b>${h}</b>`;
            buf += h;
          });
        } else if (ch.nodeType === 1) {
          const tag = ch.tagName;
          if (tag === 'BR') { nl(); return; }
          if (tag === 'I' && ch.classList.contains('ex-icon')) { buf += '<i class="ex-icon"></i>'; return; }   // 교환 아이콘 (CSS 가 그림)
          const next = { ...fmt };
          if (tag === 'B' || tag === 'STRONG') next.b = true;
          else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.s = true;
          else if (tag === 'FONT' && ch.getAttribute('color')) next.gray = isGray(ch.getAttribute('color'));
          else if (tag === 'SPAN') {
            if (ch.classList.contains('gray')) next.gray = true;
            else if (ch.style && ch.style.color) next.gray = isGray(ch.style.color);
            if (ch.style && /^(bold|[6-9]00)$/.test(ch.style.fontWeight)) next.b = true;
            if (ch.style && /line-through/.test(ch.style.textDecoration || ch.style.textDecorationLine || '')) next.s = true;
          } else if (tag === 'SCRIPT' || tag === 'STYLE') return;
          if (BLOCK.test(tag)) {
            if (buf && !buf.endsWith('\n')) nl();
            walk(ch, next);
            if (!buf.endsWith('\n')) nl();
            else if (!ch.textContent && !ch.querySelector('br')) nl();   // 완전히 빈 블록 = 빈 줄
          } else {
            walk(ch, next);
          }
        }
      });
    };
    walk(root, {});
    let lines = buf.split('\n');
    while (lines.length && lines[lines.length - 1] === '') lines.pop();     // 끝의 빈 줄은 버림
    if (lines.length > 200) lines = lines.slice(0, 200);
    return lines.map((l) => `<div>${l === '' ? '<br>' : l}</div>`).join('');
  }

  const DEFAULT_LINES = [
    '잉크가 너무 많아져서 정말로 마셔야 할 판이라 조금 보내려 합니다 ^-ㅠ... 어째 팔수록 점점 많아지고 있습니다',
    '',
    '- 삼우과학 5ml 바이알에 병 어깨선까지 소분하여 파라필름 감아 배송합니다. 한 잉크를 10ml 구매하실 시에는 10ml 바이알에 소분하고 있습니다. 혹여 꼭 5ml 병 두 개에 소분되어야 한다면 말씀 부탁드립니다. (보유 바이알 재고에 따라 불가할 수도 있으나 최대한 맞추어 소분해 드리려 합니다.)',
    '- 입금 확인 후 소분 진행합니다. 소분 시 일회용 스포이드 사용하며, 스포이드는 재활용하지 않습니다.',
    '- 문의는 잉크 가격 도합 10000원 이상부터 부탁드립니다.',
    '- 배송은 GS 반값택배 (2000원) / GS 일반택배 (4000원) 으로만 진행합니다.',
    '',
    '- 교환도 구하고 있습니다. 교환 희망 잉크 목록은 마지막 이미지에서 확인 부탁드립니다. 대략적인 가격대에 맞추어 교환 희망합니다.',
  ];

  // ── 교환 표 ──
  // 데이터: [{ brand, name, note }] (공개 문서의 exchangeRows). 열은 브랜드 / 잉크명 / 비고 세 개뿐.
  // 관리자 모드: 칸을 고치거나 행을 더하고 뺄 수 있다. 일반 모드: 읽기만.
  const EX_COLS = [
    { k: 'brand', label: '브랜드', w: 32, max: 100 },
    { k: 'name', label: '잉크명', w: 40, max: 100 },
    { k: 'note', label: '비고', w: 28, max: 300 },
  ];
  const EX_MAX_ROWS = 100;
  const EX_BOLD_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/></svg>';
  const EX_ADD_ICON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 17a2 2 0 0 1-2 2H7.2l-5.2 2L4 15.8V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8v6"/><path d="M10 11h6"/></svg>';
  // 교환 표를 한 번도 저장한 적이 없으면(공개 문서에 exchangeRows 필드가 없으면) 처음 내용으로 보여 주는 목록: 구글 시트 '소분 판매' 탭 오른쪽의 교환 희망 표 (2026-12).
  // 관리자가 교환 표를 고쳐서 저장하면 그때부터는 저장된 목록이 쓰이고, 이 목록은 다시 나오지 않는다 (모두 지우고 저장해도 빈 목록이 그대로 유지됨).
  const EX_SEED = [
    { brand: '나가사와 고베', name: '유성의 꿈', note: '' },
    { brand: '도미넌트 인더스트리 X 컬트펜', name: '새벽', note: '' },
    { brand: '도미넌트 인더스트리 X 컬트펜', name: '일출', note: '' },
    { brand: '도미넌트 인더스트리 X 컬트펜', name: '자정', note: '' },
    { brand: '도미넌트 인더스트리 X 컬트펜', name: '황혼', note: '' },
    { brand: '세일러 잉크공방', name: '224', note: '' },
    { brand: '세일러 잉크공방', name: '252', note: '' },
    { brand: '세일러 잉크공방', name: '273', note: '' },
    { brand: '윙크', name: '수국', note: '' },
    { brand: '코바야시 문구관', name: '스루가만의 겨울', note: '' },
    { brand: '토노 앤 림스 Puddle Story Line', name: '겹쳐지는 한숨 되돌아갈 용기', note: '' },
    { brand: '토노 앤 림스 Puddle Story Line', name: '시간은 겹쳐지고 그리고 순환한다', note: '' },
    { brand: '토노 앤 림스 X 타카사키', name: '써머 플라워', note: '' },
    { brand: '페리스 휠 프레스', name: '리틀 로비니아', note: '' },
    { brand: '펜토노트', name: '츠레즈레노이로', note: '구매도 가능' },
    { brand: 'TAG 스테이셔너리', name: '우구이스이로', note: '' },
    { brand: 'TAG 스테이셔너리', name: '우라하이로', note: '' },
  ];

  function cleanExchange(rows) {
    const str = (v, n) => String(v == null ? '' : v).slice(0, n);
    return (Array.isArray(rows) ? rows : []).slice(0, EX_MAX_ROWS).map((r) => {
      const o = {};
      EX_COLS.forEach((c) => { o[c.k] = str(r && r[c.k], c.max); });
      if (r && r.bold === true) o.bold = true;       // 행 전체 굵게 (켜진 행만 저장)
      const wid = str(r && r.wid, 40);                // 위시 잉크 표의 행과 이어진 행 (WISH 의 교환 희망 스위치로 생긴 행): 위시 행의 번호
      if (wid) { o.wid = wid; if (r && r.buy === true) o.buy = true; }     // buy: 위시의 구매도 가능 스위치가 켜져 있음 (비고의 구매도 가능 문구를 못 지움)
      return o;
    });
  }

  // ── 위시 잉크 표 (wish.js) 와의 연동 ──
  // 위시 행의 [교환 희망] 스위치가 켜지면 교환 표에 그 행(브랜드·잉크명)이 생기고 (wid = 위시 행 번호), [구매도 가능] 스위치가 켜지면 그 행 비고에 BUY_TEXT 가 들어간다.
  // 브랜드·잉크명은 어느 쪽에서 고쳐도 다른 쪽에 반영된다. 위시 쪽 저장(wishToExchange)과 교환 쪽 저장(exchangeToWish)이 각각 부르고, 같은 문서(inkOwned)의 wishInk / exchangeRows 를 함께 쓴다.
  const BUY_TEXT = '구매도 가능';
  const hasText = (r) => !!(String(r.brand || '').trim() || String(r.name || '').trim());
  function addBuyText(note) {
    const s = String(note || '');
    if (s.includes(BUY_TEXT)) return s;
    return s.trim() ? BUY_TEXT + ', ' + s : BUY_TEXT;           // 문구를 맨 앞에, 다른 비고가 있으면 쉼표로 이어서
  }
  function delBuyText(note) {
    let s = String(note || '');
    const i = s.indexOf(BUY_TEXT);
    if (i < 0) return s;
    s = s.slice(0, i) + s.slice(i + BUY_TEXT.length);
    return s.replace(/\s*[,，]\s*[,，]\s*/g, ', ').replace(/^\s*[,，]\s*/, '').replace(/\s*[,，]\s*$/, '').trim();
  }
  // 위시 표 → 교환 표: 위시 행(wish) 목록을 보고 교환 목록(ex)을 맞춘다. 새 목록을 돌려준다.
  function wishToExchange(wish, ex) {
    const exRows = cleanExchange(ex);
    const active = new Map();                                    // 교환 희망이 켜진 (그리고 아직 얻지 않은) 위시 행
    (Array.isArray(wish) ? wish : []).forEach((w) => { if (w && w.id && w.exch === true && w.gray !== true && hasText(w)) active.set(w.id, w); });
    const seen = new Set();
    const out = [];
    exRows.forEach((r) => {
      if (!r.wid) { out.push(r); return; }                       // 위시와 이어지지 않은 행은 그대로
      const w = active.get(r.wid);
      if (!w || seen.has(r.wid)) return;                         // 위시에서 꺼졌거나 지워진 행은 교환 표에서도 사라짐
      seen.add(r.wid);
      out.push(linkedRow(r, w));
    });
    active.forEach((w, id) => { if (!seen.has(id)) out.push(linkedRow(null, w)); });
    return cleanExchange(out);
  }
  function linkedRow(old, w) {
    let note = old ? String(old.note || '') : '';
    if (w.buy === true) note = addBuyText(note);
    else if (old && old.buy === true) note = delBuyText(note);   // 구매도 가능 스위치를 끈 때만 문구를 뺀다 (직접 적은 같은 말은 그대로)
    const o = { brand: String(w.brand || ''), name: String(w.name || ''), note, wid: w.id };
    if (old && old.bold === true) o.bold = true;
    if (w.buy === true) o.buy = true;
    return o;
  }
  // 교환 표 → 위시 표: 교환 쪽에서 고친 브랜드·잉크명을 위시 행에 옮기고, 교환 표에서 지워진 행은 위시의 교환 희망을 끈다.
  // { wish, ex, changed } : wish = 새 위시 목록, ex = 구매도 가능 문구를 다시 맞춘 교환 목록, changed = wish 가 바뀌었는지
  function exchangeToWish(wish, ex) {
    const wishRows = Array.isArray(wish) ? wish : [];
    const byId = new Map();
    wishRows.forEach((w) => { if (w && w.id) byId.set(w.id, w); });
    const live = new Map();
    const outEx = [];
    cleanExchange(ex).forEach((r) => {
      if (!r.wid) { outEx.push(r); return; }
      const w = byId.get(r.wid);
      if (!w || w.exch !== true || w.gray === true) {            // 이어진 위시 행이 없어졌거나 꺼짐: 이어짐만 풀고 글자는 그대로 둔다
        delete r.wid; delete r.buy;
        if (hasText(r) || r.note.trim()) outEx.push(r);
        return;
      }
      if (!hasText(r) || live.has(r.wid)) return;                // 브랜드·잉크명을 모두 지운 행은 삭제한 것으로 본다
      if (w.buy === true) { r.note = addBuyText(r.note); r.buy = true; } else delete r.buy;
      live.set(r.wid, r);
      outEx.push(r);
    });
    let changed = false;
    const outWish = wishRows.map((w) => {
      if (!w || !w.id || w.exch !== true) return w;
      const r = live.get(w.id);
      if (!r) { changed = true; return Object.assign({}, w, { exch: false }); }
      if (r.brand !== w.brand || r.name !== w.name) { changed = true; return Object.assign({}, w, { brand: r.brand, name: r.name }); }
      return w;
    });
    return { wish: outWish, ex: outEx, changed };
  }

  let dlg = null;
  let tab = 'info';     // 알림창이 보여 주는 내용: 'info' (안내 글) | 'exch' (교환 표)
  let exTimer = null;
  let ctx = { html: '', editable: false, emptyMessage: '', exchange: [], onExchange: null, onClose: null };

  function render(el, html, emptyMessage) {
    const clean = sanitize(html);
    if (!clean && emptyMessage) { el.innerHTML = `<div class="gray">${esc(emptyMessage)}</div>`; return; }   // 비어 있을 때 안내 문구 (저장되는 내용이 아님)
    el.innerHTML = clean;
    el.querySelectorAll(':scope > div').forEach((d) => { if (d.textContent.startsWith('- ')) d.classList.add('bullet'); });   // "- " 로 시작하는 줄은 걸어 들여쓰기
  }

  const BLANK = () => ({ brand: '', name: '', note: '', bold: false });
  const isBlank = (r) => !EX_COLS.some((c) => String(r[c.k]).trim());

  function exRowHtml(r, i, admin) {
    let h = `<tr data-i="${i}"${r.bold ? ' class="is-bold"' : ''}>`;
    EX_COLS.forEach((c) => {
      if (admin) h += `<td><div class="cell-wrap" data-v="${esc(r[c.k])}"><textarea class="cell" rows="1" data-i="${i}" data-k="${c.k}" maxlength="${c.max}" aria-label="${esc(c.label)} ${i + 1}행" autocomplete="off" spellcheck="false"${r.buy && c.k === 'note' ? ` title="${BUY_TEXT} 문구는 위시 잉크 표에서 스위치를 꺼야 지울 수 있어요"` : ''}>${esc(r[c.k])}</textarea></div></td>`;
      else h += `<td><div class="xc">${esc(r[c.k])}</div></td>`;
    });
    return h + '</tr>';
  }

  // 관리자: 칸을 누르면 그 행 위에 [굵게] [행 추가] 창이 뜬다 (일반 모드에는 없다). 행 삭제는 행을 우클릭(폰은 길게 누르기) → 행 삭제.
  // 한 행의 칸을 모두 지우고 다른 곳으로 옮겨도 그 행이 없어진다. (완전히 빈 행은 저장하지 않는다)
  function renderExchange() {
    const box = dlg.querySelector('.notice-exch');
    const admin = !!ctx.editable;
    if (admin && !ctx.exchange.length) ctx.exchange.push(BLANK());     // 목록이 비어도 칸을 눌러 쓸 수 있게 빈 행 하나 (빈 행은 저장하지 않는다)
    const shown = admin ? ctx.exchange : ctx.exchange.filter((r) => !isBlank(r));
    if (!admin && !shown.length) { box.innerHTML = '<div class="exch-empty">등록된 교환 목록이 없습니다.</div>'; const sb0 = dlg.querySelector('[data-sort]'); if (sb0) sb0.hidden = true; return; }
    const total = EX_COLS.reduce((n, c) => n + c.w, 0);
    const pct = (w) => `${((w / total) * 100).toFixed(2)}%`;
    const sb = dlg.querySelector('[data-sort]');
    if (sb) sb.hidden = !(admin && tab === 'exch');
    box.innerHTML = `<table class="exch-table"><thead><tr>${EX_COLS.map((c) => `<th style="width:${pct(c.w)}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${shown.map((r, i) => exRowHtml(r, i, admin)).join('')}</tbody></table>`;
    if (admin) ensureExFill(box);
    positionExPop();
  }

  // 맨 아래에 빈 행을 하나 더하고 첫 칸에 커서 (이미 맨 아래가 빈 행이면 거기로 커서만)
  function addExchangeRow(col) {
    const ex = dlg.querySelector('.notice-exch');
    const last = ctx.exchange.length - 1;
    if (last < 0 || !isBlank(ctx.exchange[last])) {
      if (ctx.exchange.length >= EX_MAX_ROWS) return;
      ctx.exchange.push(BLANK());
      const tb = ex.querySelector('tbody');
      if (!tb) { renderExchange(); } else tb.insertAdjacentHTML('beforeend', exRowHtml(ctx.exchange[ctx.exchange.length - 1], ctx.exchange.length - 1, true));
    }
    const f = ex.querySelector(`textarea[data-i="${ctx.exchange.length - 1}"][data-k="${col || 'brand'}"]`);
    if (f) f.focus();
  }

  // 행 추가·삭제·굵게 (관리자)
  function insertExchangeRow(idx) {
    if (ctx.exchange.length >= EX_MAX_ROWS) return;
    ctx.exchange.splice(idx, 0, BLANK());
    renderExchange();
    const f = dlg.querySelector(`.notice-exch textarea[data-i="${idx}"][data-k="brand"]`);
    if (f) f.focus();
  }
  function deleteExchangeRow(idx) {
    if (!ctx.exchange[idx]) return;
    ctx.exchange.splice(idx, 1);
    exSel = -1;
    renderExchange();
    scheduleExchange();
  }
  function toggleExchangeBold(idx) {
    const r = ctx.exchange[idx];
    if (!r) return;
    r.bold = !r.bold;
    const tr = dlg.querySelector(`.notice-exch tr[data-i="${idx}"]`);
    if (tr) tr.classList.toggle('is-bold', r.bold);
    syncExPop();
    scheduleExchange();
  }

  // ── 선택한 행 위에 뜨는 [굵게] [행 추가] 창 (다른 표의 선택 창과 같은 모양) ──
  // 칸을 누르면(포커스) 그 행이 선택된 것이고, 창은 그 행 바로 위에 뜬다 (위쪽에 자리가 없으면 아래). [행 추가]는 선택한 행 아래에 새 행을 더한다.
  // 알림창(dialog)은 맨 위 층이라 창도 그 안에 둬야 보인다.
  let exSel = -1;
  let exSelK = 'brand';   // 선택한 칸의 열
  let exPop = null;

  // ── 칸 선택 + 채우기 핸들 (다른 표와 같은 방식): 내용이 있는 칸을 고르면 오른쪽 아래 꼭짓점에 작은 원이 나타나고, 위·아래로 끌면 같은 열의 지나간 칸에 그 내용이 채워진다 ──
  let exBox = null;       // 선택 상자
  let exHandle = null;    // 채우기 핸들
  let exFill = null;      // 끄는 중: { k: 열, s: 원본 행, t: 끝 행, y: 포인터 높이 }
  let exFillRaf = 0;
  const exRows = () => [...dlg.querySelectorAll('.notice-exch tbody tr')];
  function exCellTd(i, k) {
    const ta = dlg.querySelector(`.notice-exch textarea[data-i="${i}"][data-k="${k}"]`);
    return ta && ta.closest('td');
  }
  function positionExFill() {
    if (!dlg || !exBox || !exHandle) return;
    const ex = dlg.querySelector('.notice-exch');
    const td = ctx.editable && tab === 'exch' && dlg.open && exSel >= 0 ? exCellTd(exSel, exSelK) : null;
    const src = exFill ? ctx.exchange[exFill.s] : ctx.exchange[exSel];
    const key = exFill ? exFill.k : exSelK;
    const has = !!(td && src && String(src[key] || '').trim());
    if (!has) { exBox.hidden = true; exHandle.hidden = true; return; }
    const cr = ex.getBoundingClientRect();
    const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - cr.left + ex.scrollLeft - ex.clientLeft, t: r.top - cr.top + ex.scrollTop - ex.clientTop, w: r.width, h: r.height }; };
    const a = rect(td);
    let top = a.t;
    let bottom = a.t + a.h;
    if (exFill) {                                           // 끄는 중에는 원본 칸에서 지금 위치까지 상자를 늘린다
      const lo = exCellTd(Math.min(exFill.s, exFill.t), exFill.k);
      const hi = exCellTd(Math.max(exFill.s, exFill.t), exFill.k);
      if (lo && hi) { top = rect(lo).t; const h = rect(hi); bottom = h.t + h.h; }
    }
    exBox.hidden = false;
    exBox.style.left = a.l + 'px';
    exBox.style.top = top + 'px';
    exBox.style.width = a.w + 'px';
    exBox.style.height = (bottom - top) + 'px';
    exHandle.hidden = false;
    exHandle.style.left = (a.l + a.w) + 'px';
    exHandle.style.top = bottom + 'px';
  }
  function exFillTarget(y) {
    const rows = exRows();
    if (!rows.length) return 0;
    for (let i = 0; i < rows.length; i++) { const r = rows[i].getBoundingClientRect(); if (y < r.bottom) return i; }
    return rows.length - 1;
  }
  function exFillTick() {                                  // 끌면서 표의 위·아래 가장자리에 가면 표가 따라 스크롤
    exFillRaf = 0;
    if (!exFill) return;
    const ex = dlg.querySelector('.notice-exch');
    const cr = ex.getBoundingClientRect();
    const headB = ex.querySelector('thead th').getBoundingClientRect().bottom;
    const edge = 28;
    let dy = 0;
    if (exFill.y > cr.bottom - edge) dy = Math.min(16, (exFill.y - (cr.bottom - edge)) / 2 + 3);
    else if (exFill.y < headB + edge && ex.scrollTop > 0) dy = -Math.min(16, (headB + edge - exFill.y) / 2 + 3);
    if (dy) {
      ex.scrollTop += dy;
      exFill.t = exFillTarget(exFill.y);
      positionExFill();
      exFillRaf = requestAnimationFrame(exFillTick);
    }
  }
  function ensureExFill(ex) {
    if (!exBox) {
      exBox = document.createElement('div');
      exBox.className = 'sel-box';
      exBox.hidden = true;
      exHandle = document.createElement('button');
      exHandle.type = 'button';
      exHandle.className = 'fill-handle';
      exHandle.tabIndex = -1;
      exHandle.hidden = true;
      exHandle.setAttribute('aria-label', '위·아래로 끌어서 채우기');
      exHandle.addEventListener('mousedown', (e) => e.preventDefault());          // 눌러도 칸의 커서(선택)가 그대로 있게
      exHandle.addEventListener('pointerdown', (e) => {
        if (exSel < 0 || !ctx.editable) return;
        e.preventDefault();
        exHandle.setPointerCapture(e.pointerId);
        exFill = { k: exSelK, s: exSel, t: exSel, y: e.clientY };
        dlg.querySelector('.notice-exch').classList.add('is-filling');
        positionExFill();
      });
      exHandle.addEventListener('pointermove', (e) => {
        if (!exFill) return;
        exFill.y = e.clientY;
        const t = exFillTarget(e.clientY);
        if (t !== exFill.t) { exFill.t = t; positionExFill(); }
        if (!exFillRaf) exFillRaf = requestAnimationFrame(exFillTick);
      });
      const end = (e) => {
        if (!exFill) return;
        const f = exFill;
        exFill = null;
        cancelAnimationFrame(exFillRaf);
        exFillRaf = 0;
        dlg.querySelector('.notice-exch').classList.remove('is-filling');
        if (e && e.type === 'pointerup') applyExFill(f);
        positionExFill();
      };
      exHandle.addEventListener('pointerup', end);
      exHandle.addEventListener('pointercancel', end);
    }
    if (exBox.parentNode !== ex) { ex.appendChild(exBox); ex.appendChild(exHandle); }
  }
  // 원본 칸의 내용을 지나간 행의 같은 열에 채운다 (원본 아래로 끌면 아래 행들, 위로 끌면 위 행들)
  function applyExFill(f) {
    const src = ctx.exchange[f.s];
    if (!src || f.t === f.s) return;
    const val = String(src[f.k] || '');
    const step = f.t > f.s ? 1 : -1;
    for (let i = f.s + step; step > 0 ? i <= f.t : i >= f.t; i += step) {
      const r = ctx.exchange[i];
      if (!r || r[f.k] === val) continue;
      if (r.buy && f.k === 'note' && !val.includes(BUY_TEXT)) continue;       // 구매도 가능 문구가 잠긴 행의 비고는 문구가 지워지게 채우지 않는다
      r[f.k] = val;
      const ta = dlg.querySelector(`.notice-exch textarea[data-i="${i}"][data-k="${f.k}"]`);
      if (ta) { ta.value = val; ta.parentNode.dataset.v = val; }
    }
    scheduleExchange();
  }

  // ── 정렬 (관리자): 브랜드 → 잉크명 가나다순 (다른 표의 정렬 버튼과 같은 순서). 빈 행은 맨 뒤 ──
  const EX_SORT_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M20 8h-5"/><path d="M15 10V6.5a2.5 2.5 0 0 1 5 0V10"/><path d="M15 14h5l-5 6h5"/></svg>';
  let sortMsgTimer = null;
  function sortExchange() {
    if (!ctx.editable) return;
    const S = window.INKSORT || { sortText: (s) => String(s || '').toLowerCase(), compareText: (a, b) => (a < b ? -1 : a > b ? 1 : 0) };
    const keyed = ctx.exchange.map((r, i) => ({ r, i, blank: isBlank(r), b: S.sortText(r.brand), n: S.sortText(r.name) }));
    const sorted = keyed.slice().sort((x, y) => {
      if (x.blank !== y.blank) return x.blank ? 1 : -1;           // 빈 행은 맨 뒤
      if (!x.b !== !y.b) return x.b ? -1 : 1;                     // 브랜드가 비어 있는 행은 뒤
      const c = S.compareText(x.b, y.b);
      if (c) return c;
      if (!x.n !== !y.n) return x.n ? -1 : 1;
      return S.compareText(x.n, y.n) || (x.i - y.i);             // 완전히 같으면 지금 순서 유지
    });
    const msg = dlg.querySelector('.sort-msg');
    clearTimeout(sortMsgTimer);
    if (sorted.every((k, n) => k.i === n)) {
      msg.textContent = '이미 정렬되어 있습니다.';
      sortMsgTimer = setTimeout(() => { msg.textContent = ''; }, 2500);
      return;
    }
    msg.textContent = '';
    ctx.exchange = sorted.map((k) => k.r);
    hideExPop();
    renderExchange();
    scheduleExchange();
  }
  function syncExPop() {
    if (!exPop) return;
    const b = exPop.querySelector('[data-act="bold"]');
    b.setAttribute('aria-pressed', String(!!(ctx.exchange[exSel] && ctx.exchange[exSel].bold)));
  }
  function positionExPop() {
    positionExFill();
    if (!exPop) return;
    const ex = dlg.querySelector('.notice-exch');
    const tr = ctx.editable && tab === 'exch' && dlg.open && exSel >= 0 ? ex.querySelector(`tbody tr[data-i="${exSel}"]`) : null;
    if (!tr) { exPop.hidden = true; return; }
    const cr = ex.getBoundingClientRect();
    const headB = ex.querySelector('thead th').getBoundingClientRect().bottom;
    const rr = tr.getBoundingClientRect();
    if (rr.bottom <= headB || rr.top >= cr.bottom) { exPop.hidden = true; return; }     // 선택한 행이 화면 밖
    syncExPop();
    exPop.hidden = false;
    const pw = exPop.offsetWidth;
    const ph = exPop.offsetHeight;
    let top = rr.top - ph - 4;
    if (top < cr.top - 8) top = rr.bottom + 4;                                      // 위쪽에 자리가 없으면 선택한 행 아래
    const cellEl = tr.querySelector(`textarea[data-k="${exSelK}"]`);
    const cell = (cellEl && cellEl.closest('td')) || tr.cells[0];                              // 선택한 칸 위 가운데 (칸이 잘려 보이면 보이는 부분의 가운데)
    const cb = cell.getBoundingClientRect();
    let left = (Math.max(cb.left, cr.left) + Math.min(cb.right, cr.right)) / 2 - pw / 2;
    left = Math.max(8, Math.min(left, document.documentElement.clientWidth - pw - 8));
    exPop.style.left = left + 'px';
    exPop.style.top = top + 'px';
  }
  function ensureExPop() {
    if (exPop) return exPop;
    exPop = document.createElement('div');
    exPop.className = 'wish-pop';
    exPop.setAttribute('role', 'toolbar');
    exPop.setAttribute('aria-label', '선택한 행');
    exPop.hidden = true;
    exPop.innerHTML = `<button type="button" class="pop-btn" data-act="bold" aria-pressed="false" title="굵게 (다시 누르면 해제)" aria-label="굵게">${EX_BOLD_ICON}</button>`
      + `<button type="button" class="pop-btn" data-act="add" title="선택한 행 아래에 행 추가" aria-label="선택한 행 아래에 행 추가">${EX_ADD_ICON}</button>`;
    exPop.addEventListener('mousedown', (e) => e.preventDefault());        // 눌러도 칸의 커서가 그대로 있게
    exPop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || exSel < 0) return;
      if (b.dataset.act === 'bold') toggleExchangeBold(exSel);
      else insertExchangeRow(exSel + 1);
    });
    dlg.appendChild(exPop);
    return exPop;
  }
  function hideExPop() { exSel = -1; if (exPop) exPop.hidden = true; positionExFill(); }

  // 행 메뉴: 우클릭(폰은 길게 누르기) → 행 삭제
  let exMenu = null;
  let exMenuRow = -1;
  function closeExMenu() { if (exMenu) exMenu.hidden = true; exMenuRow = -1; }
  function runExMenu() {
    const i = exMenuRow;
    closeExMenu();
    deleteExchangeRow(i);
  }
  function ensureExMenu() {
    if (exMenu) return exMenu;
    exMenu = document.createElement('ul');
    exMenu.className = 'menu ctx-menu';
    exMenu.setAttribute('role', 'menu');
    exMenu.setAttribute('aria-label', '행');
    exMenu.hidden = true;
    exMenu.innerHTML = '<li role="menuitem" tabindex="-1" data-act="del" class="menu-danger">행 삭제</li>';
    dlg.appendChild(exMenu);
    exMenu.addEventListener('click', (e) => { if (e.target.closest('[role="menuitem"]')) runExMenu(); });
    exMenu.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); runExMenu(); }
      else if (e.key === 'Escape' || e.key === 'Tab' || e.key.startsWith('Arrow')) { e.preventDefault(); e.stopPropagation(); closeExMenu(); }
    });
    return exMenu;
  }
  function openExMenu(x, y, i) {
    if (!ctx.exchange[i]) return;
    const el = ensureExMenu();
    exMenuRow = i;
    el.hidden = false;
    el.style.left = Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)) + 'px';
    el.querySelector('[role="menuitem"]').focus();
  }

  // 편집 내용을 잠시 모았다가 저장 요청 (닫을 때는 바로). 완전히 빈 행은 저장하지 않는다.
  function scheduleExchange() { clearTimeout(exTimer); exTimer = setTimeout(flushExchange, 600); }
  function flushExchange() {
    if (exTimer === null) return;
    clearTimeout(exTimer);
    exTimer = null;
    if (ctx.onExchange) ctx.onExchange(cleanExchange(ctx.exchange).filter((r) => EX_COLS.some((c) => String(r[c.k]).trim())));
  }

  // 위시의 구매도 가능 스위치가 켜진 행(buy)은 비고에서 BUY_TEXT 를 지우거나 고칠 수 없다 (그 옆에 다른 비고를 쓰는 건 괜찮음). 지워지는 입력이면 바로 전 내용으로 되돌리고 true.
  function lockBack(t, i) {
    const r = ctx.exchange[i];
    if (!r || !r.buy || t.dataset.k !== 'note' || t.value.includes(BUY_TEXT)) return false;
    const before = String(r.note || '');
    const caret = Math.max(0, Math.min(before.length, t.selectionStart + (before.length - t.value.length)));
    t.value = before;
    t.setSelectionRange(caret, caret);
    t.parentNode.dataset.v = before;
    const msg = dlg.querySelector('.sort-msg');
    if (msg) {
      clearTimeout(sortMsgTimer);
      msg.textContent = `${BUY_TEXT} 문구는 위시 잉크 표에서 스위치를 꺼야 지울 수 있어요.`;
      sortMsgTimer = setTimeout(() => { msg.textContent = ''; }, 3500);
    }
    return true;
  }

  function setTab(t) {
    tab = t;
    closeExMenu();
    hideExPop();
    dlg.setAttribute('aria-label', t === 'exch' ? '교환' : '잉팔잉사 안내');
    dlg.querySelector('.notice-body').hidden = t !== 'info';
    dlg.querySelector('.notice-exch').hidden = t !== 'exch';
    dlg.classList.toggle('is-exch', t === 'exch');
    if (t === 'exch') renderExchange();
  }

  function ensure() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.className = 'dialog notice-dialog';
    dlg.setAttribute('aria-label', '잉팔잉사 안내');
    dlg.innerHTML = `
      <div class="notice-view">
        <div class="notice-body"></div>
        <div class="notice-exch" hidden></div>
        <div class="notice-actions">
          <button class="sort-btn" type="button" data-sort hidden title="브랜드 → 잉크명 가나다순으로 정렬" aria-label="브랜드, 잉크명 가나다순으로 정렬">${EX_SORT_ICON}<span class="lbl">정렬</span></button>
          <span class="sort-msg" role="status" aria-live="polite"></span>
          <button class="btn btn--primary" type="button" data-ok>확인</button>
        </div>
      </div>`;
    document.body.appendChild(dlg);
    const q = (s) => dlg.querySelector(s);

    q('[data-ok]').addEventListener('click', () => dlg.close());
    q('[data-sort]').addEventListener('click', sortExchange);
    dlg.addEventListener('close', () => { closeExMenu(); hideExPop(); flushExchange(); if (ctx.onClose) ctx.onClose(); });
    const ex = q('.notice-exch');
    // 교환 표 편집 (관리자): 입력 → 데이터에 반영 + 잠시 뒤 저장, 모두 지운 행은 삭제, Enter 는 아래 행의 같은 열로
    ex.addEventListener('input', (e) => {
      const t = e.target.closest('textarea[data-i]');
      if (!t) return;
      const i = Number(t.dataset.i);
      if (!ctx.exchange[i]) return;
      if (!e.isComposing && lockBack(t, i)) return;              // 구매도 가능 문구를 지우려 한 입력은 되돌린다
      ctx.exchange[i][t.dataset.k] = t.value;
      t.parentNode.dataset.v = t.value;
      scheduleExchange();
      positionExFill();      // 칸이 비면 채우기 핸들을 숨기고, 내용이 생기면 보여 줌 (줄 수가 바뀌어 칸 높이가 달라질 수도 있음)
    });
    // 한글 조합이 끝난 뒤에도 문구가 지워졌는지 확인 (조합 중에는 되돌리지 않음)
    ex.addEventListener('compositionend', (e) => {
      const t = e.target.closest('textarea[data-i]');
      const i = t ? Number(t.dataset.i) : -1;
      if (!t || !ctx.exchange[i]) return;
      if (lockBack(t, i)) return;
      ctx.exchange[i][t.dataset.k] = t.value;
      t.parentNode.dataset.v = t.value;
      scheduleExchange();
    });
    ex.addEventListener('keydown', (e) => {
      const t = e.target.closest('textarea[data-i]');
      if (!t || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      const i = Number(t.dataset.i);
      const next = ex.querySelector(`textarea[data-i="${i + 1}"][data-k="${t.dataset.k}"]`);
      if (next) next.focus();
      else addExchangeRow(t.dataset.k);                                      // 맨 아래 행에서 Enter → 새 행의 같은 열
    });
    // 칸을 누르면 그 행을 선택 (선택 창 표시), 포커스가 표 밖으로 나가면 선택 해제
    ex.addEventListener('focusin', (e) => {
      const t = e.target.closest('textarea[data-i]');
      if (!t || !ctx.editable) return;
      exSel = Number(t.dataset.i);
      exSelK = t.dataset.k;
      ensureExPop();
      positionExPop();
    });
    ex.addEventListener('focusout', () => {
      setTimeout(() => {
        const a = document.activeElement;
        if (a && (ex.contains(a) || (exPop && exPop.contains(a)))) return;
        hideExPop();
      }, 0);
    });
    // 행 메뉴: 우클릭, 폰은 길게 누르기 (관리자만)
    let longPress = null;
    const cancelLongPress = () => { if (longPress) { clearTimeout(longPress.timer); longPress = null; } };
    ex.addEventListener('contextmenu', (e) => {
      const tr = e.target.closest('tbody tr');
      if (!tr || !ctx.editable) return;
      e.preventDefault();
      cancelLongPress();
      let x = e.clientX;
      let y = e.clientY;
      if (!x && !y) { const r = tr.getBoundingClientRect(); x = r.left + 24; y = r.bottom; }   // 키보드로 열었을 때
      openExMenu(x, y, Number(tr.dataset.i));
    });
    ex.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || !ctx.editable) return;
      const tr = e.target.closest('tbody tr');
      if (!tr) return;
      cancelLongPress();
      const i = Number(tr.dataset.i);
      longPress = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { longPress = null; openExMenu(e.clientX, e.clientY, i); }, 550) };
    });
    ex.addEventListener('pointermove', (e) => { if (longPress && Math.hypot(e.clientX - longPress.x, e.clientY - longPress.y) > 8) cancelLongPress(); });
    ex.addEventListener('pointerup', cancelLongPress);
    ex.addEventListener('pointercancel', cancelLongPress);
    ex.addEventListener('scroll', () => { closeExMenu(); cancelLongPress(); positionExPop(); }, { passive: true });
    dlg.addEventListener('pointerdown', (e) => { if (exMenu && !exMenu.hidden && !exMenu.contains(e.target)) closeExMenu(); });
    window.addEventListener('resize', () => { closeExMenu(); positionExPop(); });
    // 모두 지운 행은 포커스가 다른 칸으로 옮겨 간 뒤에 없앤다
    ex.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!dlg.open || q('.notice-exch').hidden || !ctx.editable) return;
        const active = document.activeElement;
        for (let i = ctx.exchange.length - 1; i >= 0; i--) {
          if (!isBlank(ctx.exchange[i])) continue;
          if (ctx.exchange.length === 1) continue;                          // 하나뿐인 빈 행은 남겨 둔다 (눌러서 쓸 칸이 있어야 하므로)
          const tr = ex.querySelector(`tr[data-i="${i}"]`);
          if (tr && active && tr.contains(active)) continue;               // 아직 그 행에서 입력 중
          ctx.exchange.splice(i, 1);
          if (tr) tr.remove();
          ex.querySelectorAll('tbody tr').forEach((r, n) => { r.dataset.i = n; r.querySelectorAll('textarea').forEach((t) => { t.dataset.i = n; t.setAttribute('aria-label', `${t.getAttribute('aria-label').replace(/ \d+행$/, '')} ${n + 1}행`); }); });
          scheduleExchange();
        }
      }, 0);
    });
    return dlg;
  }

  // ── 안내 수정창 (관리자): 알림창과는 따로 뜨는 창. 위쪽 바(회색 글씨 / 굵게 / 취소선 / 교환 아이콘) + 글 입력칸 ──
  let edlg = null;
  let editCtx = { html: '', onSave: null };

  function ensureEdit() {
    if (edlg) return edlg;
    edlg = document.createElement('dialog');
    edlg.className = 'dialog notice-dialog notice-edit-dialog';
    edlg.setAttribute('aria-label', '안내 수정');
    edlg.innerHTML = `
      <div class="notice-edit">
        <div class="notice-bar" role="toolbar" aria-label="글자 서식">
          <button type="button" class="notice-tool" data-cmd="gray" title="회색 글씨" aria-label="회색 글씨" style="color:${GRAY}">${ICON_GRAY}</button>
          <button type="button" class="notice-tool" data-cmd="bold" title="굵게" aria-label="굵게">${ICON_BOLD}</button>
          <button type="button" class="notice-tool" data-cmd="strikeThrough" title="취소선" aria-label="취소선">${ICON_STRIKE}</button>
          <button type="button" class="notice-tool" data-cmd="exch" title="교환 아이콘 넣기" aria-label="교환 아이콘 넣기">${ICON_EXCH}</button>
        </div>
        <div class="notice-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="안내 내용" spellcheck="false"></div>
        <div class="notice-actions">
          <button class="btn" type="button" data-cancel>취소</button>
          <button class="btn btn--primary" type="button" data-save>저장</button>
        </div>
      </div>`;
    document.body.appendChild(edlg);
    const q = (s) => edlg.querySelector(s);
    const editor = q('.notice-editor');

    q('[data-cancel]').addEventListener('click', () => edlg.close());
    q('[data-save]').addEventListener('click', () => {
      const html = sanitize(editor.innerHTML);
      edlg.close();
      if (editCtx.onSave) editCtx.onSave(html);
    });

    // 서식 버튼 (글자를 골라 둔 상태에서 누름). 버튼을 눌러도 글자 선택이 풀리지 않게 mousedown 을 막는다.
    const caretInEditor = () => {
      const sel = window.getSelection();
      return sel.rangeCount && editor.contains(sel.anchorNode);
    };
    const exec = (cmd) => {
      editor.focus();
      try { document.execCommand('styleWithCSS', false, false); } catch (err) { /* 무시 */ }
      if (cmd === 'exch') {
        if (!caretInEditor()) {                                              // 커서가 없으면 맨 끝에
          const r = document.createRange();
          r.selectNodeContents(editor);
          r.collapse(false);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
        }
        // 브라우저의 insertHTML 은 class 를 지우고 뒤에 치는 글자를 아이콘 안에 넣어 버리므로 직접 끼워 넣는다. 아이콘 뒤에 보이지 않는 글자(\u200b)를 두어 커서가 아이콘 밖에 놓이게 하고, 저장할 때 sanitize 가 지운다.
        const rg = window.getSelection().getRangeAt(0);
        rg.deleteContents();
        const ic = document.createElement('i');
        ic.className = 'ex-icon';
        ic.contentEditable = 'false';
        const tail = document.createTextNode('\u200b');
        rg.insertNode(tail);
        rg.insertNode(ic);
        const nr = document.createRange();
        nr.setStart(tail, 1);
        nr.collapse(true);
        const sl = window.getSelection();
        sl.removeAllRanges();
        sl.addRange(nr);
      } else if (cmd === 'gray') document.execCommand('foreColor', false, selectionIsGray() ? '#1f2430' : GRAY);
      else document.execCommand(cmd, false, null);
      sync();
    };
    q('.notice-bar').addEventListener('mousedown', (e) => e.preventDefault());
    q('.notice-bar').addEventListener('click', (e) => { const b = e.target.closest('.notice-tool'); if (b) exec(b.dataset.cmd); });
    editor.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); exec('bold'); }
    });
    // 입력칸에 붙여넣을 때는 서식 없는 글자만
    editor.addEventListener('paste', (e) => {
      e.preventDefault();
      const t = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, t);
    });
    function selectionIsGray() {
      const sel = window.getSelection();
      if (!sel.rangeCount) return false;
      let n = sel.anchorNode;
      if (n && n.nodeType === 3) n = n.parentElement;
      return !!n && editor.contains(n) && isGray(getComputedStyle(n).color);
    }
    function sync() {
      const on = (c) => { try { return document.queryCommandState(c); } catch (err) { return false; } };
      q('[data-cmd="bold"]').setAttribute('aria-pressed', String(on('bold')));
      q('[data-cmd="strikeThrough"]').setAttribute('aria-pressed', String(on('strikeThrough')));
      q('[data-cmd="gray"]').setAttribute('aria-pressed', String(selectionIsGray()));
    }
    document.addEventListener('selectionchange', () => { if (edlg.open) sync(); });
    return edlg;
  }

  window.INKNOTICE = {
    sanitize,
    render,
    cleanExchange,
    defaultExchange: () => cleanExchange(EX_SEED),
    wishToExchange,
    exchangeToWish,
    defaultHtml: () => linesToHtml(DEFAULT_LINES),
    // 알림창. c.mode: 'info' = 안내 글만 (처음 접속 때 자동), 'exch' = 교환 표만 (상단 바 교환 버튼)
    open(c) {
      ctx = Object.assign({ mode: 'info', html: '', editable: false, emptyMessage: '', exchange: [], onExchange: null, onClose: null }, c);
      ctx.exchange = cleanExchange(ctx.exchange);
      const d = ensure();
      render(d.querySelector('.notice-body'), ctx.html, ctx.emptyMessage);
      setTab(ctx.mode === 'exch' ? 'exch' : 'info');
      if (!d.open) d.showModal();
      d.querySelector('[data-ok]').focus();
    },
    // 안내 수정창 (관리자)
    edit(c) {
      editCtx = Object.assign({ html: '', onSave: null }, c);
      const d = ensureEdit();
      const editor = d.querySelector('.notice-editor');
      editor.innerHTML = sanitize(editCtx.html).replace(/<i class="ex-icon"><\/i>/g, '<i class="ex-icon" contenteditable="false"></i>');
      if (!d.open) d.showModal();
      editor.focus();
    },
    setEditable(v) {
      if (ctx) ctx.editable = !!v;
      if (dlg && tab === 'exch') renderExchange();
    },
    close() {
      if (dlg && dlg.open) dlg.close();
      if (edlg && edlg.open) edlg.close();
    },
  };
})();
