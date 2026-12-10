import { createRouter } from './router.js';
import { renderHeader, setActiveNav } from './components/header.js';
import { renderFooter } from './components/footer.js';
import { renderDataNotice } from './components/dataNotice.js';
import dashboard from './pages/dashboard.js';
import analysis from './pages/analysis.js';
import anomaly from './pages/anomaly.js';
import health from './pages/health.js';
import notFound from './pages/notFound.js';
import { esc } from './lib/dom.js';

const routes = [
  { path: '/', page: dashboard },
  { path: '/analysis', page: analysis },
  { path: '/anomaly', page: anomaly },
  { path: '/health', page: health },
];

const headerEl = document.getElementById('app-header');
const main = document.getElementById('main');

renderHeader(headerEl);
renderDataNotice(document.getElementById('data-notice'));
renderFooter(document.getElementById('app-footer'));

let cleanup = null;
let firstRender = true;

const router = createRouter({
  routes,
  notFound,
  async onChange({ path, page }) {
    if (typeof cleanup === 'function') cleanup();
    cleanup = null;
    setActiveNav(headerEl, path);
    document.title = `${page.title} | UV Health Guide`;
    main.setAttribute('aria-busy', 'true');
    main.innerHTML = '<p class="loading">불러오는 중입니다.</p>';

    try {
      cleanup = await page.render(main);
    } catch (error) {
      console.error(error);
      main.innerHTML = `
        <section class="empty">
          <h1>데이터를 불러오지 못했습니다</h1>
          <p>${esc(error.message)}</p>
          <p><button type="button" class="button" id="retry">다시 시도</button></p>
        </section>`;
      main.querySelector('#retry').addEventListener('click', () => router.start());
    } finally {
      main.removeAttribute('aria-busy');
    }

    if (!firstRender) {
      window.scrollTo(0, 0);
      main.focus({ preventScroll: true });
    }
    firstRender = false;
  },
});

router.start();
