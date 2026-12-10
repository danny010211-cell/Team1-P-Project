/** 화면 사이에서 공유하는 상태 (선택한 지역). 브라우저에 기억해 두되 실패해도 동작합니다. */
import { DEFAULT_REGION_ID } from './config.js';
import { REGIONS } from './data/regions.js';

const KEY = 'uvhg.regionId';

function load() {
  try {
    const saved = localStorage.getItem(KEY);
    if (REGIONS.some((r) => r.id === saved)) return saved;
  } catch {
    /* 저장소를 쓸 수 없는 환경 */
  }
  return DEFAULT_REGION_ID;
}

let regionId = load();

export function getRegionId() {
  return regionId;
}

export function setRegionId(id) {
  regionId = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* 무시 */
  }
}
