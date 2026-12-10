import { esc, observeWidth } from '../../lib/dom.js';
import { formatNumber } from '../../lib/stats.js';
import { getUvLevel } from '../../lib/uvScale.js';
import { UV_BAND_COLORS, niceMax, ticks } from './svgUtils.js';

/**
 * 세로 막대 그래프
 * @param {HTMLElement} container
 * @param {object} o
 * @param {{ label: string, value: number }[]} o.items
 * @param {'uv'|string} [o.color] 'uv' 이면 값의 자외선 단계 색으로 칠합니다.
 * @param {number} [o.digits] 값 표시 소수 자리
 * @param {string} [o.unit]
 * @param {string} o.ariaLabel
 */
export function mountBarChart(container, o) {
  const values = o.items.map((i) => i.value);
  const yMax = o.yMax ?? niceMax(Math.max(...values), o.step ?? 2);
  const step = o.step ?? (yMax > 8 ? 2 : 1);
  const digits = o.digits ?? 1;

  return observeWidth(container, (width) => {
    const height = width < 520 ? 210 : 250;
    const pad = { l: 34, r: 8, t: 22, b: 30 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const n = o.items.length;
    const slot = innerW / n;
    const barW = Math.min(44, slot * 0.64);
    const yAt = (v) => pad.t + innerH - (v / yMax) * innerH;
    const showValues = slot >= 30;

    const grid = ticks(yMax, step)
      .map(
        (t) => `
        <line x1="${pad.l}" x2="${width - pad.r}" y1="${yAt(t)}" y2="${yAt(t)}" style="stroke:var(--line)"/>
        <text x="${pad.l - 8}" y="${yAt(t) + 4}" text-anchor="end" class="chart-tick">${t}</text>`,
      )
      .join('');

    const bars = o.items
      .map((item, i) => {
        const cx = pad.l + slot * i + slot / 2;
        const fill = o.color === 'uv' ? UV_BAND_COLORS[getUvLevel(item.value).key] : o.color ?? '#1d5bcc';
        const y = yAt(item.value);
        return `
          <rect x="${cx - barW / 2}" y="${y}" width="${barW}" height="${Math.max(0, pad.t + innerH - y)}" rx="3" fill="${fill}">
            <title>${esc(item.label)}: ${formatNumber(item.value, digits)}${esc(o.unit ?? '')}</title>
          </rect>
          ${showValues ? `<text x="${cx}" y="${y - 6}" text-anchor="middle" class="chart-value">${formatNumber(item.value, digits)}</text>` : ''}
          <text x="${cx}" y="${height - 8}" text-anchor="middle" class="chart-tick">${esc(item.label)}</text>`;
      })
      .join('');

    container.innerHTML = `
      <svg class="chart" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(o.ariaLabel)}">
        ${grid}${bars}
      </svg>`;
  });
}
