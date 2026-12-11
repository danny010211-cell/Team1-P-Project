/**
 * API 수집 쪽 보조 기능 테스트 (네트워크를 쓰지 않습니다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../scripts/uv/env.mjs';
import { dataGoKrError } from '../scripts/uv/sources.mjs';
import { parseSnapshot, toDailyRows, parseStationInfo } from '../scripts/uv/adapters/kmaUvObservation.mjs';
import { QUALITY } from '../public/js/lib/uvObservation.js';

test('인증키는 로그·원본 저장에서 지워짐', () => {
  const key = 'abcDEF123+/=xyz';
  const s = redact(`https://x?serviceKey=${encodeURIComponent(key)}&a=1 raw ${key} authKey=zzzz`, [key]);
  assert.ok(!s.includes(key) && !s.includes(encodeURIComponent(key)) && !s.includes('zzzz'));
  assert.match(s, /serviceKey=<REDACTED>/);
});

test('data.go.kr 오류 응답 해석 (JSON·XML)', () => {
  assert.deepEqual(dataGoKrError('{"OpenAPI_ServiceResponse":{"cmmMsgHeader":{"errMsg":"SERVICE_KEY_IS_NULL","returnReasonCode":"20"}}}'), { code: '20', msg: 'SERVICE_KEY_IS_NULL' });
  assert.equal(dataGoKrError('<returnReasonCode>12</returnReasonCode><errMsg>NO_OPENAPI_SERVICE_ERROR</errMsg>').code, '12');
  assert.equal(dataGoKrError('{"response":{"header":{"resultCode":"00","resultMsg":"NORMAL_SERVICE"}}}').code, '00');
});

// 실제 응답(2026-12-10 help=1)과 같은 모양의 작은 예시
const HEAD = '#START7777\n  # YYMMDDHHMI   STN    UVB     UVA      EUV   UV-B  UV-A   TEMP1  TEMP2\n#        KST    ID\n';
const snap = (tm, lines) => ({ tm, body: `${HEAD}${lines.map((l) => `${tm} ${l}`).join('\n')}\n#7777END\n` });

test('응답 열 구성이 확인된 형식과 다르면 거부', () => {
  assert.throws(() => parseSnapshot('#START7777\n# TM STN X Y\n202501011200 1 2 3\n'), /형식과 다릅니다/);
  assert.equal(parseSnapshot(snap('202507151200', ['108 0.455 2.125 -999.0 6.4 0.4 25.0 25.0']).body)[0].UVA, '2.125');
});

test('하루 값 = 10~14시 정각 유효값 평균, 4개 미만이면 결측, UV-A 지수 -99는 미측정', () => {
  const hours = ['10', '11', '12', '13', '14'];
  const snaps = hours.map((h, i) =>
    snap(`20250715${h}00`, [
      `108 ${0.1 * (i + 1)} ${i + 1} -999.0 1 1 25 25`, // 5개 모두 유효
      `132 ${i < 3 ? 0.2 : -999} 1.0 -999.0 1 1 25 25`, // UV-B 유효 3개 → 결측
      `13 0.3 0.000 0.0 4 -99.0 0 0`, // UV-A 미측정
    ]),
  );
  snaps.push(snap('202507151230', ['108 9 9 -999 1 1 0 0'])); // 정각이 아니면 쓰지 않음
  const rows = toDailyRows(snaps, { stationNames: { 108: '서울' }, collectedAt: 'T' });
  const get = (s, v) => rows.find((r) => r.station_id === s && r.variable === v);
  assert.equal(get('108', 'UV-B').observed_value, 0.3);
  assert.equal(get('108', 'UV-A').observed_value, 3);
  assert.equal(get('108', 'UV-A').unit, 'J/cm2/10min');
  assert.equal(get('108', 'UV-B').unit, 'MED/10min');
  assert.equal(get('108', 'UV-A').quality_flag, QUALITY.ok);
  assert.equal(get('108', 'UV-A').station_name, '서울');
  assert.equal(get('132', 'UV-B').quality_flag, QUALITY.missing);
  assert.equal(get('132', 'UV-B').valid_snapshots, 3);
  assert.equal(get('13', 'UV-A').quality_flag, QUALITY.missing);
  assert.equal(get('13', 'UV-B').observed_value, 0.3);
  assert.match(get('13', 'UV-B').station_name, /이름 미확인/);
});

test('지점 정보: 한글 이름 칸을 읽음 (고정 폭 어긋남과 무관)', () => {
  const t = '# STN LON LAT STN_SP HT STN STN_KO STN_EN\n   13  126.16  33.30   71.00   0 고산센터     ----\n  108  126.96  37.57   85.50 108 서울   Seoul  11B10101\n';
  assert.deepEqual(parseStationInfo(t), { 13: '고산센터', 108: '서울' });
});
