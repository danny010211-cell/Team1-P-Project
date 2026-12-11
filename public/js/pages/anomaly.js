import { getAnomalies } from '../services/uvService.js';
import { ANOMALY_RULES, ANOMALY_STATUS } from '../lib/anomaly.js';
import { formatNumber } from '../lib/stats.js';
import { formatDateKo, DAY_NAMES } from '../lib/format.js';
import { NORMAL_PERIOD } from '../config.js';
import { esc } from '../lib/dom.js';
import { panel } from '../components/panel.js';
import { sampleBadge } from '../components/dataNotice.js';
import { uvChip } from '../components/uvBand.js';
import { isSampleData } from '../data/dataSource.js';
import { mountUvObsAnomaly } from '../components/uvObsAnomaly.js';

const ORDER = { high: 0, watch: 1, normal: 2, low: 3 };

/** 정상 범위(평균 ± 기준배수 × 표준편차) 안에서 예보가 어디쯤인지 보여 주는 막대 */
function rangeBar(a, scaleMax) {
  const p = (v) => `${Math.max(0, Math.min(100, (v / scaleMax) * 100))}%`;
  const [lo, hi] = a.normalRange;
  return `
    <div class="range" aria-hidden="true">
      <span class="range__normal" style="left:${p(lo)}; width:calc(${p(hi)} - ${p(lo)})"></span>
      <span class="range__mean" style="left:${p(a.mean)}"></span>
      <span class="range__dot range__dot--${a.status.tone}" style="left:${p(a.forecast)}"></span>
    </div>
    <p class="range__legend num">정상 범위 ${formatNumber(lo)}~${formatNumber(hi)}, 평균 ${formatNumber(a.mean)}</p>`;
}

function resultCard(a, scaleMax) {
  const expanded = a.status.key === 'high' || a.status.key === 'watch';
  return `
    <li class="result result--${a.status.tone}">
      <div class="result__head">
        <h3 class="result__region">${esc(a.region.name)}</h3>
        <span class="status status--${a.status.tone}">${a.status.label}</span>
      </div>
      <div class="result__body">
        <div class="result__forecast">
          <span class="result__label">예보 일 최고</span>
          ${uvChip(a.forecast)}
        </div>
        <div class="result__range">${rangeBar(a, scaleMax)}</div>
      </div>
      <details class="result__why" ${expanded ? 'open' : ''}>
        <summary>판단 근거</summary>
        <ul>${a.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      </details>
    </li>`;
}

export default {
  title: '이상 탐지',

  async render(main) {
    let offset = 0;

    async function draw() {
      const results = (await getAnomalies(offset)).filter((r) => r.status);
      results.sort((a, b) => ORDER[a.status.key] - ORDER[b.status.key] || b.z - a.z);
      const scaleMax = Math.max(4, ...results.map((r) => Math.max(r.forecast, r.normalRange[1]))) * 1.08;
      const counts = Object.values(ANOMALY_STATUS).map((s) => ({ ...s, n: results.filter((r) => r.status.key === s.key).length }));
      const date = results[0]?.date;
      const highs = results.filter((r) => r.status.key === 'high');

      main.innerHTML = `
        <header class="page-head">
          <div>
            <h1>이상 탐지</h1>
            <p class="page-head__desc">자외선 예보를 과거 ${NORMAL_PERIOD.startYear}~${NORMAL_PERIOD.endYear}년 같은 시기와 비교해, 평소보다 높은 날을 찾아냅니다.</p>
          </div>
          <div class="tabs" role="tablist" aria-label="예보 날짜">
            ${DAY_NAMES.map(
              (name, i) => `<button type="button" role="tab" class="tab" aria-selected="${i === offset}" data-offset="${i}">${name}</button>`,
            ).join('')}
          </div>
        </header>

        <section class="summary" aria-live="polite">
          <p class="summary__lead">
            ${formatDateKo(date)} ${sampleBadge()}<br />
            ${
              highs.length
                ? `<strong>${highs.map((h) => esc(h.region.name)).join(', ')}</strong>의 자외선이 평소 같은 시기보다 뚜렷하게 높을 것으로 보입니다.`
                : '평소보다 뚜렷하게 높은 지역은 없습니다.'
            }
          </p>
          <ul class="summary__counts">
            ${counts.map((c) => `<li class="status status--${c.tone}">${c.label} <strong class="num">${c.n}</strong></li>`).join('')}
          </ul>
        </section>

        <ul class="results">${results.map((r) => resultCard(r, scaleMax)).join('')}</ul>

        <div class="section" id="uv-obs-anomaly"></div>

        <div class="section">
          ${panel({
            title: '어떻게 판단하나요?',
            body: `
              <ol class="method">
                <li><strong>정상 수준 구하기.</strong> ${NORMAL_PERIOD.startYear}~${NORMAL_PERIOD.endYear}년 중 같은 날짜 앞뒤 ${ANOMALY_RULES.windowDays}일의 일 최고 자외선 지수를 모아 평균과 표준편차를 구합니다.</li>
                <li><strong>예보와 비교하기.</strong> 기상청 예보값이 평균에서 표준편차의 몇 배만큼 떨어져 있는지(z 점수) 계산합니다.</li>
                <li><strong>단계 정하기.</strong> ${ANOMALY_RULES.highZ}배 이상이면 '평소보다 높음', ${ANOMALY_RULES.watchZ}배 이상이면 '관찰 필요', ${Math.abs(ANOMALY_RULES.lowZ)}배 이상 낮으면 '평소보다 낮음'으로 표시합니다.</li>
              </ol>
              <p class="footnote">'평소보다 높음'은 계절에 비해 높다는 뜻입니다. 겨울에는 평소보다 높아도 지수 자체는 낮을 수 있으니, 실제 보호 수준은 자외선 단계(낮음~위험)를 함께 보세요.</p>
              ${
                isSampleData
                  ? '<p class="footnote">지금은 테스트 데이터라서, 화면 확인을 위해 일부 지역에 일부러 높은 예보값을 넣었습니다.</p>'
                  : ''
              }`,
          })}
        </div>`;

      main.querySelectorAll('[data-offset]').forEach((btn) =>
        btn.addEventListener('click', () => {
          offset = Number(btn.dataset.offset);
          draw().then(() => main.querySelector(`[data-offset="${offset}"]`).focus());
        }),
      );

      await mountUvObsAnomaly(main.querySelector('#uv-obs-anomaly'));
    }

    await draw();
  },
};
