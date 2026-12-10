import { UV_LEVELS } from '../../lib/uvScale.js';

export const UV_BAND_COLORS = {
  low: '#3ea72d',
  moderate: '#f2c500',
  high: '#f18b00',
  veryHigh: '#e0321a',
  extreme: '#9a4fb0',
};

/** 자외선 단계 경계를 배경 띠로 그립니다. */
export function uvBackground({ x, width, yScale, yMax }) {
  let lower = 0;
  return UV_LEVELS.map((level) => {
    const upper = Math.min(level.upper, yMax);
    if (lower >= yMax) return '';
    const y1 = yScale(upper);
    const y0 = yScale(lower);
    const rect = `<rect x="${x}" y="${y1}" width="${width}" height="${Math.max(0, y0 - y1)}" fill="${UV_BAND_COLORS[level.key]}" opacity="0.09"/>`;
    lower = level.upper;
    return rect;
  }).join('');
}

export function niceMax(value, step = 2) {
  return Math.max(step, Math.ceil((value + 0.3) / step) * step);
}

export function ticks(max, step) {
  const out = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 10) / 10);
  return out;
}
