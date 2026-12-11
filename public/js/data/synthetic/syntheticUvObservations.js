/**
 * ⚠️ 알고리즘 검증용 가상 자외선 관측 자료 (실제 관측값 아님)
 *
 * - 이상 탐지 코드가 맞게 동작하는지 확인하는 테스트와, 실제 자료가 없을 때 화면 동작을 보여 주는 데만 씁니다.
 * - 실제 분석 결과(data/processed/)에는 절대 섞지 않습니다. 파이프라인은 이 자료를 data/test/ 에만 씁니다.
 * - 지점 코드는 실제 기상청 지점과 겹치지 않도록 'TEST-' 로 시작합니다.
 * - 같은 시드면 항상 같은 값이 나옵니다.
 */
import { UV_VARIABLES } from '../../lib/uvObservation.js';

export const SYNTHETIC_SOURCE = 'SYNTHETIC_TEST';

export const SYNTHETIC_STATIONS = [
  { id: 'TEST-A', name: '가상 지점 A (테스트)', startYear: 2022, uvaBase: 0.78, uvbBase: 0.11 },
  // 자료가 짧은 지점: 2025년도 과거 연도가 1개뿐이라 '판정 불가'가 나와야 합니다.
  { id: 'TEST-B', name: '가상 지점 B (테스트, 자료 짧음)', startYear: 2024, uvaBase: 0.82, uvbBase: 0.12 },
];

/** 일부러 넣은 이상값. 테스트가 이 날짜들을 찾아내는지 확인합니다. */
export const INJECTED_ANOMALIES = [
  { station_id: 'TEST-A', variable: 'UV-A', date: '2025-07-15', kind: 'high', factor: 1.9 },
  { station_id: 'TEST-A', variable: 'UV-B', date: '2025-07-15', kind: 'high', factor: 1.9 },
  { station_id: 'TEST-A', variable: 'UV-A', date: '2025-03-20', kind: 'low', factor: 0.05 },
  { station_id: 'TEST-A', variable: 'UV-B', date: '2025-10-05', kind: 'low', factor: 0.05 },
];

/** 일부러 넣은 품질 문제 */
export const INJECTED_QUALITY = {
  missing: [{ station_id: 'TEST-A', variable: 'UV-A', date: '2025-05-01' }],
  missingCode: [{ station_id: 'TEST-A', variable: 'UV-B', date: '2025-05-02' }],
  duplicate: [{ station_id: 'TEST-A', variable: 'UV-A', date: '2025-06-01' }],
  conflict: [{ station_id: 'TEST-A', variable: 'UV-B', date: '2025-06-02' }],
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function dayOfYear(iso) {
  const d = Date.parse(`${iso}T00:00:00Z`);
  return Math.floor((d - Date.parse(`${iso.slice(0, 4)}-01-01T00:00:00Z`)) / 86400000) + 1;
}

/**
 * @param {{endDate?: string, seed?: number}} [o]
 * @returns {object[]} 표준 구조(lib/uvObservation.js) 행. quality_flag 는 비워 두고 정제 단계에서 판단합니다.
 */
export function generateSyntheticUvObservations({ endDate = '2025-12-31', seed = 20261210 } = {}) {
  const rand = mulberry32(seed);
  const rows = [];
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const key = (s, v, d) => `${s}|${v}|${d}`;
  const injected = new Map(INJECTED_ANOMALIES.map((a) => [key(a.station_id, a.variable, a.date), a]));
  const missing = new Set(INJECTED_QUALITY.missing.map((a) => key(a.station_id, a.variable, a.date)));
  const missingCode = new Set(INJECTED_QUALITY.missingCode.map((a) => key(a.station_id, a.variable, a.date)));

  for (const st of SYNTHETIC_STATIONS) {
    for (let t = Date.parse(`${st.startYear}-01-01T00:00:00Z`); t <= end; t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      const season = Math.sin((2 * Math.PI * (dayOfYear(date) - 80)) / 365.25);
      const cloud = Math.max(0.35, Math.min(1.15, 1 + 0.12 * gaussian(rand)));
      const values = {
        'UV-A': Math.max(0, (st.uvaBase + 0.45 * season) * cloud),
        'UV-B': Math.max(0, (st.uvbBase + 0.085 * season) * cloud),
      };
      for (const variable of ['UV-A', 'UV-B']) {
        const k = key(st.id, variable, date);
        let v = values[variable];
        const inj = injected.get(k);
        if (inj) v *= inj.factor;
        let observed = Math.round(v * 10000) / 10000;
        if (missing.has(k)) observed = '';
        if (missingCode.has(k)) observed = -999;
        rows.push({
          date,
          station_id: st.id,
          station_name: st.name,
          variable,
          observed_value: observed,
          unit: UV_VARIABLES[variable].unit,
          source: SYNTHETIC_SOURCE,
          collected_at: '',
        });
      }
    }
  }
  // 중복 행(같은 값)과 충돌 행(다른 값)
  for (const d of INJECTED_QUALITY.duplicate) {
    const orig = rows.find((r) => r.station_id === d.station_id && r.variable === d.variable && r.date === d.date);
    if (orig) rows.push({ ...orig });
  }
  for (const d of INJECTED_QUALITY.conflict) {
    const orig = rows.find((r) => r.station_id === d.station_id && r.variable === d.variable && r.date === d.date);
    if (orig) rows.push({ ...orig, observed_value: Math.round((Number(orig.observed_value) + 0.05) * 10000) / 10000 });
  }
  return rows;
}
