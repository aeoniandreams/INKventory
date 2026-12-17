(() => {
  'use strict';

  // 사이드바 카테고리 구조. 새 카테고리는 여기에만 추가하면 된다.
  const NAV = [
    {
      // OWN 아이콘: Lucide "archive" (lucide.dev, ISC 라이선스). 예전 이미지 img/home/ink.png 는 더 이상 쓰지 않는다.
      id: 'own', label: 'OWN',
      iconSvg: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
      items: [
        { id: 'ink-owned', label: '잉크' },       // 보유 잉크
        { id: 'pen-owned', label: '만년필' },     // 보유 만년필
      ],
    },
    // SELL: 2차 카테고리 잉팔잉사. 아이콘은 Lucide "store" (lucide.dev, ISC 라이선스)로, 다른 아이콘 이미지와 같은 크기·선 굵기로 시작 화면에서 그린다.
    // title: 그 화면의 상단 바·탭 제목 (카테고리 이름 SELL 을 붙이지 않고 '잉팔잉사' 그대로)
    {
      id: 'sale', label: 'SELL',
      iconSvg: '<path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/>',
      items: [
        { id: 'ink-sale', label: '잉팔잉사', title: '잉팔잉사' },
      ],
    },
    // (2차 카테고리 없이 누르면 바로 화면으로 들어가는 1차 카테고리는 route: '화면 주소' 로 쓴다)
    // (navRoute: 사이드바와 시작 화면 모두 2차 카테고리 없이 이 화면으로 바로 이동한다. 화면 안에서 잉크 ↔ 만년필을 바꿀 수 있다)
    // WISH: 일반 모드에서도 보인다 (데이터는 공개 문서에 있고, 고치기는 관리자만).
    {
      id: 'wish', label: 'WISH', icon: 'img/home/wish.png', navRoute: 'wish-ink',
      items: [
        { id: 'wish-ink', label: '잉크' },
        { id: 'wish-pen', label: '만년필' },
      ],
    },
    // ARRIVALS: 얻은 잉크·만년필과 얻은 날짜 목록 (관리자 모드에서만 보인다). 아이콘은 Lucide "package-plus" (lucide.dev, ISC 라이선스).
    {
      id: 'arrivals', label: 'ARRIVALS', adminOnly: true, navRoute: 'arrivals-ink',
      iconSvg: '<path d="M12 22V12"/><path d="M16 17h6"/><path d="M19 14v6"/><path d="M21 10.535V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l1.675-.955"/><path d="M3.29 7 12 12l8.71-5"/><path d="m7.5 4.27 8.997 5.148"/>',
      items: [
        { id: 'arrivals-ink', label: '잉크' },
        { id: 'arrivals-pen', label: '만년필' },
      ],
    },
  ];

  const ROUTE_ALIAS = { wish: 'wish-ink' };   // 예전 주소(#/wish)로 들어와도 열리게

  const $ = (sel) => document.querySelector(sel);
  const sidebar = $('#sidebar');
  const nav = $('#nav');
  const main = $('#main');
  const pageTitle = $('#pageTitle');
  const toggleBtn = $('#sidebarToggle');
  const collapseBtn = $('#sidebarCollapse');   // 사이드바 안의 닫기 아이콘 (없어도 앱은 동작)
  const backdrop = $('#backdrop');
  const ckMode = $('#ckMode');       // 사이드바의 CHECKLIST MODE 줄 (관리자 모드에서만 보임. js/checklist.js)
  const ckSwitch = $('#ckSwitch');

  // 카테고리별 화면 모듈 (js/views/*.js 가 등록). 등록 안 된 항목은 "준비 중" 화면.
  const VIEWS = window.INKVENTORY_VIEWS || {};
  let currentView = null;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  const CHEVRON = '<svg class="nav__chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

  // ── 네비게이션 렌더 ─────────────────────
  // 지금 모드에서 보여 줄 1차 카테고리 (adminOnly 는 관리자 모드에서만)
  // CHECKLIST MODE(관리자 전용, js/checklist.js)가 켜져 있으면 OWN 의 잉크와 SELL 의 잉팔잉사 화면만 남는다 (사이드바·시작 화면·주소 모두)
  const ckOn = () => !!(window.INKCHECK && window.INKCHECK.on());
  const ckGroupOk = (g) => g.id === 'own' || g.id === 'sale';
  const ckItemOk = (g, i) => ckGroupOk(g) && (g.id !== 'own' || i.id === 'ink-owned');
  const navItems = (g) => (ckOn() ? g.items.filter((i) => ckItemOk(g, i)) : g.items);
  const visibleNav = () => NAV.filter((g) => (!g.adminOnly || isAdmin) && (!ckOn() || ckGroupOk(g)));

  function renderNav() {
    nav.innerHTML = visibleNav().map((g) => {
      if (g.navRoute) {   // 사이드바에서는 바로 화면으로 (잉크 화면. 만년필은 화면 안에서 바꿈). 그 그룹의 어느 화면에 있어도 이 링크가 현재 위치로 표시된다
        return `
        <section class="nav__group" data-id="${g.id}">
          <a class="nav__group-btn nav__group-btn--link" href="#/${g.navRoute}" data-id="${g.navRoute}" data-group="${g.id}"><span>${g.navLabel || g.label}</span></a>
        </section>`;
      }
      if (g.route) {
        return `
        <section class="nav__group" data-id="${g.id}">
          <a class="nav__group-btn nav__group-btn--link" href="#/${g.route}" data-id="${g.route}"><span>${g.navLabel || g.label}</span></a>
        </section>`;
      }
      const open = false;   // 사이드바는 늘 1차 카테고리만 보이는 모습으로 시작하고, 펼친 상태는 기억하지 않는다 (사이드바를 닫으면 다시 접힘)
      return `
        <section class="nav__group" data-id="${g.id}" data-open="${open}">
          <button class="nav__group-btn" type="button" aria-expanded="${open}" aria-controls="list-${g.id}">
            <span>${g.label}</span>${CHEVRON}
          </button>
          <div class="nav__list-wrap">
            <ul class="nav__list" id="list-${g.id}">
              ${navItems(g).map((i) => `<li><a class="nav__link" href="#/${i.id}" data-id="${i.id}">${i.label}</a></li>`).join('')}
            </ul>
          </div>
        </section>`;
    }).join('');
  }

  // 사이드바 클릭 (한 번만 등록: 카테고리 펼치기/접기, 항목을 누르면 사이드바 닫기)
  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.nav__group-btn:not(.nav__group-btn--link)');
    if (btn) {
      const group = btn.closest('.nav__group');
      const open = group.dataset.open !== 'true';
      group.dataset.open = open;
      btn.setAttribute('aria-expanded', open);
      return;
    }
    if (e.target.closest('.nav__link, .nav__group-btn--link')) setSidebar(false);
  });

  // 사이드바에서 지금 보고 있는 화면 표시
  function markCurrent(id) {
    const found = findItem(id);
    nav.querySelectorAll('.nav__link, .nav__group-btn--link').forEach((a) => {
      const here = a.dataset.group ? !!found && found.group.id === a.dataset.group : !!found && a.dataset.id === id;
      if (here) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  // ── 사이드바 열기/닫기 (본문 위에 덮이는 오버레이) ──
  function isOpen() {
    return sidebar.classList.contains('is-open');
  }

  // 사이드바의 본병/소분 개수: 처음 사이드바를 열 때 데이터를 불러오고(표 화면이면 이미 불러온 것을 씀), 바뀌면 숫자 갱신
  let statsStarted = false;
  function startStats() {
    const api = window.INKVENTORY_STATS;
    if (!api) return;
    if (!statsStarted) {
      statsStarted = true;
      api.subscribe((s) => {
        document.querySelectorAll('#inkStats .stat__num').forEach((el) => {
          el.textContent = String(s[el.dataset.k]);
        });
      });
    }
    api.init();
  }

  // 사이드바를 닫으면(닫히는 동작이 끝난 뒤) 펼쳐 둔 2차 카테고리를 모두 접어, 다시 열면 1차 카테고리만 보이게 한다
  let collapseTimer = null;
  function collapseGroups() {
    nav.querySelectorAll('.nav__group[data-open]').forEach((g) => {
      g.dataset.open = 'false';
      const b = g.querySelector('.nav__group-btn');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }

  function setSidebar(open) {
    clearTimeout(collapseTimer);
    if (!open) collapseTimer = setTimeout(collapseGroups, 320);   // 닫히는 시간(260ms)이 지난 뒤
    if (open) startStats();
    sidebar.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-visible', open);
    toggleBtn.setAttribute('aria-expanded', open);
    if (open && collapseBtn) collapseBtn.focus({ preventScroll: true });
    else if (sidebar.contains(document.activeElement)) toggleBtn.focus({ preventScroll: true });
  }

  toggleBtn.addEventListener('click', () => setSidebar(!isOpen()));
  // 사이트명 왼쪽의 아이콘(열기 버튼과 같은 모양)으로 닫기. (index.html 이 예전 것이어도 앱 전체가 멈추지 않게 없을 때는 건너뜀)
  if (collapseBtn) collapseBtn.addEventListener('click', () => setSidebar(false));
  // 사이드바에서 사이트 이름을 눌러 시작 화면으로 갈 때도 사이드바를 닫는다 (사이드바 안에서 이동할 때는 늘 닫힘)
  const brandLink = document.querySelector('#sidebar .brand');
  if (brandLink) brandLink.addEventListener('click', () => setSidebar(false));
  backdrop.addEventListener('click', () => setSidebar(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen() && !authDialog.open) setSidebar(false);
  });

  // ── 일반 / 관리자 모드 (Firebase Authentication · Google 로그인) ──
  // 관리자 = config.js 의 adminUid 와 UID 가 같은 구글 계정 한 개.
  // 화면 표시는 편의일 뿐이고, 실제 수정 권한은 Firestore 보안 규칙(서버)에서 같은 UID 로 막는다.
  // 로그인은 브라우저를 껐다 켜도 유지된다 (Firebase 가 이 기기에 로그인 정보를 보관, 로그아웃하면 바로 지워짐).
  // 마지막으로 접속한 때를 이 기기에 적어 두고(HINT_KEY), 마지막 접속 뒤 LOGIN_DAYS 일 동안 들어오지 않으면 자동으로 로그아웃해서 다시 로그인하게 한다.
  // LOGIN_DAYS 일이 지나기 전에 다시 접속하면 그날부터 다시 LOGIN_DAYS 일을 센다 (접속할 때마다 새로 센다).
  // 적혀 있으면 시작할 때 로그인 SDK 를 미리 불러 로그인 상태를 바로 확인한다. (index.html 의 head 스크립트도 같은 값을 쓴다)
  const HINT_KEY = 'inkventory.admin.since';
  const LOGIN_DAYS = 7;
  const REDIRECT_KEY = 'inkventory.redirect';
  const cfg = window.INKVENTORY_CONFIG || {};

  const idBtn = $('#idBtn');
  const modeTag = $('#modeTag');
  const authDialog = $('#authDialog');
  const authError = $('#authError');
  const googleBtn = $('#googleBtn');
  const logoutBtn = $('#logoutBtn');

  const session = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) {} },
  };

  // 이 기기의 "관리자 마지막 접속 시각" 기록
  const loginStore = {
    since() { try { const v = Number(localStorage.getItem(HINT_KEY)); return v > 0 ? v : 0; } catch (e) { return 0; } },
    valid() { const t = this.since(); return t > 0 && Date.now() - t < LOGIN_DAYS * 86400000; },
    expired() { const t = this.since(); return t > 0 && Date.now() - t >= LOGIN_DAYS * 86400000; },
    start() { try { localStorage.setItem(HINT_KEY, String(Date.now())); } catch (e) {} },
    clear() { try { localStorage.removeItem(HINT_KEY); } catch (e) {} },
  };
  try { sessionStorage.removeItem('inkventory.signedin'); } catch (e) {}   // 예전 방식(이 탭에서만 기억)의 흔적

  let isAdmin = loginStore.valid();   // 이 기기에서 관리자로 접속한 지 LOGIN_DAYS 일이 안 됐으면 로그인 확인이 끝나기 전에도 관리자 모드로 시작한다 (확인 결과 아니면 일반 모드로 돌아감). 수정은 관리자로 불러온 데이터가 와야 열린다.
  let fb = null; // 로드된 Firebase SDK

  // 화면 배치(layout)는 일반/관리자 모드에 따라 다르다(표의 열 구성 등). 새로고침해도 관리자 배치가 깜빡이지 않도록,
  // 이 탭에서 로그인한 적이 있으면(힌트) 로그인 확인이 끝날 때까지는 관리자 배치로 미리 보여 준다. (index.html 의 head 스크립트가 처음 값을 정함)
  const hintAtStart = loginStore.valid();
  let authResolved = false;

  function applyMode() {
    document.documentElement.dataset.mode = isAdmin ? 'admin' : 'normal';
    ckMode.hidden = !isAdmin;   // CHECKLIST MODE 는 관리자 모드에서만 보인다 (일반 모드에서는 있는지도 알 수 없음)
    if (window.INKCHECK) window.INKCHECK.refresh();
    ckSwitch.setAttribute('aria-checked', String(!!window.INKCHECK && window.INKCHECK.on()));
    document.documentElement.dataset.layout = (isAdmin || (hintAtStart && !authResolved)) ? 'admin' : 'normal';
    modeTag.hidden = !isAdmin;
    logoutBtn.hidden = !isAdmin;
    idBtn.disabled = isAdmin; // 관리자 모드에서는 아이디를 눌러도 아무 일도 일어나지 않음
    idBtn.title = isAdmin ? '' : '관리자 모드로 전환';
    if (currentView && currentView.onMode) currentView.onMode(isAdmin);
    onModeChanged();
  }

  // 일반 ↔ 관리자 모드가 바뀌면: 사이드바 목록 다시 그리기, 시작 화면이면 다시 그리기, 관리자 전용 화면이면 다시 판단(열기 또는 돌려보내기)
  let appStarted = false;
  function onModeChanged() {
    if (!appStarted) return;
    renderNav();
    const id = location.hash.replace(/^#\/?/, '');
    const found = findItem(id);
    markCurrent(id);
    if (!found || found.group.adminOnly) render();
  }

  // CHECKLIST MODE 를 켜거나 끄면: 사이드바 목록 다시 그리기, 쓰지 않는 화면에 있으면 보유 잉크로, 시작 화면이면 다시 그리기 (표 화면은 ink-owned.js 가 알아서 바뀜)
  ckSwitch.addEventListener('click', () => { if (window.INKCHECK) window.INKCHECK.set(!window.INKCHECK.flag()); });
  if (window.INKCHECK) {
    window.INKCHECK.subscribe((now) => {
      ckSwitch.setAttribute('aria-checked', String(now));
      if (!appStarted) return;
      renderNav();
      const id = location.hash.replace(/^#\/?/, '');
      const found = findItem(id);
      if (found && now && !ckItemOk(found.group, found.item)) { location.hash = '#/ink-owned'; return; }
      markCurrent(id);
      if (!found) render();
    });
  }

  // 일반 방문자는 로그인 SDK 를 받지 않도록, 로그인이 필요할 때만 불러온다. (js/fb.js)
  let fbPromise = null;
  function loadFirebase() {
    if (!fbPromise) {
      fbPromise = (async () => {
        fb = await INKFB.auth();
        fb.onAuthStateChanged(fb.auth, (user) => {
          authResolved = true;
          isAdmin = !!user && !!cfg.adminUid && user.uid === cfg.adminUid;
          if (isAdmin && loginStore.expired()) {        // 로그인한 지 LOGIN_DAYS 일이 지남 → 자동 로그아웃 (다시 로그인하게)
            isAdmin = false;
            loginStore.clear();
            Promise.resolve(fb.signOut(fb.auth)).catch(() => {});
          } else if (isAdmin) {
            loginStore.start();                            // 접속했으니 마지막 접속 시각을 지금으로 (여기서부터 LOGIN_DAYS 일을 다시 센다)
          } else {
            loginStore.clear();
          }
          applyMode();
        });
        return fb;
      })();
      fbPromise.catch(() => { fbPromise = null; });
    }
    return fbPromise;
  }

  function showError(msg) {
    authError.textContent = msg;
    authError.hidden = false;
  }

  function setBusy(busy) {
    googleBtn.disabled = busy;
    googleBtn.textContent = busy ? 'LOGGING IN…' : 'LOGIN';
  }

  function openAuth() {
    if (isAdmin) return;
    authError.hidden = true;
    setBusy(false);
    authDialog.showModal();
  }

  // 로그인 직후 확인: 관리자 계정이 아니면 즉시 로그아웃
  async function checkSignedIn(user) {
    if (!user) return;
    if (!cfg.adminUid) {
      showError(`관리자 UID가 아직 설정되지 않았습니다. 이 계정의 UID: ${user.uid}  (js/config.js 의 adminUid 와 Firestore 규칙에 넣어 주세요)`);
      await fb.signOut(fb.auth);
      return;
    }
    if (user.uid !== cfg.adminUid) {
      showError('관리자 계정이 아닙니다.');
      await fb.signOut(fb.auth);
      return;
    }
    authDialog.close();
  }

  async function signIn() {
    if (googleBtn.disabled) return;
    authError.hidden = true;
    setBusy(true);
    try {
      await loadFirebase();
      const provider = new fb.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        const res = await fb.signInWithPopup(fb.auth, provider);
        await checkSignedIn(res.user);
      } catch (err) {
        if (err.code === 'auth/popup-blocked') {
          session.set(REDIRECT_KEY, '1');
          await fb.signInWithRedirect(fb.auth, provider); // 팝업이 막히면 페이지 이동 방식으로
          return;
        }
        throw err;
      }
    } catch (err) {
      if (err.message === 'not-configured') showError('Firebase 설정이 아직 입력되지 않았습니다. (js/config.js)');
      else if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') { /* 사용자가 창을 닫음 */ }
      else if (err.code === 'auth/unauthorized-domain') showError('이 주소가 Firebase 승인된 도메인에 등록되지 않았습니다.');
      else showError('로그인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  // 안내 없이 즉시 일반 모드로 전환
  async function signOut() {
    isAdmin = false;
    loginStore.clear();
    applyMode();
    try {
      if (fb) await fb.signOut(fb.auth);
    } catch (err) { /* 화면은 이미 일반 모드. 서버 세션은 탭을 닫으면 사라짐 */ }
  }

  // 탭을 열어 둔 채 며칠이 지나도 같은 규칙: 화면이 다시 보일 때 기간이 지났으면 로그아웃, 아니면 마지막 접속 시각을 새로 적는다
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !isAdmin) return;
    if (loginStore.expired()) signOut(); else loginStore.start();
  });

  idBtn.addEventListener('click', openAuth);
  googleBtn.addEventListener('click', signIn);
  logoutBtn.addEventListener('click', signOut);
  authDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => authDialog.close()));
  authDialog.addEventListener('click', (e) => { if (e.target === authDialog) authDialog.close(); }); // 바깥(backdrop) 클릭

  applyMode();

  // 이 기기에서 로그인한 적이 있거나(기간이 지났어도: 그때는 불러와서 로그아웃시킴) 리다이렉트로 돌아온 경우에만 시작할 때 SDK 로드
  if (loginStore.since() || session.get(REDIRECT_KEY)) {
    const fromRedirect = !!session.get(REDIRECT_KEY);
    loadFirebase().then(async () => {
      if (!fromRedirect) return;
      session.del(REDIRECT_KEY);
      try {
        const res = await fb.getRedirectResult(fb.auth);
        if (res && res.user) { openAuth(); await checkSignedIn(res.user); if (authError.hidden) return; }
      } catch (e) { /* 무시: 일반 모드 유지 */ }
    }).catch(() => { authResolved = true; isAdmin = false; applyMode(); }); // 로그인 확인에 실패하면 일반 모드로
  }

  // ── 라우팅 (해시) ───────────────────────
  function findItem(id) {
    for (const g of NAV) {
      if (g.route) { if (g.route === id) return { group: g, item: { id: g.route, label: g.label }, top: true }; continue; }
      const item = g.items.find((i) => i.id === id);
      if (item) return { group: g, item };
    }
    return null;
  }

  // 시작 화면의 1차 카테고리 네모 (NAV 에서 만든다). 2차 카테고리가 있으면 네모·이름이 펼침 버튼, 없거나 navRoute 가 있으면(WISH·ARRIVALS) 바로 이동하는 링크.
  function homeCatHtml(g) {
    const name = g.homeLabel || g.label;   // 시작 화면에서만 다른 이름을 쓸 수 있다 (상단 바·탭 제목·사이드바는 label)
    const img = g.iconSvg
      ? `<svg class="cat__icon cat__icon--svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g.iconSvg}</svg>`
      : `<img class="cat__icon" src="${g.icon}?v=20261118g" alt="" width="62" height="62" draggable="false">`;
    const to = g.route || g.navRoute;   // 2차 카테고리 없이 바로 이동 (WISH·ARRIVALS 는 잉크 화면으로. 만년필은 화면 안에서 바꿈)
    if (to) {
      return `<div class="cat" data-id="${g.id}">
        <a class="cat__tile" href="#/${to}" aria-label="${name}">${img}</a>
        <a class="cat__title" href="#/${to}"><span>${name}</span></a>
      </div>`;
    }
    const sid = 'cat-sub-' + g.id;
    return `<div class="cat" data-id="${g.id}" data-has-sub>
      <button class="cat__tile cat__toggle" type="button" aria-expanded="false" aria-controls="${sid}" aria-label="${name} 펼치기">${img}</button>
      <button class="cat__title cat__toggle" type="button" aria-expanded="false" aria-controls="${sid}"><span>${name}</span></button>
      <div class="cat__sub-wrap"><ul class="cat__sub" id="${sid}">${navItems(g).map((i) => `<li><a href="#/${i.id}">${i.label}</a></li>`).join('')}</ul></div>
    </div>`;
  }

  function render() {
    const id = location.hash.replace(/^#\/?/, '');
    if (ROUTE_ALIAS[id]) { location.replace('#/' + ROUTE_ALIAS[id]); return; }   // 예전 주소 → 새 주소
    const found = findItem(id);

    // CHECKLIST MODE 에서 쓰지 않는 화면(만년필·WISH·ARRIVALS)으로 들어오면 보유 잉크 화면으로
    if (found && ckOn() && !ckItemOk(found.group, found.item)) { location.replace('#/ink-owned'); return; }

    // 관리자 전용 화면(ARRIVALS): 일반 모드면 시작 화면으로 돌려보낸다. 단, 관리자로 로그인해 둔 탭을 새로고침한 직후에는
    // 로그인 확인이 끝날 때까지 기다린다(끝나면 applyMode 가 다시 그린다).
    if (found && found.group.adminOnly && !isAdmin) {
      if (hintAtStart && !authResolved) {
        if (currentView && currentView.unmount) currentView.unmount();
        currentView = null;
        main.className = 'main';
        main.replaceChildren();
        pageTitle.textContent = '';
        markCurrent('');
        return;
      }
      location.replace('#/');
      return;
    }

    markCurrent(id);

    if (currentView && currentView.unmount) currentView.unmount();
    currentView = null;
    main.className = 'main';
    const view = found && VIEWS[id];

    if (view) {
      pageTitle.textContent = found.item.title || (found.top ? found.group.label : `${found.group.label} · ${found.item.label}`);
      document.title = `${pageTitle.textContent} – INKventory`;
      main.replaceChildren();
      main.classList.add('main--table');
      view.mount(main, { isAdmin });
      currentView = view;
    } else if (found) {
      pageTitle.textContent = found.item.title || (found.top ? found.group.label : `${found.group.label} · ${found.item.label}`);
      document.title = `${pageTitle.textContent} – INKventory`;
      main.innerHTML = `
        <div class="placeholder view-enter">
          <div class="crumb">${found.group.label}</div>
          <h2>${found.item.label}</h2>
          <p>준비 중입니다.</p>
        </div>`;
    } else {
      pageTitle.textContent = 'HOME';
      document.title = 'INKventory';
      // 시작 화면: 위쪽 소개 + 1차 카테고리(OWN / 잉팔잉사 / WISH / ARRIVALS) 네모. OWN·잉팔잉사는 누르면 2차 카테고리가 아래로 펼쳐지고, WISH·ARRIVALS 는 바로 잉크 화면으로 이동
      main.innerHTML = `
        <div class="hero view-enter">
          <div class="hero__mark" aria-hidden="true">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c3.5 4.2 6 7.3 6 10.5a6 6 0 0 1-12 0C6 10.3 8.5 7.2 12 3Z"/></svg>
          </div>
          <h1>INKventory</h1>
          <p class="hero__by">of 明(@wishupona__)</p>
        </div>
        <div class="home-cats view-enter${visibleNav().length >= 4 ? ' is-dense' : ''}" style="--cats:${visibleNav().length}">${visibleNav().map(homeCatHtml).join('')}</div>`;
      main.querySelectorAll('.cat[data-has-sub] .cat__toggle').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cat = btn.closest('.cat');
          const open = !cat.classList.contains('is-open');
          cat.classList.toggle('is-open', open);
          cat.querySelectorAll('.cat__toggle').forEach((b) => b.setAttribute('aria-expanded', String(open)));
        });
      });
    }
    main.scrollTop = 0;
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);

  // ── 맨 위 / 맨 아래로 바로 가는 버튼 (화면 오른쪽 아래) ──
  // 페이지가 화면보다 충분히 길 때만 보이고, 이미 맨 위면 위 버튼, 이미 맨 아래면 아래 버튼은 숨긴다.
  const scrollBtns = $('#scrollBtns');
  const scrollTopBtn = $('#scrollTopBtn');
  const scrollBottomBtn = $('#scrollBottomBtn');
  const pageH = () => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  function updateScrollBtns() {
    if (!scrollBtns) return;
    const room = pageH() - window.innerHeight;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    scrollBtns.hidden = room < 80;
    scrollTopBtn.hidden = y < 40;
    scrollBottomBtn.hidden = room - y < 40;
  }
  if (scrollBtns) {
    scrollTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'auto' }));
    scrollBottomBtn.addEventListener('click', () => window.scrollTo({ top: pageH(), behavior: 'auto' }));
    window.addEventListener('scroll', updateScrollBtns, { passive: true });
    window.addEventListener('resize', updateScrollBtns);
    window.addEventListener('hashchange', () => setTimeout(updateScrollBtns, 60));
    if (window.ResizeObserver) new ResizeObserver(updateScrollBtns).observe(main);     // 표가 불러와져 페이지가 길어지거나 짧아질 때
    setTimeout(updateScrollBtns, 0);
  }

  // 새로고침하면 브라우저가 이전 스크롤 위치를 (표가 불러와진 뒤에) 되돌려 놓는데, 몇 px 만 내려가 있던 위치까지 되돌리면
  // 고정된 제목 행 아래로 첫 행이 일부 가려져 보인다. 그래서 브라우저의 자동 복원은 끄고, 눈에 띄게 내려가 있던 경우(SCROLL_MIN 이상)만
  // 표가 충분히 길어진 뒤 직접 되돌린다. 작게 내려가 있던 경우는 맨 위에서 시작. (손으로 스크롤을 시작하면 되돌리지 않음)
  const SCROLL_KEY = 'inkventory.scrollpos';
  const SCROLL_MIN = 120;
  try { history.scrollRestoration = 'manual'; } catch (e) {}
  window.addEventListener('pagehide', () => {
    try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ h: location.hash, y: Math.round(window.scrollY) })); } catch (e) {}
  });
  function restoreScrollAfterReload() {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || 'null'); sessionStorage.removeItem(SCROLL_KEY); } catch (e) {}
    const nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (!saved || saved.h !== location.hash || !(saved.y >= SCROLL_MIN) || !nav || nav.type !== 'reload') return;
    let moved = false;
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((ev) => window.addEventListener(ev, () => { moved = true; }, { once: true, passive: true }));
    let tries = 0;
    const go = () => {
      if (moved) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max >= saved.y || tries++ >= 25) { window.scrollTo(0, Math.max(0, Math.min(saved.y, max))); return; }
      setTimeout(go, 150);     // 표가 아직 짧으면 (불러오는 중) 잠시 뒤 다시
    };
    go();
  }

  renderNav();
  render();
  appStarted = true;
  restoreScrollAfterReload();
})();
