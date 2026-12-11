/**
 * 자외선 관측 표준 데이터 구조
 *
 * API 제공자가 달라도 이상 탐지 알고리즘은 아래 한 가지 구조만 받습니다.
 * 제공자별 응답은 scripts/uv/adapters 에서 이 구조로 바꾼 뒤 넘깁니다.
 *
 * { date, station_id, station_name, variable, observed_value, unit, source, collected_at, quality_flag }
 */

/** 분석 변수. UV-A와 UV-B는 단위와 물리적 의미가 달라 서로 섞지 않습니다. */
export const UV_VARIABLES = {
// 단위는 기상청 API허브 자외선 관측 원본 단위입니다. 하루 값 = 10~14시 정각 관측값 평균 (scripts/uv/adapters/kmaUvObservation.mjs)
  'UV-A': { key: 'UV-A', label: 'UV-A 한낮 평균(10~14시)', unit: 'J/cm2/10min', digits: 3 },
  'UV-B': { key: 'UV-B', label: 'UV-B 한낮 평균(10~14시)', unit: 'MED/10min', digits: 3 },
};

export const QUALITY = {
  ok: 'ok', // 계산에 사용
  missing: 'missing', // 값 없음, 빈칸, 결측 코드(-999 등)
  invalid: 'invalid', // 숫자가 아니거나 음수
  unitMismatch: 'unit_mismatch', // 변수의 표준 단위와 다름
  duplicate: 'duplicate', // 같은 날짜·지점·변수의 같은 값이 반복됨 (첫 행만 사용)
  conflict: 'conflict', // 같은 날짜·지점·변수에 서로 다른 값이 있음 (모두 제외)
};

/** 제공자들이 결측을 숫자로 표시할 때 쓰는 값 */
const MISSING_CODES = new Set([-999, -99.9, -9999, -99]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 'YYYYMMDD', 'YYYY-MM-DD', 'YYYY/MM/DD' → 'YYYY-MM-DD' (알 수 없으면 null) */
export function toIsoDate(value) {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  return isValidIsoDate(iso) ? iso : null;
}

/**
 * 한 행을 표준 구조로 바꾸고 품질 상태를 붙입니다.
 * 값을 만들어 내지 않습니다. 없는 값은 null + quality_flag='missing' 입니다.
 */
export function normalizeObservation(raw) {
  const date = toIsoDate(raw.date);
  const variable = UV_VARIABLES[raw.variable] ? raw.variable : null;
  const text = raw.observed_value === null || raw.observed_value === undefined ? '' : String(raw.observed_value).trim();
  const num = text === '' ? null : Number(text);

  let quality = QUALITY.ok;
  let value = num;
  if (text === '' || (num !== null && MISSING_CODES.has(num))) {
    quality = QUALITY.missing;
    value = null;
  } else if (!Number.isFinite(num) || num < 0) {
    quality = QUALITY.invalid;
    value = null;
  } else if (variable && raw.unit && normalizeUnit(raw.unit) !== UV_VARIABLES[variable].unit) {
    quality = QUALITY.unitMismatch;
  }
  if (!date || !variable || !raw.station_id) quality = QUALITY.invalid;

  return {
    date,
    station_id: raw.station_id ? String(raw.station_id).trim() : null,
    station_name: raw.station_name ? String(raw.station_name).trim() : '',
    variable,
    observed_value: value,
    unit: raw.unit ? normalizeUnit(raw.unit) : variable ? UV_VARIABLES[variable].unit : '',
    source: raw.source ?? '',
    collected_at: raw.collected_at ?? '',
    quality_flag: raw.quality_flag && raw.quality_flag !== QUALITY.ok ? raw.quality_flag : quality,
  };
}

/** 'J/cm²/10min', 'MJ/m^2', 'mj/m2' 처럼 표기만 다른 단위를 하나로 맞춥니다 */
export function normalizeUnit(unit) {
  return String(unit)
    .replace(/\s+/g, '')
    .replace(/²|\^2/g, '2')
    .replace(/^mj/i, 'MJ')
    .replace(/^w\//i, 'W/');
}

/**
 * 중복·충돌을 표시합니다. 같은 (지점, 변수, 날짜)에
 *  - 같은 값이 여러 번 → 첫 행 ok, 나머지 duplicate
 *  - 다른 값이 섞임 → 모두 conflict (어느 값이 맞는지 알 수 없으므로 계산에서 제외)
 * @returns {{records: object[], report: object}}
 */
export function cleanObservations(rows) {
  // 이전 단계에서 duplicate/conflict 로 표시된 행도 다시 판단하도록 그 두 표시는 지우고 시작합니다.
  const normalized = rows.map((r) =>
    normalizeObservation({
      ...r,
      quality_flag: r.quality_flag === QUALITY.duplicate || r.quality_flag === QUALITY.conflict ? undefined : r.quality_flag,
    }),
  );
  const groups = new Map();
  for (const r of normalized) {
    if (r.quality_flag !== QUALITY.ok) continue;
    const key = `${r.station_id}|${r.variable}|${r.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const values = new Set(list.map((r) => r.observed_value));
    if (values.size > 1) list.forEach((r) => (r.quality_flag = QUALITY.conflict));
    else list.slice(1).forEach((r) => (r.quality_flag = QUALITY.duplicate));
  }
  const count = (flag) => normalized.filter((r) => r.quality_flag === flag).length;
  return {
    records: normalized,
    report: {
      total: normalized.length,
      ok: count(QUALITY.ok),
      missing: count(QUALITY.missing),
      invalid: count(QUALITY.invalid),
      unit_mismatch: count(QUALITY.unitMismatch),
      duplicate: count(QUALITY.duplicate),
      conflict: count(QUALITY.conflict),
    },
  };
}

/** 표준 CSV 열 순서 */
export const OBSERVATION_COLUMNS = ['date', 'station_id', 'station_name', 'variable', 'observed_value', 'unit', 'source', 'collected_at', 'quality_flag'];

/** CSV에서 읽은 문자열 행 → 표준 구조 (quality_flag 가 기록되어 있으면 유지) */
export function fromCsvRow(row) {
  return normalizeObservation({ ...row, quality_flag: row.quality_flag || undefined });
}
