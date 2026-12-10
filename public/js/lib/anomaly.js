import { mean, stdDev, percentileRank, formatNumber } from './stats.js';

/**
 * 이상 탐지 기준
 * - 과거 같은 시기(같은 날짜 앞뒤 windowDays일, 정상 기간 전체 연도)의 일 최고 자외선 지수를 정상 분포로 봅니다.
 * - 예보값이 평균에서 표준편차의 몇 배 떨어져 있는지(z 점수)로 판단합니다.
 */
export const ANOMALY_RULES = {
  windowDays: 7,
  highZ: 2.0, // 이 이상이면 "평소보다 높음"
  watchZ: 1.5, // 이 이상이면 "관찰 필요"
  lowZ: -2.0, // 이 이하이면 "평소보다 낮음"
  minStdDev: 0.3, // 표준편차가 너무 작을 때 과민 반응을 막는 하한
};

export const ANOMALY_STATUS = {
  high: { key: 'high', label: '평소보다 높음', tone: 'alert' },
  watch: { key: 'watch', label: '관찰 필요', tone: 'watch' },
  normal: { key: 'normal', label: '정상 범위', tone: 'ok' },
  low: { key: 'low', label: '평소보다 낮음', tone: 'neutral' },
};

/**
 * @param {number} forecast 예보된 일 최고 자외선 지수
 * @param {number[]} history 과거 같은 시기의 일 최고 자외선 지수 목록
 */
export function detectAnomaly(forecast, history, rules = ANOMALY_RULES) {
  if (!Array.isArray(history) || history.length < 5 || !Number.isFinite(forecast)) {
    return {
      status: null,
      reasons: ['비교할 과거 자료가 부족해 판단하지 않았습니다.'],
    };
  }

  const avg = mean(history);
  const rawSd = stdDev(history);
  const sd = Math.max(rawSd, rules.minStdDev);
  const z = (forecast - avg) / sd;
  const pct = percentileRank(history, forecast);
  const diff = forecast - avg;

  let status = ANOMALY_STATUS.normal;
  if (z >= rules.highZ) status = ANOMALY_STATUS.high;
  else if (z >= rules.watchZ) status = ANOMALY_STATUS.watch;
  else if (z <= rules.lowZ) status = ANOMALY_STATUS.low;

  const sign = diff >= 0 ? '높습니다' : '낮습니다';
  const reasons = [
    `예보 ${formatNumber(forecast)}은(는) 과거 같은 시기 평균 ${formatNumber(avg)}보다 ${formatNumber(Math.abs(diff))} ${sign}.`,
    `표준편차(${formatNumber(sd, 2)}) 기준 ${formatNumber(z, 1)}배 차이로, 판단 기준(${rules.highZ}배 이상 = 높음)과 비교했습니다.`,
    `과거 같은 시기 ${history.length}일 중 ${formatNumber(pct, 0)}%가 이 값 이하였습니다.`,
  ];

  return {
    status,
    forecast,
    mean: avg,
    sd,
    z,
    percentile: pct,
    normalRange: [Math.max(0, avg - rules.highZ * sd), avg + rules.highZ * sd],
    sampleSize: history.length,
    reasons,
  };
}
