import { dataSource } from '../data/dataSource.js';
import { REGIONS, findRegion } from '../data/regions.js';
import { getRegionId } from '../store.js';
import { getAllHistories } from '../services/uvService.js';
import { byYear, byMonth, bySeason } from '../lib/aggregate.js';
import { mean, formatNumber } from '../lib/stats.js';
import { getUvLevel } from '../lib/uvScale.js';
import { esc } from '../lib/dom.js';
import { panel } from '../components/panel.js';
import { regionSelectHTML, bindRegionSelect } from '../components/regionSelect.js';
import { uvChip } from '../components/uvBand.js';
import { mountLineChart } from '../components/charts/lineChart.js';
import { mountBarChart } from '../components/charts/barChart.js';
import { sampleBadge } from '../components/dataNotice.js';

function regionComparison(histories) {
  const rows = REGIONS.map((r) => {
    const daily = histories.get(r.id);
    const summer = daily.filter((d) => d.month >= 6 && d.month <= 8).map((d) => d.uv);
    const years = byYear(daily);
    return {
      region: r,
      annual: mean(daily.map((d) => d.uv)),
      summer: mean(summer),
      veryHighDays: mean(years.map((y) => y.veryHighDays)),
    };
  });
  return rows.sort((a, b) => b.summer - a.summer);
}

export default {
  title: '자외선 환경 분석',

  async render(main) {
    const cleanups = [];
    const histories = await getAllHistories();
    const comparison = regionComparison(histories);
    const maxSummer = Math.max(...comparison.map((c) => c.summer));

    async function draw() {
      cleanups.splice(0).forEach((fn) => fn());
      const region = findRegion(getRegionId());
      const daily = await dataSource.getDailyHistory(region.id);
      const years = byYear(daily);
      const months = byMonth(daily);
      const seasons = bySeason(daily);
      const first = years[0];
      const last = years[years.length - 1];
      const peakMonth = months.reduce((a, b) => (b.mean > a.mean ? b : a));

      main.innerHTML = `
        <header class="page-head">
          <div>
            <h1>자외선 환경 분석</h1>
            <p class="page-head__desc">${first.year}~${last.year}년 일 최고 자외선 지수를 연도, 월, 계절, 지역별로 나눠 봅니다.</p>
          </div>
          ${regionSelectHTML()}
        </header>

        <div class="stack">
          ${panel({
            title: `${esc(region.name)} 연도별 변화`,
            desc: `연평균 일 최고 지수는 ${first.year}년 ${formatNumber(first.mean)}에서 ${last.year}년 ${formatNumber(last.mean)}로 ${
              last.mean >= first.mean ? '높아졌습니다' : '낮아졌습니다'
            }. 아래 막대는 '매우 높음'(8 이상)이었던 날의 수입니다.`,
            sample: true,
            body: `
              <div class="grid-2">
                <figure class="figure">
                  <figcaption>연평균 일 최고 지수</figcaption>
                  <div class="chart-box" id="year-line"></div>
                </figure>
                <figure class="figure">
                  <figcaption>매우 높음 이상인 날 (일)</figcaption>
                  <div class="chart-box" id="year-bar"></div>
                </figure>
              </div>`,
          })}

          ${panel({
            title: `${esc(region.name)} 월별·계절별 변화`,
            desc: `${peakMonth.month}월이 평균 ${formatNumber(peakMonth.mean)}로 가장 높습니다. 장마철에는 구름 때문에 잠시 낮아질 수 있습니다. 막대 색은 자외선 단계입니다.`,
            sample: true,
            body: `
              <div class="chart-box" id="month-bar"></div>
              <ul class="season-list">
                ${seasons
                  .map(
                    (s) => `
                  <li class="season" style="--level:${getUvLevel(s.mean).color}">
                    <span class="season__name">${s.label}</span>
                    <span class="season__value num">${formatNumber(s.mean)}</span>
                    <span class="season__meta">${getUvLevel(s.mean).label} 단계, 매우 높음 ${s.veryHighDays}일 (${years.length}년 합계)</span>
                  </li>`,
                  )
                  .join('')}
              </ul>`,
          })}

          ${panel({
            title: '지역별 비교',
            desc: '여름철(6~8월) 평균 일 최고 지수가 높은 순서입니다. 남쪽 지역일수록 대체로 높습니다.',
            sample: true,
            body: `
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr><th scope="col">지역</th><th scope="col">여름 평균</th><th scope="col" class="hide-sm">연평균</th><th scope="col">매우 높음 일수(연)</th></tr>
                  </thead>
                  <tbody>
                    ${comparison
                      .map(
                        (c) => `
                      <tr class="${c.region.id === region.id ? 'is-selected' : ''}">
                        <th scope="row">${esc(c.region.name)}</th>
                        <td>
                          <div class="hbar">
                            <span class="hbar__fill" style="width:${(c.summer / maxSummer) * 100}%; --bar:${getUvLevel(c.summer).color}"></span>
                            <span class="hbar__value num">${formatNumber(c.summer)}</span>
                          </div>
                        </td>
                        <td class="hide-sm">${uvChip(c.annual)}</td>
                        <td class="num">${formatNumber(c.veryHighDays, 0)}일</td>
                      </tr>`,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
              <p class="footnote">${sampleBadge()} 지역 간 차이는 위도에 따른 가정으로 만든 예시이며 실제 분석 결과가 아닙니다.</p>`,
          })}
        </div>`;

      bindRegionSelect(main, draw);

      cleanups.push(
        mountLineChart(main.querySelector('#year-line'), {
          labels: years.map((y) => String(y.year)),
          series: [{ name: '연평균', color: '#1d5bcc', values: years.map((y) => y.mean) }],
          ariaLabel: `${region.name} 연도별 평균 자외선 지수`,
        }),
        mountBarChart(main.querySelector('#year-bar'), {
          items: years.map((y) => ({ label: `'${String(y.year).slice(2)}`, value: y.veryHighDays })),
          color: '#e0321a',
          digits: 0,
          step: 10,
          unit: '일',
          ariaLabel: `${region.name} 연도별 매우 높음 이상 일수`,
        }),
        mountBarChart(main.querySelector('#month-bar'), {
          items: months.map((m) => ({ label: `${m.month}월`, value: m.mean })),
          color: 'uv',
          ariaLabel: `${region.name} 월별 평균 자외선 지수`,
        }),
      );
    }

    await draw();
    return () => cleanups.forEach((fn) => fn());
  },
};
