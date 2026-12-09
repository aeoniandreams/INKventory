// 표 목록 화면 (전체 화면 표): WISH 와 ARRIVALS 가 같은 코드를 쓴다 (createListView 에 설정만 다르게).
//   · WISH       : 일반 모드에서도 보인다 (읽기만, 고치기는 관리자). 시작 화면의 WISH > 잉크 (#/wish-ink), 만년필 (#/wish-pen), 사이드바는 바로 잉크 화면
//   · ARRIVALS   : 관리자 모드 전용. ARRIVALS > 잉크 (#/arrivals-ink), 만년필 (#/arrivals-pen) — 얻은 잉크·만년필과 얻은 날짜
//   · OWN > 만년필 (#/pen-owned): 보유 만년필 한 표 (탭·회색·채우기 핸들 없음, 굵게는 제작사 / 제품명 열에만). 일반 모드에서도 보이고, 가격 열은 관리자 모드에서만 보인다.
//       공개 문서 inkOwned 의 ownPens: [{id, name, nib, note}], 가격은 관리자 전용 문서 inkPrivate 의 ownPensPrice: { 행 id: 가격 }
// 위쪽의 [잉크] [만년필] 두 박스로 표를 바꿔 본다 (박스를 누르면 화면 주소가 바뀌어 상단 바 제목·사이드바 표시가 함께 바뀐다).
// 데이터
//   · WISH 는 공개 문서 inventory/inkOwned 의 필드 (누구나 읽고 관리자만 씀. 일반 모드는 공개 읽기 주소로 읽음)
//       wishInk: [{id, brand, name, exch, buy, gray, bold}], wishPens: [{name, gray, bold}]
//     wishInk 의 exch(교환 희망)·buy(구매도 가능)는 알약 스위치 열. 저장할 때 같은 문서의 exchangeRows(잉팔잉사 교환 표)도 함께 맞춘다 (js/views/ink-notice.js 의 wishToExchange / exchangeToWish, 행 번호 id ↔ 교환 행의 wid)
//     예전에 관리자 전용 문서(inkPrivate)에 있던 위시는, 관리자가 WISH 를 열 때 공개 문서에 아직 없는 표만 공개 문서로 복사한다 (관리자 전용 문서의 것은 백업으로 남김).
//   · ARRIVALS 는 관리자 전용 문서 inventory/inkPrivate 의 필드 (읽기·쓰기 모두 관리자만)
//       arrivalsInk: [{date, brand, name, place, gray, bold}], arrivalsPens: [{date, name, price, place, gray, bold}]  (구매처 = place, 구매 가격 = price)
// 보유 잉크 표와 같은 방식으로 고친다.
//   · 칸을 고치면 자동 저장, 행과 행 사이에 마우스를 두면 나오는 아이콘으로 행 추가(폰은 행을 길게 눌러 위·아래에 행 추가), 우클릭(폰은 길게 누르기)으로 행 삭제
//   · 상단 바 오른쪽의 [정렬] (보유 잉크와 같은 자리. WISH: 가나다순·회색 행은 맨 아래 / ARRIVALS: 얻은 날짜순, 오래된 것이 위), 선택한 행 위에 뜨는 [회색] [굵게] 창 (ARRIVALS 는 [굵게] 만)
//   · WISH: 회색 행은 표에서 빠져 표 맨 아래의 접은글 [득잉 성공 (N) / 득펜 성공 (N)] 안에 모인다 (열면 보임, 잉크·만년필 둘 다. 회색을 풀면 표의 맨 아래로 돌아옴)
//   · 칸을 누르면 테두리 꼭짓점에 채우기 핸들(작은 원)이 나타나고, 위·아래로 끌면 같은 내용이 채워진다 (보유 잉크와 같음)
//   · 잉팔잉사 화면(#/ink-sale) 왼쪽의 [기타] 표 (한 열): 같은 코드로 만든 또 하나의 표. 공개 문서 inkOwned 의 tradeEtc: [{text, count, price}]. 일반 모드에서도 보이고 고치기는 관리자. ink-owned.js 가 window.INKVENTORY_ETC 로 불러 쓴다
//   · 표는 자기만의 스크롤 막대 없이 길게 펼쳐지고, 이 사이트 페이지의 스크롤 막대로 내려서 본다 (제목 줄은 상단 바 아래에 붙어 따라옴)
//   · 처음 내용: 지금 보는 표가 비어 있으면 아래에 [파일에서 불러오기] 가 나온다 (파일에 든 표 중 비어 있는 것만 채움.그 화면의 필드 이름으로 된 JSON 파일, 예: { wishInk: [...], wishPens: [...] }. 파일은 저장소에 올리지 않고 private/ 에 둔다)
//   · 행 선택: 칸을 누르면 그 행이 선택된다. Shift 를 누르고 다른 칸을 누르면 그 사이 행이 모두 선택된다.
(() => {
  'use strict';

function createListView(cfg) {
  const DOC_PATH = ['inventory', 'inkPrivate'];     // 관리자 전용 문서 (ARRIVALS 를 저장하는 곳. WISH 의 예전 위치이기도 함)
  const PUBLIC_PATH = ['inventory', 'inkOwned'];    // 공개 문서 (WISH 를 저장하는 곳: 누구나 읽고 관리자만 씀)
  const MAX_ROWS = 300;
  const SAVE_DELAY = 600;
  const TABS = cfg.tabs;
  const tabOf = (id) => TABS.find((t) => t.id === id);

  const ROW_ADD_ICON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 17a2 2 0 0 1-2 2H7.2l-5.2 2L4 15.8V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8v6"/><path d="M10 11h6"/></svg>';
  const ROW_ADD_SIZE = 19;
  const TAIL_Y = (22 / 24) * ROW_ADD_SIZE;
  const NEAR = 12;
  const SORT_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M20 8h-5"/><path d="M15 10V6.5a2.5 2.5 0 0 1 5 0V10"/><path d="M15 14h5l-5 6h5"/></svg>';
  // 테두리 없는 옅은 회색 동그라미
  const GRAY_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#b4bbcb"/></svg>';
  const BOLD_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/></svg>';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  // 행마다 고유 번호(id)가 필요한 표(보유 만년필: 가격을 관리자 전용 문서에 이 번호로 따로 저장)
  const newId = () => 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const noFlags = !!cfg.flags && !cfg.flags.length;                 // 회색·굵게 표시를 쓰지 않는 표 (보유 만년필)
  // 스위치 열(toggle: true)은 글자가 아니라 켜짐/꺼짐 (true/false). 위시 잉크의 [교환 희망] [구매도 가능]. 스위치 열이 있는 표(t.ids)는 행마다 번호(id)가 있어 교환 표의 행과 이어진다.
  const hasIds = (t) => !!(cfg.rowIds || (t && t.ids));
  const textCols = (t) => t.cols.filter((c) => !c.toggle);
  const blankRow = (t) => { const o = {}; t.cols.forEach((c) => { o[c.k] = c.toggle ? false : ''; }); o.gray = false; o.bold = false; if (hasIds(t)) o.id = newId(); return o; };
  const isBlank = (t, r) => !textCols(t).some((c) => String(r[c.k] || '').trim());
  const cleanRows = (t, rows) => (Array.isArray(rows) ? rows : []).slice(0, MAX_ROWS).map((r) => {
    const o = {};
    t.cols.forEach((c) => { o[c.k] = c.toggle ? !!(r && r[c.k] === true) : str(r && r[c.k], c.max); });
    o.gray = !noFlags && !!(r && r.gray === true);
    o.bold = !noFlags && !!(r && r.bold === true);
    if (hasIds(t)) o.id = str(r && r.id, 40) || newId();
    return o;
  });
  // 공개 문서에 저장할 행 (관리자 전용 열은 뺌: 보유 만년필의 가격은 관리자 전용 문서에 따로 저장)
  const saveRow = (t, r) => {
    const o = {};
    t.cols.forEach((c) => { if (!c.priv) o[c.k] = r[c.k]; });
    if (hasIds(t)) o.id = r.id;
    if (!noFlags) { o.gray = r.gray; o.bold = r.bold; }
    return o;
  };
  // 지금 모드에서 보이는 열 (adminOnly 열은 관리자 모드에서만)
  const visCols = (t) => t.cols.filter((c) => !c.adminOnly || isAdminMode());

  const isAdminMode = () => document.documentElement.dataset.mode === 'admin';

  // ── 상태 ──
  let root = null;                       // 화면이 열려 있을 때의 컨테이너
  let tab = 'ink';
  let fresh = false;                     // 이 화면을 연 뒤로 최신 내용을 받음 (그 전에는 고칠 수 없다)
  let loadState = 'idle';                // idle | loading | ready | error
  let loadedOnce = false;
  const data = { ink: [], pen: [] };
  const dirty = { ink: false, pen: false };
  const timers = { ink: null, pen: null };
  let chain = Promise.resolve();
  let saving = 0;
  let saveState = '';                    // '' | saving | saved | error | denied
  let selA = null;                       // 선택한 행 범위 (rows 번호)
  let selB = null;
  let selCol = 0;                        // 마지막으로 커서가 있던 칸의 열 (선택 창을 그 칸 위에 띄움)
  let shiftHold = false;
  let pop = null;                        // 선택한 행 위에 뜨는 [회색] [굵게] 창
  let popRaf = 0;
  let ctxEl = null;
  let ctxRow = -1;
  let longPress = null;
  let noticeTimer = null;
  let cleanups = [];                     // 화면을 떠날 때 걷어낼 것들

  const canEdit = () => !!root && isAdminMode() && fresh;
  const rowsOf = (id) => data[id || tab];
  const tabNow = () => tabOf(tab);

  // ── 저장 상태 (상단 바) ──
  const STATUS_TEXT = { saving: '저장 중…', saved: '저장됨', error: '저장 실패 · 다시 시도 중', denied: '저장 권한이 없습니다' };
  function showStatus() {
    const el = document.getElementById('saveStatus');
    if (!el) return;
    const visible = !!root && isAdminMode() && !!saveState;
    el.hidden = !visible;
    el.textContent = STATUS_TEXT[saveState] || '';
    el.dataset.state = saveState;
  }
  function setStatus(s) { saveState = s; showStatus(); }

  function showNotice(msg, ms) {
    const el = root && root.querySelector('.notice');
    if (!el) return;
    clearTimeout(noticeTimer);
    el.hidden = !msg;
    el.textContent = msg || '';
    if (msg && ms) noticeTimer = setTimeout(() => showNotice(''), ms);
  }

  // ── 불러오기 ──
  // 관리자 전용 문서를 Firebase SDK 로 읽는다. (일반 모드에서는 이 화면에 들어올 수 없다)
  // 예전 공개 문서에 위시가 남아 있으면(공개 읽기 주소로 확인) 관리자 전용 문서로 옮기고 공개 문서에서는 지운다.
  function publicUrl() {
    const c = (window.INKVENTORY_CONFIG || {}).firebase || {};
    return `https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/(default)/documents/${PUBLIC_PATH.join('/')}?key=${c.apiKey}`;
  }
  function decodeRows(v) {
    const vals = v && v.arrayValue && v.arrayValue.values;
    if (!Array.isArray(vals)) return null;
    return vals.map((x) => {
      const f = (x && x.mapValue && x.mapValue.fields) || {};
      const o = {};
      Object.keys(f).forEach((k) => {
        const fv = f[k] || {};
        o[k] = typeof fv.stringValue === 'string' ? fv.stringValue : (typeof fv.booleanValue === 'boolean' ? fv.booleanValue : '');
      });
      return o;
    });
  }
  // 공개 문서를 공개 읽기 주소(REST)로 읽는다. 일반 모드의 WISH 가 쓴다 (로그인 SDK 를 받지 않음). 문서가 아직 없으면(404) 빈 내용.
  async function fetchPublicFields() {
    const r = await fetch(publicUrl(), { cache: 'no-store' });
    if (r.status === 404) return {};
    if (!r.ok) throw new Error('public-read-' + r.status);
    const fields = (await r.json()).fields || {};
    const out = {};
    TABS.forEach((t) => { const rows = decodeRows(fields[t.field]); if (rows) out[t.field] = rows; });
    return out;
  }

  // 저장 위치: cfg.publicDoc 이면 공개 문서(inkOwned, 누구나 읽고 관리자만 쓰기), 아니면 관리자 전용 문서(inkPrivate)
  const savePath = () => (cfg.publicDoc ? PUBLIC_PATH : DOC_PATH);

  let loadTries = 0;
  async function load() {
    if (loadState === 'loading') return;
    loadState = 'loading';
    let asAdmin = false;
    try {
      asAdmin = isAdminMode();
      let fields;                                        // { 필드이름: 행 배열 }
      let privD = {};                                    // 관리자 전용 문서의 값 (보유 만년필의 가격)
      if (cfg.sharedDoc) {                               // 잉팔잉사의 [기타]: 공개 문서를 읽기 주소(REST)로만 읽는다 (관리자도 같음). 잉팔잉사 표가 방금 시작한 읽기가 있으면 그걸 같이 쓴다
        const shared = window.INKVENTORY_PUBLIC_DOC && window.INKVENTORY_PUBLIC_DOC.recent(15000);
        fields = shared ? await shared : await fetchPublicFields();
        fields = fields || {};
      } else if (!asAdmin) {
        if (!cfg.publicDoc) throw new Error('admin-only');
        fields = await fetchPublicFields();              // 일반 모드: 읽기만
      } else if (cfg.publicDoc) {
        const { db, doc, getDoc, setDoc } = await INKFB.db();
        const pubRef = doc(db, ...PUBLIC_PATH);
        const [pubSnap, privSnap] = await Promise.all([getDoc(pubRef), getDoc(doc(db, ...DOC_PATH))]);
        const pd = pubSnap.exists() ? pubSnap.data() : {};
        const vd = privSnap.exists() ? privSnap.data() : {};
        // 예전에 관리자 전용 문서에 있던 위시 → 공개 문서로 (공개 문서에 아직 없는 표만 복사. 관리자 전용 문서의 것은 지우지 않고 백업으로 남김)
        const moved = {};
        TABS.forEach((t) => { if (!Array.isArray(pd[t.field]) && Array.isArray(vd[t.field])) moved[t.field] = vd[t.field]; });
        if (Object.keys(moved).length) { await setDoc(pubRef, moved, { merge: true }); Object.assign(pd, moved); }
        fields = pd;
        privD = vd;
      } else {
        const { db, doc, getDoc } = await INKFB.db();
        const snap = await getDoc(doc(db, ...DOC_PATH));
        fields = snap.exists() ? snap.data() : {};
      }
      for (const t of TABS) {
        if (dirty[t.id] || timers[t.id] !== null || saving) continue;   // 아직 저장 안 됐거나 저장 중인 내 수정이 있으면 덮어쓰지 않음
        let src = Array.isArray(fields[t.field]) ? fields[t.field] : [];
        const priv = t.privField && t.cols.find((c) => c.priv);
        if (priv) {                                      // 가격 같은 관리자 전용 열: 관리자 전용 문서의 { 행 번호: 값 } 을 행에 붙임
          const m = (privD[t.privField] && typeof privD[t.privField] === 'object') ? privD[t.privField] : {};
          src = src.map((r) => Object.assign({}, r, { [priv.k]: m[r && r.id] || '' }));
        }
        data[t.id] = cleanRows(t, src).filter((r) => !isBlank(t, r));      // 빈 행은 두지 않는다 (행 추가는 따로 있음)
      }
      loadState = 'ready';
      loadedOnce = true;
      fresh = asAdmin;                                   // 고칠 수 있는 건 관리자로 최신 내용을 받은 뒤부터
      loadTries = 0;
    } catch (err) {
      loadState = 'error';
      if (cfg.sharedDoc && root && loadTries++ < 3) setTimeout(() => { if (root && loadState === 'error') { loadState = 'idle'; load(); } }, 2500);   // 잉팔잉사의 [기타]는 못 받으면 몇 번 다시 시도
    }
    if (root && loadState === 'ready' && isAdminMode() && !asAdmin) { loadState = 'idle'; load(); return; }   // 읽는 동안 관리자로 로그인했으면 관리자로 다시 받음
    if (root) { applyEditable(); if (loadState === 'error' && !loadedOnce) render(); }
  }

  // ── 저장 ──
  function schedule(t, delay) {
    clearTimeout(timers[t.id]);
    dirty[t.id] = true;
    timers[t.id] = setTimeout(() => flush(t), delay == null ? SAVE_DELAY : delay);
    setStatus('saving');
  }

  function flush(t) {
    clearTimeout(timers[t.id]);
    timers[t.id] = null;
    if (!dirty[t.id]) return chain;
    dirty[t.id] = false;
    const rows = cleanRows(t, data[t.id]).filter((r) => !isBlank(t, r));          // 빈 행은 저장하지 않는다
    saving++;
    setStatus('saving');
    chain = chain.then(async () => {
      try {
        const { db, doc, getDoc, setDoc } = await INKFB.withTimeout(INKFB.db());
        const saved = rows.map((r) => saveRow(t, r));
        const payload = { [t.field]: saved };
        if (t.exchSync && window.INKNOTICE) {          // 위시 잉크: [교환 희망]·[구매도 가능]·브랜드·잉크명을 잉팔잉사의 교환 표에도 맞춰 같이 저장 (같은 문서의 exchangeRows)
          const snap = await INKFB.withTimeout(getDoc(doc(db, ...PUBLIC_PATH)));
          const d = snap.exists() ? snap.data() : {};
          const N = window.INKNOTICE;
          const base = N.cleanExchange(Array.isArray(d.exchangeRows) ? d.exchangeRows : N.defaultExchange());     // 교환 표를 아직 저장한 적이 없으면 처음 목록(시트에서 옮긴 것)에 이어서
          const next = N.wishToExchange(saved, base);
          if (JSON.stringify(next) !== JSON.stringify(base)) payload.exchangeRows = next;
        }
        await INKFB.withTimeout(setDoc(doc(db, ...savePath()), payload, { merge: true }));   // 네트워크가 멈추면 시간이 지나 실패로 보고 다시 시도 (뒤의 저장까지 막히지 않게)
        const priv = t.privField && t.cols.find((c) => c.priv);
        if (priv) {                                    // 관리자 전용 열(가격)은 관리자 전용 문서에 { 행 번호: 값 } 으로 (이 필드만 통째로 바꿈)
          const m = {};
          rows.forEach((r) => { if (r[priv.k]) m[r.id] = r[priv.k]; });
          await INKFB.withTimeout(setDoc(doc(db, ...DOC_PATH), { [t.privField]: m }, { mergeFields: [t.privField] }));
        }
        saving--;
        if (!saving && !dirty.ink && !dirty.pen) setStatus('saved');
      } catch (err) {
        saving--;
        dirty[t.id] = true;                           // 다음 수정이나 화면을 떠날 때 다시 시도
        if (err && err.code === 'permission-denied') { setStatus('denied'); return; }
        setStatus('error');
        clearTimeout(timers[t.id]);
        timers[t.id] = setTimeout(() => flush(t), 8000);
      }
    });
    return chain;
  }
  const flushAll = () => TABS.forEach((t) => flush(t));

  window.addEventListener('beforeunload', (e) => {
    if (dirty.ink || dirty.pen || saving) { flushAll(); e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' || (document.visibilityState === 'visible' && !saving)) flushAll(); });
  window.addEventListener('online', () => { if (!saving) flushAll(); });      // 인터넷이 다시 연결되면 바로 저장

  // ── 표 그리기 ──
  // 회색 행(WISH)은 표에서 빠져 표 맨 아래의 접은글 [득잉 성공 (N) / 득펜 성공 (N)] 안에 모인다. 접은글을 열면 보인다 (열어 둔 상태는 이 화면을 떠나면 닫힘).
  // 행 번호가 이어지도록(보이는 표 = 앞쪽 행, 접은글 = 뒤쪽 행) 회색이 아닌 행을 앞, 회색 행을 뒤로 모아 둔다 (각각 지금 순서는 유지).
  const grayFold = (cfg.flags || ['gray', 'bold']).includes('gray');
  const foldOpen = { ink: false, pen: false };
  function groupGray(t) {
    if (!grayFold) return;
    const rows = data[t.id];
    const next = rows.filter((r) => !r.gray).concat(rows.filter((r) => r.gray));
    if (next.some((r, i) => r !== rows[i])) data[t.id] = next;
  }

  function rowHtml(t, r, i, edit) {
    const cls = [r.gray ? 'is-gray' : '', r.bold ? 'is-bold' : ''].filter(Boolean).join(' ');
    let h = `<tr data-i="${i}"${cls ? ` class="${cls}"` : ''}>`;
    visCols(t).forEach((c) => {
      if (c.toggle) {
        const on = r[c.k] === true;
        h += `<td class="c-switch col-${c.k}${on ? ' has-val' : ''}"><button class="pill-switch" type="button" role="switch" aria-checked="${on}" data-sw="${c.k}" aria-label="${esc(c.label)} ${i + 1}행" tabindex="-1"${edit && !r.gray ? '' : ' disabled'}><i aria-hidden="true"></i></button></td>`;
        return;
      }
      h += `<td class="c-text"><div class="cell-wrap" data-v="${esc(r[c.k])}"><textarea class="cell" rows="1" data-k="${c.k}" maxlength="${c.max}" aria-label="${esc(c.label)} ${i + 1}행" autocomplete="off" spellcheck="false"${edit ? '' : ' readonly tabindex="-1"'}>${esc(r[c.k])}</textarea></div></td>`;
    });
    return h + '</tr>';
  }

  function render() {
    if (!root) return;
    const t = tabNow();
    const edit = canEdit();
    const rows = rowsOf();
    root.querySelectorAll('.notice-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    const wrap = root.querySelector('.table-wrap');
    const msg = root.querySelector('.exch-empty');
    const table = root.querySelector('table.grid');
    const imp = root.querySelector('.wish-import');
    if (imp) imp.hidden = !(cfg.importFile && canEdit() && loadedOnce && !data[t.id].some((r) => !isBlank(t, r)));   // 지금 보는 표가 비어 있을 때 (다른 표에 내용이 있어도 됨)
    if (!loadedOnce && cfg.sharedDoc && loadState !== 'error') {      // 잉팔잉사의 [기타]: 받아 오는 동안에는 안내 글 상자 대신 제목 행만 있는 표를 그려 둔다 (자리·높이가 바뀌어 위아래로 밀리지 않게)
      const cols = visCols(t);
      const total = cols.reduce((n, c) => n + c.w, 0);
      wrap.hidden = false; msg.hidden = true;
      table.innerHTML = `<colgroup>${cols.map((c) => `<col style="width:${((c.w / total) * 100).toFixed(2)}%">`).join('')}</colgroup>`
        + `<thead><tr>${cols.map((c) => `<th scope="col"${c.toggle ? ' class="c-sw-h"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody></tbody>`;
      const fold = root.querySelector('.fold');
      if (fold) { fold.hidden = true; fold.innerHTML = ''; }
      return;
    }
    if (!loadedOnce) {
      wrap.hidden = true; msg.hidden = false;
      msg.textContent = loadState === 'error' ? '불러오지 못했습니다. 새로고침해 주세요.' : '불러오는 중…';
      return;
    }
    if (edit) {
      if (!rows.length) rows.push(blankRow(t));                  // 표가 비었으면 첫 글을 쓸 수 있게 빈 행 하나만
    }
    groupGray(t);
    if (edit && grayFold && rowsOf().every((r) => r.gray)) rowsOf().unshift(blankRow(t));   // 회색 행뿐이어도 새 글을 쓸 빈 행은 위쪽 표에 하나 둔다
    const rowsNow = rowsOf();
    const shown = rowsNow.map((r, i) => i).filter((i) => edit || !isBlank(t, rowsNow[i]));
    if (!shown.length) {
      wrap.hidden = true; msg.hidden = false; msg.textContent = t.empty;
      return;
    }
    wrap.hidden = false; msg.hidden = true;
    const cols = visCols(t);
    const total = cols.reduce((n, c) => n + c.w, 0);
    const top = wrap.scrollTop;
    const mainIdx = shown.filter((i) => !(grayFold && rowsNow[i].gray));
    const foldIdx = grayFold ? shown.filter((i) => rowsNow[i].gray) : [];     // 회색 행은 표 맨 아래의 접은글로
    const colgroup = `<colgroup>${cols.map((c) => `<col style="width:${((c.w / total) * 100).toFixed(2)}%">`).join('')}</colgroup>`;
    table.innerHTML = colgroup
      + `<thead><tr>${cols.map((c) => `<th scope="col"${c.toggle ? ' class="c-sw-h"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>`
      + `<tbody>${mainIdx.map((i) => rowHtml(t, rowsNow[i], i, edit)).join('')}</tbody>`;
    const fold = root.querySelector('.fold');
    if (fold) {
      if (foldIdx.length) {
        const open = !!foldOpen[t.id];
        fold.hidden = false;
        fold.innerHTML = `<button type="button" class="fold-btn" aria-expanded="${open}"><svg class="fold-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg><span>${esc(t.foldLabel || '회색 처리한 행')} (${foldIdx.length})</span></button>`
          + (open ? `<table class="grid fold-grid">${colgroup}<tbody>${foldIdx.map((i) => rowHtml(t, rowsNow[i], i, edit)).join('')}</tbody></table>` : '');
      } else { fold.hidden = true; fold.innerHTML = ''; }
    }
    wrap.scrollTop = top;
    if (zoomRefresh) zoomRefresh();                  // 표 너비는 표가 보이는 지금의 상자 너비로 (스크롤 막대가 생겼는지에 따라 달라짐)
    paintSel();
  }

  // [정렬] 버튼: 보유 잉크처럼 상단 바 오른쪽 ("저장됨" 문구 다음). 관리자 모드에서만 보인다.
  let sortTopBtn = null;
  function teardownSortTop() { if (sortTopBtn) sortTopBtn.remove(); sortTopBtn = null; }
  function setupSortTop() {
    teardownSortTop();
    const bar = document.querySelector('.topbar');
    if (!bar || cfg.noSort) return;          // 정렬 버튼을 쓰지 않는 표(잉팔잉사의 기타)
    sortTopBtn = document.createElement('button');
    sortTopBtn.className = 'icon-btn sort-btn';     // 알림 버튼과 같은 모양 (박스·배경 없이 아이콘만)
    sortTopBtn.type = 'button';
    sortTopBtn.hidden = !canEdit();
    sortTopBtn.title = cfg.sortTitle;
    sortTopBtn.setAttribute('aria-label', cfg.sortTitle);
    sortTopBtn.innerHTML = SORT_ICON.replace('width="15" height="15"', 'width="20" height="20"');
    sortTopBtn.addEventListener('click', sortRows);
    bar.appendChild(sortTopBtn);
  }

  function applyEditable() {
    if (!root) return;
    const edit = canEdit();
    root.classList.toggle('is-editable', edit);
    if (sortTopBtn) sortTopBtn.hidden = !edit;
    if (!edit) { selA = selB = null; closeCtx(); }
    render();
    showStatus();
  }

  // ── 행 선택 (칸을 누르면 그 행, Shift + 누르기로 범위) ──
  function selRange() {
    if (selA == null) return null;
    return [Math.min(selA, selB), Math.max(selA, selB)];
  }
  function paintSel() {
    if (!root) return;
    const r = selRange();
    root.querySelectorAll('tbody tr').forEach((tr) => {
      const i = Number(tr.dataset.i);
      tr.classList.toggle('is-sel', !!r && i >= r[0] && i <= r[1]);
    });
    syncToolButtons();
    positionFill();
  }
  function setSel(a, b) { selA = a; selB = b; paintSel(); }
  function clearSel() { selA = selB = null; if (!fillDrag) fillSel = null; paintSel(); }

  function selectedRows() {
    const r = selRange();
    const rows = rowsOf();
    if (!r) return [];
    return rows.slice(r[0], r[1] + 1);
  }
  function syncToolButtons() {
    if (pop) {
      const sr = selectedRows();
      pop.querySelectorAll('[data-flag]').forEach((b) => b.setAttribute('aria-pressed', String(sr.length > 0 && sr.every((x) => x[b.dataset.flag]))));
    }
    schedulePop();
  }

  // ── 선택한 행 위에 뜨는 [회색] [굵게] 창 ──
  // 선택한 칸(범위면 맨 윗 행의 그 칸)의 바로 위, 칸의 가로 중앙에 뜨고, 글씨를 쓰는 동안에도 선택은 그대로라 계속 떠 있다. 칸은 가리지 않는다
  // (위쪽에 자리가 없으면 선택한 행 아래). 표가 스크롤되거나 행 높이가 바뀌면 따라 움직이고, 선택한 행이 화면 밖이면 숨긴다.
  function schedulePop() {
    if (popRaf) return;
    popRaf = setTimeout(() => { popRaf = 0; positionPop(); positionFill(); }, 0);
  }
  function positionPop() {
    if (!pop) return;
    const r = selRange();
    const first = r && root && root.querySelector(`tbody tr[data-i="${r[0]}"]`);
    if (!canEdit() || !first) { pop.hidden = true; return; }
    let lastTr = root.querySelector(`tbody tr[data-i="${r[1]}"]`) || first;
    const wr = root.querySelector('.table-wrap').getBoundingClientRect();
    const headB = root.querySelector('thead th').getBoundingClientRect().bottom;
    const fr = first.getBoundingClientRect();
    const lr = lastTr.getBoundingClientRect();
    if (lr.bottom <= headB || fr.top >= wr.bottom) { pop.hidden = true; return; }       // 선택한 행이 화면 밖
    pop.hidden = false;
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    let top = fr.top - ph - 4;
    const bar = document.querySelector('.topbar');
    const minTop = Math.max(wr.top - 8, bar ? bar.getBoundingClientRect().bottom + 4 : 0);   // 제목 줄 위로 조금 겹치는 건 괜찮지만, 상단 바 밑으로는 못 나감
    if (top < minTop) top = lr.bottom + 4;                                                // 위쪽에 자리가 없으면 선택한 행 아래
    const td = first.cells[Math.min(selCol, first.cells.length - 1)];                  // 선택한 칸 위 가운데 (칸이 옆으로 잘려 보이면 보이는 부분의 가운데)
    const cr = td ? td.getBoundingClientRect() : fr;
    const vl = Math.max(cr.left, wr.left);
    const vr = Math.min(cr.right, wr.right);
    let left = (vl + vr) / 2 - pw / 2;
    left = Math.max(8, Math.min(left, document.documentElement.clientWidth - pw - 8));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  function setupPop() {
    teardownPop();
    if (noFlags) return;                                   // 회색·굵게를 쓰지 않는 표(보유 만년필)에는 선택 창이 없다
    pop = document.createElement('div');
    pop.className = 'wish-pop';
    pop.setAttribute('role', 'toolbar');
    pop.setAttribute('aria-label', '선택한 행 표시');
    pop.hidden = true;
    // 선택한 행에 적용할 표시: 기본은 [회색] [굵게], 설정(cfg.flags)으로 줄일 수 있다 (ARRIVALS 는 굵게만)
    const flags = cfg.flags || ['gray', 'bold'];
    pop.innerHTML = (flags.includes('gray') ? `<button type="button" class="pop-btn gray-btn" data-flag="gray" aria-pressed="false" title="회색으로 (다시 누르면 해제)" aria-label="회색으로">${GRAY_ICON}</button>` : '')
      + (flags.includes('bold') ? `<button type="button" class="pop-btn" data-flag="bold" aria-pressed="false" title="굵게 (다시 누르면 해제)" aria-label="굵게">${BOLD_ICON}</button>` : '');
    pop.addEventListener('mousedown', (e) => e.preventDefault());    // 눌러도 칸의 커서가 그대로 있게
    pop.addEventListener('click', (e) => { const b = e.target.closest('[data-flag]'); if (b) toggleFlag(b.dataset.flag); });
    document.body.appendChild(pop);
  }
  function teardownPop() {
    if (pop) pop.remove();
    pop = null;
    clearTimeout(popRaf);
    popRaf = 0;
  }
  window.addEventListener('scroll', () => schedulePop(), { passive: true, capture: true });
  window.addEventListener('resize', () => schedulePop());

  // 선택한 행 전부가 이미 켜져 있으면 끄고, 아니면 모두 켠다
  function toggleFlag(flag) {
    if (!canEdit()) return;
    const sr = selectedRows();
    if (!sr.length) return;
    const on = !sr.every((x) => x[flag]);
    sr.forEach((x) => { x[flag] = on; if (flag === 'gray' && on) { tabNow().cols.forEach((c) => { if (c.toggle) x[c.k] = false; }); } });    // 얻은(회색) 행은 교환 희망·구매도 가능이 꺼진다
    if (flag === 'gray' && grayFold) {         // 회색 행은 표 맨 아래 접은글로 옮겨 가고(또는 풀면 표의 맨 아래로 돌아오고), 선택은 풀린다
      clearSel();
      render();
      schedule(tabNow());
      return;
    }
    const r = selRange();
    root.querySelectorAll('tbody tr').forEach((tr) => {
      const i = Number(tr.dataset.i);
      if (i >= r[0] && i <= r[1]) tr.classList.toggle(flag === 'gray' ? 'is-gray' : 'is-bold', on);
    });
    root.querySelectorAll('tbody textarea').forEach(fit);
    syncToolButtons();
    schedule(tabNow());
  }

  // ── 정렬 ──
  // 가나다순(잉크: 브랜드 → 잉크명, 만년필: 제품명). 회색 행은 맨 아래로 내려가고 그 안에서도 가나다순. 빈 행은 맨 끝.
  // 얻은 날짜 열 값을 비교용 숫자로 (2026-11-23, 2026.11.23, 26/11/23 등). 날짜를 읽을 수 없으면 null.
  function dateKey(v) {
    const m = String(v || '').match(/(\d{2,4})\D+(\d{1,2})\D+(\d{1,2})/);
    if (!m) return null;
    let y = Number(m[1]);
    if (y < 100) y += 2000;
    return y * 10000 + Number(m[2]) * 100 + Number(m[3]);
  }

  function sortRows() {
    if (!canEdit()) return;
    const t = tabNow();
    if (cfg.sort === 'date') {          // 얻은 날짜순: 오래된 기록이 위, 새 기록이 아래. 날짜가 없는 행은 맨 아래쪽, 빈 행은 맨 끝 (같으면 지금 순서 유지)
      const rows0 = rowsOf();
      const k = new Map(rows0.map((r) => [r, dateKey(r.date)]));
      const sorted = rows0.slice().sort((x, y) => {
        const bx = isBlank(t, x); const by = isBlank(t, y);
        if (bx !== by) return bx ? 1 : -1;
        const a = k.get(x); const b = k.get(y);
        if ((a === null) !== (b === null)) return a === null ? 1 : -1;
        if (a !== null && a !== b) return a - b;
        return 0;
      });
      if (sorted.every((r, i) => r === rows0[i])) { showNotice('이미 정렬되어 있습니다.', 2500); return; }
      data[tab] = sorted;
      clearSel();
      closeCtx();
      render();
      schedule(t, 0);
      return;
    }
    const S = window.INKSORT || { sortText: (s) => String(s || '').toLowerCase(), compareText: (a, b) => (a < b ? -1 : a > b ? 1 : 0) };
    const rows = rowsOf();
    const keys = new Map(rows.map((r) => [r, textCols(t).map((c) => S.sortText(r[c.k]))]));
    const next = rows.slice().sort((x, y) => {
      const bx = isBlank(t, x);
      const by = isBlank(t, y);
      if (bx !== by) return bx ? 1 : -1;                         // 빈 행은 맨 끝
      if (x.gray !== y.gray) return x.gray ? 1 : -1;             // 회색은 그다음 맨 아래
      const a = keys.get(x);
      const b = keys.get(y);
      for (let i = 0; i < a.length; i++) {
        if (!a[i] !== !b[i]) return a[i] ? -1 : 1;               // 같은 열이 빈 행은 뒤
        const c = S.compareText(a[i], b[i]);
        if (c) return c;
      }
      return 0;                                                   // 완전히 같으면 지금 순서 유지 (정렬은 안정적)
    });
    if (next.every((r, i) => r === rows[i])) { showNotice('이미 정렬되어 있습니다.', 2500); return; }
    data[tab] = next;
    clearSel();
    closeCtx();
    render();
    schedule(t, 0);
  }

  // ── 행 추가 / 삭제 ──
  function insertRow(b) {
    if (!canEdit()) return;
    const rows = rowsOf();
    if (!Number.isInteger(b) || b < 1 || b > rows.length) return;
    if (rows.length >= MAX_ROWS) { showNotice(`행은 최대 ${MAX_ROWS}개까지 추가할 수 있습니다.`, 3500); return; }
    const t = tabNow();
    rows.splice(b, 0, blankRow(t));
    clearSel();
    render();
    const tr = root.querySelector(`tbody tr[data-i="${b}"]`);
    if (tr) { tr.classList.add('row-new'); const c = tr.querySelector('.cell'); if (c) c.focus(); }
    schedule(t, 0);
  }

  function deleteRow(i) {
    if (!canEdit()) return;
    const t = tabNow();
    const rows = rowsOf();
    const r = rows[i];
    if (!r) return;
    // 내용이 하나도 없는 빈 행은 물어보지 않고 바로 지운다. 내용이 있으면 한 번 확인.
    if (!isBlank(t, r)) {
      const label = textCols(t).map((c) => String(r[c.k] || '').trim()).filter(Boolean).join(' ');
      if (!window.confirm(`"${label}" 행을 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`)) return;
    }
    rows.splice(i, 1);
    if (!rows.length) rows.push(blankRow(t));
    clearSel();
    closeCtx();
    render();
    schedule(t, 0);
  }

  // 우클릭(폰은 길게 누르기) 메뉴: 행 삭제. 폰(800px 이하)에서는 행 추가 아이콘이 없으므로 위에·아래에 행 추가도 이 메뉴에서 한다.
  const isPhone = () => window.matchMedia('(max-width: 800px)').matches;
  function runCtx(act) {
    const i = ctxRow;
    closeCtx();
    if (act === 'above') insertRow(i);
    else if (act === 'below') insertRow(i + 1);
    else deleteRow(i);
  }
  function ensureCtx() {
    if (ctxEl) return ctxEl;
    ctxEl = document.createElement('ul');
    ctxEl.className = 'menu ctx-menu';
    ctxEl.setAttribute('role', 'menu');
    ctxEl.setAttribute('aria-label', '행');
    ctxEl.hidden = true;
    ctxEl.innerHTML = '<li role="menuitem" tabindex="-1" data-act="above">위에 행 추가</li><li role="menuitem" tabindex="-1" data-act="below">아래에 행 추가</li>' +
      '<li class="menu-sep" role="separator" aria-hidden="true" data-sep></li><li role="menuitem" tabindex="-1" data-act="row" class="menu-danger">행 삭제</li>';
    document.body.appendChild(ctxEl);
    const visibleItems = () => [...ctxEl.querySelectorAll('[role="menuitem"]')].filter((li) => li.style.display !== 'none');
    ctxEl.addEventListener('click', (e) => { const li = e.target.closest('[role="menuitem"]'); if (li) runCtx(li.dataset.act); });
    ctxEl.addEventListener('keydown', (e) => {
      const items = visibleItems();
      const n = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); items[(n + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); items[(n - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (n >= 0) runCtx(items[n].dataset.act); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeCtx(); }
    });
    return ctxEl;
  }
  function openCtx(x, y, i) {
    const el = ensureCtx();
    ctxRow = i;
    const rowNow = rowsOf()[i];
    const phone = isPhone() && !(grayFold && rowNow && rowNow.gray);     // 접은글 안의 회색 행 곁에는 행을 추가하지 않는다 (새 행은 위쪽 표에 생김)
    const above = el.querySelector('[data-act="above"]');
    const below = el.querySelector('[data-act="below"]');
    above.style.display = phone && i >= 1 ? '' : 'none';           // 맨 윗줄(제목 줄 바로 아래) 위에는 추가하지 않는다 (전의 행 추가 아이콘과 같음)
    below.style.display = phone ? '' : 'none';
    el.querySelector('[data-sep]').style.display = phone ? '' : 'none';
    el.hidden = false;
    el.style.left = Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)) + 'px';
    [...el.querySelectorAll('[role="menuitem"]')].find((li) => li.style.display !== 'none').focus();
  }
  function closeCtx() { if (ctxEl) ctxEl.hidden = true; ctxRow = -1; }
  document.addEventListener('pointerdown', (e) => { if (ctxEl && !ctxEl.hidden && !ctxEl.contains(e.target)) closeCtx(); });
  window.addEventListener('resize', closeCtx);
  const cancelLongPress = () => { if (longPress) { clearTimeout(longPress.timer); longPress = null; } };

  // ── 칸 ──
  function fit(el) { el.parentNode.dataset.v = el.value; }

  function focusCell(el) {
    el.focus({ preventScroll: true });
    const tr = el.closest('tr');
    if (tr) tr.scrollIntoView({ block: 'nearest' });
  }

  // 행과 행 사이 선 근처에서 나타나는 행 추가 아이콘 (보유 잉크와 같은 방식)
  function setupRowAdd(container) {
    const area = container.querySelector('.table-area');
    const wrap = container.querySelector('.table-wrap');
    const btn = container.querySelector('.row-add');
    const hide = () => btn.classList.remove('is-on');
    const tbodyEl = () => wrap.querySelector('tbody');
    // 폰에서는 표를 CSS zoom 으로 키우고 줄인다. offsetTop/offsetHeight 는 확대 전 길이라서 이 배율을 곱해 화면 길이로 맞춘다. (확대하지 않을 때는 1)
    const zoomOf = () => { const t = wrap.querySelector('table.grid'); return t && t.offsetWidth ? t.getBoundingClientRect().width / t.offsetWidth : 1; };

    function boundaryAt(clientY) {
      const tbody = tbodyEl();
      const thead = wrap.querySelector('thead th');
      if (!tbody || !tbody.rows.length) return null;
      const rows = tbody.rows;
      const top = wrap.getBoundingClientRect().top + wrap.clientTop;
      const z = zoomOf();
      const wr = wrap.getBoundingClientRect();
      if (clientY < thead.getBoundingClientRect().bottom || clientY > wr.bottom) return null;       // 제목 줄(상단 바 밑에 붙어 있을 때도) 위·표 아래는 제외
      const rel = clientY - top + wrap.scrollTop;
      let lo = 0; let hi = rows.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (rows[mid].offsetTop * z <= rel) lo = mid; else hi = mid - 1; }
      const rt = rows[lo].offsetTop * z;
      const rb = rt + rows[lo].offsetHeight * z;
      if (rel < rt || rel >= rb) return null;
      const n = rel - rt <= NEAR ? lo : (rb - rel <= NEAR ? lo + 1 : null);
      return n !== null && n >= 1 && n <= rows.length ? n : null;      // rows.length = 맨 아래 행 아래 (맨 끝에 추가)
    }

    function update(e) {
      if (isPhone()) { hide(); return; }            // 폰에서는 이 아이콘을 쓰지 않고, 행을 길게 눌러 뜨는 메뉴로 추가한다
      if (!canEdit() || e.target.closest('.row-add')) return;
      const n = boundaryAt(e.clientY);
      if (n === null) { hide(); return; }
      const top = wrap.getBoundingClientRect().top + wrap.clientTop;
      const thead = wrap.querySelector('thead th');
      const rowsEl = tbodyEl().rows;
      const z = zoomOf();
      const lastRow = n >= rowsEl.length;
      const row = lastRow ? rowsEl[rowsEl.length - 1] : rowsEl[n];
      const lineY = top + (row.offsetTop + (lastRow ? row.offsetHeight : 0)) * z - wrap.scrollTop - 0.5;
      if (lineY < thead.getBoundingClientRect().bottom || lineY > wrap.getBoundingClientRect().bottom) { hide(); return; }
      btn.style.top = (lineY - area.getBoundingClientRect().top - TAIL_Y) + 'px';
      btn.dataset.before = lastRow ? Number(row.dataset.i) + 1 : row.dataset.i;           // 이 번호의 행 앞에 추가 (맨 끝이면 마지막 행 다음)
      btn.classList.add('is-on');
    }

    area.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') update(e); });
    area.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') update(e); });
    area.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    wrap.addEventListener('scroll', hide, { passive: true });
    window.addEventListener('scroll', hide, { passive: true });          // 표는 페이지와 함께 스크롤된다
    cleanups.push(() => window.removeEventListener('scroll', hide));
    btn.addEventListener('click', () => { const b = Number(btn.dataset.before); hide(); insertRow(b); });
  }

  // ── 칸 선택 + 채우기 핸들 (보유 잉크와 같은 방식) ──
  // 칸에 커서가 있으면 그 칸 테두리 오른쪽 아래 꼭짓점에 작은 원이 나타난다 (칸에 내용이 있을 때만).
  // 그 원을 누른 채 아래로 끌면, 지나간 칸에 그 칸과 같은 내용이 채워진다 (같은 열, 기존 내용은 덮어씀).
  let fillSel = null;      // { c: 열 번호, r0: 위쪽 행, r1: 아래쪽 행, src: 원본 행 } (행 번호는 rows 번호 = tr 의 data-i). 위로 끌면 원본이 r1, 아래로 끌면 r0
  let fillDrag = null;     // 끄는 중: { c, s, t, y }
  let fillRaf = 0;
  let fillBox = null;
  let fillHandle = null;

  // 폰에서는 표 전체를 CSS zoom 으로 키우고 줄인다. offsetTop/offsetHeight 는 확대 전 길이, getBoundingClientRect 는 화면에 보이는 길이라서 이 배율로 맞춘다. (확대하지 않을 때는 1)
  function gridZoom() {
    const t = root && root.querySelector('table.grid');
    if (!t || !t.offsetWidth) return 1;
    const z = t.getBoundingClientRect().width / t.offsetWidth;
    return z > 0 ? z : 1;
  }
  const trAt = (i) => root && root.querySelector(`tbody tr[data-i="${i}"]`);

  function positionFill() {
    if (!fillBox) return;
    const hide = () => { fillBox.hidden = true; fillHandle.hidden = true; };
    if (!root || !fillSel || !canEdit()) { hide(); return; }
    const a = trAt(fillSel.r0);
    const b = trAt(fillSel.r1);
    const ta = a && a.cells[fillSel.c];
    const tb = b && b.cells[fillSel.c];
    if (!ta || !tb || a.closest('.fold-grid') || b.closest('.fold-grid')) { hide(); return; }     // 접은글 안의 회색 행에서는 채우기 핸들을 쓰지 않음
    const wrap = root.querySelector('.table-wrap');
    const table = root.querySelector('table.grid');
    const w = wrap.getBoundingClientRect();
    const ra = ta.getBoundingClientRect();
    const rb = tb.getBoundingClientRect();
    const left = ra.left - w.left - wrap.clientLeft + wrap.scrollLeft;
    const y = ra.top - w.top - wrap.clientTop + wrap.scrollTop;
    const width = ra.width;
    const height = rb.bottom - ra.top;
    fillBox.style.cssText = `left:${left}px;top:${y}px;width:${width}px;height:${height}px`;
    fillBox.hidden = false;
    const key = tabNow().cols[fillSel.c].k;
    const src = rowsOf()[fillSel.src];
    fillHandle.hidden = !(src && String(src[key] || '') !== '');                       // 원본 칸에 내용이 있을 때만
    const zz = gridZoom();
    fillHandle.style.left = Math.min(left + width, table.offsetWidth * zz - 5) + 'px';    // 표 가장자리 밖으로 삐져나가 스크롤이 생기지 않게
    fillHandle.style.top = Math.min(y + height, table.offsetHeight * zz - 5) + 'px';
  }

  // 표 위쪽 기준 높이(rel)에 해당하는 행(tbody.rows 의 번호). 행마다 높이가 달라도 된다.
  function rowIndexAtRel(rel) {
    const rows = root.querySelector('tbody').rows;
    const z = gridZoom();
    let lo = 0;
    let hi = rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (rows[mid].offsetTop * z <= rel) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  function applyFill(c, s, t) {
    const tab = tabNow();
    const key = tab.cols[c].k;
    const rows = rowsOf();
    const val = rows[s] ? String(rows[s][key] || '') : '';
    if (val === '') return;
    let changed = false;
    const step = t >= s ? 1 : -1;                          // 아래로 끌면 원본 아래 행들, 위로 끌면 원본 위 행들을 채운다
    for (let i = s + step; step > 0 ? i <= t : i >= t; i += step) {
      const r = rows[i];
      if (!r || r[key] === val) continue;
      r[key] = val;
      const ta = root.querySelector(`tbody tr[data-i="${i}"] textarea[data-k="${key}"]`);
      if (ta) { ta.value = val; fit(ta); }
      changed = true;
    }
    if (changed) { schedule(tab); schedulePop(); }
  }

  function setupFill(container) {
    const wrap = container.querySelector('.table-wrap');
    fillBox = container.querySelector('.sel-box');
    fillHandle = container.querySelector('.fill-handle');
    fillSel = null;
    fillDrag = null;
    if (!fillBox || !fillHandle) { fillBox = fillHandle = null; return; }      // 채우기 핸들을 쓰지 않는 표(보유 만년필)

    function updateTarget() {
      const tbody = wrap.querySelector('tbody');
      if (!tbody || !tbody.rows.length) return;
      const rel = fillDrag.y - wrap.getBoundingClientRect().top - wrap.clientTop + wrap.scrollTop;   // 표 위쪽 기준
      const tr = tbody.rows[rowIndexAtRel(rel)];
      const t = Math.max(0, Math.min(rowsOf().length - 1, Number(tr.dataset.i)));          // 원본 행보다 위로도 아래로도 끌 수 있다
      if (t !== fillDrag.t) { fillDrag.t = t; fillSel = { c: fillDrag.c, r0: Math.min(fillDrag.s, t), r1: Math.max(fillDrag.s, t), src: fillDrag.s }; positionFill(); }
    }
    function autoScroll() {
      if (!fillDrag) return;
      const edge = 40;
      const vb = window.innerHeight;
      const bar = document.querySelector('.topbar');
      const head = wrap.querySelector('thead th');
      const stickN = parseFloat(window.getComputedStyle(wrap).getPropertyValue('--stick-n')) || 0;
      const top = (bar ? bar.getBoundingClientRect().bottom : 0) + stickN + (head ? head.getBoundingClientRect().height : 0);   // 고정된 상단 바·제목 줄 아래부터가 보이는 영역
      if (fillDrag.y > vb - edge) {
        window.scrollBy(0, Math.min(28, (fillDrag.y - (vb - edge)) / 2 + 4));            // 화면 아래쪽 가장자리에서는 페이지가 따라 내려감
        updateTarget();
        positionFill();
      } else if (fillDrag.y < top + edge && window.scrollY > 0) {
        window.scrollBy(0, -Math.min(28, (top + edge - fillDrag.y) / 2 + 4));            // 위쪽 가장자리(제목 줄 근처)에서는 페이지가 따라 올라감
        updateTarget();
        positionFill();
      }
      fillRaf = requestAnimationFrame(autoScroll);
    }
    function endDrag(commit) {
      if (!fillDrag) return;
      const d = fillDrag;
      fillDrag = null;
      cancelAnimationFrame(fillRaf);
      root.classList.remove('is-filling');
      if (commit && d.t !== d.s) applyFill(d.c, d.s, d.t);
      positionFill();
    }
    fillHandle.addEventListener('pointerdown', (e) => {
      if (!fillSel || !canEdit() || e.button > 0) return;
      e.preventDefault();
      try { fillHandle.setPointerCapture(e.pointerId); } catch (err) { /* 포인터를 못 잡아도 동작은 계속 */ }
      fillDrag = { c: fillSel.c, s: fillSel.src, t: fillSel.src === fillSel.r0 ? fillSel.r1 : fillSel.r0, y: e.clientY };
      root.classList.add('is-filling');
      closeCtx();
      fillRaf = requestAnimationFrame(autoScroll);
    });
    fillHandle.addEventListener('pointermove', (e) => { if (!fillDrag) return; fillDrag.y = e.clientY; updateTarget(); });
    fillHandle.addEventListener('pointerup', () => endDrag(true));
    fillHandle.addEventListener('pointercancel', () => endDrag(false));
    fillHandle.addEventListener('lostpointercapture', () => endDrag(false));
  }

  // ── 폰(800px 이하)용 확대·축소: 두 손가락으로 벌리거나 오므리기 ──
  // 표 전체를 CSS zoom(--tz)으로 키우고 줄인다. 처음(100%)은 표가 화면 너비에 딱 맞는 크기.
  // 줄이면(60%까지) 표가 계속 화면 너비를 채워서 열이 넓어지고 글자는 작아진다. 키우면(200%까지) 옆으로 스크롤된다.
  // 손가락 사이의 점이 제자리에 있도록 스크롤 위치를 맞춘다. 조절한 배율은 기억하지 않는다 (들어올 때마다 표 전체가 보이는 배율로 시작).
  const ZOOM_MIN = 0.6;
  const ZOOM_MAX = 2;
  let zoom = 1;
  let zoomRefresh = null;

  // 가로 스크롤 중(키웠을 때)에는 CSS sticky 가 먹지 않아서, 제목 줄을 스크롤한 만큼 아래로 옮겨(translateY) 상단 바 아래에 붙인다.
  function updateHeadStick() {
    const wrap = root && root.querySelector('.table-wrap');
    if (!wrap) return;
    const layout = wrap.closest('.wish-layout');
    const head = wrap.querySelector('thead th');
    if (!layout || !layout.classList.contains('is-zoomed') || !head) { wrap.style.removeProperty('--hdr-y'); return; }
    const grid = wrap.querySelector('table.grid');
    const bar = document.querySelector('.topbar');
    const wr = wrap.getBoundingClientRect();
    const z = grid.offsetWidth ? grid.getBoundingClientRect().width / grid.offsetWidth : 1;
    const stickN = parseFloat(window.getComputedStyle(wrap).getPropertyValue('--stick-n')) || 0;      // 제목 행이 상단 바 아래에서 붙는 거리 (css/style.css)
    const dy = Math.max(0, (bar ? bar.getBoundingClientRect().bottom : 0) + stickN - (wr.top + wrap.clientTop));
    const maxDy = Math.max(0, grid.getBoundingClientRect().height - head.getBoundingClientRect().height);
    wrap.style.setProperty('--hdr-y', (Math.min(dy, maxDy) / z) + 'px');
  }
  window.addEventListener('scroll', () => updateHeadStick(), { passive: true });

  // 지금 보는 표가 비어 있을 때만 보이는 [파일에서 불러오기]: { wishInk: [...], wishPens: [...] } 모양의 JSON 파일로 처음 내용을 채운다 (파일에 든 표 중 비어 있는 것만 채우고, 이미 내용이 있는 표는 그대로)
  function setupImport(container) {
    const box = container.querySelector('.wish-import');
    const btn = box.querySelector('button');
    const input = box.querySelector('input');
    btn.addEventListener('click', () => { if (canEdit()) input.click(); });
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file || !canEdit()) return;
      const fr = new FileReader();
      fr.onload = () => {
        let json = null;
        try { json = JSON.parse(String(fr.result)); } catch (e) { json = null; }
        const hit = json && TABS.filter((t) => Array.isArray(json[t.field]));
        if (!hit || !hit.length) { showNotice('올바른 파일이 아닙니다. ({ ' + TABS.map((t) => '"' + t.field + '": [...]').join(', ') + ' } 모양이어야 합니다)', 5000); return; }
        const empty = hit.filter((t) => !data[t.id].some((r) => !isBlank(t, r)));     // 이미 내용이 있는 표는 덮어쓰지 않고, 비어 있는 표만 채운다
        if (!empty.length) { showNotice('파일에 있는 표가 이미 채워져 있어 덮어쓰지 않았습니다.', 4000); return; }
        empty.forEach((t) => { data[t.id] = cleanRows(t, json[t.field]).filter((r) => !isBlank(t, r)); schedule(t, 0); });
        clearSel();
        render();
        showNotice(empty.map((t) => t.label).join('·') + ' 표를 불러왔습니다.', 2500);
      };
      fr.readAsText(file);
    });
  }

  function setupZoom(container) {
    const layout = container.querySelector('.wish-layout');
    const area = container.querySelector('.table-area');
    const wrap = container.querySelector('.table-wrap');
    const hint = container.querySelector('.zoom-hint');
    const active = () => window.matchMedia('(max-width: 800px)').matches;
    // cfg.naturalWidth 가 있으면(ARRIVALS): 표의 원래 너비(그 너비로 표 전체가 보임)를 기준으로 한다.
    //   · 시작 배율 = 그 너비가 화면 너비에 딱 맞는 배율 (표 전체가 한눈에 보이는 배율. 들어올 때마다 이 배율로 시작하고, 손가락으로 조절한 값은 기억하지 않는다)
    //   · 가장 작게 = 시작 배율, 가장 크게 = 200%. 키우면 옆으로 스크롤된다.
    // 없으면(WISH): 100% = 표가 화면 너비에 맞는 크기. 시작 배율은 가장 작은 60% (글씨가 작게 시작, 60%까지 줄여도 표가 화면 너비를 계속 채운다). 키우면 옆으로 스크롤.
    const natural = cfg.naturalWidth || 0;
    const availW = () => {
      const cs = window.getComputedStyle(area);
      return area.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 2;
    };
    const fitZ = () => { const a = availW(); return a > 0 ? Math.min(1, Math.floor((a / natural) * 1000) / 1000) : 0.4; };
    const minZ = () => (natural ? fitZ() : ZOOM_MIN);
    const clampZ = (n) => Math.floor(Math.max(minZ(), Math.min(ZOOM_MAX, n)) * 1000) / 1000;
    let follow = !!natural;          // 손가락으로 조절하기 전에는 시작 배율에 계속 맞춤 (화면을 돌려도)
    zoom = natural ? fitZ() : ZOOM_MIN;     // 들어올 때마다 같은 배율로 시작 (이전에 조절한 값은 기억하지 않음). WISH 는 가장 작은 60% 글씨 크기에서 시작
    // 확대 전 표 너비: (WISH) 줄일 때는 표 상자 너비 ÷ 배율 로 늘려서 화면 너비를 계속 채운다 / (ARRIVALS) 늘 원래 너비
    // cfg.followZoom (잉팔잉사 화면의 [기타] 표): 자기 배율을 정하지 않고, 같은 화면의 잉팔잉사 표가 정한 --tz(바깥 상자에서 물려받음)를 그대로 써서
    // 글씨 크기가 잉팔잉사 표와 같고, 잉팔잉사 표를 확대·축소하면 같이 바뀐다. (두 손가락 조작도 잉팔잉사 표에서만)
    const inherit = !!cfg.followZoom;
    const apply = (n) => {
      const on = active();
      if (inherit) {
        const v = parseFloat(window.getComputedStyle(layout).getPropertyValue('--tz'));
        zoom = on && v > 0 ? v : 1;
      } else {
        zoom = clampZ(n);
        layout.style.setProperty('--tz', String(on ? zoom : 1));
      }
      const wide = natural ? natural * zoom > availW() + 1 : zoom > 1;
      layout.classList.toggle('is-zoomed', on && wide);              // 표가 화면보다 넓어졌을 때만 표 상자에 가로 스크롤 (그때 제목 줄은 아래 updateHeadStick 으로 붙인다)
      if (on && natural) layout.style.setProperty('--wish-gw', natural + 'px');
      else if (on && wrap.clientWidth > 0) layout.style.setProperty('--wish-gw', Math.floor(wrap.clientWidth / Math.min(zoom, 1)) + 'px');
      else layout.style.removeProperty('--wish-gw');
      updateHeadStick();
      schedulePop();
    };
    zoomRefresh = () => apply(natural && follow ? fitZ() : zoom);
    apply(zoom);
    if (window.ResizeObserver) new ResizeObserver(() => { if (zoomRefresh) zoomRefresh(); }).observe(area);

    if (inherit) return;     // 두 손가락 확대·축소는 잉팔잉사 표가 맡는다

    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let pinch = null;
    let hintTimer = null;
    // 두 손가락 확대·축소: 손가락이 움직이는 내내 실제 배율을 적용한다 (움직이는 중과 멈춘 뒤의 표 모양이 같다).
    // 표가 커도 덜 끊기도록, 확대·축소하는 동안에는 화면 밖 행을 같은 높이의 빈 칸으로 대신한다 (js/pinch-window.js). 손가락을 떼면 원래대로 되돌린다.
    let pw;          // undefined: 아직 시작 안 함 / null: 행이 적어서 쓰지 않음
    let raf = 0;
    function step() {
      raf = 0;
      const p = pinch;
      if (!p || p.nz === zoom) return;
      if (pw === undefined) pw = window.PinchWindow ? window.PinchWindow.begin(wrap.querySelector('.grid'), zoom) : null;
      const k = p.nz / p.z;
      follow = false;
      apply(p.nz);
      wrap.scrollLeft = (p.sl + p.cx) * k - p.cx;
      // 세로는 페이지가 스크롤되므로, 손가락 사이의 점이 같은 화면 높이에 있도록 페이지를 스크롤한다
      window.scrollBy(0, wrap.getBoundingClientRect().top + p.cy * k - (p.top + p.cy));
      if (pw) pw.sync(zoom);
    }
    function endPinch() {
      if (raf) { cancelAnimationFrame(raf); step(); }
      pinch = null;
      if (pw) pw.end();
      pw = undefined;
      schedulePop();                                        // 확대·축소 중에 숨겼던 행이 돌아왔으니 선택 상자·핸들·선택 창 위치를 다시 맞춘다
    }

    wrap.addEventListener('touchstart', (e) => {
      endPinch();                                           // 손가락 수가 바뀌면(세 손가락 등) 하던 확대를 먼저 끝낸다
      if (e.touches.length === 2 && active()) {
        const r = wrap.getBoundingClientRect();
        pinch = {
          d: dist(e.touches),
          z: zoom,
          nz: zoom,
          cx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left,
          cy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top,
          top: r.top,
          sl: wrap.scrollLeft,
        };
      }
    }, { passive: true });

    wrap.addEventListener('touchmove', (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();                                   // 두 손가락일 때는 브라우저의 화면 확대 대신 표를 확대
      const nz = clampZ(pinch.z * (dist(e.touches) / pinch.d));
      if (nz === pinch.nz) return;
      pinch.nz = nz;
      if (!raf) raf = requestAnimationFrame(step);          // 화면이 그려지는 만큼만 (손가락 이벤트가 더 자주 와도)
      hint.textContent = Math.round(nz * 100) + '%';
      hint.classList.add('is-on');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.remove('is-on'), 900);
    }, { passive: false });

    const end = (e) => {
      if (e.touches.length < 2) endPinch();
    };
    wrap.addEventListener('touchend', end, { passive: true });
    wrap.addEventListener('touchcancel', end, { passive: true });
  }

  // 표 바깥(선택 창 제외)을 누르면 선택 해제
  document.addEventListener('pointerdown', (e) => {
    if (!root || selA == null) return;
    if (e.target.closest('.table-wrap') || e.target.closest('.menu') || e.target.closest('.wish-pop')) return;
    clearSel();
  });

  function mount(container, which) {
    if (which) tab = which;       // 사이드바·시작 화면의 'WISH > 잉크 / 만년필' 에 따라 처음 보이는 표
    root = container;
    container.classList.add('is-wish');
    container.classList.toggle('has-tabs', TABS.length > 1);
    fresh = false;
    selA = selB = null;
    container.innerHTML = `
      <p class="notice" role="alert" hidden></p>
      <div class="wish-layout${TABS.length > 1 ? ' wish-layout--tabs' : ''}${cfg.wide ? ' wish-layout--wide' : ''}${cfg.boldFirstOnly ? ' wish-layout--bold-first' : ''}">
        <div class="table-area view-enter">
          <span class="zoom-hint" aria-hidden="true"></span>
          <button class="row-add" type="button" title="행 추가" aria-label="이 위치에 행 추가">${ROW_ADD_ICON}</button>
          ${TABS.length > 1 ? `<div class="wish-tabs" role="tablist" aria-label="잉크 / 만년필">
            ${TABS.map((t) => `<button class="notice-tab" type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}">${t.label}</button>`).join('')}
          </div>` : ''}
          ${cfg.zoomNote ? '<p class="zoom-note">표는 확대/축소가 가능합니다! (모바일 ver.)</p>' : ''}
          <div class="exch-empty" hidden></div>
          <div class="table-wrap" tabindex="0" role="region" aria-label="${cfg.ariaLabel}">
            <table class="grid"></table>
            <div class="fold" hidden></div>
            ${cfg.noFill ? '' : `<div class="sel-box" hidden></div>
            <button class="fill-handle" type="button" tabindex="-1" aria-label="위·아래로 끌어서 채우기" hidden></button>`}
          </div>
          <div class="wish-import" hidden>
            <button class="btn" type="button">파일에서 불러오기</button>
            <input type="file" accept=".json,application/json" hidden>
          </div>
        </div>
      </div>`;
    setupPop();
    setupSortTop();
    setupFill(container);
    setupRowAdd(container);
    setupZoom(container);
    setupImport(container);
    const wrap = container.querySelector('.table-wrap');

    const tabsEl = container.querySelector('.wish-tabs');
    if (tabsEl) {                      // 잉크/만년필 버튼 줄이 붙는 높이만큼 아래에 제목 행이 붙도록 거리를 정한다 (--stick-n)
      const layoutEl = container.querySelector('.wish-layout');
      const setStick = () => layoutEl.style.setProperty('--stick-n', String(tabsEl.offsetHeight));
      setStick();
      if (window.ResizeObserver) new ResizeObserver(setStick).observe(tabsEl);
    }
    if (tabsEl) tabsEl.addEventListener('click', (e) => {
      const b = e.target.closest('.notice-tab');
      if (!b || b.dataset.tab === tab) return;
      location.hash = '#/' + cfg.route + '-' + b.dataset.tab;    // 주소·상단 바 제목·사이드바 표시가 함께 바뀌도록 화면 주소를 바꾼다 (표 자료는 이미 받아 둔 것을 그대로 씀)
    });

    wrap.addEventListener('click', (e) => {          // 표 맨 아래 [득잉 성공 (N) / 득펜 성공 (N)]: 접었다 펼치기
      if (!e.target.closest('.fold-btn')) return;
      foldOpen[tab] = !foldOpen[tab];
      clearSel();
      closeCtx();
      render();
    });

    wrap.addEventListener('focusin', (e) => {
      const tr = e.target.closest('tbody tr');
      if (!tr || !canEdit()) return;
      const i = Number(tr.dataset.i);
      if (!e.target.matches('textarea')) { clearSel(); return; }       // 스위치를 눌렀을 때는 행을 선택하지 않는다 (선택 창이 옆 줄의 스위치를 가리지 않게)
      const td = e.target.closest('td');
      if (td) { selCol = td.cellIndex; if (!fillDrag) fillSel = e.target.matches('textarea') ? { c: td.cellIndex, r0: i, r1: i, src: i } : null; }     // 스위치 칸에는 채우기 핸들이 없다
      if (shiftHold && selA != null) setSel(selA, i); else setSel(i, i);
    });
    wrap.addEventListener('pointerdown', (e) => {
      const tr = e.target.closest('tbody tr');
      if (!tr || !canEdit()) return;
      if (e.shiftKey && selA != null) { shiftHold = true; setSel(selA, Number(tr.dataset.i)); setTimeout(() => { shiftHold = false; }, 0); }
      if (e.pointerType !== 'mouse') {                // 터치: 길게 누르면 행 삭제 메뉴
        cancelLongPress();
        const i = Number(tr.dataset.i);
        longPress = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { longPress = null; setSel(i, i); openCtx(e.clientX, e.clientY, i); }, 550) };
      }
    });
    wrap.addEventListener('pointermove', (e) => { if (longPress && Math.hypot(e.clientX - longPress.x, e.clientY - longPress.y) > 8) cancelLongPress(); });
    wrap.addEventListener('pointerup', cancelLongPress);
    wrap.addEventListener('pointercancel', cancelLongPress);
    wrap.addEventListener('scroll', () => { closeCtx(); cancelLongPress(); }, { passive: true });

    wrap.addEventListener('contextmenu', (e) => {
      const tr = e.target.closest('tbody tr');
      if (!tr || !canEdit()) return;
      e.preventDefault();
      cancelLongPress();
      let x = e.clientX;
      let y = e.clientY;
      if (!x && !y) { const r = tr.getBoundingClientRect(); x = r.left + 24; y = r.bottom; }   // 키보드로 열었을 때
      const i = Number(tr.dataset.i);
      setSel(i, i);
      openCtx(x, y, i);
    });

    // 알약 스위치(교환 희망·구매도 가능): 누르면 켜짐 ↔ 꺼짐
    wrap.addEventListener('click', (e) => {
      const sw = e.target.closest('.pill-switch');
      if (!sw || !canEdit() || sw.disabled) return;
      const tr = sw.closest('tr');
      const r = rowsOf()[Number(tr.dataset.i)];
      if (!r) return;
      r[sw.dataset.sw] = !(r[sw.dataset.sw] === true);
      sw.setAttribute('aria-checked', String(r[sw.dataset.sw] === true));
      sw.closest('td').classList.toggle('has-val', r[sw.dataset.sw] === true);
      schedule(tabNow());
    });

    wrap.addEventListener('input', (e) => {
      const el = e.target.closest('textarea.cell');
      if (!el || !canEdit()) return;
      const tr = el.closest('tr');
      const rows = rowsOf();
      const i = Number(tr.dataset.i);
      if (!rows[i]) return;
      rows[i][el.dataset.k] = el.value;
      fit(el);
      schedulePop();                                   // 글자가 늘어 행 높이가 바뀔 수 있음
      schedule(tabNow());
    });

    // ↓ / Enter: 아래 칸, ↑: 위 칸. Shift + Enter: 줄바꿈 (폰 화면에서는 Enter 만으로 줄바꿈) (Ctrl/Alt/Cmd + Enter 는 아무 동작도 안 함)
    wrap.addEventListener('keydown', (e) => {
      const el = e.target.closest('textarea.cell');
      if (!el || e.isComposing || e.keyCode === 229) return;
      let dir = 0;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
        if (el.value.includes('\n') || el.offsetHeight > 41) {     // 여러 줄 칸은 글자 맨 앞/맨 뒤에서만 다른 칸으로
          if (e.key === 'ArrowUp' ? el.selectionStart > 0 : el.selectionEnd < el.value.length) return;
        }
        dir = e.key === 'ArrowDown' ? 1 : -1;
      } else if (e.key === 'Enter') {
        if (e.ctrlKey || e.altKey || e.metaKey) { e.preventDefault(); return; }
        if (e.shiftKey || isPhone()) {   // 폰에는 Shift 가 없으니 폰 화면에서는 그냥 Enter 가 줄바꿈
          if (!canEdit() || el.readOnly) return;
          e.preventDefault();
          if (el.maxLength > 0 && el.value.length - (el.selectionEnd - el.selectionStart) >= el.maxLength) return;
          el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end');
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        dir = 1;
      }
      if (!dir) return;
      e.preventDefault();
      let tr = el.closest('tr');
      tr = dir > 0 ? tr.nextElementSibling : tr.previousElementSibling;
      const next = tr && tr.querySelector(`textarea[data-k="${el.dataset.k}"]`);
      if (next) focusCell(next);
    });

    applyEditable();      // 처음 그리기 (관리자 모드이고 이미 받아 둔 내용이 있으면 최신 내용이 올 때까지는 읽기만)
    load();
  }

  function unmount() {
    flushAll();
    cancelLongPress();
    closeCtx();
    teardownPop();
    teardownSortTop();
    zoomRefresh = null;
    cleanups.forEach((fn) => fn());
    cleanups = [];
    clearTimeout(noticeTimer);
    root = null;
    fresh = false;
    foldOpen.ink = foldOpen.pen = false;           // 접은글은 이 화면을 떠나면 다시 닫힘
    if (loadState === 'error') loadState = 'idle';
    showStatus();
  }

  const onMode = () => {
    if (!root) return;
    if (isAdminMode()) {
      INKFB.db().catch(() => {});
      if (cfg.publicDoc && !fresh) { if (loadState !== 'loading') loadState = 'idle'; load(); }   // 일반 모드로 열어 둔 위시: 관리자로 최신 내용을 다시 받아야 고칠 수 있음
    } else {
      fresh = false;
      if (loadState === 'error') { loadState = 'idle'; load(); }       // 관리자로 시작했다가 로그인이 풀려 있어 못 받았으면 일반 모드(공개 읽기)로 다시 받음
    }
    applyEditable();
  };
  const syncZoom = () => { if (zoomRefresh) zoomRefresh(); };   // [기타] 표: 잉팔잉사 표의 배율이 바뀌었을 때 (ink-owned.js 가 부름)
  return { mount, unmount, onMode, syncZoom };
}

  window.INKVENTORY_VIEWS = window.INKVENTORY_VIEWS || {};

  // WISH > 잉크 (#/wish-ink), WISH > 만년필 (#/wish-pen). 예전 주소 #/wish 는 app.js 가 #/wish-ink 로 보낸다.
  const wish = createListView({
    route: 'wish', ariaLabel: '위시 표', publicDoc: true, importFile: true, sort: 'text', zoomNote: true,
    sortTitle: '가나다순으로 정렬 (회색 행은 맨 아래)',
    tabs: [
      { id: 'ink', label: '잉크', field: 'wishInk', foldLabel: '득잉 성공', empty: '등록된 위시 잉크가 없습니다.', ids: true, exchSync: true, cols: [
        { k: 'brand', label: '브랜드명', w: 40, max: 100 },
        { k: 'name', label: '잉크명', w: 60, max: 100 },
        { k: 'exch', label: '교환 희망', w: 22, toggle: true, adminOnly: true },      // 켜면 잉팔잉사의 교환 표에 이 행(브랜드·잉크명)이 생김 (js/views/ink-notice.js wishToExchange)
        { k: 'buy', label: '구매도 가능', w: 24, toggle: true, adminOnly: true },     // 켜면 그 교환 행의 비고에 '구매도 가능' 이 적히고 교환 창에서는 지울 수 없음
      ] },
      { id: 'pen', label: '만년필', field: 'wishPens', foldLabel: '득펜 성공', empty: '등록된 위시 만년필이 없습니다.', cols: [
        { k: 'name', label: '제품명', w: 100, max: 100 },
      ] },
    ],
  });
  window.INKVENTORY_VIEWS['wish-ink'] = { mount: (c) => wish.mount(c, 'ink'), unmount: wish.unmount, onMode: wish.onMode };
  window.INKVENTORY_VIEWS['wish-pen'] = { mount: (c) => wish.mount(c, 'pen'), unmount: wish.unmount, onMode: wish.onMode };

  // ARRIVALS > 잉크 (#/arrivals-ink), 만년필 (#/arrivals-pen): 얻은 잉크·만년필과 얻은 날짜
  const arrivals = createListView({
    route: 'arrivals', ariaLabel: '얻은 목록 표', importFile: true, sort: 'date', flags: ['bold'],
    wide: true, naturalWidth: 860, zoomNote: true,   // 데스크톱에서는 보유 잉크 표처럼 넓게, 폰에서는 표 전체가 보이는 배율로 시작, 표 위에 확대·축소 안내
    sortTitle: '얻은 날짜순으로 정렬 (오래된 것이 위)',
    tabs: [
      { id: 'ink', label: '잉크', field: 'arrivalsInk', empty: '아직 적은 잉크가 없습니다.', cols: [
        { k: 'date', label: '얻은 날짜', w: 17.1, max: 20 },       // 너비(%): 브랜드명은 이전의 60%, 구매처는 이전의 80% (남는 너비는 날짜·잉크명이 나눠 가짐)
        { k: 'brand', label: '브랜드명', w: 13.2, max: 300 },
        { k: 'name', label: '잉크명', w: 53.7, max: 800 },
        { k: 'place', label: '구매처', w: 16, max: 200 },
      ] },
      { id: 'pen', label: '만년필', field: 'arrivalsPens', empty: '아직 적은 만년필이 없습니다.', cols: [
        { k: 'date', label: '얻은 날짜', w: 17, max: 20 },
        { k: 'name', label: '제품명', w: 48.9, max: 400 },
        { k: 'price', label: '구매 가격', w: 14.9, max: 40 },
        { k: 'place', label: '구매처', w: 19.2, max: 200 },     // 구매처는 이전(24%)의 80%
      ] },
    ],
  });
  window.INKVENTORY_VIEWS['arrivals-ink'] = { mount: (c) => arrivals.mount(c, 'ink'), unmount: arrivals.unmount, onMode: arrivals.onMode };
  window.INKVENTORY_VIEWS['arrivals-pen'] = { mount: (c) => arrivals.mount(c, 'pen'), unmount: arrivals.unmount, onMode: arrivals.onMode };

  // OWN > 만년필 (#/pen-owned): 보유 만년필 한 표 (탭 없음). 일반 모드에서도 보이고, 가격 열은 관리자 모드에서만 보인다.
  // 회색·채우기 핸들은 없고, 굵게는 제작사 / 제품명 열에만 적용된다. 행 번호(id)가 있고, 가격은 관리자 전용 문서에 { 행 번호: 가격 } 으로 따로 저장한다.
  const pens = createListView({
    route: 'pen-owned', ariaLabel: '보유 만년필 표', publicDoc: true, rowIds: true, importFile: true, sort: 'text', flags: ['bold'], boldFirstOnly: true, noFill: true,
    wide: true, naturalWidth: 760, zoomNote: true,
    sortTitle: '가나다순으로 정렬',
    tabs: [
      { id: 'pen', label: '만년필', field: 'ownPens', privField: 'ownPensPrice', empty: '등록된 만년필이 없습니다.', cols: [
        { k: 'name', label: '제작사 / 제품명', w: 56, max: 200 },
        { k: 'nib', label: '촉', w: 8, max: 40 },
        { k: 'price', label: '가격', w: 8, max: 40, adminOnly: true, priv: true },
        { k: 'note', label: '비고', w: 28, max: 300 },
      ] },
    ],
  });
  window.INKVENTORY_VIEWS['pen-owned'] = { mount: (c) => pens.mount(c, 'pen'), unmount: pens.unmount, onMode: pens.onMode };

  // 잉팔잉사 화면 왼쪽의 [기타] 표 (한 열). 따로 주소가 없고, 잉팔잉사 화면(ink-owned.js)이 자기 왼쪽 칸에 끼워 넣는다. 회색·굵게·정렬 없이 글자 입력, 행 추가·삭제, 끌어서 채우기만.
  const etc = createListView({
    route: 'ink-sale', ariaLabel: '기타 표', publicDoc: true, sharedDoc: true, flags: [], noSort: true, naturalWidth: 310, followZoom: true,
    tabs: [
      { id: 'ink', label: '기타', field: 'tradeEtc', empty: '', cols: [
        { k: 'text', label: '기타', w: 190, max: 300 },          // 너비(px 비율): 표 전체 310px = 기타 190 + 개수 56 + 가격 64 (css/style.css 의 .etc-area)
        { k: 'count', label: '개수', w: 56, max: 20 },
        { k: 'price', label: '가격', w: 64, max: 20 },
      ] },
    ],
  });
  window.INKVENTORY_ETC = etc;
})();
