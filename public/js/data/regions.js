/**
 * 분석 대상 지역 목록
 * lat: 위도 (테스트 데이터 생성 시 지역 차이를 만드는 데 사용)
 * legalDongCode: 행정안전부 법정동코드 앞 2자리(시·도). 실제 데이터 연동 시 지역 매칭에 사용합니다.
 */
export const REGIONS = [
  { id: 'seoul', name: '서울', lat: 37.57, legalDongCode: '11' },
  { id: 'incheon', name: '인천', lat: 37.46, legalDongCode: '28' },
  { id: 'gangneung', name: '강릉', lat: 37.75, legalDongCode: '51' },
  { id: 'daejeon', name: '대전', lat: 36.35, legalDongCode: '30' },
  { id: 'daegu', name: '대구', lat: 35.87, legalDongCode: '27' },
  { id: 'gwangju', name: '광주', lat: 35.16, legalDongCode: '29' },
  { id: 'busan', name: '부산', lat: 35.18, legalDongCode: '26' },
  { id: 'jeju', name: '제주', lat: 33.5, legalDongCode: '50' },
];

export function findRegion(id) {
  return REGIONS.find((r) => r.id === id) ?? REGIONS[0];
}
