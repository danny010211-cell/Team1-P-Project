/**
 * 여러 화면에서 함께 쓰는 계산 모음.
 * 데이터는 dataSource 에서만 가져오므로, 실제 데이터로 바뀌어도 이 파일은 그대로 씁니다.
 */
import { dataSource } from '../data/dataSource.js';
import { REGIONS } from '../data/regions.js';
import { sameSeasonValues } from '../lib/aggregate.js';
import { ANOMALY_RULES, detectAnomaly } from '../lib/anomaly.js';

let forecastCache = null;

export async function getForecasts() {
  if (!forecastCache) forecastCache = await dataSource.getForecasts(new Date(), 3);
  return forecastCache;
}

/** offset일 뒤(0=오늘) 모든 지역의 예보와 이상 탐지 결과 */
export async function getAnomalies(offset = 0) {
  const forecasts = (await getForecasts()).filter((f) => f.offset === offset);
  return Promise.all(
    forecasts.map(async (f) => {
      const history = await dataSource.getDailyHistory(f.regionId);
      const sameSeason = sameSeasonValues(history, f.doy, ANOMALY_RULES.windowDays);
      return {
        region: REGIONS.find((r) => r.id === f.regionId),
        date: f.date,
        ...detectAnomaly(f.dailyMax, sameSeason),
        forecast: f.dailyMax,
      };
    }),
  );
}

export async function getAllHistories() {
  const entries = await Promise.all(REGIONS.map(async (r) => [r.id, await dataSource.getDailyHistory(r.id)]));
  return new Map(entries);
}
