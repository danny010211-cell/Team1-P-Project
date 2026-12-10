import { dataSource } from '../data/dataSource.js';
import { findRegion } from '../data/regions.js';
import { getRegionId, setRegionId } from '../store.js';
import { getAnomalies } from '../services/uvService.js';
import { getUvLevel } from '../lib/uvScale.js';
import { formatNumber } from '../lib/stats.js';
import { formatDateKo } from '../lib/format.js';
import { esc } from '../lib/dom.js';
import { panel } from '../components/panel.js';
import { sampleBadge } from '../components/dataNotice.js';
import { regionSelectHTML, bindRegionSelect } from '../components/regionSelect.js';
import { uvBandHTML, uvChip } from '../components/uvBand.js';
import { mountLineChart } from '../components/charts/lineChart.js';

function currentValue(hourly, now) {
  const h = now.getHours() + now.getMinutes() / 60;
  const a = hourly.find((x) => x.hour === Math.floor(h));
  const b = hourly.find((x) => x.hour === Math.floor(h) + 1);
  if (!a) return 0;
  if (!b) return a.uv;
  return Math.round((a.uv + (b.uv - a.uv) * (h - Math.floor(h))) * 10) / 10;
}

function protectionWindow(hourly) {
  const hours = hourly.filter((x) => x.uv >= 3).map((x) => x.hour);
  if (!hours.length) return '필요한 시간 없음';
  return `${hours[0]}시 ~ ${hours[hours.length - 1] + 1}시`;
}

const SHORTCUTS = [
  { href: '#/analysis', title: '자외선 환경 분석', desc: '연도·월·계절·지역별로 자외선이 어떻게 달라지는지 봅니다.' },
  { href: '#/anomaly', title: '이상 탐지', desc: '예보가 평소 같은 시기보다 얼마나 높은지 지역별로 확인합니다.' },
  { href: '#/health', title: '건강정보', desc: '피부·눈 건강에 미치는 영향과 예방 방법을 알아봅니다.' },
];

export default {
  title: '오늘의 자외선',

  async render(main) {
    const now = new Date();
    const cleanups = [];

    async function draw() {
      cleanups.splice(0).forEach((fn) => fn());
      const region = findRegion(getRegionId());
      const [hourly, anomalies] = await Promise.all([dataSource.getHourlyForecast(region.id, now), getAnomalies(0)]);

      const mine = anomalies.find((a) => a.region.id === region.id);
      const current = currentValue(hourly, now);
      const peak = hourly.reduce((best, x) => (x.uv > best.uv ? x : best), hourly[0]);
      const level = getUvLevel(current);
      const peakLevel = getUvLevel(peak.uv);
      const isDark = now.getHours() < 6 || now.getHours() >= 19;

      main.innerHTML = `
        <section class="hero" aria-labelledby="hero-title">
          <div class="hero__top">
            <div>
              <p class="hero__date">${formatDateKo(now)} ${now.getHours()}시 기준 ${sampleBadge()}</p>
              <h1 id="hero-title" class="hero__title">오늘 ${esc(region.name)}의 자외선</h1>
            </div>
            ${regionSelectHTML()}
          </div>

          <div class="hero__reading">
            <p class="hero__value num" style="--level:${level.color}">${formatNumber(current)}</p>
            <div class="hero__level">
              <p class="hero__level-name">지금은 <strong>${level.label}</strong> 단계</p>
              <p class="hero__level-desc">${isDark ? '해가 진 시간이라 자외선이 거의 없습니다.' : level.summary}</p>
            </div>
          </div>

          ${uvBandHTML({ current, max: peak.uv })}

          <div class="hero__advice">
            <h2 class="hero__advice-title">오늘 최고 ${formatNumber(peak.uv)}(${peakLevel.label}) 기준 행동 요령</h2>
            <ul>${peakLevel.actions.map((a) => `<li>${a}</li>`).join('')}</ul>
          </div>
        </section>

        <div class="grid-2 grid-2--wide-left section">
          ${panel({
            title: '시간대별 자외선 예보',
            desc: '정오 무렵 가장 높고 해가 낮아질수록 줄어듭니다. 배경색은 자외선 단계를 나타냅니다.',
            body: '<div class="chart-box" id="hourly-chart"></div>',
            sample: true,
          })}
          ${panel({
            title: '핵심 정보',
            sample: true,
            body: `
              <dl class="facts">
                <div><dt>오늘 최고 지수</dt><dd>${uvChip(peak.uv)}</dd></div>
                <div><dt>가장 강한 시간</dt><dd class="num">${peak.hour}시 ~ ${peak.hour + 1}시</dd></div>
                <div><dt>보호가 필요한 시간 (보통 이상)</dt><dd class="num">${protectionWindow(hourly)}</dd></div>
                <div><dt>평소 같은 시기와 비교</dt><dd>${
                  mine?.status
                    ? `<a class="status status--${mine.status.tone}" href="#/anomaly">${mine.status.label}</a>
                       <span class="facts__note">평균 ${formatNumber(mine.mean)} 대비 ${mine.forecast >= mine.mean ? '+' : ''}${formatNumber(mine.forecast - mine.mean)}</span>`
                    : '판단 불가'
                }</dd></div>
              </dl>`,
          })}
        </div>

        <div class="section">
          ${panel({
            title: '전국 오늘 최고 자외선',
            desc: '지역을 누르면 위의 정보가 그 지역으로 바뀝니다.',
            sample: true,
            body: `
              <ul class="region-list">
                ${anomalies
                  .map(
                    (a) => `
                  <li>
                    <button type="button" class="region-list__item ${a.region.id === region.id ? 'is-selected' : ''}" data-region="${a.region.id}">
                      <span class="region-list__name">${esc(a.region.name)}</span>
                      ${uvChip(a.forecast)}
                      ${a.status && a.status.key !== 'normal' ? `<span class="status status--${a.status.tone}">${a.status.label}</span>` : ''}
                    </button>
                  </li>`,
                  )
                  .join('')}
              </ul>`,
          })}
        </div>

        <nav class="section shortcuts" aria-label="주요 기능">
          ${SHORTCUTS.map(
            (s) => `
            <a class="shortcut" href="${s.href}">
              <span class="shortcut__title">${s.title}</span>
              <span class="shortcut__desc">${s.desc}</span>
            </a>`,
          ).join('')}
        </nav>`;

      bindRegionSelect(main, draw);
      main.querySelectorAll('[data-region]').forEach((btn) =>
        btn.addEventListener('click', () => {
          setRegionId(btn.dataset.region);
          draw().then(() => main.querySelector('#hero-title').scrollIntoView({ block: 'start', behavior: 'smooth' }));
        }),
      );

      cleanups.push(
        mountLineChart(main.querySelector('#hourly-chart'), {
          labels: hourly.map((x) => `${x.hour}시`),
          series: [{ name: '자외선 지수', color: '#16202d', values: hourly.map((x) => x.uv) }],
          uvBands: true,
          ariaLabel: `${region.name} 시간대별 자외선 지수 예시값`,
        }),
      );
    }

    await draw();
    return () => cleanups.forEach((fn) => fn());
  },
};
