// CHECKLIST MODE (관리자 모드 전용): 사이드바의 스위치로 켜고 끈다.
//  - 켜면 보유 잉크·잉팔잉사 화면만 남고, 표는 브랜드 / 잉크명 / 발색 / (보유 잉크만: 본병/소분·잔량·소분 가능) / 잉팔잉사(5ml)·개수(5ml) / CHECK1 / CHECK2 열만 보인다. (표 쪽은 ink-owned.js, 사이드바·시작 화면은 app.js)
//  - 켜짐/꺼짐은 이 기기에만 적어 둔다 (localStorage). 일반 모드에서는 이 값을 읽지도, 화면에 나타내지도 않는다.
//  - 체크한 칸·열 이름은 관리자 전용 문서(inkPrivate.checklist)에 저장돼서 어느 기기에서든 같다 (ink-owned.js).
//  - 켜져 있는 동안 <html data-checklist="on"> 이 붙고, CSS 가 이것으로 열을 숨기고 보인다. 일반 모드에서는 절대 붙지 않는다.
(() => {
  'use strict';

  const KEY = 'inkventory.checklist.on';
  const html = document.documentElement;
  const subs = [];
  let flag = false;                 // 스위치를 켜 둔 상태 (관리자가 아닐 때는 효과 없음)
  try { flag = localStorage.getItem(KEY) === '1'; } catch (e) { /* 저장소를 못 써도 괜찮음 */ }

  const isAdmin = () => html.dataset.mode === 'admin';
  const on = () => flag && isAdmin();     // 지금 실제로 켜져 있는가 (관리자 모드에서만 true)
  let shown = false;                      // 마지막으로 알린 상태

  function refresh() {
    const now = on();
    if (now) html.dataset.checklist = 'on'; else delete html.dataset.checklist;
    if (now === shown) return;
    shown = now;
    subs.slice().forEach((fn) => { try { fn(now); } catch (e) { /* 한 곳의 오류가 다른 곳을 막지 않게 */ } });
  }

  window.INKCHECK = {
    on,
    flag: () => flag,
    // 스위치를 눌렀을 때 (관리자 모드에서만)
    set(v) {
      if (!isAdmin()) return;
      flag = !!v;
      try { if (flag) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* 무시 */ }
      refresh();
    },
    // 일반 ↔ 관리자 모드가 바뀌었을 때 app.js 가 부른다
    refresh,
    // 켜짐/꺼짐이 실제로 바뀔 때 부를 함수를 등록. 해제하는 함수를 돌려준다.
    subscribe(fn) {
      subs.push(fn);
      return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); };
    },
  };
})();
