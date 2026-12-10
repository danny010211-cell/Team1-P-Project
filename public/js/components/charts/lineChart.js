import { esc, observeWidth } from '../../lib/dom.js';
import { formatNumber } from '../../lib/stats.js';
import { uvBackground, niceMax, ticks } from './svgUtils.js';

/**
 * 꺾은선 그래프 (SVG, 외부 라이브러리 없음)
 * @param {HTMLElement} container
 * @param {object} o
 * @param {string[]} o.labels x축 이름
 * @param {{ name: string, color: string, values: number[], dashed?: boolean }[]} o.series
 * @param {boolean} [o.uvBands] 자외선 단계 배경 띠 표시
 * @param {number} [o.yMax]
 * @param {string} o.ariaLabel 화면 읽기 프로그램용 설명
 */
export function mountLineChart(container, o) {
  const allValues = o.series.flatMap((s) => s.values).filter(Number.isFinite);
  const yMax = o.yMax ?? niceMax(Math.max(...allValues));
  const step = yMax > 8 ? 2 : 1;

  return observeWidth(container, (width) => {
    const height = width < 520 ? 210 : 260;
    const pad = { l: 34, r: 14, t: 14, b: 30 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const n = o.labels.length;
    const xAt = (i) => pad.l + (n === 1 ? innerW / 2 : (i * innerW) / (n - 1));
    const yAt = (v) => pad.t + innerH - (v / yMax) * innerH;

    const labelEvery = Math.max(1, Math.ceil(n / Math.floor(innerW / 46)));

    const grid = ticks(yMax, step)
      .map(
        (t) => `
        <line x1="${pad.l}" x2="${width - pad.r}" y1="${yAt(t)}" y2="${yAt(t)}" style="stroke:var(--line)" stroke-width="1"/>
        <text x="${pad.l - 8}" y="${yAt(t) + 4}" text-anchor="end" class="chart-tick">${t}</text>`,
      )
      .join('');

    const xLabels = o.labels
      .map((label, i) =>
        i % labelEvery === 0
          ? `<text x="${xAt(i)}" y="${height - 8}" text-anchor="middle" class="chart-tick">${esc(label)}</text>`
          : '',
      )
      .join('');

    const lines = o.series
      .map((s) => {
        const d = s.values
          .map((v, i) => (Number.isFinite(v) ? `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}` : ''))
          .join(' ');
        const dots = s.values
          .map((v, i) =>
            Number.isFinite(v)
              ? `<circle cx="${xAt(i)}" cy="${yAt(v)}" r="${n > 20 ? 0 : 3.5}" fill="#ffffff" stroke="${s.color}" stroke-width="2"><title>${esc(o.labels[i])} ${esc(s.name)}: ${formatNumber(v)}</title></circle>`
              : '',
          )
          .join('');
        return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 5"' : ''}/>${dots}`;
      })
      .join('');

    const bg = o.uvBands ? uvBackground({ x: pad.l, width: innerW, yScale: yAt, yMax }) : '';

    container.innerHTML = `
      <svg class="chart" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(o.ariaLabel)}">
        ${bg}${grid}${xLabels}${lines}
      </svg>
      ${
        o.series.length > 1
          ? `<ul class="legend">${o.series
              .map((s) => `<li><span class="legend__swatch ${s.dashed ? 'legend__swatch--dashed' : ''}" style="--c:${s.color}"></span>${esc(s.name)}</li>`)
              .join('')}</ul>`
          : ''
      }`;
  });
}
