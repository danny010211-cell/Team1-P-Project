/**
 * 공공데이터 API 수집 (Node.js 21+, 추가 패키지 없음)
 *
 *   node scripts/uv/collect.mjs status              인증키 설정 여부 + 각 API 1회 시험 호출 (키 값은 출력하지 않음)
 *   node scripts/uv/collect.mjs pubmed [검색어]      PubMed 근거 문헌 검색 → data/raw/api/pubmed/
 *   node scripts/uv/collect.mjs uv-index <areaNo>   생활기상지수 자외선지수(예보) 1회 → data/raw/api/living_uv_index/
 *   node scripts/uv/collect.mjs uv-obs-inspect      자외선 관측 API 응답 형식 확인(help=1) → data/raw/api/kma_uv_obs/
 *
 * 원칙
 *  - 원본 응답은 data/raw/api/<출처>/ 에 그대로 저장하고, 요청 주소의 인증키는 <REDACTED> 로 지웁니다.
 *  - 같은 요청을 반복하지 않습니다. 대량 수집은 응답 형식을 확인하고 어댑터를 확정한 뒤에만 엽니다.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, redact, PROJECT_ROOT } from './env.mjs';
import { SOURCES, sourceUrl, httpGet, dataGoKrError } from './sources.mjs';

const env = loadEnv();
const SECRETS = [env.DATA_GO_KR_KEY, env.KMA_APIHUB_KEY, env.NCBI_API_KEY].filter(Boolean);
const RAW_DIR = resolve(PROJECT_ROOT, 'data/raw/api');

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function saveRaw(folder, name, res, extra = {}) {
  const dir = resolve(RAW_DIR, folder);
  mkdirSync(dir, { recursive: true });
  const ext = /json/.test(res.contentType) || res.body.trim().startsWith('{') ? 'json' : /xml/.test(res.contentType) || res.body.trim().startsWith('<') ? 'xml' : 'txt';
  const base = `${name}_${stamp()}`;
  writeFileSync(resolve(dir, `${base}.${ext}`), redact(res.body, SECRETS));
  writeFileSync(
    resolve(dir, `${base}.meta.json`),
    JSON.stringify({ request: redact(res.url, SECRETS), status: res.status, content_type: res.contentType, collected_at: new Date().toISOString(), ...extra }, null, 2),
  );
  return `data/raw/api/${folder}/${base}.${ext}`;
}

function keyState(id) {
  const s = SOURCES[id];
  return env[s.keyEnv] ? '설정됨' : s.keyOptional ? '없음(선택 사항)' : '없음';
}

async function status() {
  console.log('API 인증키 설정 상태 (값은 표시하지 않습니다)');
  for (const [id, s] of Object.entries(SOURCES)) console.log(`  - ${s.name}: ${s.keyEnv} ${keyState(id)}${s.verified ? '' : '  ※ 주소 미확인'}`);
  console.log('\n시험 호출 (1회씩)');

  const kst = new Date(Date.now() + 9 * 3600000);
  const ymdh = kst.toISOString().slice(0, 13).replace(/[-T]/g, '');
  const tries = [
    ['livingUvIndex', () => httpGet(sourceUrl('livingUvIndex', env), { pageNo: 1, numOfRows: 10, dataType: 'JSON', areaNo: '1100000000', time: `${ymdh.slice(0, 8)}06` }, { keyParam: 'serviceKey', key: env.DATA_GO_KR_KEY })],
    ['kmaUvObservation', () => httpGet(sourceUrl('kmaUvObservation', env), { tm: `${ymdh}00`, stn: 0, help: 1 }, { keyParam: 'authKey', key: env.KMA_APIHUB_KEY })],
    ['pubmed', () => httpGet(sourceUrl('pubmed', env), { db: 'pubmed', retmode: 'json', retmax: 1, term: 'ultraviolet rays AND skin neoplasms' }, { keyParam: env.NCBI_API_KEY ? 'api_key' : null, key: env.NCBI_API_KEY })],
  ];
  for (const [id, run] of tries) {
    try {
      const res = await run();
      const err = dataGoKrError(res.body) ?? (res.body.match(/"message"\s*:\s*"([^"]+)"/) ? { msg: res.body.match(/"message"\s*:\s*"([^"]+)"/)[1] } : null);
      const ok = res.ok && !(err && err.code && err.code !== '00');
      console.log(`  - ${SOURCES[id].name}: HTTP ${res.status} ${ok ? '성공' : '실패'}${err ? ` (${[err.code, err.msg].filter(Boolean).join(' ')})` : ''}`);
    } catch (e) {
      console.log(`  - ${SOURCES[id].name}: 호출 실패 (${e.name}: ${e.message})`);
    }
  }
}

async function pubmed(term = '(ultraviolet rays[MeSH Terms] OR ultraviolet radiation) AND (skin neoplasms[MeSH Terms] OR sunburn OR cataract) AND Korea') {
  const search = await httpGet(SOURCES.pubmed.defaultUrl, { db: 'pubmed', retmode: 'json', retmax: 20, sort: 'relevance', term }, { keyParam: env.NCBI_API_KEY ? 'api_key' : null, key: env.NCBI_API_KEY });
  if (!search.ok) throw new Error(`PubMed 검색 실패 HTTP ${search.status}`);
  const saved1 = saveRaw('pubmed', 'esearch', search, { term });
  const ids = JSON.parse(search.body).esearchresult?.idlist ?? [];
  console.log(`PubMed 검색 결과 총 ${JSON.parse(search.body).esearchresult?.count}건, 상위 ${ids.length}건 요약 요청`);
  if (!ids.length) return;
  await new Promise((r) => setTimeout(r, 400)); // 초당 3회 제한 준수
  const summary = await httpGet('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', { db: 'pubmed', retmode: 'json', id: ids.join(',') }, { keyParam: env.NCBI_API_KEY ? 'api_key' : null, key: env.NCBI_API_KEY });
  const saved2 = saveRaw('pubmed', 'esummary', summary, { ids });
  const result = JSON.parse(summary.body).result ?? {};
  for (const id of ids.slice(0, 5)) console.log(`  - PMID ${id} (${result[id]?.pubdate ?? ''}) ${result[id]?.title ?? ''}`);
  console.log(`저장: ${saved1}, ${saved2}`);
}

async function uvIndex(areaNo = '1100000000') {
  if (!env.DATA_GO_KR_KEY) throw new Error('DATA_GO_KR_KEY 가 없습니다. 프로젝트 폴더의 .env 에 넣어 주세요(.env.example 참고).');
  const kst = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
  const res = await httpGet(sourceUrl('livingUvIndex', env), { pageNo: 1, numOfRows: 10, dataType: 'JSON', areaNo, time: `${kst}06` }, { keyParam: 'serviceKey', key: env.DATA_GO_KR_KEY });
  console.log(`HTTP ${res.status}`, dataGoKrError(res.body) ?? '');
  console.log(`저장: ${saveRaw('living_uv_index', `area_${areaNo}`, res, { areaNo })}`);
}

async function uvObsInspect() {
  if (!env.KMA_APIHUB_KEY) throw new Error('KMA_APIHUB_KEY 가 없습니다. 기상청 API허브(apihub.kma.go.kr)에서 발급받아 .env 에 넣어 주세요.');
  const kst = new Date(Date.now() + 9 * 3600000 - 86400000).toISOString().slice(0, 10).replace(/-/g, '');
  const res = await httpGet(sourceUrl('kmaUvObservation', env), { tm: `${kst}1200`, stn: 0, help: 1 }, { keyParam: 'authKey', key: env.KMA_APIHUB_KEY });
  console.log(`HTTP ${res.status}`);
  console.log(redact(res.body, SECRETS).split('\n').slice(0, 40).join('\n'));
  console.log(`\n저장: ${saveRaw('kma_uv_obs', 'help', res)}`);
  console.log('위 열 설명을 보고 scripts/uv/adapters/kmaUvObservation.mjs 의 COLUMN_MAP 을 확정한 뒤 대량 수집을 진행합니다.');
}

const [cmd, ...args] = process.argv.slice(2);
const commands = { status, pubmed: () => pubmed(args.join(' ') || undefined), 'uv-index': () => uvIndex(args[0]), 'uv-obs-inspect': uvObsInspect };
if (!commands[cmd]) {
  console.log('사용법: node scripts/uv/collect.mjs <status | pubmed [검색어] | uv-index <areaNo> | uv-obs-inspect>');
  process.exit(cmd ? 1 : 0);
}
commands[cmd]().catch((e) => {
  console.error(`오류: ${redact(e.message, SECRETS)}`);
  process.exit(1);
});
