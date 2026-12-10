import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectAnomaly, ANOMALY_RULES } from '../public/js/lib/anomaly.js';
import { sameSeasonValues } from '../public/js/lib/aggregate.js';
import { getUvLevel } from '../public/js/lib/uvScale.js';

const history = [2, 2.2, 2.4, 2.1, 1.9, 2.3, 2.0, 2.2, 2.1, 1.8];

test('평균과 비슷한 예보는 정상 범위', () => {
  const r = detectAnomaly(2.1, history);
  assert.equal(r.status.key, 'normal');
});

test('표준편차 2배 이상 높으면 평소보다 높음', () => {
  const r = detectAnomaly(3.5, history);
  assert.equal(r.status.key, 'high');
  assert.ok(r.z >= ANOMALY_RULES.highZ);
  assert.equal(r.reasons.length, 3);
});

test('표준편차 1.5~2배 사이는 관찰 필요', () => {
  const r = detectAnomaly(2.1 + 1.7 * 0.3, Array(10).fill(2.1));
  assert.equal(r.status.key, 'watch');
});

test('과거 자료가 부족하면 판단하지 않음', () => {
  const r = detectAnomaly(5, [1, 2]);
  assert.equal(r.status, null);
});

test('연말·연초를 넘는 같은 시기 값을 모은다', () => {
  const daily = [
    { doy: 360, uv: 1 },
    { doy: 3, uv: 2 },
    { doy: 30, uv: 9 },
  ];
  assert.deepEqual(sameSeasonValues(daily, 364, 7), [1, 2]);
});

test('자외선 단계 경계값', () => {
  assert.equal(getUvLevel(2.9).label, '낮음');
  assert.equal(getUvLevel(3).label, '보통');
  assert.equal(getUvLevel(8).label, '매우 높음');
  assert.equal(getUvLevel(11).label, '위험');
});
