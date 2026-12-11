/**
 * 자외선 관측값 이상 탐지(Z-score + IQR) 테스트
 * 여기서 쓰는 값은 모두 손으로 만든 값이나 가상 자료입니다(실제 관측값 아님).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mean, sampleStd, quantile, zScoreTest, iqrTest, combineResults, detectUvAnomaly,
  runAnomalyDetection, summarizeResults, sensitivity, RESULT, RESULT_COLUMNS,
} from '../public/js/lib/anomalyDetection.js';
import { buildNormalBaseline, shiftYears, prepareSeries } from '../public/js/lib/normalRange.js';
import { cleanObservations, normalizeObservation, QUALITY } from '../public/js/lib/uvObservation.js';
import { toCsv, parseCsv } from '../public/js/lib/csv.js';
import { generateSyntheticUvObservations, INJECTED_ANOMALIES, SYNTHETIC_SOURCE } from '../public/js/data/synthetic/syntheticUvObservations.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

/** 날짜 범위의 표준 관측 행을 만듭니다. valueFn(date) 가 값을 돌려줍니다. */
function series({ station = 'S1', variable = 'UV-A', from, to, valueFn }) {
  const rows = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10);
    rows.push({ date, station_id: station, station_name: station, variable, observed_value: valueFn(date), unit: variable === 'UV-A' ? 'J/cm2/10min' : 'MED/10min', source: 'TEST' });
  }
  return rows;
}
const clean = (rows) => cleanObservations(rows).records;
/** 결정적인 작은 흔들림 (0.9~1.1) */
const wiggle = (date) => 1 + ((Number(date.slice(8, 10)) * 7 + Number(date.slice(5, 7)) * 3) % 21 - 10) / 100;

// ------------------------------------------------------------ 기초 통계

test('표본 표준편차(n-1)', () => {
  close(mean([2, 4, 4, 4, 5, 5, 7, 9]), 5);
  close(sampleStd([2, 4, 4, 4, 5, 5, 7, 9]), Math.sqrt(32 / 7));
  assert.ok(Number.isNaN(sampleStd([1])));
});

test('사분위수: 선형 보간(type 7)', () => {
  close(quantile([1, 2, 3, 4], 0.25), 1.75);
  close(quantile([1, 2, 3, 4], 0.75), 3.25);
  close(quantile([4, 1, 3, 2, 5], 0.5), 3);
  close(quantile([10], 0.25), 10);
});

test('Z-score 판정: 높음·낮음·정상과 경계값', () => {
  const base = [1, 2, 3, 4, 5]; // 평균 3, 표준편차 √2.5
  const sd = Math.sqrt(2.5);
  assert.equal(zScoreTest(3 + 2 * sd, base).result, RESULT.high); // 정확히 +2
  assert.equal(zScoreTest(3 - 2 * sd, base).result, RESULT.low); // 정확히 -2
  assert.equal(zScoreTest(3 + 1.99 * sd, base).result, RESULT.normal);
  close(zScoreTest(4, base).z, 1 / sd);
});

test('표준편차가 0이면 Z-score 판정을 하지 않음', () => {
  const r = zScoreTest(5, [2, 2, 2, 2]);
  assert.equal(r.result, RESULT.undetermined);
  assert.equal(r.z, null);
});

test('IQR 판정: 상한 초과·하한 미만', () => {
  const base = [1, 2, 3, 4]; // Q1 1.75, Q3 3.25, IQR 1.5 → 하한 -0.5, 상한 5.5
  const r = iqrTest(5.5, base);
  close(r.lower, -0.5);
  close(r.upper, 5.5);
  assert.equal(r.result, RESULT.normal); // 상한과 같으면 정상 (초과만 이상)
  assert.equal(iqrTest(5.51, base).result, RESULT.high);
  assert.equal(iqrTest(-0.51, base).result, RESULT.low);
});

test('두 방법 통합 규칙표', () => {
  const { normal: N, high: H, low: L, discordant: D, undetermined: U } = RESULT;
  assert.equal(combineResults(N, N), N);
  assert.equal(combineResults(H, H), H);
  assert.equal(combineResults(L, L), L);
  assert.equal(combineResults(H, N), D);
  assert.equal(combineResults(N, L), D);
  assert.equal(combineResults(H, L), D);
  assert.equal(combineResults(U, U), U);
  assert.equal(combineResults(U, H), U);
  assert.equal(combineResults(N, U), U);
});

// ------------------------------------------------------------ 품질 처리

test('결측·결측 코드·음수·단위 불일치·중복·충돌 표시', () => {
  assert.equal(normalizeObservation({ date: '2025-01-01', station_id: 'S', variable: 'UV-A', observed_value: '' }).quality_flag, QUALITY.missing);
  assert.equal(normalizeObservation({ date: '2025-01-01', station_id: 'S', variable: 'UV-A', observed_value: -999 }).quality_flag, QUALITY.missing);
  assert.equal(normalizeObservation({ date: '2025-01-01', station_id: 'S', variable: 'UV-A', observed_value: -0.2 }).quality_flag, QUALITY.invalid);
  assert.equal(normalizeObservation({ date: '2025-01-01', station_id: 'S', variable: 'UV-A', observed_value: 'abc' }).quality_flag, QUALITY.invalid);
  assert.equal(normalizeObservation({ date: '2025-02-30', station_id: 'S', variable: 'UV-A', observed_value: 1 }).quality_flag, QUALITY.invalid);
  assert.equal(normalizeObservation({ date: '20250101', station_id: 'S', variable: 'UV-A', observed_value: 1, unit: 'J/cm²/10min' }).quality_flag, QUALITY.ok);
  assert.equal(normalizeObservation({ date: '2025-01-01', station_id: 'S', variable: 'UV-B', observed_value: 1, unit: 'MJ/m2' }).quality_flag, QUALITY.unitMismatch);

  const row = { date: '2025-01-01', station_id: 'S', variable: 'UV-A', observed_value: 1 };
  const dup = cleanObservations([row, { ...row }]);
  assert.deepEqual(dup.records.map((r) => r.quality_flag), [QUALITY.ok, QUALITY.duplicate]);
  const conf = cleanObservations([row, { ...row, observed_value: 2 }]);
  assert.deepEqual(conf.records.map((r) => r.quality_flag), [QUALITY.conflict, QUALITY.conflict]);
  assert.equal(conf.report.conflict, 2);
});

// ------------------------------------------------------------ 정상 기준 (누수 방지 포함)

test('k년 전 같은 날짜: 2월 29일은 평년에 2월 28일', () => {
  assert.equal(shiftYears('2024-02-29', 1), '2023-02-28');
  assert.equal(shiftYears('2024-02-29', 4), '2020-02-29');
  assert.equal(shiftYears('2026-07-15', 2), '2024-07-15');
});

test('기준 표본: 과거 연도 ±15일만, 대상 날짜·같은 해·미래 제외', () => {
  const rows = clean(series({ from: '2023-01-01', to: '2026-12-31', valueFn: () => 1 }));
  const b = buildNormalBaseline(rows, { stationId: 'S1', variable: 'UV-A', date: '2026-07-15' });
  assert.equal(b.sufficient, true);
  assert.equal(b.windowDays, 15);
  assert.equal(b.sampleCount, 31 * 3); // 2023·2024·2025년 6/30~7/30
  assert.equal(b.yearCount, 3);
  assert.ok(b.sampleDates.every((d) => d < '2026-01-01'), '같은 해 또는 미래 자료가 섞였습니다');
  assert.ok(!b.sampleDates.includes('2026-07-15'));
  assert.equal(b.sampleDates[0], '2023-06-30');
  assert.equal(b.sampleDates.at(-1), '2025-07-30');
});

test('기준 표본: 연말·연초를 넘는 창', () => {
  const rows = clean(series({ from: '2022-12-01', to: '2025-01-31', valueFn: () => 1 }));
  const b = buildNormalBaseline(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-01-05' });
  // 2023-12-21~2024-01-20, 2022-12-21~2023-01-20
  assert.equal(b.sampleCount, 62);
  assert.ok(b.sampleDates.includes('2023-12-21') && b.sampleDates.includes('2024-01-20'));
  assert.ok(!b.sampleDates.some((d) => d >= '2024-12-21'), '대상 연도 자신의 창이 섞였습니다');
});

test('다른 지점·다른 변수는 기준에 넣지 않음', () => {
  const rows = clean([
    ...series({ station: 'S1', variable: 'UV-A', from: '2023-06-01', to: '2025-08-31', valueFn: () => 1 }),
    ...series({ station: 'S2', variable: 'UV-A', from: '2023-06-01', to: '2025-08-31', valueFn: () => 100 }),
    ...series({ station: 'S1', variable: 'UV-B', from: '2023-06-01', to: '2025-08-31', valueFn: () => 50 }),
  ]);
  const b = buildNormalBaseline(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  assert.ok(b.values.every((v) => v === 1));
});

test('과거 연도가 2개 미만이면 판정 불가', () => {
  const rows = clean(series({ from: '2024-01-01', to: '2025-12-31', valueFn: wiggle }));
  const r = detectUvAnomaly(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  assert.equal(r.final_result, RESULT.undetermined);
  assert.equal(r.historical_year_count, 1);
  assert.match(r.undetermined_reason, /과거 연도/);
});

test('유효 표본이 30개 미만이면 판정 불가 (보조 기준으로도 부족)', () => {
  // 과거 2개 연도, 각 연도에 7월 1~14일만 있음 → ±15일 28개, ±30일도 28개
  const rows = clean([
    ...series({ from: '2023-07-01', to: '2023-07-14', valueFn: wiggle }),
    ...series({ from: '2024-07-01', to: '2024-07-14', valueFn: wiggle }),
    ...series({ from: '2025-07-15', to: '2025-07-15', valueFn: () => 1 }),
  ]);
  const r = detectUvAnomaly(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  assert.equal(r.final_result, RESULT.undetermined);
  assert.equal(r.sample_count, 28);
  assert.match(r.undetermined_reason, /30개 이상/);
});

test('±15일이 부족하면 ±30일 보조 기준을 쓰고 기록', () => {
  // 과거 2개 연도의 6/10~6/29, 7/31~8/14 만 있음 → ±15일 0개, ±30일 충분
  const part = (y) => [
    ...series({ from: `${y}-06-10`, to: `${y}-06-29`, valueFn: wiggle }),
    ...series({ from: `${y}-07-31`, to: `${y}-08-14`, valueFn: wiggle }),
  ];
  const rows = clean([...part(2023), ...part(2024), ...series({ from: '2025-07-15', to: '2025-07-15', valueFn: () => 1 })]);
  const r = detectUvAnomaly(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  assert.equal(r.used_fallback, true);
  assert.equal(r.baseline_window_days, 30);
  assert.notEqual(r.final_result, RESULT.undetermined);
  assert.match(r.baseline_period, /^±30일/);
});

test('대상 날짜 관측값이 없거나 결측이면 판정 불가', () => {
  const rows = clean([
    ...series({ from: '2023-01-01', to: '2025-07-14', valueFn: wiggle }),
    { date: '2025-07-15', station_id: 'S1', variable: 'UV-A', observed_value: -999 },
  ]);
  const missing = detectUvAnomaly(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  assert.equal(missing.final_result, RESULT.undetermined);
  assert.equal(missing.quality_flag, QUALITY.missing);
  const none = detectUvAnomaly(rows, { stationId: 'S1', variable: 'UV-A', date: '2025-07-16' });
  assert.equal(none.final_result, RESULT.undetermined);
});

test('UV-A와 UV-B는 서로 영향을 주지 않음', () => {
  const uva = series({ variable: 'UV-A', from: '2023-01-01', to: '2025-07-15', valueFn: wiggle });
  const uvbNormal = series({ variable: 'UV-B', from: '2023-01-01', to: '2025-07-15', valueFn: (d) => 0.1 * wiggle(d) });
  const uvbWild = uvbNormal.map((r) => ({ ...r, observed_value: r.observed_value * 50 }));
  const a1 = detectUvAnomaly(clean([...uva, ...uvbNormal]), { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  const a2 = detectUvAnomaly(clean([...uva, ...uvbWild]), { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' });
  assert.equal(a1.z_score, a2.z_score);
  assert.equal(a1.final_result, a2.final_result);
  assert.equal(a1.unit, 'J/cm2/10min');
});

test('높은 이상·낮은 이상을 구분해 찾음', () => {
  const rows = series({ from: '2022-01-01', to: '2025-07-20', valueFn: wiggle });
  rows.find((r) => r.date === '2025-07-15').observed_value = 3;
  rows.find((r) => r.date === '2025-07-16').observed_value = 0.1;
  const c = clean(rows);
  assert.equal(detectUvAnomaly(c, { stationId: 'S1', variable: 'UV-A', date: '2025-07-15' }).final_result, RESULT.high);
  assert.equal(detectUvAnomaly(c, { stationId: 'S1', variable: 'UV-A', date: '2025-07-16' }).final_result, RESULT.low);
  assert.equal(detectUvAnomaly(c, { stationId: 'S1', variable: 'UV-A', date: '2025-07-17' }).final_result, RESULT.normal);
});

// ------------------------------------------------------------ 가상 자료 전체 실행 (백테스트)

test('가상 자료 전체 실행: 넣은 이상값을 찾고, 미래 누수가 없음', () => {
  const rows = generateSyntheticUvObservations();
  assert.ok(rows.every((r) => r.source === SYNTHETIC_SOURCE && r.station_id.startsWith('TEST-')));
  const { records } = cleanObservations(rows);
  const results = runAnomalyDetection(records);

  for (const a of INJECTED_ANOMALIES) {
    const r = results.find((x) => x.station_id === a.station_id && x.uv_variable === a.variable && x.date === a.date);
    assert.equal(r.final_result, a.kind, `${a.date} ${a.variable}`);
  }
  const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  for (const r of results) {
    const w = r.baseline_window_days;
    assert.ok(r.baseline_dates.every((d) => d < r.date), `미래/당일 누수: ${r.date}`);
    // 모든 기준 날짜는 "k년 전(k≥1) 같은 날짜 ±창" 안에 있어야 하고, 올해 자기 창(대상 ±창)에는 없어야 함
    assert.ok(r.baseline_dates.every((d) => day(r.date) - day(d) > w), `올해 같은 시기 자료 누수: ${r.date}`);
    assert.ok(
      r.baseline_dates.every((d) => [1, 2, 3, 4, 5].some((k) => Math.abs(day(d) - day(shiftYears(r.date, k))) <= w)),
      `과거 연도 창 밖 자료: ${r.date}`,
    );
    if (r.final_result !== RESULT.undetermined) {
      assert.ok(r.sample_count >= 30 && r.historical_year_count >= 2);
    }
  }
  // 자료가 짧은 지점은 2025년 대부분이 판정 불가
  const b = results.filter((r) => r.station_id === 'TEST-B' && r.date === '2025-07-15');
  assert.ok(b.every((r) => r.final_result === RESULT.undetermined));

  const summary = summarizeResults(results);
  assert.equal(summary.length, 4);
  const sens = sensitivity(results);
  const at = (z, k) => sens.find((s) => s.z_threshold === z && s.iqr_k === k);
  assert.ok(at(1.5, 1.5).high + at(1.5, 1.5).low >= at(3, 3).high + at(3, 3).low, '기준을 엄격하게 하면 후보가 줄어야 합니다');
});

test('결과 행은 CSV로 저장하고 다시 읽을 수 있음', () => {
  const { records } = cleanObservations(generateSyntheticUvObservations({ endDate: '2024-03-31' }));
  const results = runAnomalyDetection(records).slice(0, 50);
  const parsed = parseCsv(toCsv(results, RESULT_COLUMNS));
  assert.equal(parsed.length, 50);
  assert.deepEqual(Object.keys(parsed[0]), RESULT_COLUMNS);
  assert.equal(parsed[0].date, results[0].date);
  assert.equal(parseCsv('a,b\n"x, ""y""",2\n')[0].a, 'x, "y"');
  assert.ok(prepareSeries(records).size >= 2);
});
