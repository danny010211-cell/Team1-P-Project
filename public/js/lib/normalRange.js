/**
 * 과거 정상 기준(같은 지점·같은 변수·과거 연도의 같은 시기) 구성
 *
 * 예) 2026-07-15를 분석하면 기준 표본은
 *     2025-06-30~2025-07-30, 2024-06-30~2024-07-30, ... (과거 연도의 ±15일)
 *
 * 지키는 원칙
 *  1. 분석 대상 날짜 자신은 넣지 않습니다.
 *  2. 분석 대상 날짜 이후(미래) 자료는 넣지 않습니다.
 *     → "k년 전(k≥1) 같은 날짜 ±창"만 쓰므로, 올해 같은 시기(대상 날짜 ±창)의 앞선 날짜도 넣지 않습니다.
 *       단, 12월 날짜의 1년 전 창은 다음 해 1월 초까지 걸칠 수 있습니다(예: 2022-12-17 → 2021-12-02~2022-01-01).
 *       이 자료는 대상보다 약 11개월 앞선 과거 자료입니다.
 *  3. 같은 관측 지점, 같은 변수(UV-A / UV-B)만 씁니다.
 *  4. quality_flag 가 'ok' 인 값만 씁니다(결측·중복·충돌 제외).
 *  5. 유효 표본 < minSamples 또는 서로 다른 과거 연도 < minYears 이면 '판정 불가'입니다.
 *     과거 연도는 그 해의 창 안에 유효 표본이 minSamplesPerYear개 이상일 때만 1개로 셉니다.
 *     (창 끝에 하루만 걸친 해를 '1개 연도'로 세어 사실상 1년치로 판정하는 일을 막는 보수적 규칙)
 */
import { QUALITY } from './uvObservation.js';

export const BASELINE_RULES = {
  windowDays: 15, // 기본 기준: 같은 날짜 ±15일
  fallbackWindowDays: 30, // ±15일로 표본이 모자랄 때만 쓰는 보조 기준 (결과에 기록)
  minSamples: 30,
  minYears: 2,
  minSamplesPerYear: 7,
  maxYearsBack: 30,
};

const DAY_MS = 86400000;

export function dayNumber(iso) {
  return Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
}

function isoFromDayNumber(n) {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** k년 전 같은 날짜. 2월 29일은 평년이면 2월 28일로 둡니다. */
export function shiftYears(iso, k) {
  const y = Number(iso.slice(0, 4)) - k;
  let md = iso.slice(5);
  if (md === '02-29' && !isLeap(y)) md = '02-28';
  return `${String(y).padStart(4, '0')}-${md}`;
}

/**
 * 계산용 시계열 색인: 'station|variable' → 날짜순 [{date, day, value}] (quality_flag 'ok'만)
 */
export function prepareSeries(records) {
  const map = new Map();
  for (const r of records) {
    if (r.quality_flag !== QUALITY.ok || !Number.isFinite(r.observed_value)) continue;
    const key = `${r.station_id}|${r.variable}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ date: r.date, day: dayNumber(r.date), value: r.observed_value });
  }
  for (const list of map.values()) list.sort((a, b) => a.day - b.day);
  return map;
}

function lowerBound(list, day) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].day < day) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * 한 기준 창(windowDays)으로 과거 표본을 모읍니다.
 * @param {Map} series prepareSeries 결과
 */
export function collectBaselineSamples(series, { stationId, variable, date, windowDays, maxYearsBack = BASELINE_RULES.maxYearsBack }) {
  const list = series.get(`${stationId}|${variable}`) ?? [];
  const target = dayNumber(date);
  const samples = [];
  const windows = [];
  if (!list.length) return { samples, windows };
  const firstYear = Number(list[0].date.slice(0, 4));
  const targetYear = Number(date.slice(0, 4));
  const maxK = Math.min(maxYearsBack, targetYear - firstYear + 1);
  const seen = new Set();
  for (let k = 1; k <= maxK; k += 1) {
    const c = dayNumber(shiftYears(date, k));
    const from = c - windowDays;
    const to = Math.min(c + windowDays, target - 1); // 대상 날짜와 미래는 어떤 경우에도 제외
    const picked = [];
    for (let i = lowerBound(list, from); i < list.length && list[i].day <= to; i += 1) {
      if (seen.has(list[i].day)) continue; // 창이 겹쳐도 같은 날을 두 번 세지 않음
      seen.add(list[i].day);
      picked.push({ date: list[i].date, value: list[i].value, yearsBack: k });
    }
    if (picked.length) {
      samples.push(...picked);
      windows.push({ yearsBack: k, from: isoFromDayNumber(from), to: isoFromDayNumber(c + windowDays), count: picked.length });
    }
  }
  samples.sort((a, b) => (a.date < b.date ? -1 : 1));
  windows.sort((a, b) => b.yearsBack - a.yearsBack);
  return { samples, windows };
}

/**
 * 정상 기준을 구합니다. 기본 ±15일이 부족하면 ±30일을 보조로 시도하고, 쓴 창을 기록합니다.
 * @param {object[]|Map} recordsOrSeries 표준 관측 자료 또는 prepareSeries 결과
 */
export function buildNormalBaseline(recordsOrSeries, { stationId, variable, date }, rules = BASELINE_RULES) {
  const series = recordsOrSeries instanceof Map ? recordsOrSeries : prepareSeries(recordsOrSeries);
  const perYear = rules.minSamplesPerYear ?? 1;

  const tryWindow = (windowDays) => {
    const { samples, windows } = collectBaselineSamples(series, { stationId, variable, date, windowDays, maxYearsBack: rules.maxYearsBack });
    const yearCount = windows.filter((w) => w.count >= perYear).length;
    let reason = null;
    if (yearCount < rules.minYears) {
      reason = `표본이 ${perYear}개 이상인 서로 다른 과거 연도가 ${yearCount}개로 기준(${rules.minYears}개 이상)에 못 미칩니다.`;
    } else if (samples.length < rules.minSamples) {
      reason = `유효 표본이 ${samples.length}개로 기준(${rules.minSamples}개 이상)에 못 미칩니다.`;
    }
    return {
      sufficient: reason === null,
      reason,
      windowDays,
      values: samples.map((s) => s.value),
      sampleDates: samples.map((s) => s.date),
      sampleCount: samples.length,
      yearCount,
      period: windows.length ? `±${windowDays}일: ${windows.map((w) => `${w.from}~${w.to}(${w.count})`).join(' / ')}` : `±${windowDays}일: 해당 자료 없음`,
    };
  };

  const primary = tryWindow(rules.windowDays);
  if (primary.sufficient || !rules.fallbackWindowDays || rules.fallbackWindowDays <= rules.windowDays) {
    return { ...primary, usedFallback: false };
  }
  const fallback = tryWindow(rules.fallbackWindowDays);
  if (fallback.sufficient) return { ...fallback, usedFallback: true };
  return { ...primary, usedFallback: false, reason: `${primary.reason} (보조 기준 ±${rules.fallbackWindowDays}일로도 부족)` };
}
