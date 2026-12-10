import { UV_LEVELS, UV_SCALE_MAX, getUvLevel } from '../lib/uvScale.js';
import { formatNumber } from '../lib/stats.js';

/**
 * 자외선 지수 5단계 띠 위에 현재 값과 오늘 최고값을 표시합니다.
 * 사이트 전체에서 가장 눈에 띄는 요소이며, 색만으로 정보를 전달하지 않도록 단계 이름을 함께 씁니다.
 */
export function uvBandHTML({ current, max }) {
  const ratio = (v) => Math.min(v, UV_SCALE_MAX) / UV_SCALE_MAX;
  const pos = (v) => `${ratio(v) * 100}%`;
  const edge = (v) => (ratio(v) < 0.12 ? 'is-edge-left' : ratio(v) > 0.88 ? 'is-edge-right' : '');
  let lower = 0;
  const segments = UV_LEVELS.map((level) => {
    const upper = Math.min(level.upper, UV_SCALE_MAX);
    const width = ((upper - lower) / UV_SCALE_MAX) * 100;
    const active = getUvLevel(current).key === level.key;
    const html = `
      <li class="uv-band__seg ${active ? 'is-active' : ''}" style="width:${width}%; --seg:${level.color}; --seg-text:${level.textOnColor}">
        <span class="uv-band__name">${level.label}</span>
        <span class="uv-band__range num">${level.range}</span>
      </li>`;
    lower = upper;
    return html;
  }).join('');

  return `
    <div class="uv-band" aria-hidden="true">
      <ol class="uv-band__track">${segments}</ol>
      <div class="uv-band__marker uv-band__marker--now ${edge(current)}" style="left:${pos(current)}">
        <span>지금 ${formatNumber(current)}</span>
      </div>
      ${
        max > current
          ? `<div class="uv-band__marker uv-band__marker--max ${edge(max)}" style="left:${pos(max)}"><span>오늘 최고 ${formatNumber(max)}</span></div>`
          : ''
      }
    </div>`;
}

/** 값 옆에 붙는 단계 표시 (색 + 글자) */
export function uvChip(value) {
  const level = getUvLevel(value);
  return `<span class="uv-chip" style="--chip:${level.color}; --chip-text:${level.textOnColor}"><span class="num">${formatNumber(value)}</span> ${level.label}</span>`;
}
