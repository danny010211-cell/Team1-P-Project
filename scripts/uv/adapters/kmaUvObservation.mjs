/**
 * 기상청 API허브 자외선 관측(kma_sfctm_uv.php) 응답 → 표준 관측 구조 변환기
 *
 * 확정 근거: 2026-12-10 help=1 실제 응답 (data/raw/api/kma_uv_obs/help_*.txt)
 *   관측주기 10분, 한 번 호출(tm=YYYYMMDDHHMI, stn=0)에 그 시각의 전 지점 값이 옵니다. 기간 조회(tm1/tm2)는 지원하지 않습니다.
 *   열: TM(KST) STN UVB(MED/10min) UVA(J/cm2/10min) EUV(MED/10min, -999=NULL) UV-B(자외선지수) UV-A(자외선지수) TEMP1 TEMP2
 *   2018년 이전에는 UVA=0.000, UV-A 지수=-99 로 나옵니다(UV-A 미측정) → UV-A 결측으로 처리합니다.
 *
 * 하루 값 정의 (이 프로젝트에서 정한 규칙, 문서화됨)
 *   하루 144번(10분마다) 전부 받는 대신 10·11·12·13·14시 정각 관측값 5개를 받아 평균합니다(한낮 평균).
 *   유효한 값이 4개 미만이면 그날 값은 만들지 않고 결측으로 둡니다. 단위는 원본 그대로입니다(변환 없음).
 */
import { normalizeObservation, UV_VARIABLES } from '../../../public/js/lib/uvObservation.js';

export const SOURCE_ID = 'KMA_APIHUB_UV_OBS';
export const SAMPLE_HOURS = [10, 11, 12, 13, 14];
export const MIN_VALID_SNAPSHOTS = 4;

/** 실제 응답에서 확인한 열 순서 */
export const COLUMN_MAP = {
  order: ['TM', 'STN', 'UVB', 'UVA', 'EUV', 'UVI_B', 'UVI_A', 'TEMP1', 'TEMP2'],
  headerPattern: /#\s*YYMMDDHHMI\s+STN\s+UVB\s+UVA\s+EUV\s+UV-B\s+UV-A\s+TEMP1\s+TEMP2/,
  'UV-A': { column: 'UVA', unit: 'J/cm2/10min' },
  'UV-B': { column: 'UVB', unit: 'MED/10min' },
};

const MISSING = new Set([-999, -99.9, -99, -9999]);

/** 한 시각 응답 → [{tm, station_id, UVB, UVA, UVI_A, ...}] (형식이 바뀌었으면 오류) */
export function parseSnapshot(text) {
  if (!COLUMN_MAP.headerPattern.test(text)) throw new Error('자외선 관측 응답의 열 구성이 확인된 형식과 다릅니다. help=1 로 다시 확인하세요.');
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{12}\s/.test(line)) continue;
    const cells = line.trim().split(/\s+/);
    rows.push(Object.fromEntries(COLUMN_MAP.order.map((k, i) => [k, cells[i] ?? ''])));
  }
  return rows;
}

function validNumber(text) {
  const n = Number(text);
  return text !== '' && Number.isFinite(n) && !MISSING.has(n) && n >= 0 ? n : null;
}

/** 한 행에서 변수 값 꺼내기 (UV-A는 지수가 -99이면 미측정) */
export function snapshotValue(row, variable) {
  if (variable === 'UV-A' && Number(row.UVI_A) === -99) return null;
  return validNumber(row[COLUMN_MAP[variable].column]);
}

/**
 * 여러 시각의 응답 → 하루 단위 표준 행
 * @param {{tm:string, body:string}[]} snapshots
 */
export function toDailyRows(snapshots, { stationNames = {}, collectedAt = new Date().toISOString() } = {}) {
  // key: station|date|variable → Map(hour → value|null)
  const groups = new Map();
  const conflicts = new Set();
  for (const { tm, body } of snapshots) {
    const hour = Number(tm.slice(8, 10));
    if (!SAMPLE_HOURS.includes(hour) || tm.slice(10, 12) !== '00') continue;
    for (const row of parseSnapshot(body)) {
      if (row.TM !== tm) continue;
      const date = `${tm.slice(0, 4)}-${tm.slice(4, 6)}-${tm.slice(6, 8)}`;
      for (const variable of Object.keys(UV_VARIABLES)) {
        const key = `${row.STN}|${date}|${variable}`;
        const g = groups.get(key) ?? new Map();
        const v = snapshotValue(row, variable);
        if (g.has(hour) && g.get(hour) !== v) conflicts.add(`${key}|${hour}`);
        g.set(hour, v);
        groups.set(key, g);
      }
    }
  }
  const out = [];
  for (const [key, g] of groups) {
    const [stationId, date, variable] = key.split('|');
    const vals = [...g].filter(([h, v]) => v !== null && !conflicts.has(`${key}|${h}`)).map(([, v]) => v);
    const enough = vals.length >= MIN_VALID_SNAPSHOTS;
    const mean = enough ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10000) / 10000 : '';
    out.push({
      ...normalizeObservation({
        date,
        station_id: stationId,
        station_name: stationNames[stationId] ?? `지점 ${stationId} (이름 미확인)`,
        variable,
        observed_value: mean,
        unit: COLUMN_MAP[variable].unit,
        source: SOURCE_ID,
        collected_at: collectedAt,
      }),
      valid_snapshots: vals.length,
    });
  }
  return out.sort((a, b) => a.station_id.localeCompare(b.station_id, 'en', { numeric: true }) || a.date.localeCompare(b.date) || a.variable.localeCompare(b.variable));
}

/**
 * stn_inf.php 응답 → { 지점번호: 한글 지점명 }
 * 표는 바이트 기준 고정 폭이라(한글 2칸) 위치로 자르지 않고, 한글이 들어 있는 첫 칸을 지점명으로 읽습니다.
 */
export function parseStationInfo(text) {
  if (!/STN_KO/.test(text)) return {};
  const names = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const cells = line.trim().split(/\s+/);
    if (!/^\d+$/.test(cells[0] ?? '')) continue;
    const name = cells.find((c) => /[가-힣]/.test(c));
    if (name) names[cells[0]] = name;
  }
  return names;
}
