/**
 * 관측값 이상 탐지: 데이터와 알고리즘을 연결합니다.
 *
 * - 실제 자료: data/processed/uv_integrated_daily.csv (API에서 수집해 표준화한 자료, scripts/uv 가 만듦)
 * - 실제 자료가 없으면: 알고리즘 동작을 보여 주기 위한 가상 자료(TEST-* 지점)를 쓰고, 화면에 분명히 표시합니다.
 *
 * 계산은 lib/anomalyDetection.js 가 하므로 화면과 결과 CSV(scripts/uv/build.mjs)의 판정이 항상 같습니다.
 */
import { parseCsv } from '../lib/csv.js';
import { cleanObservations, fromCsvRow, UV_VARIABLES, QUALITY } from '../lib/uvObservation.js';
import { detectUvAnomaly } from '../lib/anomalyDetection.js';
import { prepareSeries } from '../lib/normalRange.js';
import { generateSyntheticUvObservations, SYNTHETIC_SOURCE } from '../data/synthetic/syntheticUvObservations.js';

const REAL_URL = '/data/processed/uv_integrated_daily.csv';

let cache = null;

async function loadRealRows() {
  try {
    const res = await fetch(REAL_URL, { cache: 'no-store' });
    if (!res.ok) return null;
    const rows = parseCsv(await res.text()).map(fromCsvRow);
    // 실제 자료 경로에 가상 자료가 섞여 있으면 실제 자료로 취급하지 않습니다.
    if (!rows.length || rows.some((r) => r.source === SYNTHETIC_SOURCE || String(r.station_id).startsWith('TEST-'))) return null;
    return rows;
  } catch {
    return null;
  }
}

/**
 * @returns {Promise<{mode:'real'|'synthetic', records:object[], report:object, stations:{id:string,name:string,first:string,last:string}[]}>}
 */
export async function loadUvObservations() {
  if (cache) return cache;
  const real = await loadRealRows();
  const mode = real ? 'real' : 'synthetic';
  const { records, report } = cleanObservations(real ?? generateSyntheticUvObservations());
  const stations = new Map();
  for (const r of records) {
    if (r.quality_flag !== QUALITY.ok) continue;
    const s = stations.get(r.station_id) ?? { id: r.station_id, name: r.station_name || r.station_id, first: r.date, last: r.date };
    if (r.date < s.first) s.first = r.date;
    if (r.date > s.last) s.last = r.date;
    stations.set(r.station_id, s);
  }
  cache = {
    mode,
    records,
    report,
    series: prepareSeries(records),
    stations: [...stations.values()].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })),
    period: records.length ? { first: records.reduce((m, r) => (r.date < m ? r.date : m), records[0].date), last: records.reduce((m, r) => (r.date > m ? r.date : m), records[0].date) } : null,
  };
  return cache;
}

/** 한 지점·변수·날짜를 판정합니다. */
export async function analyzeUv({ stationId, variable, date }) {
  const data = await loadUvObservations();
  if (!UV_VARIABLES[variable]) throw new Error(`알 수 없는 변수: ${variable}`);
  return detectUvAnomaly(data.records, { stationId, variable, date }, undefined, { series: data.series });
}
