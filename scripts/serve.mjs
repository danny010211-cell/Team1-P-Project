/**
 * 개발용 정적 파일 서버 (추가 설치 없이 Node.js만으로 실행)
 * 사용법: npm start  또는  node scripts/serve.mjs [포트]
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../public', import.meta.url)));
// 이상 탐지 화면이 읽는 실제 분석 결과 폴더 (읽기 전용, CSV만 제공)
const PROCESSED = resolve(fileURLToPath(new URL('../data/processed', import.meta.url)));
const PORT = Number(process.argv[2] || process.env.PORT || 5173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const isProcessed = urlPath.startsWith('/data/processed/');
    const base = isProcessed ? PROCESSED : ROOT;
    let filePath = normalize(join(base, isProcessed ? urlPath.slice('/data/processed/'.length) : urlPath));
    if (!filePath.startsWith(base) || (isProcessed && extname(filePath) !== '.csv')) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const info = await stat(filePath).catch(() => null);
    if (info?.isDirectory()) filePath = join(filePath, 'index.html');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('파일을 찾을 수 없습니다.');
  }
});

server.listen(PORT, () => {
  console.log(`UV Health Guide 개발 서버: http://localhost:${PORT}`);
});
