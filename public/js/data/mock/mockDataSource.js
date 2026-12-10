/**
 * ⚠️ 테스트 데이터 소스
 * realDataSource.js 와 같은 함수 이름·반환 형식을 지킵니다.
 * 화면 코드는 이 파일을 직접 가져오지 말고 data/dataSource.js 를 통해 사용합니다.
 */
import { REGIONS } from '../regions.js';
import { NORMAL_PERIOD } from '../../config.js';
import { mean, stdDev } from '../../lib/stats.js';
import { sameSeasonValues } from '../../lib/aggregate.js';
import { ANOMALY_RULES } from '../../lib/anomaly.js';
import { generateDaily, dayOfYear, hourlyCurve, gaussianFrom, INJECTED_ANOMALIES } from './mockGenerator.js';

const { startYear, endYear } = NORMAL_PERIOD;

function addDays(date, n) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + n);
  return d;
}

function toISODate(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

function forecastFor(regionId, date, offset) {
  const daily = generateDaily(regionId, startYear, endYear);
  const history = sameSeasonValues(daily, dayOfYear(date), ANOMALY_RULES.windowDays);
  const avg = mean(history);
  const sd = Math.max(stdDev(history), ANOMALY_RULES.minStdDev);
  const injected = INJECTED_ANOMALIES[offset]?.[regionId];
  const z = injected ?? Math.max(-1.6, Math.min(1.3, gaussianFrom(`${regionId}-${toISODate(date)}`) * 0.7));
  return Math.max(0, Math.round((avg + z * sd) * 10) / 10);
}

export const mockDataSource = {
  meta: {
    mode: 'mock',
    label: '테스트 데이터',
    description: '화면 개발용 예시값입니다. 실제 기상청 관측·예보값이 아닙니다.',
  },

  async getRegions() {
    return REGIONS;
  },

  /** 과거 일별 최고 자외선 지수 */
  async getDailyHistory(regionId) {
    return generateDaily(regionId, startYear, endYear);
  },

  /** 기준일부터 days일 동안의 지역별 일 최고 지수 예보 */
  async getForecasts(baseDate = new Date(), days = 3) {
    const rows = [];
    for (let offset = 0; offset < days; offset += 1) {
      const date = addDays(baseDate, offset);
      for (const region of REGIONS) {
        rows.push({
          regionId: region.id,
          date: toISODate(date),
          doy: dayOfYear(date),
          offset,
          dailyMax: forecastFor(region.id, date, offset),
        });
      }
    }
    return rows;
  },

  /** 오늘 시간대별 지수 예보 */
  async getHourlyForecast(regionId, baseDate = new Date()) {
    return hourlyCurve(forecastFor(regionId, baseDate, 0));
  },
};
