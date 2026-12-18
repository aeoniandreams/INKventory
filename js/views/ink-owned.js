// 보유 잉크 표: 브랜드 / 잉크명 / 본병·소분 / 발색 / 잔량 / 비고 / 소분 가능(알약 스위치) / 잉팔잉사(예전 소분 가능 개수) / 가격 (처음 270행, 행 사이에 추가 가능)
//  - 관리자 모드: 옆으로 접은글 [잉팔잉사]. 접힘(기본) = 비고까지 보임, 펼침 = 소분 가능 · 잉팔잉사 · 가격이 보이고 비고는 숨음.
//  - 소분 가능 스위치: 켜짐 = 소분 가능(남색), 꺼짐 = 회색. 새 행은 켜짐, 본병/소분에서 소분을 고르면 자동으로 꺼짐. 공개 문서 rows[id].canPortion (없으면 소분 행은 꺼짐, 그 밖은 켜짐)
//  - 잔량 막대: 10칸. 칸을 누르면 그 칸과 왼쪽 칸이 모두 채워진다. 같은 칸을 다시 누르면 0.
//    화면이 넓어지면 잔량 열만 늘어나고 막대도 같이 길어진다(칸 폭은 항상 정수 px).
//  - 글자 칸: 관리자 모드에서 바로 입력.
//  - 본병/소분 칸: 클릭하면 드롭다운. "소분"을 고른 행의 소분 가능·가격 칸은 대각선이 그어지고 입력할 수 없다.
//  - 행과 행 사이에 마우스를 두면 나타나는 아이콘으로 그 자리에 빈 행을 추가.
//  - 잔량 칸의 막대(병)는 우클릭(폰은 길게 누르기) 메뉴로 추가·삭제한다.
//  - 칸을 선택하면 오른쪽 아래 꼭짓점에 작은 원(채우기 핸들)이 나타나고, 아래로 끌면 같은 내용이 채워진다. (잔량 칸 제외)
//  - 모든 변경은 자동 저장. 수정은 관리자 모드에서만 가능.
//    (화면에서 막는 것은 편의일 뿐, 실제 쓰기 권한은 Firestore 보안 규칙이 서버에서 막는다.)
//
// 저장 구조 (문서 둘):
//  ① 공개 문서 inventory/inkOwned — 누구나 읽을 수 있음
//     { order: ["0","1",...,"n8x2k1ab",...],            ← 행 순서 (행 id 목록)
//       rows:  { "<행 id>": { brand, name, kind, note, pearl, hasPortions } } }
//  ② 관리자 전용 문서 inventory/inkPrivate — 읽기·쓰기 모두 관리자만 (일반 모드에서는 아예 불러오지 않음)
//     { rows: { "<행 id>": { levels:[막대별 잔량], price, portions } },
//       soldLog: [{ t: 때(ms), i: [{ b: 브랜드, n: 잉크명 }, ...] }, ...]   ← 잉팔잉사 알림(bell): 개수 칸을 비운 잉크 = 판매 완료. 새로고침·화면 이동·탭 전환 때 그 사이에 비운 잉크를 세어 알림 하나로 묶음. 5일이 지난 알림은 지움
//       soldSeen: 알림 창을 마지막으로 본 때(ms) }                ← 이보다 새로운 알림이 있으면 bell 에 점
//   - hasPortions 는 "소분 가능 개수가 적혀 있는지"만 알려 주는 공개 표시. 일반 모드는 이것으로 O 를 그린다.
//   - 공개 문서에 혹시 level / price / portions 가 들어 있어도 읽을 때 무시한다(비공개 값은 ② 에서만 읽는다).
//   - 행마다 바뀌지 않는 id 를 가진다. 중간에 행을 끼워 넣어도 다른 행의 데이터는 건드리지 않고 order 만 바뀐다.
//   - order 가 없는 예전 데이터는 id "0"~"269" 순서로 본다.
(() => {
  'use strict';

  const DEFAULT_ROWS = 270;
  const MAX_ROWS = 600;                          // 문서 하나(1MiB 제한)에 안전하게 담기 위한 상한
  const STEPS = 10;
  const DOC_PATH = ['inventory', 'inkOwned'];            // 공개 문서
  const PRIVATE_PATH = ['inventory', 'inkPrivate'];      // 관리자 전용 문서
  const PRIVATE_FIELDS = ['levels'];   // 관리자 전용 문서에만 저장하는 필드 (예전 level 도 여기로 옮김). 가격·소분 가능은 잉팔잉사에서 보여 주려고 공개 문서로 옮김(2026-11)
  const PUBLIC_MOVED = ['price', 'portions'];   // 예전에 관리자 전용 문서에 있던 값 → 관리자가 들어오면 공개 문서로 자동 이전 (migratePublicFields)
  const LEGACY_PRIVATE = ['level', ...PRIVATE_FIELDS];
  const SAVE_DELAY = 600;                       // 입력을 멈추고 이 시간(ms)이 지나면 저장
  const RETRY_DELAY = 5000;

  // width 는 기본 너비. 잔량 열만 화면이 넓으면 늘어난다(width 는 그때의 최소값).
  const COLUMNS = [
    { key: 'brand',    label: '브랜드',          width: 180, max: 100 },
    { key: 'name',     label: '잉크명',          width: 260, max: 100, pearlToggle: true },   // 펄 잉크는 셀을 연한 파랑으로 칠함
    { key: 'kind',     label: '본병/소분',       width: 128, pick: true },   // 클릭하면 드롭다운
    { key: 'swatch',   label: '발색',            width: 64 },                // 잉크 발색 사진이 들어가는 원 (img/swatch/ 의 사진)
    { key: 'level',    label: '잔량',            width: 205 },               // 막대 180px + 좌우 여백 12px씩 + 오른쪽 선 1px
    { key: 'note',     label: '비고',            width: 215, max: 300 },          // 접은글을 펼치면 사라지는 열: 펼쳤을 때 나타나는 세 열(84+67+64)의 폭 합과 같게 둠
    { key: 'canPortion', label: '소분 가능', width: 84, toggle: true },              // 알약 모양 스위치 (켜짐 = 소분 가능). 글자 칸이 아니라서 공개 문서의 canPortion(true/false)로 저장
    { key: 'portions', label: '잉팔잉사 (5ml)', width: 67, max: 20, lockable: true },     // 예전 '소분 가능 (5ml)' 열(개수). 보유 잉크·잉팔잉사 화면 모두 같은 제목
    { key: 'price',    label: '가격',            width: 64, max: 50, lockable: true },      // 숫자 네 자리가 딱 맞는 너비
    // CHECKLIST MODE(관리자 전용)에서만 보이는 체크박스 열 두 개. 열 이름은 관리자가 고칠 수 있다 (ckNames)
    { key: 'check',    label: 'CHECK1',          width: 84, checkbox: 1 },
    { key: 'check2',   label: 'CHECK2',          width: 84, checkbox: 2 },
  ];
  // CHECKLIST MODE 가 켜지면 이 열만 보인다 (잉팔잉사에는 소분 가능 열이 없다). 나머지 열 숨기기는 CSS html[data-checklist]
  const CK_COLS = ['brand', 'name', 'kind', 'swatch', 'level', 'canPortion', 'portions', 'check', 'check2'];   // portions = 보유 잉크의 [잉팔잉사 (5ml)] 열 / 잉팔잉사의 [개수 (5ml)] 열
  const ckOn = () => !!(window.INKCHECK && window.INKCHECK.on());
  const colLabel = (c) => (c.key === 'portions' && variant === 'trade' ? '개수 (5ml)' : c.label);   // 잉팔잉사 화면에서는 개수를 뜻하는 '개수 (5ml)'
  // 보유 잉크 관리자 모드의 옆으로 접은글 [잉팔잉사]: 접힌 상태에서는 소분 가능·잉팔잉사·가격 열이 숨고, 펼치면 이 세 열이 보이고 비고 열이 숨는다.
  const FOLD_HIDDEN_CLOSED = ['canPortion', 'portions', 'price'];
  const FOLD_HIDDEN_OPEN = ['note'];
  let foldOpen = true;          // 접은글: true = 소분 가능·잉팔잉사·가격 열 보임 (화면에 들어올 때마다 이 상태로 시작), false = 비고 열 보임
  const ownedAdminW = (open) => COLUMNS.reduce((sum, c) => sum + ((open ? FOLD_HIDDEN_OPEN : FOLD_HIDDEN_CLOSED).includes(c.key) || c.checkbox ? 0 : c.width), 0);
  const LEVEL_COL = COLUMNS.findIndex((c) => c.key === 'level');
  const BAR_MIN = 180;        // 막대 최소 길이(px). 항상 10의 배수
  const BAR_MIN_DESKTOP = 140; // 데스크톱 관리자 배치: 브랜드 열을 40px 넓힌 만큼 잔량 열이 좁아져 막대 최소 길이도 40px 줄임
  const MAX_BARS = 6;         // 한 칸에 둘 수 있는 막대(병) 수의 안전 상한. 보통은 3개 이내
  // 일반 모드 배치: 가격 열은 없애고, 잔량 열은 내용 없이 펄 칸 색으로 채운다. 소분 가능 열은 좁게(O 표시만). (CSS html[data-layout="normal"])
  const TRADE_ADMIN_W = COLUMNS.reduce((sum, c) => sum + (c.key === 'kind' || c.key === 'level' || c.key === 'canPortion' || c.checkbox ? 0 : c.width), 0);   // 잉팔잉사 관리자 배치의 표 너비 (가격 열 포함)
  const NORMAL_PORTIONS_W = 72;   // 일반 모드의 잉팔잉사(O 표시) 열 너비
  const HIDDEN_IN_NORMAL = ['price', 'kind', 'level', 'portions', 'check', 'check2'];   // 일반 모드에서 없애는 열 (잉팔잉사 열 대신 소분 가능 열이 O 표시로 보인다)
  // CHECKLIST MODE 의 표 너비: 열이 많아도 데스크톱에서 CHECK 열까지 한 화면에 들어오게 잉크명·체크 열을 좁히고, 데스크톱에서는 잔량 열도 막대 최소 길이(BAR_MIN_DESKTOP)만큼만 (CSS html[data-checklist] col.col-name / col-check 와 같은 값)
  const BAR_MIN_CK = 50;   // CHECKLIST MODE(데스크톱)에서 열이 늘어 자리가 모자라면 잔량 열(막대)이 이 길이까지 줄어든다 (막대 한 칸 5px). 줄이는 일은 잔량 열이 맡는다: 남는 너비를 가져가는 열이 잔량 열뿐이라서
  const CK_W = { name: 190, kind: 112, check: 72, check2: 72 };
  // 잔량 열은 데스크톱 보유 잉크에서 +40: 브랜드 열이 CSS 로 220px 라서 JS 의 180px 보다 40px 넓다
  const ckColW = (c) => (c.key === 'level' && window.matchMedia('(min-width: 801px)').matches ? BAR_MIN_CK + 25 + (variant === 'trade' ? 0 : 40) : CK_W[c.key] || c.width);
  const ckW = () => COLUMNS.reduce((sum, c) => sum + (CK_COLS.includes(c.key) && !((c.key === 'canPortion' || c.key === 'level' || c.key === 'kind') && variant === 'trade') ? ckColW(c) : 0), 0);   // CHECKLIST MODE 의 표 너비
  const adminW = () => (ckOn() ? ckW() : variant === 'trade' ? TRADE_ADMIN_W : ownedAdminW(foldOpen));   // 지금 화면의 관리자 배치 표 너비 (접은글을 펼치면, 또는 CHECKLIST MODE 를 켜면 달라짐)
  const NORMAL_W = COLUMNS.reduce((sum, c) => sum + (HIDDEN_IN_NORMAL.includes(c.key) ? 0 : c.key === 'canPortion' ? NORMAL_PORTIONS_W : c.width), 0);
  // 잉팔잉사의 일반 모드 배치: 관리자 모드와 같은 열·같은 너비
  const NORMAL_TRADE_W = TRADE_ADMIN_W;   // 잉팔잉사는 일반 모드와 관리자 모드가 똑같이 보인다(소분 가능은 O 가 아니라 개수)
  const normalTableW = () => (variant === 'trade' ? NORMAL_TRADE_W : NORMAL_W);   // 지금 화면의 일반 모드 표 너비

  // 본병/소분 드롭다운 선택지 (저장되는 값은 보이는 글자 그대로)
  const KIND_OPTIONS = [
    '소분 (5ml)', '소분 (10ml)', '소분 (15ml)', '소분 (20ml)',
    '본병 (15ml)', '본병 (20ml)', '본병 (25ml)', '본병 (30ml)', '본병 (38ml)', '본병 (50ml)', '본병 (65ml)', '본병 (80ml)',
  ];

  // 발색 색 분류: 한 행에 여러 색을 지정할 수 있고(data[id].colors = ['blue','navy'] 처럼 키 배열), 5×3 칸에 이 순서로 놓는다 (14개 + 필터 메뉴에만 있는 '색 미분류' = 15칸을 꽉 채움; 색 분류 창은 마지막 한 칸이 비어 있음).
  const COLOR_OPTIONS = [
    { k: 'red',    n: '빨강', c: '#e53935' }, { k: 'orange', n: '주황', c: '#fb8c00' }, { k: 'yellow', n: '노랑', c: '#fdd835' }, { k: 'lime',   n: '연두', c: '#a4d233' }, { k: 'green',  n: '초록', c: '#3a9458' },
    { k: 'teal',   n: '청록', c: '#1fa39e' }, { k: 'blue',   n: '하늘', c: '#42a5f5' }, { k: 'navy',   n: '파랑', c: '#3f5bd9' }, { k: 'indigo', n: '청보라', c: '#6a4bc8' }, { k: 'purple', n: '보라', c: '#8e24aa' },
    { k: 'pink',   n: '분홍', c: '#f48fb1' }, { k: 'brown',  n: '갈색', c: '#94705f' }, { k: 'gray',   n: '회색', c: '#9e9e9e' }, { k: 'black',  n: '검정', c: '#212121' },
  ];
  // 저장되는 값은 키(k)라서, 이름을 바꿔도 이미 분류해 둔 데이터는 그대로 따라온다. 주의: 키 'blue' 는 지금 '하늘', 키 'navy' 는 지금 '파랑' 원이다 (2026-11 이름·색을 바꿈).
  const COLOR_KEYS = COLOR_OPTIONS.map((o) => o.k);

  // ── 상태 ────────────────────────────────
  const defaultOrder = () => Array.from({ length: DEFAULT_ROWS }, (_, i) => String(i));
  let order = defaultOrder();   // 화면에 보이는 행 순서 (행 id)
  const data = {};              // 행 id → { 필드: 값 }
  let loadState = 'idle';       // idle | loading | ready | error
  // 관리자 전용 데이터(잔량·가격·소분 가능 개수): 관리자 모드에서만 불러온다
  let privState = 'idle';       // idle | loading | ready | error
  let privData = null;          // 관리자 전용 문서 내용 { rows: {...}, soldLog, soldSeen }
  const SOLD_MAX = 50;          // 판매 완료 알림(묶음) 개수 상한 (안전장치)
  const SOLD_KEEP_MS = 5 * 86400000;   // 알림은 5일 동안만 보관
  const SOLD_LS = 'inkventory.soldPending';   // 아직 서버에 저장되지 않은 알림의 보관 (새로고침 중에 저장이 끊겨도 다음에 들어와서 저장)
  let soldLog = [];             // 판매 완료 알림 [{ t, i: [{ b, n }] }] (오래된 것이 앞)
  let soldSeen = 0;             // 알림 창을 마지막으로 연 때(ms)
  let soldNew = [];             // 아직 서버에 저장되지 않은 알림 묶음
  const soldProbe = new Map();  // 이번 방문(마지막 세기 이후)에 개수를 고친 행: id → 고치기 전에 개수가 적혀 있었는지
  let root = null;              // 현재 화면 컨테이너
  // 같은 표 코드를 두 화면이 나눠 쓴다. 'owned' = 보유 잉크(전체), 'trade' = 잉팔잉사(소분 가능이 적힌 행만, 같은 데이터를 그대로 보여 줌)
  let variant = 'owned';
  let exchangeRows = [];        // 잉팔잉사 알림창의 '교환' 표 (공개 문서의 exchangeRows: [{brand,name,note}])
  let saleNotice = null;        // 잉팔잉사 알림글 (공개 문서의 saleNotice 필드, 안전한 HTML). 없으면(null) 기본 글
  const isTrade = () => variant === 'trade';
  // 지금 화면에 나오는 행 id (순서대로). 잉팔잉사는 소분 가능이 적혀 있는 행만.
  // 보유 잉크의 본병/소분 필터 ('' = 전체, '본병' / '소분'): 제목 줄의 본병/소분 칸 chevron 으로 고른다. 관리자 모드(본병/소분 열이 보일 때)에서만 적용되고, 화면에 다시 들어오면 전체로 돌아온다.
  let kindFilter = '';
  const kindFilterOn = () => !isTrade() && !!kindFilter && isAdminMode();
  // 발색 색 필터 ('' = 전체, 색 키, 또는 COLOR_NONE = 색을 하나도 고르지 않은 행만): 제목 줄의 발색 칸 chevron 으로 고른다. 본병/소분 필터와 같이 켜면 둘 다 맞는 행만 나온다.
  const COLOR_NONE = '__none';
  let colorFilter = '';
  const colorFilterOn = () => !isTrade() && !!colorFilter;   // 일반 모드에서도 쓴다 (색 분류를 고치는 것만 관리자 모드)
  // 검색 ('ink search' 칸): 브랜드·잉크명·비고 글자에 입력한 단어가 모두 들어 있는 행만 보인다 (공백으로 나눈 단어 모두, 대소문자 무시). 보유 잉크에서만, 일반·관리자 모드 모두. 화면에 다시 들어오면 비워진다.
  // 검색은 다른 필터(본병/소분·색)와 무관하게 전체 행에서 찾는다 (검색어가 있는 동안은 그 필터들이 꺼진 것처럼 동작하고, 검색어를 지우면 다시 적용). 켜져 있는 동안에는 행 추가를 쓰지 않는다.
  let searchQuery = '';
  const searchTokens = () => searchQuery.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  const searchOn = () => !isTrade() && searchTokens().length > 0;
  const searchHit = (id, toks) => {
    const d = data[id] || {};
    const text = [d.brand, d.name, d.note].map((v) => String(v || '')).join(' ').normalize('NFC').toLowerCase();
    return toks.every((t) => text.includes(t));
  };
  const anyFilterOn = () => kindFilterOn() || colorFilterOn() || searchOn();
  const colorsOf = (id) => { const v = data[id] && data[id].colors; return Array.isArray(v) ? v.filter((k) => COLOR_KEYS.includes(k)) : []; };
  const shownIds = () => {
    if (isTrade()) return order.filter((id) => data[id] && data[id].hasPortions);
    if (!anyFilterOn()) return order;
    if (searchOn()) { const toks = searchTokens(); return order.filter((id) => searchHit(id, toks)); }
    return order.filter((id) => (!kindFilterOn() || String((data[id] && data[id].kind) || '').startsWith(kindFilter))
      && (!colorFilterOn() || (colorFilter === COLOR_NONE ? colorsOf(id).length === 0 : colorsOf(id).includes(colorFilter))));
  };
  const pending = new Map();    // 아직 저장 안 된 변경. 키: "id|필드" 또는 "@order"
  let saveTimer = null;
  let saving = false;
  let saveStatus = '';          // '' | saving | saved | error | denied

  const isAdminMode = () => document.documentElement.dataset.mode === 'admin';
  const canEdit = () => isAdminMode() && loadState === 'ready' && privState === 'ready' && !ckOn();   // CHECKLIST MODE 에서는 표를 고칠 수 없다 (체크박스만)
  // 잔량 막대: 평소엔 고칠 수 있을 때, CHECKLIST MODE 에서는 (표의 나머지는 못 고치지만) 보유 잉크의 막대만 고칠 수 있다
  const canBars = () => canEdit() || (ckOn() && canCheck() && !isTrade());
  // CHECKLIST MODE 에서도 고칠 수 있는 글자 칸: 잉팔잉사(보유 잉크) / 개수(잉팔잉사) 열만
  const CK_EDIT_COLS = ['portions'];
  const canCell = (key) => (canEdit() ? columnEditable(key) : ckOn() && canCheck() && CK_EDIT_COLS.includes(key));
  const canCheck = () => isAdminMode() && loadState === 'ready' && privState === 'ready';          // 체크박스·열 이름은 관리자 전용 데이터가 도착한 뒤에

  // ── CHECKLIST MODE (관리자 전용) ──
  // 체크한 행 id 목록과 CHECK 열 이름은 관리자 전용 문서 inkPrivate.checklist = { name, checked: [행 id, ...] } 에 저장한다 (일반 모드에서는 불러오지도 않는다).
  // 체크 상태는 통째로(배열 전체) 저장하므로, 나중에 저장한 기기의 내용이 남는다.
  const CK_NAME_DEFAULTS = ['CHECK1', 'CHECK2'];   // 체크박스 열 두 개의 처음 이름
  const CK_NAME_MAX = 12;
  let ckChecked = [new Set(), new Set()];
  let ckNames = CK_NAME_DEFAULTS.slice();
  const cleanCkName = (v, i) => {
    const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, CK_NAME_MAX);
    return !t || (i === 0 && t === 'CHECK') ? CK_NAME_DEFAULTS[i] : t;   // 예전에 열이 하나였을 때의 처음 이름 CHECK 는 CHECK1 로
  };
  const idSet = (v) => new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  function loadChecklist() {
    const c = (privData && privData.checklist) || {};
    ckChecked = [idSet(c.checked), idSet(c.checked2)];
    ckNames = [cleanCkName(c.name, 0), cleanCkName(c.name2, 1)];
  }
  function resetChecklistState() { ckChecked = [new Set(), new Set()]; ckNames = CK_NAME_DEFAULTS.slice(); }
  function queueCheck() {
    pending.set('@check', { check: true });
    setStatus('saving');
    scheduleFlush(SAVE_DELAY);
  }
  function syncCheck(tr) {
    tr.querySelectorAll('.chk').forEach((b) => {
      b.checked = ckChecked[Number(b.dataset.ck)].has(tr.dataset.id);
      b.disabled = !canCheck();
    });
  }
  function syncCheckHead() {
    if (!root) return;
    root.querySelectorAll('.ck-name').forEach((i) => {
      if (document.activeElement !== i) i.value = ckNames[Number(i.dataset.ck)];
      i.readOnly = !canCheck();
    });
    if (ckResetBtn) ckResetBtn.hidden = !(ckOn() && canCheck());
    if (ckResetBtn && ckResetBtn.hidden) closeCkMenu(false);
  }
  function resetChecks(which) {   // which: 0 = 첫째 열, 1 = 둘째 열, 'all' = 둘 다
    const cols = which === 'all' ? [0, 1] : [which];
    if (!canCheck() || !cols.some((k) => ckChecked[k].size)) return;
    const what = which === 'all' ? '모든 체크박스 열' : `"${ckNames[which]}" 열`;
    if (!window.confirm(`${what}의 체크를 모두 해제할까요?`)) return;
    cols.forEach((k) => ckChecked[k].clear());
    if (root) root.querySelectorAll('.chk').forEach((b) => { if (cols.includes(Number(b.dataset.ck))) b.checked = false; });
    queueCheck();
  }
  const hasText = (v) => { const s = String(v == null ? '' : v).trim(); return !!s && s !== '0'; };
  const esc = (s) => String(s).replace(/[&"'<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ── 저장 상태 표시 (상단 바) ────────────
  const STATUS_TEXT = {
    saving: '저장 중…',
    saved: '저장됨',
    error: '저장 실패 · 다시 시도 중',
    denied: '저장 권한이 없습니다',
  };

  function showStatus() {
    const el = document.getElementById('saveStatus');
    if (!el) return;
    const visible = !!root && isAdminMode() && !!saveStatus;
    el.hidden = !visible;
    el.textContent = STATUS_TEXT[saveStatus] || '';
    el.dataset.state = saveStatus;
  }

  function setStatus(s) { saveStatus = s; showStatus(); }

  // ── 저장 ────────────────────────────────
  function queueSave(id, field, value) {
    if (field === 'portions' && isTrade() && !soldProbe.has(id)) soldProbe.set(id, hasText((data[id] || {}).portions));   // 잉팔잉사에서 개수를 고치기 전 모습 (비웠는지는 저장할 때 최종 모습으로 판단)
    (data[id] = data[id] || {})[field] = value;
    pending.set(id + '|' + field, { id, field, value });
    if (field === 'portions') {   // 개수 자체는 관리자 전용, "적혀 있는지"만 공개 표시(hasPortions)로 함께 저장
      data[id].hasPortions = hasText(value);
      pending.set(id + '|hasPortions', { id, field: 'hasPortions', value: data[id].hasPortions });
    }
    setStatus('saving');
    if (field === 'kind' || field === 'name' || field === 'pearl') emitStats();   // 사이드바 개수 갱신
    scheduleFlush(field === 'level' || field === 'levels' ? 0 : SAVE_DELAY);
  }

  function queueOrder() {
    pending.set('@order', { order: order.slice() });
    setStatus('saving');
    scheduleFlush(0);
  }

  function queueExchange(rows) {
    exchangeRows = rows;
    pending.set('@exchange', { exchange: rows });
    setStatus('saving');
    scheduleFlush(0);
  }

  function queueNotice(html) {
    saleNotice = html;
    pending.set('@notice', { notice: html });
    setStatus('saving');
    scheduleFlush(0);
  }

  function scheduleFlush(delay) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, delay);
  }

  async function flush() {
    clearTimeout(saveTimer);
    if (saving || !pending.size) return;
    saving = true;
    setStatus('saving');
    const batch = [...pending.entries()];
    try {
      const { db, doc, getDoc, setDoc, deleteField } = await INKFB.withTimeout(INKFB.db());
      // 공개 문서와 관리자 전용 문서로 나눠서 저장
      const pub = {};
      const priv = {};
      const privDel = {};   // 공개 문서로 옮긴 뒤에 관리자 전용 문서에서 지울 예전 값 (공개 저장이 성공한 다음에만 지움)
      const privTop = {};   // 관리자 전용 문서의 맨 위 필드 (판매 완료 알림)
      batch.forEach(([, e]) => {
        if (e.check) { privTop.checklist = { name: ckNames[0], name2: ckNames[1], checked: [...ckChecked[0]].filter((id) => data[id]), checked2: [...ckChecked[1]].filter((id) => data[id]) }; return; }   // CHECKLIST MODE: 저장하는 순간의 체크 목록·열 이름 (지워진 행은 뺌)
        if (e.sold) return;   // 판매 완료 알림은 아래에서 서버의 최신 목록과 합쳐서 저장
        if (e.soldSeen !== undefined) { privTop.soldSeen = e.soldSeen; return; }
        if (e.order) { pub.order = e.order; return; }
        if (e.notice !== undefined) { pub.saleNotice = e.notice; return; }
        if (e.exchange !== undefined) { pub.exchangeRows = e.exchange; return; }
        if (e.pdel) { (privDel[e.pdel] = privDel[e.pdel] || {})[e.field] = deleteField(); return; }
        if (e.del) { (pub.rows = pub.rows || {})[e.del] = deleteField(); priv[e.del] = deleteField(); return; }   // 행 삭제: 공개·관리자 전용 문서에서 모두 지움
        const target = PRIVATE_FIELDS.includes(e.field) ? priv : (pub.rows = pub.rows || {});
        (target[e.id] = target[e.id] || {})[e.field] = e.value;
      });
      let soldSent = null;
      if (batch.some(([, e]) => e.sold)) {   // 서버의 최신 알림 목록과 합쳐서 저장 (다른 기기에서 쌓은 알림을 덮어쓰지 않게)
        const sentNew = soldNew.slice();
        const snap = await INKFB.withTimeout(getDoc(doc(db, ...PRIVATE_PATH)));
        const merged = mergeSold(snap.exists() ? cleanSoldLog(snap.data().soldLog) : [], sentNew);
        privTop.soldLog = merged;
        soldSent = { merged, ts: sentNew.map((g) => g.t) };
      }
      // 교환 표 저장: 위시 잉크 표와 이어진 행(wid)이 있거나 위시에 교환 희망이 켜진 행이 있으면 위시 쪽도 맞춘다 (브랜드·잉크명, 교환 표에서 지운 행은 위시의 교환 희망 끔, 구매도 가능 문구)
      if (pub.exchangeRows !== undefined && window.INKNOTICE) {
        const snap = await INKFB.withTimeout(getDoc(doc(db, ...DOC_PATH)));
        const res = window.INKNOTICE.exchangeToWish(snap.exists() ? snap.data().wishInk : [], pub.exchangeRows);
        pub.exchangeRows = res.ex;
        if (res.changed) pub.wishInk = res.wish;
      }
      const jobs = [];
      if (pub.order || pub.rows || pub.saleNotice !== undefined || pub.exchangeRows !== undefined) jobs.push(setDoc(doc(db, ...DOC_PATH), pub, { merge: true }));
      if (Object.keys(priv).length || Object.keys(privTop).length) jobs.push(setDoc(doc(db, ...PRIVATE_PATH), Object.assign({}, Object.keys(priv).length ? { rows: priv } : {}, privTop), { merge: true }));
      await INKFB.withTimeout(Promise.all(jobs));          // 네트워크가 멈춰도 "저장 중…" 에서 영영 기다리지 않게 (시간이 지나면 실패로 보고 다시 시도)
      if (Object.keys(privDel).length) await INKFB.withTimeout(setDoc(doc(db, ...PRIVATE_PATH), { rows: privDel }, { merge: true }));
      if (soldSent) {
        soldNew = soldNew.filter((g) => !soldSent.ts.includes(g.t));
        soldLsWrite(soldNew);
        soldLog = mergeSold(soldSent.merged, soldNew);
        updateBell();
      }
      batch.forEach(([k, e]) => { if (pending.get(k) === e) pending.delete(k); });
      saving = false;
      saveCache();   // 다음에 들어올 때 바로 보여 줄 최신 내용을 보관
      if (pending.size) { scheduleFlush(0); } else { setStatus('saved'); }
    } catch (err) {
      saving = false;
      if (err && err.code === 'permission-denied') { setStatus('denied'); return; } // 재시도해도 소용없음
      setStatus('error');
      scheduleFlush(RETRY_DELAY);
    }
  }

  // 닫기 전에 저장 안 된 게 있으면 즉시 저장 시도 + 경고
  window.addEventListener('beforeunload', (e) => {
    if (pending.size || saving) { flush(); e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pending.size) flush();
    else if (document.visibilityState === 'visible' && pending.size && !saving) flush();   // 폰에서 다른 앱에 갔다 오면 멈춰 있던 저장을 다시
  });
  window.addEventListener('online', () => { if (pending.size && !saving) flush(); });        // 인터넷이 다시 연결되면 바로 저장

  // ── 불러오기 (빠르게) ────────────────────
  // 1) 읽기에는 무거운 Firebase SDK 를 쓰지 않고, 공개 읽기 주소(REST)로 한 번 요청한다.
  //    index.html 이 보유 잉크 화면으로 들어오는 경우 자바스크립트가 준비되기도 전에 이 요청을 먼저 시작해 둔다(window.__inkDoc).
  // 2) 가장 최근에 받은 내용을 브라우저에 보관해 두었다가, 다시 들어오면 그 내용을 즉시 보여 주고
  //    서버의 최신 내용이 오면 바뀐 경우에만 다시 그린다. (최신 내용이 오기 전에는 수정할 수 없다)
  // SDK 는 저장(쓰기)할 때만 쓴다.
  const CACHE_KEY = 'inkventory.cache.v2';   // 공개 내용만 보관. (v1 보관본에는 잔량·가격이 들어 있어 지운다)
  try { localStorage.removeItem('inkventory.cache.v1'); } catch (err) { /* 무시 */ }
  let hydrated = false;     // 보관해 둔 내용으로 화면을 채운 적이 있음
  let shownSnapshot = '';   // 지금 화면에 반영된 내용의 요약(바뀌었는지 비교용)

  function restUrl() {
    const c = (window.INKVENTORY_CONFIG || {}).firebase || {};
    return `https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/(default)/documents/${DOC_PATH.join('/')}?key=${c.apiKey}`;
  }

  // Firestore REST 의 값 형식({stringValue: ..} 등)을 일반 값으로
  function decodeValue(v) {
    if (!v) return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
    if ('mapValue' in v) return decodeMap(v.mapValue.fields || {});
    return undefined;
  }
  function decodeMap(fields) {
    const out = {};
    Object.keys(fields).forEach((k) => { out[k] = decodeValue(fields[k]); });
    return out;
  }

  // 방금 시작한(또는 끝낸) 공개 문서 읽기. 잉팔잉사 화면의 [기타] 표(wish.js)가 같은 문서를 또 받지 않고 이 요청을 같이 쓴다.
  let recentDoc = null;     // { t: 시작한 때, p: 읽기 약속 }
  window.INKVENTORY_PUBLIC_DOC = { recent: (ms) => (recentDoc && Date.now() - recentDoc.t < ms ? recentDoc.p : null) };
  function fetchDoc() {
    const p = fetchDocNow();
    recentDoc = { t: Date.now(), p };
    return p;
  }
  async function fetchDocNow() {
    const request = () => fetch(restUrl()).then((r) => (r.status === 404 ? null : r.ok ? r.json() : Promise.reject(new Error('http ' + r.status))));
    const early = window.__inkDoc;
    window.__inkDoc = null;
    let json;
    try { json = await (early || request()); } catch (err) { json = await request(); } // 먼저 보낸 요청이 실패하면 한 번 더
    return json ? decodeMap(json.fields || {}) : {};
  }

  // 문서 내용(순서 + 행 데이터)을 상태에 반영
  function applyDoc(d) {
    saleNotice = typeof d.saleNotice === 'string' ? d.saleNotice : null;
    // 교환 표를 한 번도 저장한 적이 없으면(필드 자체가 없으면) 시트에서 옮겨 온 처음 목록을 보여 준다 (ink-notice.js EX_SEED). 저장하면 저장된 목록이 쓰인다.
    exchangeRows = window.INKNOTICE ? (d.exchangeRows === undefined ? window.INKNOTICE.defaultExchange() : window.INKNOTICE.cleanExchange(d.exchangeRows)) : [];
    const rows = d.rows || {};
    let loaded = Array.isArray(d.order) ? [...new Set(d.order.filter((x) => typeof x === 'string' && x))] : [];
    if (!loaded.length) loaded = defaultOrder();
    const known = new Set(loaded);
    Object.keys(rows).forEach((id) => { if (!known.has(id)) loaded.push(id); }); // 안전장치: 데이터가 있는데 순서에 없는 행
    order = loaded;
    Object.keys(data).forEach((id) => { delete data[id]; });
    Object.keys(rows).forEach((id) => {
      const src = rows[id] || {};
      const pub = {};
      Object.keys(src).forEach((k) => { if (!LEGACY_PRIVATE.includes(k)) pub[k] = src[k]; });   // 비공개 필드는 공개 문서에서 읽지 않는다
      pub.hasPortions = src.hasPortions === true;   // 일반 모드에서 O 를 그릴 공개 표시
      data[id] = pub;
    });
    if (privData) mergePrivate();   // 관리자 전용 값을 이미 불러왔다면 다시 합침
  }

  // 관리자 전용 문서의 값을 화면용 data 에 합친다. 관리자 모드에서만 호출됨.
  function mergePrivate() {
    const rows = (privData && privData.rows) || {};
    Object.keys(data).forEach((id) => {
      const p = rows[id] || {};
      PRIVATE_FIELDS.forEach((k) => { if (p[k] !== undefined) data[id][k] = p[k]; });
    });
  }

  // 일반 모드로 돌아가면 메모리에서도 관리자 전용 값을 지운다
  function dropPrivate() {
    privData = null;
    privState = 'idle';
    resetChecklistState();
    soldLog = [];
    soldSeen = 0;
    soldNew = [];
    soldProbe.clear();
    Object.keys(data).forEach((id) => { LEGACY_PRIVATE.forEach((k) => { delete data[id][k]; }); });
    if (root) {   // 화면에 남은 값도 지움
      /* 가격·소분 가능은 공개 데이터라 지울 것이 없음 */
      fillAll();
    }
  }

  // 가격·소분 가능은 공개 문서로 옮겼다. 관리자 전용 문서에 남아 있는 예전 값을 공개 문서로 복사하고(공개 쪽이 비어 있을 때만) 전용 문서에서는 지운다.
  // 관리자가 관리자 모드에 들어오면 자동으로 한 번 실행되고, 다음부터는 옮길 것이 없다.
  function migratePublicFields() {
    const rows = (privData && privData.rows) || {};
    let n = 0;
    Object.keys(rows).forEach((id) => {
      const d = data[id];
      if (!d || !rows[id]) return;                       // 이미 삭제된 행
      PUBLIC_MOVED.forEach((f) => {
        const v = rows[id][f];
        if (v === undefined || v === null) return;
        if (hasText(v) && !hasText(d[f])) {
          d[f] = String(v);
          pending.set(id + '|' + f, { id, field: f, value: String(v) });
          if (f === 'portions') { d.hasPortions = hasText(v); pending.set(id + '|hasPortions', { id, field: 'hasPortions', value: d.hasPortions }); }
        }
        pending.set('@pdel|' + id + '|' + f, { pdel: id, field: f });
        delete rows[id][f];
        n++;
      });
    });
    if (n) { setStatus('saving'); scheduleFlush(0); }
  }

  async function loadPrivate() {
    if (!isAdminMode() || loadState !== 'ready' || privState === 'loading' || privState === 'ready') return;
    privState = 'loading';
    try {
      const { db, doc, getDoc } = await INKFB.db();
      const snap = await getDoc(doc(db, ...PRIVATE_PATH));
      privData = snap.exists() ? snap.data() : { rows: {} };
      privState = 'ready';
      soldLog = cleanSoldLog(privData.soldLog);
      soldSeen = Number(privData.soldSeen) || 0;
      loadChecklist();
      soldNew = soldLsRead();   // 지난번에 저장이 끝나기 전에 닫혔다면 여기서 이어서 저장
      if (soldNew.length) { soldLog = mergeSold(soldLog, soldNew); pending.set('@sold', { sold: true }); setStatus('saving'); scheduleFlush(0); }
      mergePrivate();
      migratePublicFields();
      if (root) { fillAll(); applyEditable(); }
    } catch (err) {
      if ((err && err.code === 'not-signed-in') || !isAdminMode()) { privState = 'idle'; return; }   // 관리자로 시작했지만 실제로는 로그인이 풀려 있음: 곧 일반 모드로 바뀌므로 오류를 띄우지 않는다
      privState = 'error';
      showNotice('관리자 전용 데이터(잔량·가격·소분 가능)를 불러오지 못했습니다. 새로고침해 주세요.');
    }
  }

  // 공개 내용만 요약 (보관본·변경 비교용). 관리자 전용 값은 절대 넣지 않는다.
  function publicRows() {
    const out = {};
    Object.keys(data).forEach((id) => {
      const row = {};
      Object.keys(data[id]).forEach((k) => { if (!LEGACY_PRIVATE.includes(k)) row[k] = data[id][k]; });
      out[id] = row;
    });
    return out;
  }
  const snapshot = () => JSON.stringify({ order, rows: publicRows() });

  function saveCache() {
    shownSnapshot = snapshot();
    try { localStorage.setItem(CACHE_KEY, shownSnapshot); } catch (err) { /* 보관 못 해도 괜찮음 */ }
  }

  function hydrateFromCache() {
    if (hydrated || loadState === 'ready') return;
    try {
      const d = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (!d || !Array.isArray(d.order) || !d.rows || typeof d.rows !== 'object') return;
      applyDoc(d);
      hydrated = true;
      shownSnapshot = snapshot();
    } catch (err) { /* 깨진 보관본은 무시 */ }
  }

  async function load() {
    if (loadState === 'loading' || loadState === 'ready') return;
    loadState = 'loading';
    showNotice('');
    try {
      const d = await fetchDoc();
      applyDoc(d);
      loadState = 'ready';
      const fresh = snapshot();
      const changed = fresh !== shownSnapshot;
      shownSnapshot = fresh;
      saveCache();
      emitStats();
      if (root) {
        if (changed) rebuildRows();       // 처음이거나 보관본과 달라졌을 때만 다시 그림
        applyEditable();                  // (안내 카드도 여기서 다시 그림)
      }
    } catch (err) {
      loadState = 'error';
      showNotice(hydrated
        ? '최신 내용을 불러오지 못해 이전에 받아 둔 내용을 보여 드리고 있습니다. 새로고침해 주세요.'
        : '데이터를 불러오지 못했습니다. 새로고침해 주세요.');
      if (root) applyEditable();
    }
  }

  function showNotice(msg) {
    const el = root && root.querySelector('.notice');
    if (!el) return;
    el.hidden = !msg;
    el.textContent = msg;
  }

  // ── 화면 ────────────────────────────────
  // Lucide "sparkles" (펄 표시 버튼)
  const SPARKLES_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/></svg>';

  function barHtml() {
    let segs = '';
    for (let i = 1; i <= STEPS; i++) {
      segs += `<button class="seg" type="button" data-i="${i}" aria-label="잔량 ${i}/${STEPS}"></button>`;
    }
    return `<div class="bar" role="group" aria-label="잔량"><div class="track" aria-hidden="true"><i class="pv"></i><i class="fill"></i></div>${segs}</div>`;
  }

  // ── 잔량 막대 여러 개 ──
  // 저장: rows[id].levels = [막대1 잔량, 막대2 잔량, ...] (0~10). 예전 데이터(level 숫자 하나)는 첫 번째 막대로 읽는다.
  const clampLevel = (v) => Math.max(0, Math.min(STEPS, Number(v) || 0));

  function getLevels(id) {
    const d = data[id] || {};
    if (Array.isArray(d.levels) && d.levels.length) return d.levels.slice(0, MAX_BARS).map(clampLevel);
    return [clampLevel(d.level)];
  }

  function setLevels(id, levels) {
    queueSave(id, 'levels', levels.slice());
  }

  const lineHtml = () => `<div class="bar-line">${barHtml()}</div>`;

  function paintBar(bar, level) {
    bar.style.setProperty('--lv', level);
    bar.dataset.level = level;
    // 채워진 영역 안에 놓인 구분선은 어두운 색으로 (CSS .seg.in)
    bar.querySelectorAll('.seg').forEach((seg, idx) => seg.classList.toggle('in', idx + 1 <= level));
  }

  // 행의 막대 줄 수와 값을 데이터에 맞춘다 (2개 이상이면 칸에 .multi → 촘촘하게 쌓음)
  function syncBars(tr) {
    const levels = getLevels(tr.dataset.id);
    const holder = tr.querySelector('.bars');
    let lines = holder.querySelectorAll('.bar-line');
    while (lines.length < levels.length) { holder.insertAdjacentHTML('beforeend', lineHtml()); lines = holder.querySelectorAll('.bar-line'); }
    while (lines.length > levels.length) { lines[lines.length - 1].remove(); lines = holder.querySelectorAll('.bar-line'); }
    const edit = canBars();
    lines.forEach((line, i) => {
      const bar = line.querySelector('.bar');
      paintBar(bar, levels[i]);
      bar.inert = !edit;
      bar.title = edit ? '우클릭: 막대 추가·삭제' : '';
      bar.setAttribute('aria-label', levels.length > 1 ? `잔량 ${i + 1}번째 병` : '잔량');
    });
    tr.querySelector('td.c-level').classList.toggle('multi', levels.length > 1);
  }

  // 소분 가능 칸: 일반 모드에서는 숫자 대신 O 표시(내용이 있을 때만). CSS 가 .has-val 로 그린다.
  // (공개 표시 hasPortions 로 그린다. 개수 자체는 관리자 전용이라 일반 모드에는 없음)
  function syncPortionsMark(tr) {
    const td = tr.querySelector('td.col-portions');
    if (td) td.classList.toggle('has-val', !!(data[tr.dataset.id] && data[tr.dataset.id].hasPortions));
  }

  // 소분 가능 스위치: 저장된 값(true/false)이 있으면 그대로, 없으면 소분 행은 꺼짐·그 밖에는 켜짐(새 행은 기본 켜짐)
  function canPortionOf(id) {
    const d = data[id] || {};
    return typeof d.canPortion === 'boolean' ? d.canPortion : !String(d.kind || '').startsWith('소분');
  }
  function syncSwitch(tr) {
    const on = canPortionOf(tr.dataset.id);
    const b = tr.querySelector('.pill-switch');
    if (b) b.setAttribute('aria-checked', String(on));
    const td = tr.querySelector('td.col-canPortion');
    if (td) td.classList.toggle('has-val', on && !!String((data[tr.dataset.id] || {}).name || '').trim());      // 일반 모드에서는 스위치 대신 켜져 있을 때만(잉크명이 있는 행) O 를 그린다 (CSS .has-val)
  }
  function setCanPortion(tr, on) {
    const id = tr.dataset.id;
    if (canPortionOf(id) === on && typeof (data[id] || {}).canPortion === 'boolean') return;
    queueSave(id, 'canPortion', on);
    syncSwitch(tr);
  }

  function rowHtml(id, n) {
    const cells = COLUMNS.map((c) => {
      if (c.checkbox) return `<td class="c-check col-${c.key}"><input class="chk" type="checkbox" data-ck="${c.checkbox - 1}" aria-label="${esc(ckNames[c.checkbox - 1])} ${n}행" disabled></td>`;
      if (c.key === 'level') return `<td class="c-level col-level"><div class="bars">${lineHtml()}</div></td>`;
      if (c.key === 'swatch') return `<td class="c-swatch col-swatch"><span class="swatch"></span></td>`;
      if (c.toggle) return `<td class="c-switch col-${c.key}"><button class="pill-switch" type="button" role="switch" aria-checked="false" data-sw="${c.key}" aria-label="${c.label} ${n}행" tabindex="-1"><i aria-hidden="true"></i></button></td>`;
      if (c.pick) {
        return `<td class="c-text col-${c.key}"><button class="pick" type="button" data-f="${c.key}" data-label="${colLabel(c)}" aria-label="${colLabel(c)} ${n}행" aria-haspopup="listbox" aria-expanded="false" tabindex="-1"><span class="pick-text"></span></button></td>`;
      }
      const input = `<div class="cell-wrap" data-v=""><textarea class="cell" rows="1" data-f="${c.key}" data-label="${colLabel(c)}" maxlength="${c.max}" aria-label="${colLabel(c)} ${n}행" autocomplete="off" spellcheck="false" readonly tabindex="-1"></textarea></div>`;
      if (c.pearlToggle) {
        return `<td class="c-text c-name col-${c.key}">${input}<button class="pearl-btn" type="button" tabindex="-1" aria-pressed="false" title="펄 잉크로 표시" aria-label="펄 잉크로 표시">${SPARKLES_ICON}</button></td>`;
      }
      return `<td class="c-text col-${c.key}${c.lockable ? ' c-lockable' : ''}">${input}</td>`;
    }).join('');
    return `<tr data-id="${esc(id)}">${cells}</tr>`;
  }

  function rowsHtml() {
    return shownIds().map((id, i) => rowHtml(id, i + 1)).join('');
  }

  function rebuildRows() {
    closeMenu(false);
    closeFilterMenu(false);
    closeColorMenu(false);
    clearSelection();
    root.querySelector('tbody').innerHTML = rowsHtml();
    fillAll();
    renderBrands();
  }

  // ── 브랜드별 잉크 개수 (표 왼쪽 패널) ──
  // 브랜드 칸 글자의 "가장 앞 단어(들)"로 묶는다. 예: "디아민", "디아민 뉴욕 에디션", "디아민 X 컬트펜" → 디아민 /
  // "코바야시 문구관", "코바야시 문구관 Team Love" → 코바야시 문구관.
  // 묶는 기준 이름: 아래 목록 + 표에서 다른 브랜드 글자의 앞부분이 되는 브랜드(예: 표에 "디아민"이 따로 있으면 자동).
  // 새 브랜드가 "세일러"처럼 단독 행 없이 변형만 있을 때는 이 목록에 추가해 주면 된다.
  // 잉크명이 있는 행만 센다(사이드바 '잉크 개수'와 같은 기준). 순서는 표에 처음 나온 순서. 이름을 누르면 그 브랜드의 첫 행으로 이동.
  const BRAND_NAMES = [
    '3•O', '3OYSTERS', 'TAG', '글입다', '나가사와', '도미넌트 인더스트리', '디아민', '로버트 오스터',
    '빈타', '세일러', '코바야시 문구관', '토노 앤 림스', '펜하우스',
    '파이롯트', '펠리칸', '오로라', '타치아', '반미',
  ];
  const cleanBrand = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();

  // 브랜드 글자 목록(brands)에서 "묶는 기준 이름"을 정하고, 브랜드 글자를 묶음 이름으로 바꿔 주는 함수를 돌려준다.
  // 묶는 기준 이름: BRAND_NAMES + 다른 브랜드 글자의 앞부분(단어 경계)이 되는 브랜드
  function brandGrouper(brands) {
    const present = [...new Set(brands.filter(Boolean))];
    const keys = new Set(BRAND_NAMES.map(cleanBrand));
    present.forEach((s) => { if (present.some((t) => t !== s && t.startsWith(s + ' '))) keys.add(s); });
    const keyList = [...keys].sort((x, y) => x.length - y.length);   // 가장 짧은(가장 앞) 이름을 우선
    return (b) => {
      if (!b) return '(브랜드 없음)';
      const k = keyList.find((c) => b === c || b.startsWith(c + ' '));
      return k || b;
    };
  }

  function renderBrands() {
    const list = root && root.querySelector('.brand-list');
    if (!list) return;
    const rows = [];
    shownIds().forEach((id) => {
      const d = data[id] || {};
      if (!String(d.name || '').trim()) return;
      rows.push({ id, b: cleanBrand(d.brand) });
    });
    const groupOf = brandGrouper(rows.map((r) => r.b));
    const groups = [];
    const byName = new Map();
    let total = 0;
    rows.forEach(({ id, b: raw }) => {
      const b = groupOf(raw);
      let g = byName.get(b);
      if (!g) { g = { b, n: 0, id }; byName.set(b, g); groups.push(g); }
      g.n++;
      total++;
    });
    list.innerHTML = groups.map((g) => `<li><button type="button" data-id="${esc(g.id)}" title="${esc(g.b)}"><span class="bn">${esc(g.b)}</span><span class="bc">${g.n}</span></button></li>`).join('');
    const sum = root.querySelector('.brand-panel__sum');
    if (sum) sum.textContent = `${groups.length}곳`;
  }

  // ── 정렬 ──
  // 브랜드 가나다순 → 같은 브랜드 안에서 잉크명 가나다순. 숫자는 크기순(No.22 < No.79), 영문은 대소문자 무시.
  // 글자 종류 순서: 기호 → 숫자 → 한글 → 영문 → 그 밖(그리스 문자 등). 한글이 있는 이름에서는 한자를 무시(한자 뒤의 한글 읽기로 정렬).
  // 그래서 "글입다" → "글입다 만우절 에디션" → "글입다 X 민음사" 처럼 기본 브랜드가 앞, 한글 변형, 콜라보(X) 순이 된다.

  function sortText(s) {
    let t = String(s == null ? '' : s).normalize('NFC').toLowerCase();
    if (/[가-힣ㄱ-ㆎ]/.test(t)) t = t.replace(/[㐀-䶿一-鿿豈-﫿]/g, '');
    return t.replace(/\s+/g, ' ').trim();
  }

  function charRank(cp) {
    if (cp === 32) return 0;
    if (cp >= 48 && cp <= 57) return 2;
    if ((cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0x3131 && cp <= 0x318e) || (cp >= 0x1100 && cp <= 0x11ff)) return 3;
    if (cp >= 97 && cp <= 122) return 4;
    if (cp < 128 || (cp >= 0x2000 && cp <= 0x2bff)) return 1;
    return 5;
  }

  function compareText(a, b) {
    const isDigit = (c) => c >= 48 && c <= 57;
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      const ca = a.codePointAt(i);
      const cb = b.codePointAt(j);
      if (isDigit(ca) && isDigit(cb)) {
        let ei = i; while (ei < a.length && isDigit(a.charCodeAt(ei))) ei++;
        let ej = j; while (ej < b.length && isDigit(b.charCodeAt(ej))) ej++;
        const na = Number(a.slice(i, ei));
        const nb = Number(b.slice(j, ej));
        if (na !== nb) return na < nb ? -1 : 1;
        i = ei; j = ej;
        continue;
      }
      if (ca !== cb) {
        const ra = charRank(ca);
        const rb = charRank(cb);
        if (ra !== rb) return ra - rb;
        return ca < cb ? -1 : 1;
      }
      i += ca > 0xffff ? 2 : 1;
      j += cb > 0xffff ? 2 : 1;
    }
    return (a.length - i) - (b.length - j);   // 한쪽이 먼저 끝나면 짧은 쪽이 앞
  }

  function sortedOrder() {
    const keys = new Map(order.map((id) => { const d = data[id] || {}; return [id, { b: sortText(d.brand), n: sortText(d.name) }]; }));
    return order.slice().sort((x, y) => {
      const a = keys.get(x);
      const b = keys.get(y);
      if (!a.b !== !b.b) return a.b ? -1 : 1;                  // 브랜드가 비어 있는 행은 맨 뒤
      const c = compareText(a.b, b.b);
      if (c) return c;
      if (!a.n !== !b.n) return a.n ? -1 : 1;                  // 같은 브랜드 안에서 잉크명이 빈 행은 뒤
      return compareText(a.n, b.n);                            // 완전히 같으면 지금 순서 유지 (정렬은 안정적)
    });
  }

  function reorderRows() {
    const tbody = tbodyEl();
    const byId = new Map([...tbody.rows].map((tr) => [tr.dataset.id, tr]));
    const frag = document.createDocumentFragment();
    order.forEach((id) => { const tr = byId.get(id); if (tr) frag.appendChild(tr); });
    tbody.appendChild(frag);
    relabel(0);
    closeMenu(false);
    closeCtx();
    clearSelection();
  }

  function sortRows() {
    if (!root || !canEdit()) return;
    const next = sortedOrder();
    if (next.every((id, i) => id === order[i])) {
      showNotice('이미 정렬되어 있습니다.');
      setTimeout(() => showNotice(''), 2500);
      return;
    }
    order = next;
    queueOrder();
    reorderRows();
    renderBrands();
  }

  // ── 폰(800px 이하): 브랜드 패널을 오른쪽 사이드바로 ──
  // 상단 바 오른쪽 버튼으로 열고, 어두운 부분 / Esc / 브랜드 선택으로 닫는다. (스타일은 CSS .brand-panel 의 @media 참고)
  const PANEL_RIGHT_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/></svg>';
  let brandToggleBtn = null;
  let brandBackdrop = null;

  function brandPanelEl() { return root && root.querySelector('.brand-panel'); }

  function setBrandDrawer(open) {
    const panel = brandPanelEl();
    if (panel) panel.classList.toggle('is-open', open);
    if (brandBackdrop) brandBackdrop.classList.toggle('is-visible', open);
    if (brandToggleBtn) brandToggleBtn.setAttribute('aria-expanded', String(open));
  }

  let exportTopBtn = null;   // 잉팔잉사 상단 바의 이미지 저장 버튼
  let helpTopBtn = null;     // 잉팔잉사 상단 바의 교환(교환 목록 창) 버튼
  let bellTopBtn = null;     // 잉팔잉사 상단 바의 판매 완료 알림(bell) 버튼 (관리자 모드만, 교환 버튼 왼쪽)
  let bellMenu = null;       // 그 버튼을 누르면 열리는 알림 목록
  let searchTopBox = null;   // 보유 잉크 상단 바(데스크톱)의 ink search 칸
  let sortTopBtn = null;     // 보유 잉크 상단 바의 정렬 버튼 (저장됨 문구 오른쪽, 관리자 모드에서만)
  let foldTopBtn = null;     // 보유 잉크 상단 바의 [잉팔잉사] 접은글 버튼 (데스크톱, 관리자 모드에서만. 저장됨 문구 → 이 버튼 → 정렬 버튼 순서)
  let ckMenu = null;         // 그 버튼이 여는 드롭다운 (어느 체크 열을 비울지)
  let ckResetBtn = null;     // CHECKLIST MODE 일 때만 보이는 상단 바의 [체크 모두 해제] 버튼 (알림 버튼 바로 왼쪽)

  const RESET_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';
  function createCkReset(topbar) {
    ckResetBtn = document.createElement('button');
    ckResetBtn.className = 'icon-btn';
    ckResetBtn.type = 'button';
    ckResetBtn.hidden = true;
    ckResetBtn.title = '체크 모두 해제';
    ckResetBtn.setAttribute('aria-label', '체크 모두 해제');
    ckResetBtn.innerHTML = RESET_ICON;
    ckResetBtn.setAttribute('aria-haspopup', 'menu');
    ckResetBtn.setAttribute('aria-expanded', 'false');
    ckResetBtn.addEventListener('click', () => { if (ckMenu && !ckMenu.hidden) closeCkMenu(true); else openCkMenu(); });
    topbar.appendChild(ckResetBtn);
    ckMenu = document.createElement('div');
    ckMenu.className = 'ck-menu';
    ckMenu.hidden = true;
    ckMenu.setAttribute('role', 'menu');
    ckMenu.setAttribute('aria-label', '체크 해제');
    ckMenu.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-k]');
      if (!b || b.disabled) return;
      closeCkMenu(false);
      resetChecks(b.dataset.k === 'all' ? 'all' : Number(b.dataset.k));
    });
    document.body.appendChild(ckMenu);
  }

  // [체크 모두 해제] 버튼을 누르면 어느 열을 비울지 고르는 드롭다운이 뜬다 (CHECK1 / CHECK2 / 모두). 고르면 확인창이 한 번 더 뜬다.
  function openCkMenu() {
    if (!ckMenu || !ckResetBtn || !canCheck()) return;
    const n = ckChecked.map((set) => set.size);
    const item = (k, label, count, disabled) => `<button type="button" role="menuitem" data-k="${k}"${disabled ? ' disabled' : ''}><span>${esc(label)}</span><i>${count}</i></button>`;
    ckMenu.innerHTML = item(0, ckNames[0], n[0], !n[0]) + item(1, ckNames[1], n[1], !n[1]) + '<hr>' + item('all', '모두', n[0] + n[1], !(n[0] + n[1]));
    ckMenu.hidden = false;
    ckResetBtn.setAttribute('aria-expanded', 'true');
    const r = ckResetBtn.getBoundingClientRect();
    const w = ckMenu.offsetWidth;
    ckMenu.style.top = (r.bottom + 6) + 'px';
    ckMenu.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
  }
  function closeCkMenu(focusBtn) {
    if (!ckMenu || ckMenu.hidden) return;
    ckMenu.hidden = true;
    if (ckResetBtn) { ckResetBtn.setAttribute('aria-expanded', 'false'); if (focusBtn) ckResetBtn.focus(); }
  }
  document.addEventListener('pointerdown', (e) => {
    if (!ckMenu || ckMenu.hidden || ckMenu.contains(e.target) || (ckResetBtn && ckResetBtn.contains(e.target))) return;
    closeCkMenu(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ckMenu && !ckMenu.hidden) { e.preventDefault(); closeCkMenu(true); } });
  window.addEventListener('resize', () => closeCkMenu(false));

  function teardownBrandDrawer() {
    if (ckMenu) ckMenu.remove();
    ckMenu = null;
    if (ckResetBtn) ckResetBtn.remove();
    ckResetBtn = null;
    closeBell(false);
    if (bellMenu) bellMenu.remove();
    bellMenu = null;
    if (bellTopBtn) bellTopBtn.remove();
    bellTopBtn = null;
    if (searchTopBox) searchTopBox.remove();
    searchTopBox = null;
    if (exportTopBtn) exportTopBtn.remove();
    exportTopBtn = null;
    if (helpTopBtn) helpTopBtn.remove();
    helpTopBtn = null;
    if (sortTopBtn) sortTopBtn.remove();
    sortTopBtn = null;
    if (foldTopBtn) foldTopBtn.remove();
    foldTopBtn = null;
    if (brandToggleBtn) brandToggleBtn.remove();
    if (brandBackdrop) brandBackdrop.remove();
    brandToggleBtn = null;
    brandBackdrop = null;
  }

  // ── 판매 완료 알림 (잉팔잉사, 관리자 모드) ──
  // 잉팔잉사에서 개수 칸을 비우면(= 다 팔림) "판매 완료 : 브랜드 - 잉크명" 알림이 쌓인다. 개수를 고치는 중에 잠깐 비었다가 다시 적힌 경우는 저장할 때의 최종 모습으로 판단해서 알리지 않는다.
  // 알림은 관리자 전용 문서(soldLog)에 저장돼서 다른 기기에서도 보이고, bell 오른쪽 위 점은 창을 마지막으로 본 때(soldSeen) 이후의 새 알림이 있다는 표시.
  const BELL_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>';

  const soldLsRead = () => { try { return cleanSoldLog(JSON.parse(localStorage.getItem(SOLD_LS) || '[]')); } catch (err) { return []; } };
  const soldLsWrite = (arr) => { try { if (arr.length) localStorage.setItem(SOLD_LS, JSON.stringify(arr)); else localStorage.removeItem(SOLD_LS); } catch (err) { /* 무시 */ } };

  // 서버·보관본에서 읽은 알림 정리: 모양이 맞는 것만, 5일이 지난 것은 버림, 오래된 것이 앞
  function cleanSoldLog(v) {
    if (!Array.isArray(v)) return [];
    const from = Date.now() - SOLD_KEEP_MS;
    return v.filter((e) => e && typeof e === 'object' && Number(e.t) >= from && Array.isArray(e.i) && e.i.length)
      .map((e) => ({ t: Number(e.t), i: e.i.filter((x) => x && typeof x === 'object').map((x) => ({ b: String(x.b || ''), n: String(x.n || '') })) }))
      .filter((e) => e.i.length)
      .sort((x, y) => x.t - y.t)
      .slice(-SOLD_MAX);
  }

  function mergeSold(a, b) {
    const m = new Map();
    [...a, ...b].forEach((g) => { if (g && g.t) m.set(g.t, g); });
    return cleanSoldLog([...m.values()]);
  }

  // 비운 잉크 세기: 새로고침·다른 화면으로 이동·탭/앱 전환 때 부른다. 마지막으로 센 뒤로 개수가 적혀 있다가 비게 된 잉크(고치는 도중에 잠깐 비웠다가 다시 적은 것은 제외)가
  // 하나라도 있으면 알림 하나로 묶어 저장하고, 없으면 아무것도 넣지 않는다.
  function finalizeSold() {
    if (!soldProbe.size) return;
    const items = [];
    soldProbe.forEach((had, id) => {
      const d = data[id];
      if (!had || !d || hasText(d.portions)) return;
      items.push({ b: cleanBrand(d.brand), n: String(d.name || '').trim() });
    });
    soldProbe.clear();
    if (!items.length) return;
    const g = { t: Date.now(), i: items };
    soldNew.push(g);
    soldLsWrite(soldNew);                      // 저장이 끝나기 전에 페이지가 닫혀도 다음에 들어오면 이어서 저장
    soldLog = mergeSold(soldLog, [g]);
    pending.set('@sold', { sold: true });
    updateBell();
    flush();
  }
  window.addEventListener('pagehide', finalizeSold);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') finalizeSold(); });

  // 알림 글: 한 개면 "판매 완료 :" 아래 한 줄, 여러 개면 한 줄씩 (줄마다 "브랜드 - 잉크명")
  const soldLines = (e) => e.i.map((x) => [x.b, x.n].filter(Boolean).join(' - ') || '(이름 없음)');
  const hasNewSold = () => soldLog.some((e) => e.t > soldSeen);

  function updateBell() {
    if (!bellTopBtn) return;
    const fresh = canEdit() && hasNewSold();
    const dot = bellTopBtn.querySelector('.bell-dot');
    if (dot) dot.hidden = !fresh;
    bellTopBtn.title = fresh ? '새 판매 완료 알림이 있습니다' : '판매 완료 알림';
    bellTopBtn.setAttribute('aria-label', fresh ? '판매 완료 알림 (새 알림 있음)' : '판매 완료 알림');
  }

  function placeBell() {
    if (!bellMenu || !bellTopBtn) return;
    const r = bellTopBtn.getBoundingClientRect();
    const w = bellMenu.offsetWidth;
    bellMenu.style.top = (r.bottom + 6) + 'px';
    bellMenu.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
  }

  function openBell() {
    if (!bellMenu || !bellTopBtn || !canEdit()) return;
    const seen = soldSeen;
    const from = Date.now() - SOLD_KEEP_MS;
    const items = soldLog.filter((e) => e.t >= from).reverse().map((e) => {
      const dt = new Date(e.t);
      const p2 = (n) => String(n).padStart(2, '0');
      const when = `${dt.getFullYear()}.${p2(dt.getMonth() + 1)}.${p2(dt.getDate())}. ${p2(dt.getHours())}:${p2(dt.getMinutes())}`;   // 0000.00.00. 00:00
      return `<li class="bell-item${e.t > seen ? ' is-new' : ''}"><div class="bell-title">판매 완료</div>${soldLines(e).map((l) => `<div class="bell-line">${esc(l)}</div>`).join('')}<div class="bell-date">${when}</div></li>`;
    }).join('');
    bellMenu.innerHTML = items ? `<ul class="bell-list">${items}</ul>` : '<p class="bell-empty">새 알림이 없습니다</p>';
    bellMenu.hidden = false;
    bellTopBtn.setAttribute('aria-expanded', 'true');
    placeBell();
    if (hasNewSold()) {   // 창을 열면 본 것으로 치고 점을 끈다 (다른 기기에서도 같이 꺼지도록 저장)
      soldSeen = Math.max(...soldLog.map((e) => e.t));
      pending.set('@soldSeen', { soldSeen });
      setStatus('saving');
      scheduleFlush(0);
      updateBell();
    }
  }

  function closeBell(focusBtn) {
    if (!bellMenu || bellMenu.hidden) return;
    bellMenu.hidden = true;
    if (bellTopBtn) { bellTopBtn.setAttribute('aria-expanded', 'false'); if (focusBtn) bellTopBtn.focus(); }
  }

  document.addEventListener('pointerdown', (e) => {
    if (!bellMenu || bellMenu.hidden || bellMenu.contains(e.target) || (bellTopBtn && bellTopBtn.contains(e.target))) return;
    closeBell(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bellMenu && !bellMenu.hidden) { e.preventDefault(); closeBell(true); } });
  window.addEventListener('resize', () => closeBell(false));

  // ── ink search 칸 (알약 모양): 데스크톱은 상단 바, 폰은 브랜드 사이드바 맨 위. 두 칸은 같은 글을 보여 준다 ──
  const SEARCH_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/></svg>';
  const searchBoxes = [];    // 화면에 있는 검색 입력칸들
  let searchTimer = null;

  function setSearch(v) {
    searchQuery = v;
    searchBoxes.forEach((inp) => { if (inp.value !== v) inp.value = v; });
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (!root || isTrade()) return;
      rebuildRows();     // 필터와 같은 방식으로 표를 다시 그림 (선택·열린 창은 닫힘)
      applyEditable();
    }, 120);
  }

  function makeSearchBox() {
    const d = document.createElement('div');
    d.className = 'sbox';
    d.setAttribute('role', 'search');
    d.innerHTML = `<span class="si">${SEARCH_ICON}</span><input type="text" placeholder="ink search" aria-label="잉크 검색 (브랜드·잉크명·비고)" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">`;
    const inp = d.querySelector('input');
    inp.value = searchQuery;
    searchBoxes.push(inp);
    inp.addEventListener('input', () => setSearch(inp.value));
    inp.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape' && inp.value) { e.preventDefault(); setSearch(''); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (window.matchMedia('(max-width: 800px)').matches) { inp.blur(); setBrandDrawer(false); }   // 폰: 키보드를 내리고 사이드바를 닫아 결과를 바로 보여 줌
      }
    });
    return d;
  }

  // 상단 바의 판매 완료 알림(bell) 버튼과 목록: 잉팔잉사·보유 잉크 모두, 상단 바 오른쪽 버튼들 중 맨 왼쪽 (관리자 모드에서만 보임)
  function createBell(topbar) {
    bellTopBtn = document.createElement('button');
    bellTopBtn.className = 'icon-btn bell-btn';
    bellTopBtn.type = 'button';
    bellTopBtn.hidden = true;
    bellTopBtn.setAttribute('aria-haspopup', 'true');
    bellTopBtn.setAttribute('aria-expanded', 'false');
    bellTopBtn.innerHTML = BELL_ICON + '<span class="bell-dot" hidden></span>';
    bellTopBtn.addEventListener('click', () => { if (bellMenu && !bellMenu.hidden) closeBell(true); else openBell(); });
    topbar.appendChild(bellTopBtn);
    bellMenu = document.createElement('div');
    bellMenu.className = 'bell-menu';
    bellMenu.hidden = true;
    bellMenu.setAttribute('role', 'region');
    bellMenu.setAttribute('aria-label', '판매 완료 알림');
    document.body.appendChild(bellMenu);
    updateBell();
  }

  function setupBrandDrawer() {
    teardownBrandDrawer();
    const topbar = document.querySelector('.topbar');
    if (!topbar) return;
    if (isTrade()) {                       // 잉팔잉사에는 브랜드 목록이 없다. 상단 바 오른쪽에 교환(⟳) 버튼, 관리자 모드에서는 그 오른쪽에 이미지 저장 버튼
      createCkReset(topbar);
      createBell(topbar);
      helpTopBtn = document.createElement('button');
      helpTopBtn.className = 'icon-btn ck-hide';   // CHECKLIST MODE 에서는 숨김
      helpTopBtn.type = 'button';
      helpTopBtn.title = '교환 목록 보기';
      helpTopBtn.setAttribute('aria-label', '교환 목록 보기');
      helpTopBtn.innerHTML = EXCH_ICON;
      helpTopBtn.addEventListener('click', showExchangeNow);
      topbar.appendChild(helpTopBtn);
      exportTopBtn = document.createElement('button');
      exportTopBtn.className = 'icon-btn';
      exportTopBtn.type = 'button';
      exportTopBtn.hidden = true;
      exportTopBtn.title = '표·발색을 이미지로 저장';
      exportTopBtn.setAttribute('aria-label', '표·발색을 이미지로 저장');
      exportTopBtn.innerHTML = IMAGE_ICON.replace('width="15" height="15"', 'width="20" height="20"');
      exportTopBtn.addEventListener('click', openExport);
      topbar.appendChild(exportTopBtn);
      return;
    }
    // 보유 잉크: 상단 바는 [제목][저장됨 문구] … [ink search(데스크톱)][접은글][알림][정렬][브랜드 사이드바 버튼(폰)] (만드는 순서가 곧 늘어서는 순서). 저장됨 문구는 제목 바로 오른쪽.
    searchTopBox = makeSearchBox();
    topbar.appendChild(searchTopBox);
    foldTopBtn = document.createElement('button');
    foldTopBtn.className = 'fold-top ck-hide';   // CHECKLIST MODE 에서는 숨김 (소분 가능·잉팔잉사·가격 / 비고 열이 없어서)
    foldTopBtn.type = 'button';
    foldTopBtn.hidden = !isAdminMode();
    foldTopBtn.title = foldOpen ? '비고 열 보기' : '소분 가능·잉팔잉사·가격 열 보기';
    foldTopBtn.setAttribute('aria-expanded', String(foldOpen));
    foldTopBtn.innerHTML = '<svg class="fold-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg><span class="fold-lbl">' + (foldOpen ? '비고' : '소분 여부') + '</span>';
    foldTopBtn.addEventListener('click', () => setFold(!foldOpen));
    topbar.appendChild(foldTopBtn);
    createCkReset(topbar);                 // CHECKLIST MODE 의 체크 모두 해제 버튼 (그때는 알림·정렬 버튼이 숨어서 검색창 바로 오른쪽에 온다)
    createBell(topbar);                    // 알림 버튼은 정렬 버튼 바로 왼쪽
    sortTopBtn = document.createElement('button');
    sortTopBtn.className = 'icon-btn sort-btn';     // 알림 버튼과 같은 모양 (박스·배경 없이 아이콘만)
    sortTopBtn.type = 'button';
    sortTopBtn.hidden = true;
    sortTopBtn.title = '브랜드 → 잉크명 가나다순으로 정렬';
    sortTopBtn.setAttribute('aria-label', '브랜드, 잉크명 가나다순으로 정렬');
    sortTopBtn.innerHTML = SORT_ICON.replace('width="15" height="15"', 'width="20" height="20"');
    sortTopBtn.addEventListener('click', sortRows);
    topbar.appendChild(sortTopBtn);
    brandToggleBtn = document.createElement('button');
    brandToggleBtn.className = 'icon-btn brand-toggle';
    brandToggleBtn.type = 'button';
    brandToggleBtn.setAttribute('aria-label', '브랜드 목록 열기');
    brandToggleBtn.setAttribute('aria-expanded', 'false');
    brandToggleBtn.innerHTML = PANEL_RIGHT_ICON;
    brandToggleBtn.addEventListener('click', () => { const p = brandPanelEl(); setBrandDrawer(!(p && p.classList.contains('is-open'))); });
    topbar.appendChild(brandToggleBtn);
    brandBackdrop = document.createElement('div');
    brandBackdrop.className = 'backdrop';
    brandBackdrop.addEventListener('click', () => setBrandDrawer(false));
    document.body.appendChild(brandBackdrop);
  }

  document.addEventListener('keydown', (e) => {
    const p = brandPanelEl();
    if (e.key === 'Escape' && p && p.classList.contains('is-open')) setBrandDrawer(false);
  });
  window.addEventListener('resize', () => { if (!window.matchMedia('(max-width: 800px)').matches) setBrandDrawer(false); });

  // ── 폰용 확대·축소: 두 손가락으로 벌리거나 오므리기 (800px 이하, 일반 모드·관리자 모드 모두 같은 방식) ──
  // 표 전체를 CSS zoom(--tz)으로 키우고 줄인다. 손가락 사이의 점이 제자리에 있도록 스크롤 위치를 맞춘다. 한 손가락은 그대로 스크롤.
  //  · 가장 작게 = 시작 배율: 지금 보이는 표 전체의 가로 너비 = 화면 가로 너비. (열이 더 많은 관리자 모드는 일반 모드보다 더 작은 배율에서 시작한다)
  //  · 가장 크게: 200%.  손가락으로 조절한 배율은 기억하지 않는다 (들어올 때마다 표 전체가 보이는 배율로 시작).
  const ZOOM_MAX = 2;
  let zoomRefresh = null;   // 배치(일반/관리자)가 바뀌었을 때 배율 범위를 다시 계산

  // 이 기기의 세로 스크롤 막대 너비 (표와 같은 스타일의 상자로 재서, 표의 내용이 짧아 막대가 없을 때도 같은 값)
  function scrollbarW() {
    const probe = document.createElement('div');
    probe.className = 'table-wrap';
    probe.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;width:100px;height:50px;max-height:none;overflow:scroll';
    document.body.appendChild(probe);
    const w = Math.max(0, probe.offsetWidth - probe.clientWidth - 2);   // 테두리 2px 제외
    probe.remove();
    return w;
  }

  function setupZoom(container) {
    const wrap = container.querySelector('.table-wrap');
    const area = container.querySelector('.table-area');
    const hint = container.querySelector('.zoom-hint');
    const adminLayout = () => document.documentElement.dataset.layout !== 'normal';
    const naturalW = () => (adminLayout() ? adminW() : normalTableW());
    // 표가 들어갈 수 있는 가로 너비. withPad=false 면 관리자 배치의 왼쪽 여백(행 추가 아이콘 자리 28px)을 빼지 않는다
    const availW = (withPad) => {
      const cs = window.getComputedStyle(area);
      const pad = withPad ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
      return area.clientWidth - pad - 2;
    };
    const fitFor = (w, withPad) => { const a = availW(withPad); return a > 0 ? Math.min(1, Math.floor((a / w) * 1000) / 1000) : 0.4; };
    // 시작 배율: 지금 보이는 표 전체(일반 모드는 일반 배치, 관리자 모드는 열이 더 많은 관리자 배치)가 화면 너비에 딱 맞는 배율 = 가장 작은 배율.
    // 들어올 때마다 이 배율로 시작하고, 손가락으로 조절한 값은 기억하지 않는다. (잉팔잉사도 같음)
    const startZoom = () => fitFor(naturalW(), true);
    const minZoom = () => fitFor(naturalW(), true);
    const clampZ = (n) => Math.floor(Math.max(minZoom(), Math.min(ZOOM_MAX, n)) * 1000) / 1000;
    let z = startZoom();
    let follow = true;   // 아직 손가락으로 조절한 적이 없으면 시작 배율에 계속 맞춤 (돌려서 가로로 봐도, 일반 ↔ 관리자 배치가 바뀌어도)
    const apply = (n) => { z = clampZ(n); container.style.setProperty('--tz', String(z)); if (hscrollSync) hscrollSync(); if (etcMounted && window.INKVENTORY_ETC) window.INKVENTORY_ETC.syncZoom(); syncInfoWidth(); };   // [기타] 표(잉팔잉사 화면)도 같은 배율로, 안내 카드는 표 폭에 맞춤
    apply(z);
    zoomRefresh = () => apply(follow ? startZoom() : z);

    const active = () => window.matchMedia('(max-width: 800px)').matches;
    if (window.ResizeObserver) new ResizeObserver(() => { if (active() && zoomRefresh) zoomRefresh(); }).observe(area);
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
      if (!p || p.nz === z) return;
      if (pw === undefined) pw = window.PinchWindow ? window.PinchWindow.begin(wrap.querySelector('.grid'), z) : null;
      const k = p.nz / p.z;
      follow = false;
      apply(p.nz);
      // 손가락이 닿은 표(p.w: 잉팔잉사 표 또는 [기타] 표)의 손가락 사이 점이 제자리에 있게 하고, 다른 표도 같은 비율로 옆 스크롤 위치를 맞춘다
      const other = p.w === wrap ? container.querySelector('.etc-area .table-wrap') : wrap;
      if (other) other.scrollLeft *= k;
      p.w.scrollLeft = (p.sl + p.cx) * k - p.cx;
      // 세로는 페이지가 스크롤되므로, 손가락 사이의 점이 같은 화면 높이에 있도록 페이지를 스크롤한다
      window.scrollBy(0, p.w.getBoundingClientRect().top + p.cy * k - (p.top + p.cy));
      if (pw) pw.sync(z);
    }
    function endPinch() {
      if (raf) { cancelAnimationFrame(raf); step(); }
      pinch = null;
      if (pw) pw.end();
      pw = undefined;
    }

    // 잉팔잉사 표뿐 아니라 옆의 [기타] 표를 두 손가락으로 만져도 같이 확대·축소된다 (두 표는 늘 같은 배율).
    // [기타] 표는 나중에 그려지고 다시 그려지기도 해서, 표 상자 대신 그 바깥 칸(.etc-area)에서 이벤트를 받는다.
    const etcArea = container.querySelector('.etc-area');
    const onStart = (e, box) => {
      endPinch();                                           // 손가락 수가 바뀌면(세 손가락 등) 하던 확대를 먼저 끝낸다
      if (e.touches.length === 2 && active()) {
        const w = box === wrap ? wrap : (box.querySelector('.table-wrap') || wrap);
        const r = w.getBoundingClientRect();
        pinch = {
          w,
          d: dist(e.touches),
          z: z,
          nz: z,
          cx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left,
          cy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top,
          top: r.top,
          sl: w.scrollLeft,
        };
      }
    };
    wrap.addEventListener('touchstart', (e) => onStart(e, wrap), { passive: true });
    if (etcArea) etcArea.addEventListener('touchstart', (e) => onStart(e, etcArea), { passive: true });

    const onMove = (e) => {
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
    };
    wrap.addEventListener('touchmove', onMove, { passive: false });
    if (etcArea) etcArea.addEventListener('touchmove', onMove, { passive: false });

    const end = (e) => {
      if (e.touches.length < 2) endPinch();
    };
    [wrap, etcArea].forEach((el) => {
      if (!el) return;
      el.addEventListener('touchend', end, { passive: true });
      el.addEventListener('touchcancel', end, { passive: true });
    });
  }

  // ── 잉팔잉사 안내 (ink-notice.js) ──
  // · 화면의 [안내] 카드: 데스크톱은 [기타] 표 위, 폰은 맨 위(접고 펼 수 있고 처음엔 접힘). 내용은 공개 문서의 saleNotice, 없으면 기본 글.
  // · 이 탭(브라우저 세션)에서 처음 들어왔을 때는 안내 글만 담은 알림창이 한 번 자동으로 뜬다.
  // · 상단 바 교환(⟳) 버튼 = 교환 표 창.
  // · 관리자 모드에서만 안내 카드 제목 칸 오른쪽의 연필 버튼으로 수정창을 열어 고칠 수 있고, 저장하면 모두에게 바뀐 글이 보인다. 내용을 모두 지우고 저장하면 일반 모드에서는 카드와 자동 알림창이 없어진다.
  const NOTICE_SEEN = 'inkventory.saleNotice.seen';
  const noticeHtml = () => (saleNotice === null ? window.INKNOTICE.defaultHtml() : saleNotice);
  const noticeEditable = () => isAdminMode() && loadState === 'ready';

  // Lucide "refresh-cw" (상단 바 교환 버튼)
  const EXCH_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>';
  // Lucide "pencil" (안내 수정 버튼)
  const PENCIL_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>';
  const noticeNonEmpty = () => !!(window.INKNOTICE && window.INKNOTICE.sanitize(noticeHtml()));

  // 안내 카드 (화면). infoOpen = 폰에서 펼친 상태 (화면에 들어올 때마다 접힌 채로 시작)
  let infoOpen = false;
  const infoCard = () => (root ? root.querySelector('.info-card') : null);

  function renderInfoCard() {
    const card = infoCard();
    if (!card || !window.INKNOTICE) return;
    const body = card.querySelector('.info-card__body');
    if (loadState === 'ready') {
      window.INKNOTICE.render(body, noticeHtml(), noticeEditable() ? '안내가 비어 있습니다. 제목 오른쪽 연필 버튼으로 새로 적어 주세요.' : '');
    } else {
      body.innerHTML = `<div class="gray">${loadState === 'error' ? '안내를 불러오지 못했습니다.' : '불러오는 중…'}</div>`;
    }
    syncInfoCard();
  }

  // 연필(관리자 모드에서만)·접힘 상태·일반 모드에서 비었을 때 카드 숨김
  function syncInfoCard() {
    const card = infoCard();
    if (!card) return;
    card.hidden = loadState === 'ready' && !noticeEditable() && !noticeNonEmpty();
    card.querySelector('.info-card__edit').hidden = !noticeEditable();
    card.classList.toggle('is-collapsed', !infoOpen);
    card.querySelector('.info-card__toggle').setAttribute('aria-expanded', String(infoOpen));
    syncInfoWidth();
  }

  // 폰: 안내 카드의 가로 폭·위치를 잉팔잉사 표(눈에 보이는 상자)와 똑같이 맞춘다. 표 폭은 배율(--tz)과 화면 폭에 따라 달라지므로 그때마다 다시 잰다. 데스크톱은 CSS 가 정함.
  function syncInfoWidth() {
    const card = infoCard();
    if (!card) return;
    const wrap = root.querySelector('.table-area .table-wrap');
    const lay = root.querySelector('.ink-layout');
    if (!wrap || !lay || !window.matchMedia('(max-width: 800px)').matches) { card.style.width = ''; card.style.marginLeft = ''; return; }
    const wr = wrap.getBoundingClientRect();
    card.style.width = `${wr.width}px`;
    card.style.marginLeft = `${wr.left - lay.getBoundingClientRect().left}px`;
  }

  function editNotice() {
    if (!noticeEditable() || !window.INKNOTICE) return;
    window.INKNOTICE.edit({
      html: noticeNonEmpty() ? noticeHtml() : '',
      onSave: (h) => { queueNotice(h); renderInfoCard(); },
    });
  }

  // 처음 접속 알림창 (안내 글만)
  function showNoticeNow() {
    if (!isTrade() || !window.INKNOTICE) return;
    window.INKNOTICE.open({
      mode: 'info',
      html: noticeHtml(),
      onClose: () => { try { sessionStorage.setItem(NOTICE_SEEN, '1'); } catch (err) { /* 무시 */ } },
    });
  }

  // 상단 바 교환 버튼: 교환 표 창
  function showExchangeNow() {
    if (!isTrade() || !window.INKNOTICE) return;
    window.INKNOTICE.open({
      mode: 'exch',
      editable: noticeEditable(),
      exchange: exchangeRows,
      onExchange: (rows) => queueExchange(rows),
    });
  }

  async function maybeShowNotice() {
    if (!isTrade() || !window.INKNOTICE || ckOn()) return;   // CHECKLIST MODE 에서는 처음 접속 안내 창을 띄우지 않는다
    for (let t = 0; t < 30 && loadState !== 'ready' && loadState !== 'error'; t++) await new Promise((r) => setTimeout(r, 100));   // 저장된 글이 도착할 때까지 잠깐(최대 3초) 기다림
    if (!root || !isTrade()) return;                                   // 그 사이 다른 화면으로 옮겼으면 그만
    if (!noticeNonEmpty()) return;                                      // 안내 글이 비어 있으면 처음 접속 때는 띄우지 않음
    try { if (sessionStorage.getItem(NOTICE_SEEN)) return; } catch (err) { /* 저장소를 못 써도 한 번은 보여 줌 */ }
    showNoticeNow();
  }

  // ── 이미지 저장 (잉팔잉사, 관리자 모드) — 그리는 일은 ink-export.js ──
  const IMAGE_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>';

  function openExport() {
    if (!root || !canEdit() || !isTrade()) return;
    if (!window.INKEXPORT) { showNotice('이미지 저장 기능을 불러오지 못했습니다. 새로고침해 주세요.'); setTimeout(() => showNotice(''), 4000); return; }
    const rowsNow = [...tbodyEl().rows];
    const groupOf = brandGrouper(rowsNow.map((tr) => cleanBrand((data[tr.dataset.id] || {}).brand)));
    const items = rowsNow.map((tr) => {
      const d = data[tr.dataset.id] || {};
      const sw = swatchFor(tr);
      return {
        brand: cleanBrand(d.brand),
        group: groupOf(cleanBrand(d.brand)),
        name: String(d.name || '').trim(),
        pearl: !!d.pearl,
        note: String(d.note || ''),
        portions: String(d.portions || ''),
        price: String(d.price || ''),
        src: sw ? sw.exp : '',
      };
    });
    window.INKEXPORT.open({ items });
  }

  // 표는 자기 스크롤 막대 없이 길게 펼쳐지고 페이지와 함께 스크롤된다. 상단 바 아래에 붙는 영역의 아래쪽 높이(화면 위쪽 기준).
  // withHead: 고정된 제목 줄까지 포함
  // 제목 행이 상단 바 아래에서 붙는 거리(px). CSS 변수 --stick-n (css/style.css)
  const stickN = (el) => (el ? parseFloat(window.getComputedStyle(el).getPropertyValue('--stick-n')) || 0 : 0);
  function stickyTop(withHead) {
    const bar = document.querySelector('.topbar');
    let y = bar ? bar.getBoundingClientRect().bottom : 0;
    const wrap = root && root.querySelector('.table-wrap');
    y += stickN(wrap);                                   // 제목 행은 상단 바 바로 밑이 아니라 처음 자리(표 위 여백 아래)에 붙는다
    const head = wrap && wrap.querySelector('thead th');
    if (withHead && head) y += head.getBoundingClientRect().height;
    return y;
  }

  // 가로 스크롤 중인 표 상자(.is-hscroll)에서는 CSS sticky 가 먹지 않아서, 제목 줄을 스크롤한 만큼 아래로 옮겨(translateY) 상단 바 아래에 붙인다.
  function updateHeadStick() {
    const wrap = root && root.querySelector('.table-wrap');
    if (!wrap) return;
    if (!wrap.classList.contains('is-hscroll')) { wrap.style.removeProperty('--hdr-y'); return; }
    const grid = wrap.querySelector('table.grid');
    const head = wrap.querySelector('thead th');
    const bar = document.querySelector('.topbar');
    const z = gridZoom();
    const wr = wrap.getBoundingClientRect();
    const dy = Math.max(0, (bar ? bar.getBoundingClientRect().bottom : 0) + stickN(wrap) - (wr.top + wrap.clientTop));
    const maxDy = Math.max(0, grid.getBoundingClientRect().height - head.getBoundingClientRect().height);
    wrap.style.setProperty('--hdr-y', (Math.min(dy, maxDy) / z) + 'px');
  }

  // 브랜드 이름을 누르면 표를 그 브랜드의 첫 행으로 이동
  function scrollToRow(id) {
    const wrap = root && root.querySelector('.table-wrap');
    const tr = wrap && [...tbodyEl().rows].find((r) => r.dataset.id === id);
    if (!tr) return;
    // 화면 위치(getBoundingClientRect)로 계산해야 폰의 확대·축소(CSS zoom) 상태에서도 정확하다
    // 표는 페이지와 함께 스크롤된다: 그 행이 상단 바와 고정된 제목 줄 바로 아래에 오도록 페이지를 스크롤
    const head = wrap.querySelector('thead th');
    const y = tr.getBoundingClientRect().top + window.scrollY - stickyTop(true);
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }

  // 이 화면의 표 본문. 잉팔잉사 화면에는 같은 컨테이너 안에 [기타] 표(wish.js)도 있어서, 모든 행·칸을 훑는 곳은 이 표 안으로 범위를 좁힌다.
  const ownBody = () => root.querySelector('.ink-layout > .table-area tbody');

  // 접근성 라벨의 "n행" 번호를 from(0부터) 이후로 다시 매김
  function relabel(from) {
    const rows = ownBody().querySelectorAll('tr');
    for (let i = from; i < rows.length; i++) {
      rows[i].querySelectorAll('.cell, .pick').forEach((el) => {
        el.setAttribute('aria-label', `${el.dataset.label} ${i + 1}행`);
      });
    }
  }

  // "소분"인 행: 소분 가능·가격 칸에 대각선, 입력 불가
  function syncLock(tr) {
    const id = tr.dataset.id;
    const sample = ((data[id] && data[id].kind) || '').startsWith('소분');
    tr.classList.toggle('is-sample', sample);
    tr.querySelectorAll('td.c-lockable .cell').forEach((input) => { input.disabled = sample; });
  }

  // 펄 잉크 행: 잉크명 칸을 연한 파랑으로 칠함 (CSS .is-pearl)
  function syncPearl(tr) {
    const pearl = !!(data[tr.dataset.id] && data[tr.dataset.id].pearl);
    tr.classList.toggle('is-pearl', pearl);
    const btn = tr.querySelector('.pearl-btn');
    if (btn) btn.setAttribute('aria-pressed', String(pearl));
  }

  // ── 발색 사진 ──
  // 사진 파일은 저장소의 img/swatch/ 에 두고, img/swatch/manifest.json 에 { "행 id": "img/swatch/파일명?v=버전" } 으로 연결한다.
  // (사진을 건네주면 작은 정사각형으로 잘라 넣고 이 목록을 갱신해 올린다. 링크를 따로 만들 필요가 없다)
  //
  // 구글 드라이브 폴더(config.js 의 drive)에 "브랜드 잉크명.jpg" 로 넣은 사진도 연결된다. 두 곳에 모두 있으면 저장소 사진이 우선.
  // 이름 비교: 한자·일본어 글자와 띄어쓰기·대소문자는 무시 (예: "Zerkon No.50 炕川 항천" = "zerkon no.50 항천.jpg").
  let swatchMap = null;
  let driveMap = {};                                   // 정리된 파일 이름 → 드라이브 파일 id
  const DRIVE_CACHE = 'inkventory.drive.v1';

  // 비교용 이름: 확장자·한자·가나·공백 제거, 소문자, 글자 조합 방식 통일
  function normName(s) {
    return String(s || '').normalize('NFC')
      .replace(/[぀-ヿ㐀-䶿一-鿿豈-﫿]/g, '')
      .replace(/\s+/g, '').toLowerCase();
  }

  function setDriveFiles(files) {
    const m = {};
    (files || []).forEach((f) => {
      if (!f || !f.id || !/^image\//.test(f.mimeType || '')) return;
      const k = normName(String(f.name || '').replace(/\.[^.]+$/, ''));
      if (k && !m[k]) m[k] = f.id;
    });
    driveMap = m;
  }

  async function fetchDriveFiles() {
    const cfg = (window.INKVENTORY_CONFIG || {}).drive;
    if (!cfg || !cfg.apiKey || !cfg.folderId) return null;
    const files = [];
    let token = '';
    for (let page = 0; page < 10; page++) {
      const qs = new URLSearchParams({
        q: `'${cfg.folderId}' in parents and trashed = false and mimeType contains 'image/'`,
        fields: 'nextPageToken,files(id,name,mimeType)',
        pageSize: '1000',
        key: cfg.apiKey,
      });
      if (token) qs.set('pageToken', token);
      const r = await fetch('https://www.googleapis.com/drive/v3/files?' + qs);
      if (!r.ok) throw new Error('drive ' + r.status);
      const j = await r.json();
      files.push(...(j.files || []));
      token = j.nextPageToken || '';
      if (!token) break;
    }
    return files;
  }

  function resyncSwatches() { if (root) ownBody().querySelectorAll('tr').forEach(syncSwatch); }

  async function loadSwatches() {
    if (swatchMap) return;
    swatchMap = {};
    // 지난번에 받아 둔 드라이브 목록으로 먼저 보여 주고, 새 목록을 받으면 갱신
    try {
      const c = JSON.parse(localStorage.getItem(DRIVE_CACHE) || 'null');
      if (c && Array.isArray(c.files)) setDriveFiles(c.files);
    } catch (err) { /* 무시 */ }
    const manifest = (async () => {
      try {
        const r = await fetch('img/swatch/manifest.json', { cache: 'no-cache' });   // 사진 자체는 오래 보관, 목록은 매번 확인
        if (r.ok) swatchMap = await r.json();
      } catch (err) { /* 사진이 없으면 빈 원 */ }
      resyncSwatches();
    })();
    const drive = (async () => {
      try {
        const files = await fetchDriveFiles();
        if (!files) return;
        setDriveFiles(files);
        try { localStorage.setItem(DRIVE_CACHE, JSON.stringify({ files })); } catch (err) { /* 저장 공간이 없어도 동작 */ }
      } catch (err) { /* 드라이브를 못 읽으면 저장소 사진만 */ }
      resyncSwatches();
    })();
    await Promise.all([manifest, drive]);
  }

  // 이 행에 쓸 사진: { thumb, full } 또는 null
  function swatchFor(tr) {
    const id = tr.dataset.id;
    const repo = swatchMap && swatchMap[id];
    if (repo) return { thumb: repo, full: fullSrc(repo), exp: fullSrc(repo) };
    const d = data[id];
    // 콜라보 브랜드("나가사와 고베 X 큐포도")는 가장 앞의 이름("나가사와 고베")만 써도 찾는다. 전체 이름으로 지어도 된다.
    const brand = (d && d.brand) || '';
    const lead = brand.split(/\s+[xX×]\s+/)[0];
    const fid = d && (driveMap[normName(brand + (d.name || ''))] || (lead !== brand && driveMap[normName(lead + (d.name || ''))]));
    if (fid) {
      const u = 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fid) + '&sz=w';
      // exp: 이미지로 합쳐 저장할 때 쓰는 주소. drive.google.com/thumbnail 은 한 번 넘겨 주는 과정에서 CORS 허용이 빠져서, 최종 주소(lh3)를 직접 쓴다
      return { thumb: u + '96', full: u + '1600', exp: 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(fid) + '=w1000' };
    }
    return null;
  }

  function syncSwatch(tr) {
    const holder = tr.querySelector('.swatch');
    if (!holder) return;
    const s = swatchFor(tr);
    const cur = holder.querySelector('img');
    if (!s) {
      if (cur) cur.remove();
      holder.classList.remove('has-img');
      holder.removeAttribute('role');
      holder.removeAttribute('tabindex');
      holder.removeAttribute('aria-label');
      delete holder.dataset.full;
      return;
    }
    holder.dataset.full = s.full;
    if (cur && cur.getAttribute('src') === s.thumb) return;
    holder.innerHTML = `<img src="${esc(s.thumb)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="28" height="28">`;
    holder.classList.add('has-img');
    holder.setAttribute('role', 'button');
    holder.setAttribute('tabindex', '0');
    holder.setAttribute('aria-label', '발색 사진 크게 보기');
  }

  // 원을 누르면 원본(img/swatch/full/ 의 같은 파일명)을 화면 가득 보여 주고, 뒤는 어둡게 가린다.
  // 어두운 부분을 누르면(또는 Esc) 닫힌다. 원본이 불러와지는 동안에는 작은 사진을 먼저 보여 준다.
  let lightbox = null;
  let lightboxFrom = null;

  function fullSrc(src) { return src.replace(/^img\/swatch\//, 'img/swatch/full/'); }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.remove();
    lightbox = null;
    document.documentElement.classList.remove('has-lightbox');
    if (lightboxFrom && lightboxFrom.isConnected) { try { lightboxFrom.focus({ preventScroll: true }); } catch (err) { /* 무시 */ } }
    lightboxFrom = null;
  }

  function openLightbox(holder) {
    const img = holder.querySelector('img');
    if (!img) return;
    closeLightbox();
    closeCtx();
    const thumb = img.getAttribute('src');
    const full = holder.dataset.full || fullSrc(thumb);
    const tr = holder.closest('tr');
    const d = tr && data[tr.dataset.id];
    const label = d ? [d.brand, d.name].filter(Boolean).join(' ') : '';

    lightbox = document.createElement('div');
    lightbox.className = 'lightbox';
    lightbox.setAttribute('role', 'dialog');
    lightbox.setAttribute('aria-modal', 'true');
    lightbox.setAttribute('aria-label', label ? `${label} 발색 사진` : '발색 사진');
    lightbox.tabIndex = -1;
    const big = document.createElement('img');
    big.className = 'lightbox__img';
    big.alt = label;
    big.referrerPolicy = 'no-referrer';
    big.src = thumb;                       // 원본이 오기 전까지 작은 사진을 보여 줌
    lightbox.appendChild(big);
    lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLightbox(); });   // 어두운 부분만 닫기
    document.body.appendChild(lightbox);
    document.documentElement.classList.add('has-lightbox');
    lightboxFrom = holder;
    lightbox.focus({ preventScroll: true });

    const loader = new Image();
    loader.onload = () => { if (lightbox && big.isConnected) big.src = full; };
    loader.src = full;                     // 원본이 없으면 작은 사진을 그대로 둠
  }

  document.addEventListener('keydown', (e) => {
    if (lightbox && e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
  });

  function fillRow(row) {
    syncCheck(row);
    syncSwatch(row);
    const d = data[row.dataset.id];
    if (!d) return;
    syncPearl(row);
    row.querySelectorAll('.cell').forEach((input) => {
      const v = d[input.dataset.f];
      if (typeof v === 'string' && input.value !== v && document.activeElement !== input) input.value = v;
      fitCell(input);
    });
    row.querySelectorAll('.pick').forEach((p) => {
      const v = d[p.dataset.f];
      setPick(p, typeof v === 'string' ? v : '');
    });
    syncBars(row);
    syncPortionsMark(row);
    syncSwitch(row);
    syncLock(row);
  }

  // 칸의 글자를 바깥 상자(.cell-wrap)의 data-v 에도 적어 둔다. CSS 가 이 글자를 보이지 않게 같은 폭으로 그려서 칸(행)의 높이를 정하므로,
  // 긴 글자는 단어 단위로 자동 줄바꿈되고 행이 알아서 늘어난다 (직접 줄바꿈은 Shift + Enter).
  function fitCell(el) {
    if (el.parentNode && el.parentNode.dataset) el.parentNode.dataset.v = el.value;
  }

  function fillAll() {
    ownBody().querySelectorAll('tr').forEach(fillRow);
  }

  function applyEditable() {
    if (!root) return;
    if (isAdminMode()) loadPrivate();                    // 관리자 모드가 되면 관리자 전용 데이터를 불러옴
    else if (privState !== 'idle') dropPrivate();        // 일반 모드로 돌아오면 메모리와 화면에서 지움
    if (hscrollSync) hscrollSync();                      // 일반/관리자 배치가 바뀌면 표 너비가 달라지므로 가로 스크롤 필요 여부를 다시 확인
    const edit = canEdit();
    root.querySelectorAll('.bar').forEach((bar) => { bar.inert = !canBars(); bar.title = canBars() ? '우클릭: 막대 추가·삭제' : ''; });
    if (!edit) { closeCtx(); if (colorMode === 'classify') closeColorMenu(false); }   // 색 고르기 창 중 '필터'는 일반 모드에서도 쓰므로 그대로 둠
    if (!edit) root.querySelector('.row-add').classList.remove('is-on');
    ownBody().querySelectorAll('.cell').forEach((input) => {
      const ok = canCell(input.dataset.f);
      input.readOnly = !ok;
      input.tabIndex = ok ? 0 : -1;
    });
    root.querySelectorAll('.pick').forEach((p) => { p.tabIndex = edit ? 0 : -1; });
    root.querySelectorAll('.pill-switch').forEach((b) => { b.disabled = !edit; });
    root.querySelectorAll('.chk').forEach((b) => { b.disabled = !canCheck(); });
    syncCheckHead();
    root.classList.toggle('is-editable', edit);
    if (sortTopBtn) sortTopBtn.hidden = !edit;          // 정렬은 관리자 모드에서만 (상단 바)
    if (foldTopBtn) foldTopBtn.hidden = !isAdminMode();   // 접은글 버튼도 관리자 모드에서만
    if (exportTopBtn) exportTopBtn.hidden = !edit;
    if (bellTopBtn) bellTopBtn.hidden = !edit;          // 판매 완료 알림(bell)도 관리자 모드에서만
    if (!edit) closeBell(false);
    updateBell();
    if (isTrade() && window.INKNOTICE) { window.INKNOTICE.setEditable(noticeEditable()); renderInfoCard(); }   // 교환 표 편집·안내 수정(연필)은 관리자 모드에서만
    if (zoomRefresh) zoomRefresh();                      // 배치가 바뀌면 확대·축소 범위도 다시 계산
    if (barFit) barFit();                                // 잔량 막대 길이도 다시 맞춤
    if (!edit) { closeMenu(false); clearSelection(); }
    if (!isAdminMode()) {
      closeFilterMenu(false);
      if (colorMode === 'classify') closeColorMenu(false);
      if (kindFilter) { kindFilter = ''; rebuildRows(); applyEditable(); return; }   // 일반 모드로 돌아오면 본병/소분 필터는 풀고 모든 행을 다시 보여 줌 (색 필터는 일반 모드에서도 쓰므로 그대로)
    }
    updateFilterUi();
    if (isAdminMode()) INKFB.db().catch(() => {});   // 관리자 모드가 되면 저장용 SDK 를 미리 받아 둠 (첫 저장이 빠르게)
    showStatus();
  }

  // ── 잔량 열만 늘어나고 막대도 같이 길어지게 ──
  // 막대 길이는 10의 배수(칸 폭이 정수 px)로 맞추고, 남는 몇 px 는 좌우로 나눠서 가운데에 둔다.
  let resizeObs = null;

  let barFit = null;   // 배치가 바뀌었을 때 막대 길이를 다시 맞추기 위해

  let foldAnimTimer = 0;
  // 옆으로 접은글 [잉팔잉사] (보유 잉크, 관리자 모드): 열 보이기/숨기기는 CSS (.fold-open), 여기서는 표 너비와 배율 범위를 다시 맞춘다.
  function setFold(open) {
    foldOpen = !!open;
    if (!root || isTrade()) return;
    root.classList.remove('fold-anim');            // 새로 보이는 열이 부드럽게 나타나도록 짧은 애니메이션 (CSS .fold-anim)
    void root.offsetWidth;
    root.classList.add('fold-anim');
    clearTimeout(foldAnimTimer);
    foldAnimTimer = setTimeout(() => { if (root) root.classList.remove('fold-anim'); }, 320);   // 사이드바와 같은 시간(--dur 260ms) 뒤에 끝
    root.classList.toggle('fold-open', foldOpen);
    root.querySelectorAll('.fold-btn').forEach((b) => b.setAttribute('aria-expanded', String(foldOpen)));
    if (foldTopBtn) foldTopBtn.setAttribute('aria-expanded', String(foldOpen));
    // 펼치면 비고 열이 숨으므로, 접었을 때 무엇이 나오는지 알 수 있게 이름을 [비고]로 바꾼다 (화살표 방향은 CSS 가 바꿈)
    const foldName = foldOpen ? '비고' : '소분 여부';
    const foldTitle = foldOpen ? '비고 열 보기' : '소분 가능·잉팔잉사·가격 열 보기';
    [...root.querySelectorAll('.fold-btn'), foldTopBtn].forEach((b) => {
      if (!b) return;
      const l = b.querySelector('.fold-lbl');
      if (l) l.textContent = foldName;
      b.title = foldTitle;
    });
    const table = root.querySelector('table.grid');
    if (table) table.style.minWidth = adminW() + 'px';
    root.style.setProperty('--admin-w', adminW() + 'px');
    closeMenu(false);
    closeFilterMenu(false);
    closeColorMenu(false);
    closeCtx();
    clearSelection();
    if (hscrollSync) hscrollSync();
    if (zoomRefresh) zoomRefresh();
    if (barFit) barFit();
  }

  function setupBarFit(container) {
    const table = container.querySelector('table.grid');
    const th = table.querySelectorAll('thead th')[LEVEL_COL];
    container.style.setProperty('--normal-w', normalTableW() + 'px');   // 일반 모드 배치의 표 너비 (표와 바깥 배치가 함께 참고)
    container.style.setProperty('--admin-w', adminW() + 'px');   // 관리자 배치의 표 너비 (폰에서 확대·축소의 기준)
    const fit = () => {
      if (document.documentElement.dataset.layout === 'normal') { positionSelection(); return; } // 일반 배치에는 막대가 없음
      const inner = th.getBoundingClientRect().width / gridZoom() - 24 - 1;   // 좌우 여백 12px씩 + 오른쪽 선 1px
      const desktop = window.matchMedia('(min-width: 801px)').matches;
      const bar = Math.max(desktop && ckOn() ? BAR_MIN_CK : desktop && !isTrade() ? BAR_MIN_DESKTOP : BAR_MIN, Math.floor(inner / STEPS) * STEPS);
      const ml = Math.max(0, Math.floor((inner - bar) / 2));
      table.style.setProperty('--bar-w', bar + 'px');
      table.style.setProperty('--bar-ml', ml + 'px');
      positionSelection();
    };
    if (resizeObs) resizeObs.disconnect();
    resizeObs = new ResizeObserver(fit);
    resizeObs.observe(th);
    barFit = fit;
    fit();
  }

  // ── 본병/소분 드롭다운 ──────────────────
  // 칸에 값을 표시: 본병/소분은 색이 다른 알약(칩). 목록에 없는 예전 글자는 회색 칩.
  function setPick(btn, value) {
    const text = btn.querySelector('.pick-text');
    text.textContent = value;
    text.dataset.kind = value.startsWith('본병') ? 'bottle' : value.startsWith('소분') ? 'sample' : (value ? 'other' : '');
    btn.classList.toggle('has-value', !!value);
  }

  let menuEl = null;    // <ul class="menu"> (표 바깥에 둬서 스크롤 영역에 잘리지 않음)
  let menuFor = null;   // 지금 메뉴가 열려 있는 칸의 버튼(.pick)

  function openMenu(btn) {
    if (!root || !menuEl) return;
    closeColorMenu(false);
    const id = btn.closest('tr').dataset.id;
    const current = (data[id] && data[id].kind) || '';
    const firstBottle = KIND_OPTIONS.findIndex((v) => v.startsWith('본병'));

    let html = '';
    KIND_OPTIONS.forEach((v, i) => {
      if (i === firstBottle) html += '<li class="menu-sep" role="separator"></li>'; // 소분 / 본병 구분선
      html += `<li role="option" tabindex="-1" data-v="${esc(v)}" aria-selected="${v === current}">${esc(v)}</li>`;
    });
    if (current) html += '<li class="menu-sep" role="separator"></li><li class="menu-clear" role="option" tabindex="-1" data-v="" aria-selected="false">비우기</li>';
    menuEl.innerHTML = html;
    menuEl.hidden = false;

    // 칸 바로 아래에 띄우되, 화면 아래로 넘치면 위로
    const area = root.querySelector('.table-area').getBoundingClientRect();
    const cell = btn.closest('td').getBoundingClientRect();
    menuEl.style.minWidth = cell.width + 'px';
    menuEl.style.maxHeight = '';
    const mw = menuEl.offsetWidth;
    const fullH = menuEl.offsetHeight;
    const spaceBelow = window.innerHeight - cell.bottom - 8;
    const spaceAbove = cell.top - 8;
    const below = spaceBelow >= fullH || spaceBelow >= spaceAbove;   // 공간이 더 넓은 쪽으로
    const mh = Math.min(fullH, below ? spaceBelow : spaceAbove);     // 그래도 모자라면 메뉴 안에서 스크롤
    menuEl.style.maxHeight = mh + 'px';
    const left = Math.max(0, Math.min(cell.left, window.innerWidth - mw - 8));
    menuEl.style.left = (left - area.left) + 'px';
    menuEl.style.top = ((below ? cell.bottom : cell.top - mh) - area.top) + 'px';

    menuFor = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('is-open');
    (menuEl.querySelector('[aria-selected="true"]') || menuEl.querySelector('[role="option"]')).focus();
  }

  function closeMenu(focusBtn) {
    if (menuEl) menuEl.hidden = true;
    if (!menuFor) return;
    const btn = menuFor;
    menuFor = null;
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('is-open');
    if (focusBtn) btn.focus();
  }

  function choose(value) {
    const btn = menuFor;
    if (!btn) return;
    const tr = btn.closest('tr');
    const id = tr.dataset.id;
    const current = (data[id] && data[id].kind) || '';
    closeMenu(true);
    if (!canEdit() || value === current) return;
    const was = canPortionOf(id);   // 바꾸기 전의 스위치 모습 (저장된 값이 없던 행도 그대로 유지하려고 아래에서 값으로 적어 둠)
    setPick(btn, value);
    queueSave(id, 'kind', value);
    syncLock(tr);          // 소분이면 소분 가능·가격 칸에 대각선 + 입력 잠금
    if (value.startsWith('소분')) setCanPortion(tr, false);   // 소분을 고르면 소분 가능 스위치는 자동으로 꺼짐
    else if (typeof data[id].canPortion !== 'boolean') setCanPortion(tr, was);   // 그 밖의 선택은 스위치를 건드리지 않음
    if (reflectFilters(id)) return;   // 본병/소분 필터에 더 이상 맞지 않으면 행이 바로 사라짐
    positionSelection();
  }

  // 메뉴 바깥을 누르면 닫기 (한 번만 등록)
  document.addEventListener('pointerdown', (e) => {
    if (menuFor && !menuEl.contains(e.target) && !menuFor.contains(e.target)) closeMenu(false);
  });
  window.addEventListener('resize', () => closeMenu(false));

  // ── 본병/소분 필터 (제목 줄의 chevron 드롭다운) ──
  // 본병 / 소분 중 하나를 고르면 그 종류의 행만 표에 나온다. 고른 것을 풀려면 목록 맨 아래 "필터 해제".
  // 보기만 바꾸는 기능이라 데이터는 그대로이고, 필터가 켜져 있는 동안에는 행 추가 아이콘을 쓰지 않는다 (보이는 행 번호와 저장된 순서가 달라서).
  const FILTER_OPTIONS = ['본병', '소분'];
  let fMenuEl = null;   // <ul class="menu filter-menu">

  function closeFilterMenu(focusBtn) {
    if (!fMenuEl || fMenuEl.hidden) return;
    fMenuEl.hidden = true;
    const btn = root && root.querySelector('.th-filter[data-f="kind"]');
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focusBtn) btn.focus(); }
  }

  function updateFilterUi() {
    const btn = root && root.querySelector('.th-filter[data-f="kind"]');
    if (!btn) return;
    btn.classList.toggle('is-on', kindFilterOn());
    btn.title = kindFilterOn() ? `${kindFilter}만 보는 중 (누르면 바꾸거나 해제)` : '본병/소분 골라 보기';
    btn.setAttribute('aria-label', kindFilterOn() ? `본병/소분 필터: ${kindFilter}만 보는 중` : '본병/소분 필터');
    updateColorUi();
  }

  function openFilterMenu() {
    const btn = root && root.querySelector('.th-filter[data-f="kind"]');
    if (!btn || !fMenuEl || !isAdminMode()) return;
    closeMenu(false);
    closeCtx();
    closeColorMenu(false);
    let html = FILTER_OPTIONS.map((v) => `<li role="option" tabindex="-1" data-v="${v}" aria-selected="${v === kindFilter}">${v}</li>`).join('');
    if (kindFilter) html += '<li class="menu-sep" role="separator"></li><li class="menu-clear" role="option" tabindex="-1" data-v="" aria-selected="false">필터 해제</li>';
    fMenuEl.innerHTML = html;
    fMenuEl.hidden = false;
    // 제목 칸 바로 아래에 띄우되, 화면 아래로 넘치면 위로 (표 바깥에 있는 메뉴라서 확대·축소의 영향을 받지 않는다)
    const area = root.querySelector('.table-area').getBoundingClientRect();
    const cell = btn.closest('th').getBoundingClientRect();
    fMenuEl.style.minWidth = Math.max(cell.width, 110) + 'px';
    fMenuEl.style.maxHeight = '';
    const mw = fMenuEl.offsetWidth;
    const fullH = fMenuEl.offsetHeight;
    const spaceBelow = window.innerHeight - cell.bottom - 8;
    const spaceAbove = cell.top - 8;
    const below = spaceBelow >= fullH || spaceBelow >= spaceAbove;
    const mh = Math.min(fullH, below ? spaceBelow : spaceAbove);
    fMenuEl.style.maxHeight = mh + 'px';
    const left = Math.max(0, Math.min(cell.left, window.innerWidth - mw - 8));
    fMenuEl.style.left = (left - area.left) + 'px';
    fMenuEl.style.top = ((below ? cell.bottom : cell.top - mh) - area.top) + 'px';
    btn.setAttribute('aria-expanded', 'true');
    (fMenuEl.querySelector('[aria-selected="true"]') || fMenuEl.querySelector('[role="option"]')).focus();
  }

  function setKindFilter(v) {
    closeFilterMenu(true);
    if (!root || !isAdminMode() || v === kindFilter) return;
    kindFilter = v;
    rebuildRows();
    applyEditable();
  }

  document.addEventListener('pointerdown', (e) => {
    if (fMenuEl && !fMenuEl.hidden && !fMenuEl.contains(e.target) && !e.target.closest('th.col-kind')) closeFilterMenu(false);
  });
  window.addEventListener('resize', () => closeFilterMenu(false));

  // ── 발색 색 고르기 창 (원 13개, 5×3) ──
  // 같은 창을 두 곳에서 쓴다.
  //  - 'filter'  : 발색 제목 칸의 chevron. 색 하나를 고르면 그 색으로 분류된 행만 나온다 (다시 누르거나 "필터 해제"로 풀기).
  //  - 'classify': 발색 칸을 우클릭 → "색 분류 선택". 이 행이 어떤 색으로 분류될지 여러 개 고를 수 있다 (누를 때마다 바로 저장, 창은 열려 있음).
  let cMenuEl = null;       // <div class="menu color-menu">
  let colorMode = '';       // '' | 'filter' | 'classify'
  let colorTarget = '';     // classify 일 때 대상 행 id
  let colorAnchor = null;   // 창을 붙여 둘 칸 (제목 칸 또는 발색 칸)
  const colorBtn = () => root && root.querySelector('.th-filter[data-f="swatch"]');
  const colorName = (k) => (k === COLOR_NONE ? '색 미분류' : (COLOR_OPTIONS.find((o) => o.k === k) || {}).n || '');

  function placeColorMenu() {
    if (!root || !cMenuEl || !colorAnchor) return;
    const area = root.querySelector('.table-area').getBoundingClientRect();
    const cell = colorAnchor.getBoundingClientRect();
    cMenuEl.style.maxHeight = '';
    const mw = cMenuEl.offsetWidth;
    const fullH = cMenuEl.offsetHeight;
    const spaceBelow = window.innerHeight - cell.bottom - 8;
    const spaceAbove = cell.top - 8;
    const below = spaceBelow >= fullH || spaceBelow >= spaceAbove;
    const mh = Math.min(fullH, below ? spaceBelow : spaceAbove);
    cMenuEl.style.maxHeight = mh + 'px';
    const left = Math.max(0, Math.min(cell.left, window.innerWidth - mw - 8));
    cMenuEl.style.left = (left - area.left) + 'px';
    cMenuEl.style.top = ((below ? cell.bottom : cell.top - mh) - area.top) + 'px';
  }

  function renderColorMenu(focusKey) {
    if (!cMenuEl) return;
    const filter = colorMode === 'filter';
    const picked = filter ? (colorFilter ? [colorFilter] : []) : colorsOf(colorTarget);
    const dots = COLOR_OPTIONS.map((o) => `<button class="color-dot" type="button" data-c="${o.k}" style="--dot:${o.c}" title="${o.n}" aria-label="${o.n}" aria-pressed="${picked.includes(o.k)}"></button>`).join('');
    const none = filter ? `<button class="color-dot color-none" type="button" data-c="${COLOR_NONE}" title="색 미분류 (색을 고르지 않은 행)" aria-label="색 미분류 (색을 고르지 않은 행)" aria-pressed="${picked.includes(COLOR_NONE)}"></button>` : '';
    cMenuEl.innerHTML = `<p class="color-cap">${filter ? '필터' : '복수 선택 가능'}</p><div class="color-grid">${dots}${none}</div>`
      + (picked.length ? `<button class="color-clear" type="button">${filter ? '필터 해제' : '모두 해제'}</button>` : '');
    if (!cMenuEl.hidden) placeColorMenu();
    if (focusKey) { const d = cMenuEl.querySelector(`.color-dot[data-c="${focusKey}"]`); if (d) d.focus({ preventScroll: true }); }
  }

  function openColorMenu(mode, anchor, id) {
    if (!root || !cMenuEl || isTrade() || (mode === 'classify' && !canEdit())) return;
    closeMenu(false);
    closeFilterMenu(false);
    closeCtx();
    colorMode = mode;
    colorTarget = id || '';
    colorAnchor = anchor;
    renderColorMenu();
    cMenuEl.hidden = false;
    placeColorMenu();
    const b = colorBtn();
    if (b) b.setAttribute('aria-expanded', String(mode === 'filter'));
    (cMenuEl.querySelector('.color-dot[aria-pressed="true"]') || cMenuEl.querySelector('.color-dot')).focus({ preventScroll: true });
  }

  function closeColorMenu(focusBtn) {
    if (!cMenuEl || cMenuEl.hidden) return;
    const wasFilter = colorMode === 'filter';
    const doneId = colorMode === 'classify' ? colorTarget : '';
    cMenuEl.hidden = true;
    colorMode = '';
    colorTarget = '';
    colorAnchor = null;
    const b = colorBtn();
    if (b) { b.setAttribute('aria-expanded', 'false'); if (focusBtn && wasFilter) b.focus(); }
    // 색을 분류하는 동안(복수 선택)에는 행이 필터에 안 맞게 돼도 그대로 두고, 창을 닫은 뒤에 표에서 뺀다
    if (doneId) reflectFilters(doneId);
  }

  function updateColorUi() {
    const b = colorBtn();
    if (!b) return;
    b.classList.toggle('is-on', colorFilterOn());
    b.title = colorFilterOn() ? `${colorName(colorFilter)}만 보는 중 (누르면 바꾸거나 해제)` : '색으로 골라 보기';
    b.setAttribute('aria-label', colorFilterOn() ? `발색 색 필터: ${colorName(colorFilter)}만 보는 중` : '발색 색 필터');
  }

  function setColorFilter(v) {
    closeColorMenu(true);
    if (!root || v === colorFilter) return;
    colorFilter = v;
    rebuildRows();
    applyEditable();
  }

  // 필터(본병/소분·색)가 켜져 있을 때 방금 바꾼 행이 더 이상 조건에 맞지 않으면 바로 표에서 뺀다 (색 창·메뉴도 함께 닫힘)
  function reflectFilters(id) {
    if (!root || !anyFilterOn() || shownIds().includes(id)) return false;
    rebuildRows();
    applyEditable();
    return true;
  }

  // 색 하나를 눌렀을 때
  function pickColor(k) {
    if (colorMode === 'filter') { if (k === COLOR_NONE || COLOR_KEYS.includes(k)) setColorFilter(k === colorFilter ? '' : k); return; }
    if (colorMode !== 'classify' || !canEdit() || !COLOR_KEYS.includes(k)) return;
    const cur = new Set(colorsOf(colorTarget));
    if (cur.has(k)) cur.delete(k); else cur.add(k);
    queueSave(colorTarget, 'colors', COLOR_KEYS.filter((x) => cur.has(x)));   // 항상 같은 순서로 저장
    renderColorMenu(k);   // 필터에 안 맞게 된 행은 창을 닫을 때 빠진다 (closeColorMenu)
  }

  function clearColors() {
    if (colorMode === 'filter') { setColorFilter(''); return; }
    if (colorMode !== 'classify' || !canEdit()) return;
    queueSave(colorTarget, 'colors', []);
    renderColorMenu();
  }

  document.addEventListener('pointerdown', (e) => {
    if (!cMenuEl || cMenuEl.hidden || cMenuEl.contains(e.target)) return;
    if (colorMode === 'filter' && e.target.closest('th.col-swatch')) return;   // 제목 칸을 다시 누르면 그 클릭이 닫아 줌
    closeColorMenu(false);
  });
  window.addEventListener('resize', () => closeColorMenu(false));

  // ── 칸 선택 + 채우기 핸들 (스프레드시트처럼) ──
  // 내용이 있는 칸을 선택하면 테두리 오른쪽 아래 꼭짓점에 작은 원이 나타난다.
  // 그 원을 누른 채 아래로 끌면, 지나간 칸에 선택한 칸과 같은 내용이 채워진다.
  // (끌어서 지나간 칸의 기존 내용은 덮어쓴다. 소분 행의 대각선 칸은 건너뛴다.)
  let sel = null;       // { c: 열 번호, r0: 위쪽 행, r1: 아래쪽 행, src: 원본 행 }  (위로 끌면 원본이 r1, 아래로 끌면 r0)
  let drag = null;      // 끄는 중: { c, s, t, y }
  let selBox = null;
  let handle = null;
  let dragRaf = 0;

  const tbodyEl = () => root.querySelector('.table-wrap tbody');

  // 폰에서는 표 전체를 CSS zoom 으로 키우고 줄인다. offsetTop/offsetHeight 는 확대 전 길이, getBoundingClientRect 는 화면에 보이는 길이라서,
  // 둘을 섞어 쓰는 곳(선택 상자, 채우기, 행 추가)은 이 배율(z)로 맞춘다. 확대하지 않을 때는 1.
  function gridZoom() {
    const t = root && root.querySelector('table.grid');
    if (!t || !t.offsetWidth) return 1;
    const z = t.getBoundingClientRect().width / t.offsetWidth;
    return z > 0 ? z : 1;
  }

  // 칸의 값 (채우기용). 잔량 칸은 채우기 대상이 아니라서 비워 둔다.
  function valueAt(r, c) {
    const tr = tbodyEl().rows[r];
    if (!tr) return '';
    const d = data[tr.dataset.id] || {};
    const v = d[COLUMNS[c].key];
    return typeof v === 'string' ? v : '';
  }
  const isEmptyValue = (v) => !v;
  const sameValue = (a, b) => a === b;

  // 표 위쪽 기준 높이(rel)에 해당하는 행 번호 (행마다 높이가 달라도 됨)
  function rowIndexAtRel(rel) {
    const rows = tbodyEl().rows;
    const z = gridZoom();
    let lo = 0;
    let hi = rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (rows[mid].offsetTop * z <= rel) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  function clearSelection() {
    sel = null;
    if (selBox) { selBox.hidden = true; handle.hidden = true; }
  }

  function positionSelection() {
    if (!root || !selBox) return;
    if (!sel || !canEdit()) { selBox.hidden = true; handle.hidden = true; return; }
    const tbody = tbodyEl();
    const top = tbody.rows[sel.r0] && tbody.rows[sel.r0].cells[sel.c];
    const bottom = tbody.rows[sel.r1] && tbody.rows[sel.r1].cells[sel.c];
    if (!top || !bottom) { selBox.hidden = true; handle.hidden = true; return; }

    const wrap = root.querySelector('.table-wrap');
    const table = root.querySelector('table.grid');
    const w = wrap.getBoundingClientRect();
    const a = top.getBoundingClientRect();
    const b = bottom.getBoundingClientRect();
    const left = a.left - w.left - wrap.clientLeft + wrap.scrollLeft;
    const y = a.top - w.top - wrap.clientTop + wrap.scrollTop;
    const width = a.width;
    const height = b.bottom - a.top;

    selBox.style.cssText = `left:${left}px;top:${y}px;width:${width}px;height:${height}px`;
    selBox.hidden = false;

    // 핸들은 원본 칸에 내용이 있을 때만(잔량 칸은 제외). 표 가장자리 밖으로 삐져나가 스크롤이 생기지 않게 안쪽으로 맞춤
    const fillable = COLUMNS[sel.c].key !== 'level';
    handle.hidden = !(fillable && !isEmptyValue(valueAt(sel.src, sel.c)));
    const zz = gridZoom();
    handle.style.left = Math.min(left + width, table.offsetWidth * zz - 5) + 'px';
    handle.style.top = Math.min(y + height, table.offsetHeight * zz - 5) + 'px';
  }

  // 잉팔잉사에서는 소분 가능·가격만 고칠 수 있다 (나머지는 보유 잉크에서 고치면 여기에도 바로 반영됨)
  const TRADE_EDITABLE = ['portions', 'price'];
  const columnEditable = (key) => !isTrade() || TRADE_EDITABLE.includes(key);

  // 방향키·Enter 로 옆 행의 칸으로 옮길 때: 브라우저 기본 동작(focus)은 칸이 화면 밖이면 표 가운데로 휙 옮겨 버린다.
  // 스프레드시트처럼 focus 는 스크롤 없이 하고, 새 칸이 보일 만큼만(맨 아래 칸이면 표 바닥에, 맨 위면 제목 줄 바로 아래에) 스크롤한다.
  function focusCellNearest(el) {
    el.focus({ preventScroll: true });
    const tr = el.closest('tr');
    if (!root || !tr) return;
    const top = stickyTop(true);                                                           // 상단 바 + 고정된 제목 줄 아래부터가 보이는 영역
    const bottom = window.innerHeight;
    const r = tr.getBoundingClientRect();                                                  // 화면에 보이는 위치 (폰의 확대·축소 상태에서도 같은 기준)
    // 화면 배율(예: 125%)에서는 칸 위치가 소수점이라 딱 맞추면 1px 미만이 가려져 보일 수 있어, 아래는 2px, 위는 1px 여유를 둔다
    if (r.bottom > bottom - 2) window.scrollBy(0, Math.ceil(r.bottom - (bottom - 2)));
    else if (r.top < top + 1) window.scrollBy(0, -Math.ceil(top + 1 - r.top));
    if (!tr.nextElementSibling) window.scrollTo(0, document.documentElement.scrollHeight);    // 맨 아래 행이면 페이지 끝(아래 여유 포함)까지
    else if (!tr.previousElementSibling) window.scrollTo(0, 0);                              // 맨 위 행이면 페이지 맨 위까지
  }

  function selectCell(td) {
    if (!canEdit() || !td || !td.parentElement) return;
    if (!columnEditable(COLUMNS[td.cellIndex] && COLUMNS[td.cellIndex].key) || td.classList.contains('c-switch')) { clearSelection(); return; }   // 스위치 칸은 채우기 선택 대상이 아님
    sel = { c: td.cellIndex, r0: td.parentElement.sectionRowIndex, r1: td.parentElement.sectionRowIndex, src: td.parentElement.sectionRowIndex };
    positionSelection();
  }

  function applyFill(c, s, t) {
    const key = COLUMNS[c].key;
    if (key === 'level' || !columnEditable(key)) return;   // 잔량 칸은 채우기 제외, 잉팔잉사에서는 소분 가능·가격만
    const val = valueAt(s, c);
    const tbody = tbodyEl();
    const step = t >= s ? 1 : -1;                          // 아래로 끌면 원본 아래 행들, 위로 끌면 원본 위 행들을 채운다
    for (let i = s + step; step > 0 ? i <= t : i >= t; i += step) {
      const tr = tbody.rows[i];
      if (!tr) break;
      if (COLUMNS[c].lockable && tr.classList.contains('is-sample')) continue; // 대각선 칸은 건너뜀
      if (sameValue(valueAt(i, c), val)) continue;
      const was = key === 'kind' ? canPortionOf(tr.dataset.id) : true;
      if (key === 'kind') setPick(tr.querySelector('.pick'), val);
      else { const cell = tr.querySelector(`.cell[data-f="${key}"]`); cell.value = val; fitCell(cell); }
      queueSave(tr.dataset.id, key, val);
      if (key === 'kind') {
        syncLock(tr);
        if (val.startsWith('소분')) setCanPortion(tr, false);
        else if (typeof data[tr.dataset.id].canPortion !== 'boolean') setCanPortion(tr, was);
      }
      if (key === 'portions') syncPortionsMark(tr);
      if (key === 'brand' || key === 'name') syncSwatch(tr);
    }
    if (key === 'brand' || key === 'name') renderBrands();
  }

  // ── 행 삭제 (보유 잉크 화면, 관리자 모드) ──
  // 순서(order)에서 빼고, 공개·관리자 전용 문서의 이 행 데이터도 지운다. (데이터만 남기면 "순서에 없는 행" 안전장치가 다시 살려 낸다)
  function deleteRow(id) {
    if (isTrade() || !root || !canEdit()) return;
    const i = order.indexOf(id);
    if (i < 0) return;
    const d = data[id] || {};
    const label = [cleanBrand(d.brand), String(d.name || '').trim()].filter(Boolean).join(' ');
    // 내용이 하나도 없는 빈 행은 물어보지 않고 바로 지운다. 내용이 있으면 한 번 확인.
    const empty = !['brand', 'name', 'note', 'kind', 'portions', 'price'].some((k) => hasText(d[k])) && !d.pearl && !getLevels(id).some((v) => v > 0);
    if (!empty && !window.confirm(`"${label || '이름 없는'}" 행을 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`)) return;
    order.splice(i, 1);
    delete data[id];
    if (privData && privData.rows) delete privData.rows[id];
    [...pending.keys()].forEach((k) => { if (k.startsWith(id + '|')) pending.delete(k); });   // 이 행의 저장 대기 중이던 수정은 버림
    pending.set('@del|' + id, { del: id });
    queueOrder();
    const tr = [...tbodyEl().rows].find((r) => r.dataset.id === id);
    if (tr) tr.remove();
    relabel(0);
    clearSelection();
    closeMenu(false);
    renderBrands();
    emitStats();
  }

  // ── 우클릭(폰은 막대를 길게 누르기) 메뉴: 행 삭제 / 막대 추가 / 이 막대 삭제 ──
  let ctxEl = null;           // 메뉴 요소 (body 에 한 번만 만듦)
  let ctxTarget = null;       // { id, bi }  (어느 행의 몇 번째 막대에서 열었는지)
  let longPress = null;       // 길게 누르기 감시 { timer, x, y }
  let suppressClick = false;  // 길게 눌러 메뉴를 연 뒤 따라오는 클릭은 무시

  function ensureCtx() {
    if (ctxEl) return ctxEl;
    ctxEl = document.createElement('ul');
    ctxEl.className = 'menu ctx-menu';
    ctxEl.setAttribute('role', 'menu');
    ctxEl.setAttribute('aria-label', '행·잔량 막대');
    ctxEl.hidden = true;
    ctxEl.innerHTML = '<li role="menuitem" tabindex="-1" data-act="add">막대 추가</li><li role="menuitem" tabindex="-1" data-act="del">이 막대 삭제</li>' +
      '<li class="menu-sep" role="separator" aria-hidden="true" data-sep></li><li role="menuitem" tabindex="-1" data-act="color">색 분류 선택</li>' +
      '<li class="menu-sep" role="separator" aria-hidden="true" data-sep2></li><li role="menuitem" tabindex="-1" data-act="above">위에 행 추가</li><li role="menuitem" tabindex="-1" data-act="below">아래에 행 추가</li>' +
      '<li class="menu-sep" role="separator" aria-hidden="true" data-sep3></li><li role="menuitem" tabindex="-1" data-act="row" class="menu-danger">행 삭제</li>';
    document.body.appendChild(ctxEl);
    ctxEl.addEventListener('click', (e) => {
      const li = e.target.closest('[role="menuitem"]');
      if (li && li.getAttribute('aria-disabled') !== 'true') runCtx(li.dataset.act);
    });
    ctxEl.addEventListener('keydown', (e) => {
      const items = [...ctxEl.querySelectorAll('[role="menuitem"]')].filter((li) => li.getAttribute('aria-disabled') !== 'true' && li.style.display !== 'none');
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) runCtx(items[i].dataset.act); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeCtx(); }
    });
    return ctxEl;
  }

  const isPhone = () => window.matchMedia('(max-width: 800px)').matches;

  function openCtx(x, y, tr, bi, onSwatch) {
    const el = ensureCtx();
    closeColorMenu(false);
    const full = canEdit();   // CHECKLIST MODE 에서는 막대 추가·삭제만 (색 분류·행 추가 없음)
    onSwatch = onSwatch && full;
    const levels = getLevels(tr.dataset.id);
    ctxTarget = { id: tr.dataset.id, bi };
    const add = el.querySelector('[data-act="add"]');
    const del = el.querySelector('[data-act="del"]');
    const rowItem = el.querySelector('[data-act="row"]');
    const onBar = bi >= 0;                                    // 막대 위에서 열었을 때만 막대 항목을 보여 줌
    [add, del, el.querySelector('[data-sep]')].forEach((li) => { li.style.display = onBar ? '' : 'none'; });
    const colorItem = el.querySelector('[data-act="color"]');
    [colorItem, el.querySelector('[data-sep2]')].forEach((li) => { li.style.display = onSwatch ? '' : 'none'; });   // 발색 칸에서 열었을 때만
    add.setAttribute('aria-disabled', String(levels.length >= MAX_BARS));
    del.setAttribute('aria-disabled', String(levels.length <= 1));
    // 폰(800px 이하)에는 행 추가 아이콘이 없어서 위·아래에 행 추가도 이 메뉴에서 한다 (필터가 켜져 있으면 행 추가는 쓰지 않음)
    const canAdd = full && isPhone() && !isTrade() && !anyFilterOn();
    const above = el.querySelector('[data-act="above"]');
    const below = el.querySelector('[data-act="below"]');
    above.style.display = canAdd && order.indexOf(tr.dataset.id) >= 1 ? '' : 'none';   // 맨 윗줄 위에는 추가하지 않는다 (전의 행 추가 아이콘과 같음)
    below.style.display = canAdd ? '' : 'none';
    el.querySelector('[data-sep3]').style.display = canAdd ? '' : 'none';
    el.hidden = false;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + 'px';
    const first = onBar ? (add.getAttribute('aria-disabled') === 'true' ? del : add) : onSwatch ? colorItem : [...el.querySelectorAll('[role="menuitem"]')].find((li) => li.style.display !== 'none');
    (first || rowItem).focus();
  }

  function closeCtx() {
    if (ctxEl) ctxEl.hidden = true;
    ctxTarget = null;
  }

  function runCtx(act) {
    const t = ctxTarget;
    closeCtx();
    if (!t || !root || !(canEdit() || ((act === 'add' || act === 'del') && canBars()))) return;
    if (act === 'row') { deleteRow(t.id); return; }
    if (act === 'above' || act === 'below') {
      const i = order.indexOf(t.id);
      if (i >= 0) insertRow(act === 'above' ? i : i + 1);
      return;
    }
    if (act === 'color') {
      const row = [...tbodyEl().rows].find((r) => r.dataset.id === t.id);
      const cell = row && row.querySelector('td.c-swatch');
      if (cell) openColorMenu('classify', cell, t.id);
      return;
    }
    const tr = [...tbodyEl().rows].find((r) => r.dataset.id === t.id);
    if (!tr) return;
    const levels = getLevels(t.id);
    if (act === 'add') {
      if (levels.length >= MAX_BARS) return;
      levels.push(0);
    } else {
      if (levels.length <= 1) return;
      if (levels[t.bi] > 0 && !window.confirm('이 막대를 삭제할까요? 기록해 둔 잔량이 사라집니다.')) return;
      levels.splice(t.bi, 1);
    }
    setLevels(t.id, levels);
    syncBars(tr);
    positionSelection();   // 행 높이가 바뀌므로 선택 테두리를 다시 맞춤
  }

  function cancelLongPress() {
    if (longPress) { clearTimeout(longPress.timer); longPress = null; }
  }

  // 메뉴 바깥을 누르거나 창이 바뀌면 닫기 (한 번만 등록)
  document.addEventListener('pointerdown', (e) => {
    if (ctxEl && !ctxEl.hidden && !ctxEl.contains(e.target)) closeCtx();
  });
  window.addEventListener('resize', closeCtx);
  window.addEventListener('resize', () => { if (hscrollSync) hscrollSync(); });

  function setupFill(container) {
    const wrap = container.querySelector('.table-wrap');
    const thead = container.querySelector('thead');
    selBox = container.querySelector('.sel-box');
    handle = container.querySelector('.fill-handle');
    sel = null;
    drag = null;

    function updateDragTarget() {
      const tbody = tbodyEl();
      const rel = drag.y - wrap.getBoundingClientRect().top - wrap.clientTop + wrap.scrollTop;   // 표 위쪽 기준
      const t = Math.max(0, Math.min(tbody.rows.length - 1, rowIndexAtRel(rel)));          // 원본 행보다 위로도 아래로도 끌 수 있다
      if (t !== drag.t) { drag.t = t; sel = { c: drag.c, r0: Math.min(drag.s, t), r1: Math.max(drag.s, t), src: drag.s }; positionSelection(); }
    }

    function autoScroll() {
      if (!drag) return;
      const edge = 40;
      const vb = window.innerHeight;
      const top = stickyTop(true);                                          // 고정된 상단 바·제목 줄 아래부터가 보이는 영역
      if (drag.y > vb - edge) {
        window.scrollBy(0, Math.min(28, (drag.y - (vb - edge)) / 2 + 4)); // 화면 아래쪽 가장자리에서는 페이지가 따라 내려감
        updateDragTarget();
        positionSelection();
      } else if (drag.y < top + edge && window.scrollY > 0) {
        window.scrollBy(0, -Math.min(28, (top + edge - drag.y) / 2 + 4)); // 위쪽 가장자리(제목 줄 근처)에서는 페이지가 따라 올라감
        updateDragTarget();
        positionSelection();
      }
      dragRaf = requestAnimationFrame(autoScroll);
    }

    function endDrag(commit) {
      if (!drag) return;
      const d = drag;
      drag = null;
      cancelAnimationFrame(dragRaf);
      root.classList.remove('is-filling');
      if (commit && d.t !== d.s) applyFill(d.c, d.s, d.t);
      positionSelection();
    }

    handle.addEventListener('pointerdown', (e) => {
      if (!sel || !canEdit() || e.button > 0) return;
      e.preventDefault();
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* 포인터를 못 잡아도 동작은 계속 */ }
      drag = { c: sel.c, s: sel.src, t: sel.src === sel.r0 ? sel.r1 : sel.r0, y: e.clientY };
      root.classList.add('is-filling');
      closeMenu(false);
      dragRaf = requestAnimationFrame(autoScroll);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      drag.y = e.clientY;
      updateDragTarget();
    });
    handle.addEventListener('pointerup', () => endDrag(true));
    handle.addEventListener('pointercancel', () => endDrag(false));
    handle.addEventListener('lostpointercapture', () => endDrag(false));
  }

  // 아무 곳에도 커서가 없을 때(빈 곳을 눌렀거나 처음 들어왔을 때) ↑ ↓ 로 표를 스크롤.
  // 표(또는 표 안)에 커서가 있으면 브라우저 기본 스크롤/위의 칸 이동이 처리한다.
  document.addEventListener('keydown', (e) => {
    if (!root || e.defaultPrevented || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    if (!root.querySelector('.table-wrap')) return;
    e.preventDefault();
    window.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * 40 });
  });

  // 표 바깥을 누르면 선택 해제 (끄는 중에는 유지)
  document.addEventListener('pointerdown', (e) => {
    if (!root || drag || !sel) return;
    if (!e.target.closest('.table-wrap') && !e.target.closest('.menu')) clearSelection();
  });

  // ── 행 추가 ─────────────────────────────
  // b: 새 행이 들어갈 자리(0부터). b번째 행 "앞"에 빈 행을 끼워 넣는다.
  function insertRow(b) {
    if (isTrade() || !root || !canEdit() || anyFilterOn() || b < 1 || b > order.length) return;
    if (order.length >= MAX_ROWS) {
      showNotice(`행은 최대 ${MAX_ROWS}개까지 추가할 수 있습니다.`);
      setTimeout(() => showNotice(''), 3500);
      return;
    }
    const id = newId();
    const atEnd = b === order.length;
    order.splice(b, 0, id);
    queueOrder();

    const tbody = tbodyEl();
    if (atEnd) tbody.insertAdjacentHTML('beforeend', rowHtml(id, b + 1));        // 맨 아래 행 아래 (폰의 "아래에 행 추가")
    else tbody.rows[b].insertAdjacentHTML('beforebegin', rowHtml(id, b + 1));
    const tr = tbody.rows[b];
    tr.classList.add('row-new');
    queueSave(id, 'canPortion', true);   // 새 행은 소분 가능이 기본으로 켜져 있음
    syncSwitch(tr);
    relabel(b + 1);
    clearSelection();
    applyEditable();
    tr.querySelector('.cell').focus(); // 바로 입력할 수 있게 첫 칸에 커서
  }

  // ── 행 추가 버튼 위치 (행과 행 사이 선에 말풍선 꼬리 끝을 맞춤) ──
  // Lucide "message-square-plus" 를 바탕으로, 꼬리를 message-circle-plus 처럼 모서리의 대각선(45°) 위치에 둔 모양을 좌우반전.
  // 반전하면 꼬리가 오른쪽 아래로 가서 표를 향한다.
  const ROW_ADD_ICON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 17a2 2 0 0 1-2 2H7.2l-5.2 2L4 15.8V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8v6"/><path d="M10 11h6"/></svg>';
  const ROW_ADD_SIZE = 19;
  // Lucide "chevron-down" (본병/소분 제목 칸의 필터 버튼)
  const CHEVRON_DOWN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  // Lucide "arrow-down-a-z" (정렬 버튼)
  const SORT_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M20 8h-5"/><path d="M15 10V6.5a2.5 2.5 0 0 1 5 0V10"/><path d="M15 14h5l-5 6h5"/></svg>';
  const TAIL_Y = (22 / 24) * ROW_ADD_SIZE; // 아이콘 맨 아래(꼬리 끝, 선 굵기 포함)의 높이
  const NEAR = 12;                         // 선에서 이 거리(px) 안이면 "행과 행 사이"로 본다

  // 페이지가 스크롤될 때(표는 페이지와 함께 스크롤된다) 부를 것들. 화면에 들어올 때 비우고 다시 채운다.
  const pageScrollHooks = [];
  window.addEventListener('scroll', () => { closeCtx(); closeFilterMenu(false); closeColorMenu(false); pageScrollHooks.forEach((fn) => fn()); }, { passive: true });

  // 표가 상자보다 넓을 때(좁은 창의 관리자 표, 폰에서 키웠을 때)만 표 상자에 가로 스크롤을 둔다. 그때는 제목 줄이 상단 바 아래에 붙지 못한다.
  let hscrollObs = null;
  let hscrollSync = null;
  let hbar = null;          // 화면 맨 아래에 떠 있는 가로 스크롤 막대 (표가 길어서 표 맨 아래의 진짜 막대가 안 보일 때 대신 쓴다)

  // 표가 길면 가로 스크롤 막대가 표의 맨 아래에 있어서, 위쪽을 보고 있을 때는 마우스로 옮길 수 없다.
  // 그래서 표 상자가 가로로 스크롤될 때, 진짜 막대가 화면 밖이면 화면 맨 아래에 같은 막대를 띄워 서로 맞춰 움직인다. (터치 기기는 손가락으로 밀면 되므로 띄우지 않는다)
  function createHBar(wrap) {
    const bar = document.createElement('div');
    bar.className = 'hbar';
    bar.hidden = true;
    bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = '<div class="hbar__in"></div>';
    document.body.appendChild(bar);
    const inner = bar.firstChild;
    const fromBar = () => { if (wrap.scrollLeft !== bar.scrollLeft) wrap.scrollLeft = bar.scrollLeft; };
    const fromWrap = () => { if (bar.scrollLeft !== wrap.scrollLeft) bar.scrollLeft = wrap.scrollLeft; };
    bar.addEventListener('scroll', fromBar, { passive: true });
    wrap.addEventListener('scroll', fromWrap, { passive: true });
    function update() {
      const r = wrap.getBoundingClientRect();
      const need = wrap.scrollWidth > wrap.clientWidth + 1;                           // 가로로 스크롤되는 표
      const nativeHidden = r.bottom > window.innerHeight && r.top < window.innerHeight; // 표 맨 아래(진짜 막대)가 화면 아래로 벗어나 있고, 표는 화면에 보임
      if (!need || !nativeHidden) { bar.hidden = true; return; }
      bar.hidden = false;
      const left = Math.max(0, r.left + wrap.clientLeft);
      bar.style.left = left + 'px';
      bar.style.width = Math.min(wrap.clientWidth, document.documentElement.clientWidth - left) + 'px';
      inner.style.width = wrap.scrollWidth + 'px';
      fromWrap();
    }
    return { update, destroy() { wrap.removeEventListener('scroll', fromWrap); bar.remove(); } };
  }
  function setupHScroll(container) {
    const wrap = container.querySelector('.table-wrap');
    const grid = container.querySelector('table.grid');
    if (hbar) hbar.destroy();
    hbar = createHBar(wrap);
    const sync = () => { wrap.classList.toggle('is-hscroll', grid.getBoundingClientRect().width > wrap.clientWidth + 1); updateHeadStick(); hbar.update(); };
    hscrollSync = sync;
    if (hscrollObs) hscrollObs.disconnect();
    if (window.ResizeObserver) {
      hscrollObs = new ResizeObserver(sync);
      hscrollObs.observe(wrap);
      hscrollObs.observe(grid);
    }
    sync();
  }

  function setupRowAdd(container) {
    const area = container.querySelector('.table-area');
    const wrap = container.querySelector('.table-wrap');
    const thead = container.querySelector('thead');
    const tbody = container.querySelector('tbody');
    const btn = container.querySelector('.row-add');

    const hide = () => btn.classList.remove('is-on');

    // 포인터 높이(clientY)가 가리키는 "행 사이 경계 번호"(1 ~ 행 수-1). 없으면 null.
    // 행마다 높이가 달라도 되도록, 행의 실제 위치(offsetTop)로 찾는다.
    function boundaryAt(clientY) {
      const rows = tbody.rows;
      if (!rows.length) return null;
      const top = wrap.getBoundingClientRect().top + wrap.clientTop;
      const z = gridZoom();
      const wr = wrap.getBoundingClientRect();
      if (clientY < thead.querySelector('th').getBoundingClientRect().bottom || clientY > wr.bottom) return null;   // 제목 줄(상단 바 밑에 붙어 있을 때도) 위·표 아래는 제외
      const rel = clientY - top + wrap.scrollTop;          // 표 위쪽 기준
      const r = rowIndexAtRel(rel);
      const rt = rows[r].offsetTop * z;
      const rb = rt + rows[r].offsetHeight * z;
      if (rel < rt || rel >= rb) return null;
      const b = rel - rt <= NEAR ? r : (rb - rel <= NEAR ? r + 1 : null);
      return b !== null && b >= 1 && b <= rows.length - 1 ? b : null;
    }

    function update(e) {
      if (isPhone()) { hide(); return; }                 // 폰에서는 이 아이콘을 쓰지 않고, 행을 길게 눌러 뜨는 메뉴로 추가한다
      if (isTrade() || drag || !canEdit() || e.target.closest('.row-add')) return; // 버튼 위에 있으면 그대로 유지
      if (anyFilterOn()) { hide(); return; }   // 필터(본병/소분·색)가 켜져 있으면 행 추가는 쓰지 않음
      const b = boundaryAt(e.clientY);
      if (b === null) { hide(); return; }
      const top = wrap.getBoundingClientRect().top + wrap.clientTop;
      const z = gridZoom();
      const lineY = top + tbody.rows[b].offsetTop * z - wrap.scrollTop - 0.5; // 경계선(1px)의 중앙
      if (lineY < thead.querySelector('th').getBoundingClientRect().bottom || lineY > wrap.getBoundingClientRect().bottom) { hide(); return; }
      btn.style.top = (lineY - area.getBoundingClientRect().top - TAIL_Y) + 'px';
      btn.dataset.before = b; // b번째 행(0부터) 앞에 추가
      btn.classList.add('is-on');
    }

    area.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') update(e); });
    area.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') update(e); }); // 터치: 선 근처를 누르면 표시
    area.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    wrap.addEventListener('scroll', hide, { passive: true });
    pageScrollHooks.push(hide);                  // 표는 페이지와 함께 스크롤된다

    btn.addEventListener('click', () => {
      const b = Number(btn.dataset.before);
      hide();
      insertRow(b);
    });
  }

  // CHECKLIST MODE 를 켜거나 끌 때: 보이는 열이 달라지므로 표 너비·배율 범위를 다시 맞추고, 고치기 가능 여부(켜지면 표는 고칠 수 없음)를 다시 적용한다.
  let ckUnsub = null;
  function onCheckMode() {
    if (!root) return;
    const w = adminW();
    const table = root.querySelector('table.grid');
    if (table) table.style.minWidth = w + 'px';
    root.style.setProperty('--admin-w', w + 'px');
    closeMenu(false);
    closeFilterMenu(false);
    closeColorMenu(false);
    closeCtx();
    clearSelection();
    applyEditable();
    if (isTrade()) { renderInfoCard(); if (!ckOn()) maybeShowNotice(); }
  }

  let etcMounted = false;       // 잉팔잉사 화면의 [기타] 표를 붙였는지
  function mount(container, which) {
    variant = which === 'trade' ? 'trade' : 'owned';
    root = container;
    kindFilter = '';   // 화면에 들어올 때마다 전체 보기로 시작
    colorFilter = '';
    searchQuery = '';
    searchBoxes.length = 0;
    foldOpen = true;   // 옆으로 접은글은 늘 잉팔잉사(소분 가능·잉팔잉사·가격 열)가 먼저 보이는 상태로 시작
    container.classList.toggle('is-trade', isTrade());
    container.classList.add('fold-open');
    hydrateFromCache();   // 전에 받아 둔 내용이 있으면 처음부터 채워서 그림
    container.innerHTML = `
      <p class="notice" role="alert" hidden></p>
      <div class="ink-layout">
      <aside class="brand-panel" aria-label="브랜드별 잉크 개수">
        <div class="brand-panel__head">
          <span class="brand-panel__title">브랜드</span><span class="brand-panel__sum"></span>
        </div>
        <ul class="brand-list"></ul>
      </aside>
      <div class="table-area view-enter">
        <span class="zoom-hint" aria-hidden="true"></span>
        <button class="row-add" type="button" title="행 추가" aria-label="이 위치에 행 추가">${ROW_ADD_ICON}</button>
        ${isTrade() ? '<p class="zoom-note">표는 확대/축소가 가능합니다! (모바일 ver.)</p>' : ''}
        <ul class="menu" role="listbox" aria-label="본병/소분" hidden></ul>
        <ul class="menu filter-menu" role="listbox" aria-label="본병/소분 필터" hidden></ul>
        ${isTrade() ? '' : '<div class="menu color-menu" role="group" aria-label="발색 색 분류" hidden></div>'}
        ${isTrade() ? '' : `<div class="fold-bar"><p class="zoom-note">표는 확대/축소가 가능합니다! (모바일 ver.)</p><button class="fold-btn" type="button" aria-expanded="true" title="비고 열 보기"><svg class="fold-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg><span class="fold-lbl">비고</span></button></div>`}
        <div class="table-wrap" tabindex="0" role="region" aria-label="보유 잉크 표">
          <table class="grid" style="min-width:${adminW()}px">
            <colgroup>${COLUMNS.map((c, i) => (i === LEVEL_COL ? `<col class="col-${c.key}">` : `<col class="col-${c.key}" style="width:${c.width}px">`)).join('')}</colgroup>
            <thead><tr>${COLUMNS.map((c) => {
              if (c.key === 'kind' && !isTrade()) return `<th scope="col" class="col-${c.key}"><span class="th-label">${c.label}</span><button class="th-filter" data-f="kind" type="button" title="본병/소분 골라 보기" aria-label="본병/소분 필터" aria-haspopup="listbox" aria-expanded="false">${CHEVRON_DOWN}</button></th>`;
              if (c.key === 'swatch' && !isTrade()) return `<th scope="col" class="col-${c.key} has-filter"><span class="th-label">${c.label}</span><button class="th-filter" data-f="swatch" type="button" title="색으로 골라 보기" aria-label="발색 색 필터" aria-haspopup="true" aria-expanded="false">${CHEVRON_DOWN}</button></th>`;
              if (c.checkbox) return `<th scope="col" class="col-${c.key}"><input class="ck-name" type="text" data-ck="${c.checkbox - 1}" maxlength="${CK_NAME_MAX}" value="${esc(ckNames[c.checkbox - 1])}" title="눌러서 이름을 고칠 수 있어요" aria-label="체크 열 이름" autocomplete="off" spellcheck="false" readonly></th>`;
              return `<th scope="col" class="col-${c.key}">${colLabel(c)}</th>`;
            }).join('')}</tr></thead>
            <tbody>${rowsHtml()}</tbody>
          </table>
          <div class="sel-box" hidden></div>
          <button class="fill-handle" type="button" tabindex="-1" aria-label="위·아래로 끌어서 채우기" hidden></button>
        </div>
      </div>
      ${isTrade() ? `<div class="side-col">
        <section class="info-card is-collapsed" aria-label="안내">
          <div class="info-card__head">
            <button class="info-card__toggle" type="button" aria-expanded="false"><span class="info-card__title">안내</span><svg class="info-card__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
            <button class="info-card__edit" type="button" title="안내 수정" aria-label="안내 수정" hidden>${PENCIL_ICON}</button>
          </div>
          <div class="info-card__body"></div>
        </section>
        <aside class="etc-area" aria-label="기타 표"></aside>
      </div>` : ''}
      </div>`;

    const tbody = container.querySelector('tbody');
    menuEl = container.querySelector('.menu');
    menuFor = null;
    fMenuEl = container.querySelector('.filter-menu');
    cMenuEl = container.querySelector('.color-menu');
    colorMode = '';
    colorTarget = '';
    colorAnchor = null;
    renderBrands();
    setupZoom(container);
    const brandPanel = container.querySelector('.brand-panel');
    if (brandPanel && !isTrade()) brandPanel.insertBefore(makeSearchBox(), brandPanel.firstChild);   // 폰: 브랜드 사이드바 맨 위 (데스크톱에서는 CSS 로 숨김, 상단 바 쪽 칸을 씀)
    setupBrandDrawer();
    infoOpen = false;
    const infoEl = container.querySelector('.info-card');
    if (infoEl) {
      infoEl.querySelector('.info-card__toggle').addEventListener('click', () => { infoOpen = !infoOpen; syncInfoCard(); });
      infoEl.querySelector('.info-card__edit').addEventListener('click', editNotice);
      renderInfoCard();
    }
    maybeShowNotice();
    container.querySelector('.brand-list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-id]');
      if (b) { scrollToRow(b.dataset.id); setBrandDrawer(false); }
    });
    pageScrollHooks.length = 0;
    pageScrollHooks.push(updateHeadStick, () => { if (hbar) hbar.update(); });
    setupRowAdd(container);
    setupHScroll(container);
    setupFill(container);
    setupBarFit(container);
    fillAll();
    loadSwatches();
    applyEditable();
    if (loadState === 'error') loadState = 'idle'; // 오류였다면 화면에 다시 들어올 때 재시도
    load();
    const etcBox = container.querySelector('.etc-area');          // 잉팔잉사 왼쪽의 [기타] 표 (wish.js 가 같은 방식으로 그림). 위에서 시작한 문서 읽기를 같이 쓰도록 load() 다음에 붙인다
    if (etcBox && window.INKVENTORY_ETC) { window.INKVENTORY_ETC.mount(etcBox); etcMounted = true; }

    const foldBtn = container.querySelector('.fold-btn');
    if (foldBtn) foldBtn.addEventListener('click', () => setFold(!foldOpen));

    // 소분 가능 알약 스위치: 누르면 켜짐 ↔ 꺼짐
    tbody.addEventListener('click', (e) => {
      const sw = e.target.closest('.pill-switch');
      if (!sw || !canEdit()) return;
      const tr = sw.closest('tr');
      setCanPortion(tr, !canPortionOf(tr.dataset.id));
    });

    // CHECKLIST MODE: 체크박스를 누르면 바로 저장, 열 이름(머리글 칸)은 고치고 나면 저장
    tbody.addEventListener('click', (e) => {   // 체크박스 둘레의 칸을 눌러도 체크 (폰에서 누르기 쉽게)
      const td = e.target.closest('td.c-check');
      const b = td && td.querySelector('.chk');
      if (b && e.target !== b && !b.disabled) b.click();
    });
    tbody.addEventListener('change', (e) => {
      const b = e.target.closest('.chk');
      if (!b) return;
      if (!canCheck()) { b.checked = !b.checked; return; }
      const id = b.closest('tr').dataset.id;
      const set = ckChecked[Number(b.dataset.ck)];
      if (b.checked) set.add(id); else set.delete(id);
      queueCheck();
    });
    container.querySelectorAll('.ck-name').forEach((ckHead) => {
      const k = Number(ckHead.dataset.ck);
      ckHead.addEventListener('change', () => {
        if (!canCheck()) { ckHead.value = ckNames[k]; return; }
        ckNames[k] = cleanCkName(ckHead.value, k);
        ckHead.value = ckNames[k];
        queueCheck();
      });
      ckHead.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); ckHead.blur(); }
        else if (e.key === 'Escape') { ckHead.value = ckNames[k]; ckHead.blur(); }
      });
    });
    if (ckUnsub) ckUnsub();
    ckUnsub = window.INKCHECK ? window.INKCHECK.subscribe(onCheckMode) : null;

    // 칸에 커서가 들어가면 그 칸을 선택
    tbody.addEventListener('focusin', (e) => {
      const td = e.target.closest('td');
      if (td && canEdit() && !drag) selectCell(td);
    });

    // 글자 입력 → 자동 저장
    tbody.addEventListener('input', (e) => {
      const input = e.target.closest('.cell');
      if (!input || !canCell(input.dataset.f)) return;
      fitCell(input);
      queueSave(input.closest('tr').dataset.id, input.dataset.f, input.value);
      if (input.dataset.f === 'portions') syncPortionsMark(input.closest('tr'));
      if (input.dataset.f === 'brand' || input.dataset.f === 'name') {
        syncSwatch(input.closest('tr'));   // 이름이 바뀌면 드라이브 사진도 다시 찾음
        renderBrands();                    // 브랜드별 개수도 바로 갱신
      }
      positionSelection(); // 내용이 생기거나 사라지면 핸들 표시도 바뀜
    });

    // 칸 안에서 ↓ / Enter: 아래 칸으로, ↑: 위 칸으로 (표가 따라 스크롤됨).
    // Shift + Enter: 칸 안에서 줄바꿈 (폰 화면에서는 Enter 만으로 줄바꿈, 다른 칸 이동은 칸을 눌러서). (Ctrl / Alt + Enter 는 아무 동작도 하지 않음) 여러 줄 칸에서는 ↑↓가 먼저 줄 사이를 움직이고, 맨 윗줄·맨 아랫줄에서만 다른 칸으로 넘어감.
    // 한글 조합 중에는 무시. 잠긴(대각선) 칸은 건너뜀. 본병/소분 칸은 ↑↓로 이동, Alt+↑↓ / Enter / Space 로 목록 열기.
    tbody.addEventListener('keydown', (e) => {
      const el = e.target.closest('.cell, .pick');
      if (!el || e.isComposing || e.keyCode === 229) return;
      const isPick = el.classList.contains('pick');
      let dir = 0;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (e.shiftKey || e.ctrlKey || e.metaKey) return;
        if (isPick && e.altKey) { if (canEdit()) { e.preventDefault(); openMenu(el); } return; }
        if (e.altKey) return;
        if (!isPick && (el.value.includes('\n') || el.offsetHeight > 41)) {   // 여러 줄(줄바꿈 또는 자동 줄바꿈) 칸: 같은 칸 안에서 줄 이동이 먼저
          if (e.key === 'ArrowUp' ? el.selectionStart > 0 : el.selectionEnd < el.value.length) return;   // 글자 맨 앞/맨 뒤에서만 다른 칸으로
        }
        dir = e.key === 'ArrowDown' ? 1 : -1;
      } else if (e.key === 'Enter' && !isPick) {
        if (e.ctrlKey || e.altKey || e.metaKey) { e.preventDefault(); return; }   // Ctrl/Alt/Cmd + Enter: 아무 동작도 하지 않음
        if (e.shiftKey || isPhone()) {   // Shift + Enter: 줄바꿈. 폰에는 Shift 가 없으니 폰 화면에서는 그냥 Enter 가 줄바꿈 (다른 칸으로는 눌러서 이동)
          if (!canCell(el.dataset.f) || el.readOnly) return;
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
      for (;;) {
        tr = dir > 0 ? tr.nextElementSibling : tr.previousElementSibling;
        if (!tr) return;
        const next = tr.querySelector(`[data-f="${el.dataset.f}"]`);
        if (next && !next.disabled) { focusCellNearest(next); return; }
      }
    });

    // 잔량 막대: 마우스를 올린 칸까지 미리보기 (관리자 모드에서만 bar 가 inert 가 아니라서 동작)
    tbody.addEventListener('mouseover', (e) => {
      const seg = e.target.closest('.seg');
      if (seg && !seg.closest('.bar').inert) seg.closest('.bar').style.setProperty('--pv', seg.dataset.i);
    });
    tbody.addEventListener('mouseout', (e) => {
      const bar = e.target.closest('.bar');
      if (bar && !bar.contains(e.relatedTarget)) bar.style.removeProperty('--pv');
    });

    // 본병/소분 칸: 누르면 드롭다운
    tbody.addEventListener('click', (e) => {
      const pick = e.target.closest('.pick');
      if (!pick || !canEdit()) return;
      selectCell(pick.closest('td'));
      if (menuFor === pick) closeMenu(true); else openMenu(pick);
    });
    menuEl.addEventListener('click', (e) => {
      const li = e.target.closest('[role="option"]');
      if (li) choose(li.dataset.v);
    });
    menuEl.addEventListener('keydown', (e) => {
      const items = [...menuEl.querySelectorAll('[role="option"]')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) choose(items[i].dataset.v); }
      else if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      else if (e.key === 'Tab') { closeMenu(false); }
    });
    container.querySelector('.table-wrap').addEventListener('scroll', () => { closeMenu(false); closeCtx(); closeFilterMenu(false); closeColorMenu(false); }, { passive: true });

    // 본병/소분 필터: 제목 칸 chevron → 드롭다운 (관리자 모드)
    const filterBtn = container.querySelector('.th-filter[data-f="kind"]');
    if (filterBtn && fMenuEl) {
      // 제목 칸 어디를 눌러도 열린다 (폰에서 표가 작게 보일 때 chevron 만으로는 누르기 어려워서). 버튼(키보드)의 클릭도 여기로 올라온다.
      filterBtn.closest('th').addEventListener('click', () => {
        if (!isAdminMode()) return;
        if (fMenuEl.hidden) openFilterMenu(); else closeFilterMenu(true);
      });
      fMenuEl.addEventListener('click', (e) => {
        const li = e.target.closest('[role="option"]');
        if (li) setKindFilter(li.dataset.v);
      });
      fMenuEl.addEventListener('keydown', (e) => {
        const items = [...fMenuEl.querySelectorAll('[role="option"]')];
        const i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) setKindFilter(items[i].dataset.v); }
        else if (e.key === 'Escape') { e.preventDefault(); closeFilterMenu(true); }
        else if (e.key === 'Tab') { closeFilterMenu(false); }
      });
    }

    // 발색 색 고르기 창 (필터 / 색 분류 공통)
    if (cMenuEl) {
      const swatchTh = container.querySelector('th.col-swatch.has-filter');
      if (swatchTh) {
        // 제목 칸 어디를 눌러도 열린다 (폰에서 표가 작게 보여도 누르기 쉽게)
        swatchTh.addEventListener('click', () => {
          if (!cMenuEl.hidden && colorMode === 'filter') closeColorMenu(true); else openColorMenu('filter', swatchTh);
        });
      }
      cMenuEl.addEventListener('click', (e) => {
        const dot = e.target.closest('.color-dot');
        if (dot) { pickColor(dot.dataset.c); return; }
        if (e.target.closest('.color-clear')) clearColors();
      });
      cMenuEl.addEventListener('keydown', (e) => {
        const dots = [...cMenuEl.querySelectorAll('.color-dot')];
        const i = dots.indexOf(document.activeElement);
        const go = (n) => { if (n >= 0 && n < dots.length) dots[n].focus({ preventScroll: true }); };
        if (e.key === 'ArrowRight') { e.preventDefault(); go(i < 0 ? 0 : i + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i < 0 ? 0 : i - 1); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); go(i < 0 ? 0 : i + 5); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); go(i < 0 ? 0 : i - 5); }
        else if (e.key === 'Escape') { e.preventDefault(); closeColorMenu(true); }
        else if (e.key === 'Tab') { closeColorMenu(false); }
      });
    }

    // 잔량 막대 우클릭(키보드는 메뉴 키 / Shift+F10) → 막대 추가·삭제 메뉴
    tbody.addEventListener('contextmenu', (e) => {
      const tr = e.target.closest('tr');
      if (!tr || isTrade() || !(canEdit() || (canBars() && e.target.closest('.bar-line')))) return;      // 잉팔잉사·일반 모드에서는 브라우저 기본 메뉴 그대로 (CHECKLIST MODE 에서는 막대 위에서만)
      e.preventDefault();
      cancelLongPress();
      const line = e.target.closest('.bar-line');
      const lines = [...tr.querySelectorAll('.bar-line')];
      let x = e.clientX;
      let y = e.clientY;
      if (!x && !y) { const r = (line || e.target.closest('td') || tr).getBoundingClientRect(); x = r.left + 24; y = r.bottom; }   // 키보드로 열었을 때
      const td = e.target.closest('td');
      if (td) selectCell(td);
      openCtx(x, y, tr, line ? lines.indexOf(line) : -1, !!e.target.closest('td.c-swatch'));
    });
    // 길게 눌러 메뉴를 연 직후에 따라오는 클릭은 모두 무시한다 (본병/소분 드롭다운·펄 버튼·잔량·사진이 같이 열리지 않게)
    tbody.addEventListener('click', (e) => { if (suppressClick) { suppressClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
    // 터치(폰): 칸을 길게 누르면 같은 메뉴. (iOS 는 contextmenu 이벤트가 없어서 직접 감시)
    tbody.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || !canBars()) return;
      const full = canEdit();   // CHECKLIST MODE 에서는 막대만 (행 메뉴·색 분류는 없음)
      const line = e.target.closest('.bar-line');
      const sw = full && !line && !isTrade() ? e.target.closest('td.c-swatch') : null;   // 발색 칸을 길게 눌러도 같은 메뉴 (색 분류 선택)
      const cellTd = full && !isTrade() ? e.target.closest('td') : null;                 // 어느 칸이든 길게 누르면 행 메뉴 (WISH / ARRIVALS 와 같음)
      if (!line && !sw && !cellTd) return;
      cancelLongPress();
      longPress = {
        x: e.clientX,
        y: e.clientY,
        timer: setTimeout(() => {
          longPress = null;
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 800);
          const td = (line || sw || cellTd).closest('td');
          const tr = td.closest('tr');
          selectCell(td);
          openCtx(e.clientX, e.clientY, tr, line ? [...tr.querySelectorAll('.bar-line')].indexOf(line) : -1, !!sw);
        }, 550),
      };
    });
    tbody.addEventListener('pointermove', (e) => {
      if (longPress && Math.hypot(e.clientX - longPress.x, e.clientY - longPress.y) > 8) cancelLongPress();
    });
    tbody.addEventListener('pointerup', cancelLongPress);
    tbody.addEventListener('pointercancel', cancelLongPress);

    // 발색 원: 누르면(키보드는 Enter / Space) 원본 사진 보기
    tbody.addEventListener('click', (e) => {
      const sw = e.target.closest('.swatch.has-img');
      if (sw) { if (suppressClick) { suppressClick = false; return; } openLightbox(sw); }   // 길게 눌러 메뉴를 연 직후의 클릭은 사진을 열지 않음
    });
    tbody.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const sw = e.target.closest('.swatch.has-img');
      if (!sw || e.target !== sw) return;
      e.preventDefault();
      openLightbox(sw);
    });

    // 잉크명 칸의 ✦ 버튼: 펄 잉크 표시 켜기/끄기
    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('.pearl-btn');
      if (!btn || !canEdit() || isTrade()) return;
      const tr = btn.closest('tr');
      const id = tr.dataset.id;
      queueSave(id, 'pearl', !(data[id] && data[id].pearl));
      syncPearl(tr);
    });

    // 잔량 막대 클릭
    tbody.addEventListener('click', (e) => {
      const seg = e.target.closest('.seg');
      if (!seg || !canBars()) return;
      if (suppressClick) { suppressClick = false; return; }          // 길게 눌러 메뉴를 연 직후의 클릭은 잔량을 바꾸지 않음
      const row = seg.closest('tr');
      const id = row.dataset.id;
      const i = Number(seg.dataset.i);
      const lines = [...row.querySelectorAll('.bar-line')];
      const bi = lines.indexOf(seg.closest('.bar-line'));          // 몇 번째 막대(병)인지
      const levels = getLevels(id);
      if (bi < 0 || bi >= levels.length) return;
      levels[bi] = levels[bi] === i ? 0 : i;                       // 같은 칸을 다시 누르면 0
      setLevels(id, levels);
      paintBar(lines[bi].querySelector('.bar'), levels[bi]);
      selectCell(seg.closest('td'));
    });
  }

  function unmount() {
    if (ckUnsub) { ckUnsub(); ckUnsub = null; }
    finalizeSold();   // 다른 화면으로 가기 전에 비운 잉크 세기
    if (etcMounted && window.INKVENTORY_ETC) window.INKVENTORY_ETC.unmount();
    etcMounted = false;
    teardownBrandDrawer();
    zoomRefresh = null;
    barFit = null;
    closeLightbox();
    closeMenu(false);
    closeFilterMenu(false);
    closeColorMenu(false);
    closeCtx();
    cancelLongPress();
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    if (hscrollObs) { hscrollObs.disconnect(); hscrollObs = null; }
    hscrollSync = null;
    if (hbar) { hbar.destroy(); hbar = null; }
    pageScrollHooks.length = 0;
    cancelAnimationFrame(dragRaf);
    drag = null;
    sel = null;
    selBox = null;
    handle = null;
    menuEl = null;
    fMenuEl = null;
    cMenuEl = null;
    kindFilter = '';
    colorFilter = '';
    searchQuery = '';
    searchBoxes.length = 0;
    clearTimeout(searchTimer);
    root = null;
    showStatus();
  }

  // ── 사이드바용 개수 (본병 / 소분) ────────
  // 표 데이터에서 바로 세기 때문에 표를 고치면 사이드바 숫자도 같이 바뀐다.
  // 화면(app.js)은 subscribe 로 숫자를 받고, 처음 사이드바를 열 때 init 으로 데이터를 불러온다.
  const statsSubs = [];

  // 본병/소분: 종류 칸 기준. 펄/스탠다드: 잉크명이 있는 행 중 펄 표시가 된 것 / 아닌 것.
  function computeStats() {
    let bottle = 0;
    let sample = 0;
    let pearl = 0;
    let standard = 0;
    order.forEach((id) => {
      const d = data[id] || {};
      const kind = d.kind || '';
      if (kind.startsWith('본병')) bottle++;
      else if (kind.startsWith('소분')) sample++;
      if (d.name) { if (d.pearl) pearl++; else standard++; }
    });
    return { total: pearl + standard, bottle, sample, pearl, standard };   // 잉크 개수 = 잉크명이 있는 행
  }

  function emitStats() {
    if (loadState !== 'ready' && !hydrated) return;   // 보관해 둔 내용도 일단 보여 주고, 최신 내용이 오면 갱신
    const s = computeStats();
    statsSubs.forEach((fn) => fn(s));
  }

  window.INKVENTORY_STATS = {
    subscribe(fn) { statsSubs.push(fn); emitStats(); },
    init() { hydrateFromCache(); emitStats(); load(); },
  };

  window.INKSORT = { sortText, compareText };   // WISH 화면(wish.js)도 같은 가나다순 정렬을 쓴다

  window.INKVENTORY_VIEWS = window.INKVENTORY_VIEWS || {};
  window.INKVENTORY_VIEWS['ink-owned'] = {
    mount: (container) => mount(container, 'owned'),
    unmount,
    onMode() { applyEditable(); },
  };
  // 잉팔잉사: 보유 잉크와 같은 데이터·같은 저장소를 쓰므로, 어느 쪽에서 고치든 다른 쪽 화면에 그대로 반영된다.
  window.INKVENTORY_VIEWS['ink-sale'] = {
    mount: (container) => mount(container, 'trade'),
    unmount,
    onMode() { applyEditable(); if (etcMounted && window.INKVENTORY_ETC) window.INKVENTORY_ETC.onMode(); },
  };
})();
