/**
 * 자외선 관측값 이상 탐지 (Z-score + IQR)
 *
 * 질문: "이 날의 관측값은 같은 지점의 과거 같은 시기와 비교해 통계적으로 이례적인가?"
 *  - 기상청 예보를 대신하거나 자외선을 예측하는 모형이 아닙니다.
 *  - UV-A(J/cm2/10min)와 UV-B(MED/10min)는 단위가 달라 따로 판정합니다.
 *  - "이상 후보"는 통계적으로 드물다는 뜻일 뿐, 건강 위험이나 측정 오류를 뜻하지 않습니다.
 *
 * 계산 방법
 *  - 표준편차: 표본 표준편차 (n-1로 나눔)
 *  - 사분위수: 선형 보간법 (Hyndman & Fan type 7 = R 기본값, NumPy 'linear', Excel QUARTILE.INC)
 *      위치 h = (n-1)·p, Q(p) = x[⌊h⌋] + (h-⌊h⌋)·(x[⌊h⌋+1] - x[⌊h⌋])  (x는 오름차순, 0부터 셈)
 *
 * 이 파일은 데이터 수집 방식(API 제공자)을 전혀 모릅니다.
 * 입력은 lib/uvObservation.js 의 표준 구조뿐입니다.
 */
import { buildNormalBaseline, prepareSeries, BASELINE_RULES } from './normalRange.js';
import { QUALITY, UV_VARIABLES } from './uvObservation.js';

export const DETECTION_RULES = {
  zThreshold: 2, // |Z| ≥ 2 → 이상 후보
  iqrK: 1.5, // Q1 - 1.5·IQR, Q3 + 1.5·IQR
  ...BASELINE_RULES,
};

export const RESULT = {
  normal: 'normal',
  high: 'high',
  low: 'low',
  discordant: 'discordant',
  undetermined: 'undetermined',
};

/** 방법별 판정 이름 */
export const METHOD_LABELS = {
  normal: '정상 범위',
  high: '높은 이상 후보',
  low: '낮은 이상 후보',
  undetermined: '판정 불가',
};

/** 최종 판정 이름과 화면 색 */
export const FINAL_LABELS = {
  normal: { label: '정상', tone: 'ok' },
  high: { label: '높은 이상 후보', tone: 'alert' },
  low: { label: '낮은 이상 후보', tone: 'watch' },
  discordant: { label: '이상 후보(방법 간 불일치)', tone: 'watch' },
  undetermined: { label: '판정 불가', tone: 'neutral' },
};

// ---------------------------------------------------------------- 기초 통계

export function mean(values) {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : NaN;
}

/** 표본 표준편차 (n-1). 값이 2개 미만이면 NaN */
export function sampleStd(values) {
  if (values.length < 2) return NaN;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}

/** 선형 보간 분위수 (type 7). p는 0~1 */
export function quantile(values, p) {
  if (!values.length) return NaN;
  const x = [...values].sort((a, b) => a - b);
  const h = (x.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, x.length - 1);
  return x[lo] + (h - lo) * (x[hi] - x[lo]);
}

// ---------------------------------------------------------------- 두 가지 방법

/** Z-score = (관측값 - 과거 평균) / 과거 표본 표준편차 */
export function zScoreTest(value, baseline, threshold = DETECTION_RULES.zThreshold) {
  const m = mean(baseline);
  const sd = sampleStd(baseline);
  if (!Number.isFinite(sd) || sd === 0) {
    return { mean: m, std: sd, z: null, result: RESULT.undetermined, reason: '과거 표준편차가 0이거나 계산할 수 없어 Z-score 판정을 하지 않았습니다.' };
  }
  const z = (value - m) / sd;
  const result = z >= threshold ? RESULT.high : z <= -threshold ? RESULT.low : RESULT.normal;
  return { mean: m, std: sd, z, result, reason: null };
}

/** IQR = Q3 - Q1, 하한 = Q1 - k·IQR, 상한 = Q3 + k·IQR */
export function iqrTest(value, baseline, k = DETECTION_RULES.iqrK) {
  const q1 = quantile(baseline, 0.25);
  const q3 = quantile(baseline, 0.75);
  if (!Number.isFinite(q1) || !Number.isFinite(q3)) {
    return { q1, q3, iqr: NaN, lower: NaN, upper: NaN, result: RESULT.undetermined, reason: '사분위수를 계산할 수 없습니다.' };
  }
  const iqr = q3 - q1;
  const lower = q1 - k * iqr;
  const upper = q3 + k * iqr;
  const result = value > upper ? RESULT.high : value < lower ? RESULT.low : RESULT.normal;
  return { q1, q3, iqr, lower, upper, result, reason: null };
}

/**
 * 두 방법 통합
 * | Z-score    | IQR        | 최종                         |
 * | 정상       | 정상       | 정상                         |
 * | 높은 이상  | 높은 이상  | 높은 이상 후보               |
 * | 낮은 이상  | 낮은 이상  | 낮은 이상 후보               |
 * | 이상       | 정상       | 이상 후보(방법 간 불일치)    |
 * | 정상       | 이상       | 이상 후보(방법 간 불일치)    |
 * | 높은 이상  | 낮은 이상  | 이상 후보(방법 간 불일치)    |
 * | 어느 한쪽이라도 판정 불가 | 판정 불가 (근거가 한 방법뿐이라 결론을 내리지 않음) |
 */
export function combineResults(zResult, iqrResult) {
  const U = RESULT.undetermined;
  if (zResult === U || iqrResult === U) return U;
  if (zResult === iqrResult) return zResult;
  return RESULT.discordant;
}

// ---------------------------------------------------------------- 한 날짜 판정

/** 결과 CSV 열 순서 */
export const RESULT_COLUMNS = [
  'date', 'station_id', 'station_name', 'uv_variable', 'unit', 'observed_value',
  'historical_mean', 'historical_std', 'historical_q1', 'historical_q3', 'z_score',
  'iqr_lower_bound', 'iqr_upper_bound', 'z_score_result', 'iqr_result', 'final_result',
  'sample_count', 'historical_year_count', 'baseline_window_days', 'baseline_period',
  'quality_flag', 'undetermined_reason', 'source',
];

function indexRecords(records) {
  const map = new Map();
  for (const r of records) {
    const key = `${r.station_id}|${r.variable}|${r.date}`;
    const prev = map.get(key);
    // 같은 키가 여럿이면 ok 행을 우선합니다 (duplicate/conflict 표시는 cleanObservations 가 붙임)
    if (!prev || (prev.quality_flag !== QUALITY.ok && r.quality_flag === QUALITY.ok)) map.set(key, r);
  }
  return map;
}

/**
 * @param {object[]} records cleanObservations 를 거친 표준 관측 자료
 * @param {{stationId:string, variable:'UV-A'|'UV-B', date:string}} target
 * @param {object} [rules]
 * @param {{index?: Map, series?: Map}} [cache] 여러 날짜를 판정할 때 재사용하는 색인
 */
export function detectUvAnomaly(records, { stationId, variable, date }, rules = DETECTION_RULES, cache = {}) {
  const index = cache.index ?? indexRecords(records);
  const series = cache.series ?? prepareSeries(records);
  const obs = index.get(`${stationId}|${variable}|${date}`);
  const meta = UV_VARIABLES[variable];
  const base = {
    date,
    station_id: stationId,
    station_name: obs?.station_name ?? records.find((r) => r.station_id === stationId)?.station_name ?? '',
    uv_variable: variable,
    unit: meta?.unit ?? '',
    observed_value: obs?.quality_flag === QUALITY.ok ? obs.observed_value : null,
    quality_flag: obs ? obs.quality_flag : QUALITY.missing,
    source: obs?.source ?? '',
  };

  const baseline = buildNormalBaseline(series, { stationId, variable, date }, rules);
  const out = {
    ...base,
    historical_mean: null, historical_std: null, historical_q1: null, historical_q3: null, z_score: null,
    iqr_lower_bound: null, iqr_upper_bound: null,
    z_score_result: RESULT.undetermined, iqr_result: RESULT.undetermined, final_result: RESULT.undetermined,
    sample_count: baseline.sampleCount,
    historical_year_count: baseline.yearCount,
    baseline_window_days: baseline.windowDays,
    baseline_period: baseline.period,
    used_fallback: baseline.usedFallback,
    baseline_dates: baseline.sampleDates,
    undetermined_reason: '',
    reasons: [],
  };

  if (base.observed_value === null) {
    out.undetermined_reason = obs ? `이 날 관측값이 계산에 쓸 수 없는 상태입니다(${obs.quality_flag}).` : '이 날 관측값이 없습니다.';
    out.reasons.push(out.undetermined_reason);
    return out;
  }
  if (!baseline.sufficient) {
    out.undetermined_reason = baseline.reason;
    out.reasons.push(baseline.reason);
    return out;
  }

  const z = zScoreTest(base.observed_value, baseline.values, rules.zThreshold);
  const q = iqrTest(base.observed_value, baseline.values, rules.iqrK);
  Object.assign(out, {
    historical_mean: z.mean,
    historical_std: z.std,
    historical_q1: q.q1,
    historical_q3: q.q3,
    z_score: z.z,
    iqr_lower_bound: q.lower,
    iqr_upper_bound: q.upper,
    z_score_result: z.result,
    iqr_result: q.result,
    final_result: combineResults(z.result, q.result),
  });
  if (out.final_result === RESULT.undetermined) out.undetermined_reason = z.reason || q.reason || '';
  out.reasons = explain(out, meta);
  return out;
}

const fmt = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '–');

function explain(r, meta) {
  const d = meta?.digits ?? 3;
  const u = meta?.unit ?? '';
  const lines = [
    `기준: 같은 지점의 과거 ${r.historical_year_count}개 연도, 같은 날짜 ±${r.baseline_window_days}일 관측값 ${r.sample_count}개${r.used_fallback ? ' (±15일 표본이 부족해 보조 기준 ±30일 사용)' : ''}.`,
    `관측값 ${fmt(r.observed_value, d)} ${u}, 과거 평균 ${fmt(r.historical_mean, d)} ${u}, 표본 표준편차 ${fmt(r.historical_std, d)}.`,
  ];
  if (r.z_score !== null) lines.push(`Z-score ${fmt(r.z_score, 2)} → ${METHOD_LABELS[r.z_score_result]} (기준 |Z| ≥ ${DETECTION_RULES.zThreshold}).`);
  else lines.push('Z-score: 표준편차가 0이어서 계산하지 않았습니다.');
  lines.push(`IQR 정상 범위 ${fmt(r.iqr_lower_bound, d)} ~ ${fmt(r.iqr_upper_bound, d)} ${u} (Q1 ${fmt(r.historical_q1, d)}, Q3 ${fmt(r.historical_q3, d)}) → ${METHOD_LABELS[r.iqr_result]}.`);
  if (r.final_result === RESULT.discordant) lines.push('두 방법의 결과가 달라 "방법 간 불일치"로 표시했습니다. 한 방법만 이례적이라고 본 경우입니다.');
  if (r.final_result === RESULT.high || r.final_result === RESULT.low || r.final_result === RESULT.discordant) {
    lines.push('통계적으로 드문 값이라는 뜻이며, 건강 위험이나 측정 오류를 뜻하지는 않습니다. 날씨(구름·적설)와 장비 상태를 함께 확인해야 합니다.');
  }
  return lines;
}

// ---------------------------------------------------------------- 전체 실행

/**
 * 모든 (지점, 변수, 관측 날짜)를 판정합니다.
 * @returns {object[]} 결과 행 (RESULT_COLUMNS + reasons, baseline_dates)
 */
export function runAnomalyDetection(records, rules = DETECTION_RULES) {
  const cache = { index: indexRecords(records), series: prepareSeries(records) };
  const targets = new Map();
  for (const r of records) {
    if (!r.date || !r.station_id || !UV_VARIABLES[r.variable]) continue;
    targets.set(`${r.station_id}|${r.variable}|${r.date}`, { stationId: r.station_id, variable: r.variable, date: r.date });
  }
  return [...targets.values()]
    .sort((a, b) => a.stationId.localeCompare(b.stationId) || a.variable.localeCompare(b.variable) || a.date.localeCompare(b.date))
    .map((t) => detectUvAnomaly(records, t, rules, cache));
}

/** 지점·변수별 판정 건수 요약 */
export function summarizeResults(results) {
  const groups = new Map();
  for (const r of results) {
    const key = `${r.station_id}|${r.uv_variable}`;
    if (!groups.has(key)) {
      groups.set(key, { station_id: r.station_id, station_name: r.station_name, uv_variable: r.uv_variable, total: 0, normal: 0, high: 0, low: 0, discordant: 0, undetermined: 0, first_date: r.date, last_date: r.date, first_determinable_date: '' });
    }
    const g = groups.get(key);
    g.total += 1;
    g[r.final_result] += 1;
    if (r.date < g.first_date) g.first_date = r.date;
    if (r.date > g.last_date) g.last_date = r.date;
    if (r.final_result !== RESULT.undetermined && (!g.first_determinable_date || r.date < g.first_determinable_date)) g.first_determinable_date = r.date;
  }
  return [...groups.values()].map((g) => {
    const determinable = g.total - g.undetermined;
    return { ...g, determinable, determinable_rate: g.total ? determinable / g.total : 0, candidate_rate: determinable ? (g.high + g.low + g.discordant) / determinable : 0 };
  });
}

/** 임계값 민감도: 판정 가능한 결과에 대해 기준을 바꿔 다시 셉니다 (기준 표본은 그대로). */
export function sensitivity(results, { zThresholds = [1.5, 2, 2.5, 3], iqrKs = [1.5, 2, 3] } = {}) {
  const ok = results.filter((r) => r.final_result !== RESULT.undetermined);
  const rows = [];
  for (const zt of zThresholds) {
    for (const k of iqrKs) {
      let high = 0;
      let low = 0;
      let discordant = 0;
      for (const r of ok) {
        const zr = r.z_score >= zt ? RESULT.high : r.z_score <= -zt ? RESULT.low : RESULT.normal;
        const iqr = r.historical_q3 - r.historical_q1;
        const ir = r.observed_value > r.historical_q3 + k * iqr ? RESULT.high : r.observed_value < r.historical_q1 - k * iqr ? RESULT.low : RESULT.normal;
        const f = combineResults(zr, ir);
        if (f === RESULT.high) high += 1;
        else if (f === RESULT.low) low += 1;
        else if (f === RESULT.discordant) discordant += 1;
      }
      rows.push({ z_threshold: zt, iqr_k: k, determinable: ok.length, high, low, discordant, candidate_rate: ok.length ? (high + low + discordant) / ok.length : 0 });
    }
  }
  return rows;
}
