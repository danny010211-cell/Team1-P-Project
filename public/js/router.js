/**
 * 해시(#) 기반 라우터. 별도 서버 설정 없이 정적 파일만으로 동작합니다.
 * 예: index.html#/analysis
 */
export function createRouter({ routes, notFound, onChange }) {
  async function render() {
    const path = location.hash.replace(/^#/, '') || '/';
    const route = routes.find((r) => r.path === path);
    const page = route ? route.page : notFound;
    await onChange({ path, route, page });
  }

  window.addEventListener('hashchange', render);
  return { start: render };
}
