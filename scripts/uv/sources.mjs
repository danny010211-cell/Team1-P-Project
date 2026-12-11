/**
 * 공공데이터 API 정의와 호출
 *
 * 확인 상태(2026-12-10, 인증키 없이 호출해 본 결과)
 *  - kmaUvObservation : 기상청 API허브. 인증키를 먼저 검사해서 키 없이는 이 주소가 맞는지 확인할 수 없습니다.
 *                       주소는 비공식 문서 기준 추정값이며, KMA_UV_OBS_URL 로 바꿀 수 있습니다. ★ 미확인
 *  - livingUvIndex    : 기상청 생활기상지수 조회서비스(3.0, V5) 자외선지수. 서비스 존재 확인(키 없음 → SERVICE_KEY_IS_NULL).
 *                       예보(자외선지수)이며 과거 관측값이 아닙니다.
 *  - pubmed           : NCBI E-utilities. 키 없이 호출 성공(초당 3회 제한).
 */

export const SOURCES = {
  kmaUvObservation: {
    name: '기상청 API허브 자외선 관측',
    keyEnv: 'KMA_APIHUB_KEY',
    urlEnv: 'KMA_UV_OBS_URL',
    defaultUrl: 'https://apihub.kma.go.kr/api/typ01/url/kma_sfctm_uv.php',
    verified: false,
    note: 'UV-A·홍반자외선B 관측. 주소·응답 형식은 인증키 발급 후 help=1 응답으로 확정해야 합니다.',
  },
  livingUvIndex: {
    name: '기상청 생활기상지수 조회서비스 자외선지수(V5)',
    keyEnv: 'DATA_GO_KR_KEY',
    defaultUrl: 'https://apis.data.go.kr/1360000/LivingWthrIdxServiceV5/getUVIdxV5',
    verified: true,
    note: '행정구역(areaNo)별 자외선지수 예보. 관측값이 아니므로 이상 탐지 기준 자료로 쓰지 않습니다.',
  },
  pubmed: {
    name: 'PubMed (NCBI E-utilities)',
    keyEnv: 'NCBI_API_KEY',
    keyOptional: true,
    defaultUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi',
    verified: true,
    note: '건강정보 근거 문헌 검색용. 자외선 수치 자료가 아닙니다.',
  },
};

export function sourceUrl(id, env) {
  const s = SOURCES[id];
  return (s.urlEnv && env[s.urlEnv]) || s.defaultUrl;
}

/**
 * GET 요청. 응답 본문과 상태를 돌려줍니다. 인증키는 쿼리에만 넣고, 반환하는 url 에서는 지웁니다.
 */
export async function httpGet(url, params, { keyParam, key, timeoutMs = 20000 } = {}) {
  const q = new URLSearchParams(params);
  if (keyParam && key) q.set(keyParam, key);
  const full = `${url}?${q}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(full, { signal: ctrl.signal });
    // 응답 문자 인코딩을 지킵니다 (기상청 API허브는 EUC-KR)
    const contentType = res.headers.get('content-type') ?? '';
    const charset = (contentType.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8').toLowerCase();
    const bytes = new Uint8Array(await res.arrayBuffer());
    const body = new TextDecoder(charset === 'euc-kr' || charset === 'ks_c_5601-1987' ? 'euc-kr' : charset).decode(bytes);
    const shown = new URLSearchParams(params);
    if (keyParam) shown.set(keyParam, key ? '<REDACTED>' : '');
    return { ok: res.ok, status: res.status, body, url: `${url}?${shown}`, contentType };
  } finally {
    clearTimeout(timer);
  }
}

/** data.go.kr 오류 응답에서 코드·메시지를 꺼냅니다. */
export function dataGoKrError(body) {
  const code = body.match(/"?returnReasonCode"?\s*[:>]\s*"?(\d+)/)?.[1] ?? body.match(/"resultCode"\s*:\s*"(\d+)"/)?.[1];
  const msg = body.match(/"?errMsg"?\s*[:>]\s*"?([A-Z_]+)/)?.[1] ?? body.match(/"resultMsg"\s*:\s*"([^"]+)"/)?.[1];
  return code || msg ? { code, msg } : null;
}
