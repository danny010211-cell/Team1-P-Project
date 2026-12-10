import { mean } from './stats.js';

/**
 * 일별 자료({ year, month, day, doy, uv }[])를 화면에 필요한 형태로 묶습니다.
 * 실제 데이터와 테스트 데이터 모두 같은 형식을 쓰므로 그대로 재사용할 수 있습니다.
 */

export const SEASONS = [
  { key: 'spring', label: '봄', months: [3, 4, 5] },
  { key: 'summer', label: '여름', months: [6, 7, 8] },
  { key: 'autumn', label: '가을', months: [9, 10, 11] },
  { key: 'winter', label: '겨울', months: [12, 1, 2] },
];

/** 연도별 평균 일 최고 지수와 "매우 높음(8 이상)" 일수 */
export function byYear(daily) {
  const groups = new Map();
  for (const d of daily) {
    if (!groups.has(d.year)) groups.set(d.year, []);
    groups.get(d.year).push(d.uv);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, values]) => ({
      year,
      mean: mean(values),
      veryHighDays: values.filter((v) => v >= 8).length,
    }));
}

/** 월별 평균 (모든 연도 합산) */
export function byMonth(daily) {
  const result = [];
  for (let m = 1; m <= 12; m += 1) {
    const values = daily.filter((d) => d.month === m).map((d) => d.uv);
    result.push({ month: m, mean: mean(values), max: Math.max(...values) });
  }
  return result;
}

/** 계절별 평균 */
export function bySeason(daily) {
  return SEASONS.map((s) => {
    const values = daily.filter((d) => s.months.includes(d.month)).map((d) => d.uv);
    return { ...s, mean: mean(values), veryHighDays: values.filter((v) => v >= 8).length };
  });
}

/** 날짜(doy) 앞뒤 windowDays일에 해당하는 과거 값 (연말·연초를 넘어가는 경우 포함) */
export function sameSeasonValues(daily, doy, windowDays) {
  return daily
    .filter((d) => {
      const diff = Math.abs(d.doy - doy);
      return Math.min(diff, 365 - diff) <= windowDays;
    })
    .map((d) => d.uv);
}
