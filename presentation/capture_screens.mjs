// 발표용 사이트 화면 캡처 (로컬 서버 http://localhost:8020 이 켜져 있어야 함)
//   node presentation/capture_screens.mjs
// 헤드리스 크롬을 DevTools 프로토콜로 조작해 섹션으로 이동·버튼 클릭 후 저장한다. 읽기만 함.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "screens");
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CH, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "cap-"))}`,
  "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });

async function page() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const p = list.find((t) => t.type === "page");
      if (p) return p.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error("chrome did not start");
}

const ws = new WebSocket(await page());
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true })).result?.result?.value;
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, name), Buffer.from(r.result.data, "base64"));
  console.log("saved", name);
};

await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });

// 1) 버전 2: 이상 탐지 모형 섹션 + '평소보다 높았던 날'(서울 2024-01-25) 사례
await send("Page.navigate", { url: "http://localhost:8020/v2/" });
await sleep(9000);
await js(`document.querySelector('#presets button[data-i="0"]').click()`);
await sleep(5000);
await js(`(() => { const el = document.querySelector('#s-model'); document.scrollingElement.scrollTop = el.getBoundingClientRect().top + document.scrollingElement.scrollTop; })()`);
await sleep(1500);
await shot("v2_model.png");
await js(`(() => { const el = document.querySelector('#presets'); document.scrollingElement.scrollTop = el.getBoundingClientRect().top + document.scrollingElement.scrollTop - 120; })()`);
await sleep(1500);
await shot("v2_model_result.png");

// 2) 버전 2: 건강영향·진료 현황 (시·도별 그래프)
await js(`(() => { const el = document.querySelector('#regionChart'); document.scrollingElement.scrollTop = el.getBoundingClientRect().top + document.scrollingElement.scrollTop - 160; })()`);
await sleep(3000);
await shot("v2_region.png");

// 3) 버전 1: 지도 + 환경 분석 패널 (오늘 자외선, 평소와 비교)
await send("Page.navigate", { url: "http://localhost:8020/" });
await sleep(10000);
await shot("v1_home.png");

ws.close();
chrome.kill();
process.exit(0);
