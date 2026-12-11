/**
 * 기상청 API허브 자외선 관측 자료 수집 · 일자료 만들기 (Node.js 21+, 추가 패키지 없음)
 *
 *   node scripts/uv/kmaUvObs.mjs stations                    관측 지점 목록 → data/raw/api/kma_uv_obs/stations_*.txt
 *   node scripts/uv/kmaUvObs.mjs collect 2018-01-01 2026-12-09  10~14시 정각 응답 → data/raw/api/kma_uv_obs/snapshots/YYYYMM.jsonl
 *   node scripts/uv/kmaUvObs.mjs daily                       원본 → data/processed/uv_integrated_daily.csv
 *
 * - 이미 받은 시각은 다시 받지 않습니다(중간에 멈춰도 같은 명령으로 이어 받기).
 * - 실패가 연속 10번 나오면 멈춥니다(호출 한도·장애 보호). 요청 주소의 인증키는 저장하지 않습니다.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, redact, PROJECT_ROOT } from './env.mjs';
import { httpGet } from './sources.mjs';
import { SAMPLE_HOURS, parseSnapshot, parseStationInfo, toDailyRows } from './adapters/kmaUvObservation.mjs';
import { toCsv } from '../../public/js/lib/csv.js';
import { OBSERVATION_COLUMNS, cleanObservations } from '../../public/js/lib/uvObservation.js';

const env = loadEnv();
const KEY = env.KMA_APIHUB_KEY;
const SECRETS = [KEY].filter(Boolean);
const BASE = 'https://apihub.kma.go.kr/api/typ01/url/';
const DIR = resolve(PROJECT_ROOT, 'data/raw/api/kma_uv_obs');
const SNAP_DIR = resolve(DIR, 'snapshots');
const OUTPUT = resolve(PROJECT_ROOT, 'data/processed/uv_integrated_daily.csv');
// 서버가 느려지면 줄이세요: UV_CONCURRENCY=1 UV_PAUSE_MS=300 node scripts/uv/kmaUvObs.mjs collect ...
const CONCURRENCY = Number(process.env.UV_CONCURRENCY ?? 1);
const PAUSE_MS = Number(process.env.UV_PAUSE_MS ?? 300);
const MAX_FAIL_STREAK = 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function requireKey() {
  if (!KEY) throw new Error('KMA_APIHUB_KEY 가 없습니다. 프로젝트 폴더의 .env 에 넣어 주세요.');
}

function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

async function stations() {
  requireKey();
  mkdirSync(DIR, { recursive: true });
  for (const inf of ['UV', 'SFC']) {
    const res = await httpGet(`${BASE}stn_inf.php`, { inf, stn: '', help: 1 }, { keyParam: 'authKey', key: KEY });
    if (res.status !== 200) throw new Error(`지점 정보(${inf}) HTTP ${res.status}`);
    writeFileSync(resolve(DIR, `stations_${inf}.txt`), redact(res.body, SECRETS));
    console.log(`지점 정보 ${inf}: ${Object.keys(parseStationInfo(res.body)).length}곳 → data/raw/api/kma_uv_obs/stations_${inf}.txt`);
  }
}

function stationNames() {
  const read = (inf) => (existsSync(resolve(DIR, `stations_${inf}.txt`)) ? parseStationInfo(readFileSync(resolve(DIR, `stations_${inf}.txt`), 'utf8')) : {});
  return { ...read('SFC'), ...read('UV') }; // 자외선 지점 목록의 이름을 우선
}

function timestamps(from, to) {
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
    for (const h of SAMPLE_HOURS) out.push(`${ymd}${String(h).padStart(2, '0')}00`);
  }
  return out;
}

async function collect(from, to) {
  requireKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) throw new Error('사용법: collect YYYY-MM-DD YYYY-MM-DD');
  mkdirSync(SNAP_DIR, { recursive: true });
  const done = new Set();
  for (const f of readdirSync(SNAP_DIR).filter((f) => f.endsWith('.jsonl'))) for (const r of readJsonl(resolve(SNAP_DIR, f))) done.add(r.tm);
  const todo = timestamps(from, to).filter((tm) => !done.has(tm));
  console.log(`대상 ${timestamps(from, to).length}회 중 이미 받음 ${timestamps(from, to).length - todo.length}회, 이번에 받을 것 ${todo.length}회`);

  let next = 0;
  let ok = 0;
  let failStreak = 0;
  let stopped = null;
  const started = Date.now();

  async function fetchOne(tm) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await httpGet(`${BASE}kma_sfctm_uv.php`, { tm, stn: 0 }, { keyParam: 'authKey', key: KEY, timeoutMs: 30000 });
        if (res.status === 200) {
          parseSnapshot(res.body); // 형식 확인 (다르면 오류)
          return res;
        }
        if (attempt === 2) throw new Error(`HTTP ${res.status}: ${redact(res.body.slice(0, 120), SECRETS)}`);
      } catch (e) {
        if (attempt === 2) throw e;
      }
      await sleep(5000);
    }
  }

  async function worker() {
    while (!stopped && next < todo.length) {
      const tm = todo[next++];
      try {
        const res = await fetchOne(tm);
        appendFileSync(
          resolve(SNAP_DIR, `${tm.slice(0, 6)}.jsonl`),
          `${JSON.stringify({ tm, status: res.status, content_type: res.contentType, request: redact(res.url, SECRETS), collected_at: new Date().toISOString(), body: redact(res.body, SECRETS) })}\n`,
        );
        ok++;
        failStreak = 0;
        if (ok % 500 === 0) {
          const rate = ok / ((Date.now() - started) / 1000);
          console.log(`  ${ok}/${todo.length}회 (${tm.slice(0, 8)}), 남은 시간 약 ${Math.ceil((todo.length - ok) / rate / 60)}분`);
        }
      } catch (e) {
        failStreak++;
        console.log(`  실패 ${tm}: ${redact(e.message, SECRETS)}`);
        if (failStreak >= MAX_FAIL_STREAK) stopped = `연속 실패 ${failStreak}회로 멈춤 (호출 한도 또는 장애 가능성). 나중에 같은 명령으로 이어 받으세요.`;
      }
      await sleep(PAUSE_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(stopped ?? `완료: ${ok}회 받음 (${Math.round((Date.now() - started) / 1000)}초)`);
  if (stopped) process.exitCode = 2;
}

function daily() {
  if (!existsSync(SNAP_DIR)) throw new Error('받은 원본이 없습니다. 먼저 collect 를 실행하세요.');
  const names = stationNames();
  const rows = [];
  let snapCount = 0;
  for (const f of readdirSync(SNAP_DIR).filter((f) => f.endsWith('.jsonl')).sort()) {
    const snaps = readJsonl(resolve(SNAP_DIR, f));
    snapCount += snaps.length;
    const collectedAt = snaps.map((s) => s.collected_at).sort().at(-1);
    rows.push(...toDailyRows(snaps, { stationNames: names, collectedAt }));
  }
  const { records, report } = cleanObservations(rows);
  mkdirSync(resolve(OUTPUT, '..'), { recursive: true });
  // valid_snapshots: 그날 평균에 쓴 유효 시각 수(최대 5)
  const out = records.map((r, i) => ({ ...r, valid_snapshots: rows[i]?.valid_snapshots ?? '' }));
  writeFileSync(OUTPUT, toCsv(out, [...OBSERVATION_COLUMNS, 'valid_snapshots']));
  const stationsSeen = [...new Set(records.map((r) => r.station_id))];
  console.log(`원본 ${snapCount}개 시각 → 일자료 ${records.length}행 (지점 ${stationsSeen.length}곳)`);
  console.log('품질:', report);
  const unnamed = stationsSeen.filter((s) => !names[s]);
  if (unnamed.length) console.log(`이름을 확인하지 못한 지점: ${unnamed.join(', ')}`);
  console.log('저장: data/processed/uv_integrated_daily.csv');
}

const [cmd, ...args] = process.argv.slice(2);
const commands = { stations, collect: () => collect(args[0], args[1]), daily };
if (!commands[cmd]) {
  console.log('사용법: node scripts/uv/kmaUvObs.mjs <stations | collect FROM TO | daily>');
  process.exit(cmd ? 1 : 0);
}
Promise.resolve(commands[cmd]()).catch((e) => {
  console.error(`오류: ${redact(e.message, SECRETS)}`);
  process.exit(1);
});
