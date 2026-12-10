export function mean(values) {
  if (!values.length) return NaN;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** 표본 표준편차 */
export function stdDev(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  const variance = values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** value 이하인 값의 비율(0~100). "과거 같은 시기 중 몇 % 수준인가"를 나타냅니다. */
export function percentileRank(values, value) {
  if (!values.length) return NaN;
  const below = values.filter((v) => v <= value).length;
  return (below / values.length) * 100;
}

export function round(value, digits = 1) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function formatNumber(value, digits = 1) {
  if (!Number.isFinite(value)) return '–';
  return round(value, digits).toFixed(digits);
}
