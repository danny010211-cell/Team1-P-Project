/**
 * .env 읽기 (추가 패키지 없이)
 * - 값은 절대 출력하지 않습니다. 있는지 여부만 알려 줍니다.
 * - `KEY = value` 처럼 등호 앞뒤 공백과 따옴표를 허용합니다.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const PROJECT_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function loadEnv(file = resolve(PROJECT_ROOT, '.env')) {
  const out = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  // 환경변수가 .env 보다 우선합니다.
  return new Proxy(out, { get: (t, k) => (typeof k === 'string' && process.env[k] ? process.env[k].trim() : t[k]) });
}

/** 인증키처럼 보이는 문자열을 지웁니다 (로그·원본 저장용). */
export function redact(text, secrets) {
  let s = String(text);
  for (const v of secrets) {
    if (v && v.length >= 6) {
      s = s.split(v).join('<REDACTED>');
      s = s.split(encodeURIComponent(v)).join('<REDACTED>');
    }
  }
  return s.replace(/(serviceKey|authKey|api_key)=([^&\s"]+)/gi, '$1=<REDACTED>');
}
