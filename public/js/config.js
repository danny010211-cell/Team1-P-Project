/**
 * 앱 전역 설정
 *
 * DATA_MODE
 *  - 'mock' : 테스트 데이터(예시값)를 사용합니다. 화면 곳곳에 "예시 데이터" 표시가 붙습니다.
 *  - 'real' : 실제 공공데이터를 사용합니다. 아직 연동 전이므로 선택하면 오류 안내가 표시됩니다.
 *
 * 실제 API를 연동할 때는 js/data/real/realDataSource.js 를 구현한 뒤 이 값을 'real'로 바꿉니다.
 */
export const DATA_MODE = 'mock';

/** 기본으로 선택되는 지역 id (js/data/regions.js 참고) */
export const DEFAULT_REGION_ID = 'seoul';

/** 과거 정상 수준 계산에 쓰는 기간 */
export const NORMAL_PERIOD = { startYear: 2016, endYear: 2025 };
