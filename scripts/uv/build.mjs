/**
 * 이상 탐지 결과 만들기
 *
 *   node scripts/uv/build.mjs              실제 자료: data/processed/uv_integrated_daily.csv → data/processed/ 결과 CSV
 *   node scripts/uv/build.mjs --synthetic  가상 자료(알고리즘 검증용) → data/test/ 결과 CSV
 *
 * 실제 자료와 가상 자료는 서로 다른 폴더에만 씁니다.
 * 실제 결과 폴더에 가상 자료(source=SYNTHETIC_TEST 또는 지점 TEST-*)가 섞이면 멈춥니다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROJECT_ROOT } from './env.mjs';
import { toCsv, parseCsv } from '../../public/js/lib/csv.js';
import { cleanObservations, fromCsvRow, OBSERVATION_COLUMNS } from '../../public/js/lib/uvObservation.js';
import { runAnomalyDetection, summarizeResults, sensitivity, RESULT_COLUMNS, DETECTION_RULES } from '../../public/js/lib/anomalyDetection.js';
import { generateSyntheticUvObservations, SYNTHETIC_SOURCE } from '../../public/js/data/synthetic/syntheticUvObservations.js';

const synthetic = process.argv.includes('--synthetic');
const OUT_DIR = resolve(PROJECT_ROOT, synthetic ? 'data/test' : 'data/processed');
const suffix = synthetic ? '_SYNTHETIC_TEST' : '';
const INPUT = resolve(PROJECT_ROOT, 'data/processed/uv_integrated_daily.csv');

const NORMAL_COLUMNS = [
  'date', 'station_id', 'station_name', 'uv_variable', 'unit', 'historical_mean', 'historical_std',
  'historical_q1', 'historical_q3', 'iqr_lower_bound', 'iqr_upper_bound', 'zscore_lower_bound', 'zscore_upper_bound',
  'sample_count', 'historical_year_count', 'baseline_window_days', 'baseline_period', 'sufficient',
];

function round(v, d = 6) {
  return Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v;
}

function main() {
  let rows;
  if (synthetic) {
    rows = generateSyntheticUvObservations();
    console.log(`가상 자료(알고리즘 검증용) ${rows.length}행을 만들었습니다. 실제 관측값이 아닙니다.`);
  } else {
    if (!existsSync(INPUT)) {
      console.log('실제 API 관측 자료(data/processed/uv_integrated_daily.csv)가 없습니다.');
      console.log('→ 실제 결과 파일은 만들지 않았습니다. 알고리즘 동작 확인은 --synthetic 으로 하세요.');
      return;
    }
    rows = parseCsv(readFileSync(INPUT, 'utf8')).map(fromCsvRow);
    const fake = rows.filter((r) => r.source === SYNTHETIC_SOURCE || String(r.station_id).startsWith('TEST-'));
    if (fake.length) throw new Error(`실제 자료 파일에 가상 자료 ${fake.length}행이 섞여 있어 중단합니다.`);
  }

  const { records, report } = cleanObservations(rows);
  console.log('품질 점검:', report);
  const t0 = Date.now();
  const results = runAnomalyDetection(records, DETECTION_RULES);
  console.log(`판정 ${results.length}건 (${Date.now() - t0}ms)`);

  mkdirSync(OUT_DIR, { recursive: true });
  const write = (name, data, cols) => {
    const file = resolve(OUT_DIR, `${name}${suffix}.csv`);
    writeFileSync(file, toCsv(data, cols));
    console.log(`  저장: ${file.replace(`${PROJECT_ROOT}/`, '')} (${data.length}행)`);
  };

  if (synthetic) write('uv_integrated_daily', records, OBSERVATION_COLUMNS);
  const rounded = results.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v])));
  write('uv_anomaly_results', rounded, RESULT_COLUMNS);
  write(
    'uv_normal_ranges',
    rounded.map((r) => ({
      ...r,
      zscore_lower_bound: Number.isFinite(r.historical_std) ? round(r.historical_mean - DETECTION_RULES.zThreshold * r.historical_std) : '',
      zscore_upper_bound: Number.isFinite(r.historical_std) ? round(r.historical_mean + DETECTION_RULES.zThreshold * r.historical_std) : '',
      sufficient: r.historical_mean !== null,
    })),
    NORMAL_COLUMNS,
  );
  const summary = summarizeResults(results).map((s) => ({ ...s, determinable_rate: round(s.determinable_rate, 4), candidate_rate: round(s.candidate_rate, 4) }));
  write('uv_model_summary', summary, Object.keys(summary[0] ?? {}));
  const sens = sensitivity(results).map((s) => ({ ...s, candidate_rate: round(s.candidate_rate, 4) }));
  write('uv_model_sensitivity', sens, Object.keys(sens[0] ?? {}));

  console.log('\n지점·변수별 요약');
  console.table(summary.map((s) => ({ 지점: s.station_id, 변수: s.uv_variable, 전체: s.total, 정상: s.normal, 높음: s.high, 낮음: s.low, 불일치: s.discordant, 판정불가: s.undetermined, 판정가능률: s.determinable_rate })));
}

try {
  main();
} catch (e) {
  console.error(`오류: ${e.message}`);
  process.exit(1);
}
