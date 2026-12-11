/**
 * 아주 작은 CSV 도구 (브라우저와 Node.js 모두에서 사용)
 * - 쉼표, 큰따옴표, 줄바꿈이 들어간 값을 RFC 4180 방식으로 처리합니다.
 * - 첫 줄은 열 이름으로 봅니다.
 */

function quote(value) {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 객체 배열 → CSV 문자열 */
export function toCsv(rows, columns) {
  const cols = columns ?? Object.keys(rows[0] ?? {});
  const lines = [cols.join(',')];
  for (const row of rows) lines.push(cols.map((c) => quote(row[c])).join(','));
  return `${lines.join('\n')}\n`;
}

/** CSV 문자열 → 객체 배열 (모든 값은 문자열) */
export function parseCsv(text) {
  const src = text.replace(/^﻿/, '');
  const records = [];
  let field = '';
  let record = [];
  let inQuotes = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || record.length) {
    record.push(field);
    records.push(record);
  }
  const [header, ...body] = records.filter((r) => !(r.length === 1 && r[0] === ''));
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
