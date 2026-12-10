/** HTML 문자열에 넣을 값을 안전하게 바꿉니다. */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 컨테이너 크기가 바뀔 때마다 draw(width)를 다시 호출합니다. 차트에 사용합니다. */
export function observeWidth(container, draw) {
  let last = 0;
  const run = () => {
    const w = Math.floor(container.clientWidth);
    if (w > 0 && w !== last) {
      last = w;
      draw(w);
    }
  };
  run();
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(run);
    ro.observe(container);
    return () => ro.disconnect();
  }
  window.addEventListener('resize', run);
  return () => window.removeEventListener('resize', run);
}
