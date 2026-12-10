import { dataSource, isSampleData } from '../data/dataSource.js';
import { esc } from '../lib/dom.js';

/** 페이지 상단 안내 띠: 지금 보이는 수치가 테스트 데이터인지 알려 줍니다. */
export function renderDataNotice(el) {
  if (!isSampleData) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `
    <div class="data-notice" role="note">
      <div class="container data-notice__inner">
        <span class="sample-badge">예시 데이터</span>
        <p>${esc(dataSource.meta.description)} 공공데이터 연동 후 실제 값으로 바뀝니다.</p>
      </div>
    </div>`;
}

/** 각 패널 제목 옆에 붙이는 작은 표시 */
export function sampleBadge() {
  return isSampleData ? '<span class="sample-badge" title="실제 관측값이 아닌 예시값입니다">예시 데이터</span>' : '';
}
