/**
 * 실제 데이터 소스 (아직 연동 전)
 *
 * 연동 계획
 *  - 기상청 생활기상지수 조회서비스(자외선지수): getForecasts, getHourlyForecast
 *  - 기상청 자외선 관측 자료(데이터 폴더의 ENV_UV_*, CLM_* 파일): getDailyHistory
 *  - 행정안전부 법정동코드: 지역 매칭 (regions.js 의 legalDongCode)
 *
 * 인증키(DATA_GO_KR_KEY)는 브라우저 코드에 넣지 않습니다.
 * 별도 서버(프록시)에서 .env 를 읽어 호출하고, 여기서는 그 서버 주소만 호출하도록 구현합니다.
 *
 * 각 함수는 mockDataSource.js 와 같은 형식의 값을 돌려줘야 합니다.
 */
import { REGIONS } from '../regions.js';

function notConnected(name) {
  throw new Error(`실제 데이터가 아직 연결되지 않았습니다 (${name}). js/config.js 의 DATA_MODE 를 'mock'으로 두세요.`);
}

export const realDataSource = {
  meta: {
    mode: 'real',
    label: '실제 데이터',
    description: '기상청·행정안전부 공공데이터',
  },
  async getRegions() {
    return REGIONS;
  },
  async getDailyHistory() {
    return notConnected('getDailyHistory');
  },
  async getForecasts() {
    return notConnected('getForecasts');
  },
  async getHourlyForecast() {
    return notConnected('getHourlyForecast');
  },
};
