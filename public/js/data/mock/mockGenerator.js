/**
 * ⚠️ 테스트 데이터 생성기
 *
 * 여기서 만드는 값은 모두 화면 개발용 "예시값"이며 실제 관측값이 아닙니다.
 * 계절 변화(여름에 높고 겨울에 낮음), 장마철 감소, 위도에 따른 지역 차이만 흉내 냅니다.
 * 같은 지역·연도에는 항상 같은 값이 나오도록 시드 고정 난수를 사용합니다.
 */
import { REGIONS } from '../regions.js';

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 시드 고정 난수 (mulberry32) */
export function seededRandom(seedText) {
  let a = hashString(seedText);
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function dayOfYear(date) {
  const start = Date.UTC(date.getFullYear(), 0, 1);
  const now = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((now - start) / 86400000) + 1;
}

function regionFactor(region) {
  // 남쪽일수록 조금 더 높게 (예시용 가정)
  return 1 + (37.6 - region.lat) * 0.035;
}

/** 맑은 날 기준 일 최고 지수의 계절 곡선 (예시용 가정) */
export function clearSkyCurve(doy) {
  const c = (1 - Math.cos((2 * Math.PI * (doy - 15)) / 365)) / 2; // 1월 중순 0 → 7월 중순 1
  return 1.6 + 8.2 * c ** 1.15;
}

/** 장마철(7월 중순 전후) 구름에 의한 감소 정도 (0~1) */
function monsoonDip(doy) {
  return 0.22 * Math.exp(-((doy - 192) ** 2) / (2 * 14 ** 2));
}

/** 한 지역·한 해의 일별 최고 자외선 지수 예시값 */
export function generateYear(region, year) {
  const rand = seededRandom(`${region.id}-${year}`);
  const trend = 1 + (year - 2016) * 0.006;
  const out = [];
  const date = new Date(year, 0, 1);
  while (date.getFullYear() === year) {
    const doy = dayOfYear(date);
    const cloud = Math.min(0.75, Math.max(0, 0.12 + 0.13 * gaussian(rand) + monsoonDip(doy) + (rand() < 0.12 ? 0.3 : 0)));
    const uv = clearSkyCurve(doy) * regionFactor(region) * trend * (1 - cloud);
    out.push({
      year,
      month: date.getMonth() + 1,
      day: date.getDate(),
      doy,
      uv: Math.max(0, Math.round(uv * 10) / 10),
    });
    date.setDate(date.getDate() + 1);
  }
  return out;
}

const dailyCache = new Map();

export function generateDaily(regionId, startYear, endYear) {
  const key = `${regionId}:${startYear}-${endYear}`;
  if (dailyCache.has(key)) return dailyCache.get(key);
  const region = REGIONS.find((r) => r.id === regionId);
  const rows = [];
  for (let y = startYear; y <= endYear; y += 1) rows.push(...generateYear(region, y));
  dailyCache.set(key, rows);
  return rows;
}

/**
 * 예보 예시값: 과거 같은 시기 평균 + (지정된 편차 × 표준편차)
 * 이상 탐지 화면을 확인할 수 있도록 일부 지역·날짜에 의도적으로 높은 값을 넣습니다.
 */
export const INJECTED_ANOMALIES = {
  0: { jeju: 2.6 },
  1: { busan: 1.7, gangneung: 2.1 },
  2: { daegu: 2.3 },
};

/** 하루 중 시간대별 지수 예시값 (정오 무렵 최고) */
export function hourlyCurve(dailyMax) {
  const hours = [];
  for (let h = 6; h <= 19; h += 1) {
    const v = dailyMax * Math.exp(-((h - 12.5) ** 2) / (2 * 2.3 ** 2));
    hours.push({ hour: h, uv: Math.round(v * 10) / 10 });
  }
  return hours;
}

export function gaussianFrom(seedText) {
  const rand = seededRandom(seedText);
  return gaussian(rand);
}
