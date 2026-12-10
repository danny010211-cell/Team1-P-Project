export const NAV_ITEMS = [
  { path: '/', label: '오늘의 자외선' },
  { path: '/analysis', label: '환경 분석' },
  { path: '/anomaly', label: '이상 탐지' },
  { path: '/health', label: '건강정보' },
];

export function renderHeader(el) {
  el.innerHTML = `
    <header class="site-header">
      <div class="container site-header__inner">
        <a class="brand" href="#/">
          <span class="brand__mark" aria-hidden="true"></span>
          <span class="brand__text">
            <span class="brand__name">UV Health Guide</span>
            <span class="brand__sub">자외선 건강 가이드</span>
          </span>
        </a>
        <nav class="nav" aria-label="주요 메뉴">
          ${NAV_ITEMS.map((item) => `<a href="#${item.path}" data-path="${item.path}">${item.label}</a>`).join('')}
        </nav>
      </div>
    </header>`;
}

export function setActiveNav(el, path) {
  el.querySelectorAll('.nav a').forEach((a) => {
    if (a.dataset.path === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
