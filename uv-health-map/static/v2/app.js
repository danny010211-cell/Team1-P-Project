// UV Health Guide 버전 2 — 발표용 이야기형 한 페이지
// 자료는 모두 같은 서버(server.py)의 /api/* 를 씁니다. 인증키는 서버에만 있습니다.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (v, d = 1) => (v == null || !Number.isFinite(+v) ? "–" : (+v).toFixed(d));
const num = (v) => (v == null ? "–" : (+v).toLocaleString("ko-KR"));
const SVGNS = "http://www.w3.org/2000/svg";
const LEVELS = window.UV_LEVELS;
const levelOf = (u) => LEVELS.find((l) => u >= l.min && u <= l.max) || LEVELS[0];
const TONE = { normal: "#A3A8BC", high: "#C0392B", low: "#2F6BB0", discordant: "#B8701A", undetermined: "#DADDE8" };
const FINAL = { normal: "정상", high: "높은 이상 후보", low: "낮은 이상 후보", discordant: "방법 간 불일치", undetermined: "판정 보류" };

// ------------------------------------------------------------------ 끊김 대비: 받은 자료를 저장해 두고 실패하면 마지막 자료 사용
const stale = new Map();
async function api(path, { cache = true } = {}) {
  const key = "uvhg2:" + path;
  try {
    const r = await fetch(path);
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || r.statusText);
    if (cache) { try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d: j })); } catch (_) { /* 저장 공간 부족 등 */ } }
    if (stale.delete(path)) updateBadge();
    return j;
  } catch (e) {
    const saved = cache && localStorage.getItem(key);
    if (saved) {
      const { t, d } = JSON.parse(saved);
      stale.set(path, t);
      updateBadge();
      return d;
    }
    throw new Error(String(e.message).replace(/^[A-Z_0-9]+: /, ""));
  }
}
function updateBadge() {
  const b = $("#netBadge");
  if (!stale.size) { b.hidden = true; return; }
  const t = new Date(Math.min(...stale.values()));
  b.hidden = false;
  b.textContent = `기관 서버 응답이 늦어 일부는 ${t.getMonth() + 1}월 ${t.getDate()}일 ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}에 받은 자료로 보여 주고 있습니다.`;
}
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
const txt = (parent, x, y, s, attrs = {}) => { const t = el("text", { x, y, ...attrs }, parent); t.textContent = s; return t; };
function showTip(tip, fig, evt, html) {
  const r = fig.getBoundingClientRect();
  tip.hidden = false;
  tip.innerHTML = html;
  tip.style.left = `${evt.clientX - r.left}px`;
  tip.style.top = `${evt.clientY - r.top}px`;
}

// ------------------------------------------------------------------ 상태
const state = {
  regions: [], areaNo: "1100000000", point: null, region: null, sun: null,
  overview: [], layer: "abs", activity: "daily", env: new Set(), elevation: null, mountain: null, weather: null,
  disease: "C44", summary: null, obsMeta: null,
};

// ------------------------------------------------------------------ 시작
(async function init() {
  setupNav();
  try {
    const meta = await api("/api/meta");
    state.regions = meta.regions;
  } catch (e) {
    $("#heroTitle").textContent = "서버에 연결하지 못했습니다";
    $("#heroNote").textContent = `${e.message}. python server.py 로 서버를 켰는지 확인하세요.`;
    return;
  }
  $("#regionSel").innerHTML = state.regions.map((r) => `<option value="${r.areaNo}">${esc(r.full)}</option>`).join("");
  $("#regionSel").addEventListener("change", (e) => { selectRegion(e.target.value); e.target.blur(); }); // 고른 뒤 키보드 ↓로 바로 넘기기
  $("#locBtn").addEventListener("click", locateMe);
  initModel();
  initMap();
  initAct();
  initSed();
  initHealth();
  loadDataSection();
  loadWhyFacts();
  selectRegion(state.areaNo);
})();

async function selectRegion(areaNo, point, keepMountain = false) {
  if (!keepMountain) state.mountain = null;
  state.areaNo = areaNo;
  state.point = point || null;
  const r = state.regions.find((x) => x.areaNo === areaNo);
  $("#regionSel").value = areaNo;
  const lat = point ? point.lat : r.lat, lon = point ? point.lon : r.lon;
  $("#heroTitle").textContent = `${point ? "지금 이곳" : r.full}의 자외선`;
  $("#heroFacts").innerHTML = '<span class="loading">기상청 예보 불러오는 중…</span>';
  const q = point ? `lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}` : `areaNo=${areaNo}`;
  const [reg, sun] = await Promise.allSettled([api(`/api/region?${q}`), api(`/api/sun?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`)]);
  if (reg.status !== "fulfilled") {
    $("#heroFacts").innerHTML = `<span class="err">자외선 예보를 받지 못했습니다: ${esc(reg.reason.message)}</span>`;
    return;
  }
  state.region = reg.value;
  state.sun = sun.status === "fulfilled" ? sun.value : null;
  renderHero();
  highlightMap();
  renderGuide();
  renderSed();
  renderEffects();
  loadRegionChart();
  // 위치 부가정보 (실패해도 나머지에 영향 없음)
  api(`/api/address?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`).then((a) => {
    $("#heroAddr").textContent = a.text ? `${a.text}` : "";
  }).catch(() => { $("#heroAddr").textContent = ""; });
  state.elevation = null;
  state.weather = null;
  api(`/api/elevation?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`).then((e) => { state.elevation = e; renderGuide(); }).catch(() => {});
  api(`/api/weather?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`).then((w) => { state.weather = w; renderGuide(); }).catch(() => {});
}

function locateMe() {
  if (!navigator.geolocation) return;
  $("#locBtn").textContent = "찾는 중…";
  navigator.geolocation.getCurrentPosition((p) => {
    $("#locBtn").textContent = "내 위치";
    const lat = p.coords.latitude, lon = p.coords.longitude;
    const near = state.regions.reduce((a, r) => ((r.lat - lat) ** 2 + (r.lon - lon) ** 2 < (a.lat - lat) ** 2 + (a.lon - lon) ** 2 ? r : a));
    selectRegion(near.areaNo, { lat, lon });
  }, () => { $("#locBtn").textContent = "위치 권한 필요"; }, { timeout: 8000 });
}

// ------------------------------------------------------------------ 첫 화면: 오늘 해 곡선
function hm(s) { if (!s) return null; const [h, m] = s.split(":").map(Number); return h + m / 60; }
function renderHero() {
  const s = state.region;
  const day = s.targetDay;
  const isToday = day === kstToday();
  const sun = state.sun;
  const rise = hm(sun?.sunrise) ?? 7, set = hm(sun?.sunset) ?? 18, transit = hm(sun?.transit) ?? (rise + set) / 2;
  const slots = s.uv.slots.filter((x) => x.time.startsWith(day));
  const svg = $("#arc");
  svg.innerHTML = "";
  const W = 1000, H = 380, base = 318, top = 54, x0 = 70, x1 = 930;
  const tx = (h) => x0 + ((h - rise) / (set - rise)) * (x1 - x0);
  const ty = (h) => base - (base - top) * Math.sin(Math.PI * Math.min(1, Math.max(0, (h - rise) / (set - rise))));
  // 지평선
  el("line", { x1: 20, x2: W - 20, y1: base, y2: base, stroke: "#C9CCDC", "stroke-width": 2 }, svg);
  // 해의 경로 (모식도)
  let d = "";
  for (let i = 0; i <= 60; i++) { const h = rise + ((set - rise) * i) / 60; d += `${i ? "L" : "M"}${tx(h).toFixed(1)},${ty(h).toFixed(1)}`; }
  el("path", { d, fill: "none", stroke: "#F5B700", "stroke-width": 3, "stroke-dasharray": "2 7", "stroke-linecap": "round" }, svg);
  // 시간대별 자외선지수 예보: 3시간 구간을 지평선 위 막대로
  const maxU = 11;
  slots.forEach((x) => {
    const h0 = +x.time.slice(11, 13), h1 = h0 + 3;
    const a = Math.max(h0, rise), b = Math.min(h1, set);
    if (b <= a) return;
    const lv = levelOf(x.uvi);
    const hgt = Math.max(4, (x.uvi / maxU) * (base - top) * 0.62);
    const xa = tx(a) + 2, xb = tx(b) - 2;
    const g = el("g", {}, svg);
    el("rect", { x: xa, y: base - hgt, width: Math.max(2, xb - xa), height: hgt, rx: 4, fill: lv.color, opacity: 0.9 }, g);
    txt(g, (xa + xb) / 2, base - hgt - 10, `${x.uvi}`, { "text-anchor": "middle", style: "font-size:26px;font-weight:800;fill:#1C1838" });
    txt(g, (xa + xb) / 2, base + 24, `${String(h0).padStart(2, "0")}~${String(h1).padStart(2, "0")}시`, { "text-anchor": "middle", style: "font-size:14px" });
    el("title", {}, g).textContent = `${h0}~${h1}시 예보 자외선지수 ${x.uvi} (${lv.key})`;
  });
  // 일출·남중·일몰
  [["일출", rise, sun?.sunrise], ["남중", transit, sun?.transit], ["일몰", set, sun?.sunset]].forEach(([n, h, s2]) => {
    if (!s2) return;
    const x = tx(h);
    el("line", { x1: x, x2: x, y1: ty(h), y2: base, stroke: "#C9CCDC", "stroke-dasharray": "3 4" }, svg);
    txt(svg, x, base + 50, `${n} ${s2}`, { "text-anchor": "middle", style: `font-size:16px;fill:#1C1838;font-weight:${n === "남중" ? 700 : 500}` });
  });
  // 지금 해의 위치
  const now = new Date(Date.now() + 9 * 3600e3);
  const nh = now.getUTCHours() + now.getUTCMinutes() / 60;
  if (isToday && nh > rise && nh < set) {
    el("circle", { cx: tx(nh), cy: ty(nh), r: 22, fill: "#F5B700" }, svg);
    txt(svg, tx(nh), ty(nh) - 32, "지금", { "text-anchor": "middle", style: "font-size:15px;font-weight:700;fill:#1C1838" });
  } else {
    el("circle", { cx: tx(transit), cy: ty(transit), r: 14, fill: "none", stroke: "#F5B700", "stroke-width": 3 }, svg);
  }
  if (!slots.length) txt(svg, W / 2, base - 120, "이 날의 시간대별 예보가 아직 없습니다", { "text-anchor": "middle", style: "font-size:20px" });

  const u = s.absolute.uvi, lv = levelOf(u);
  const a = s.anomaly;
  const dayWord = isToday ? "오늘" : "내일";
  $("#heroFacts").innerHTML = `
    <div class="f big"><span>${dayWord} 최대 자외선지수</span><b>${u}</b></div>
    <div class="f"><span>기상청 단계</span><b class="lv"><i style="background:${lv.color}"></i>${lv.key}</b></div>
    <div class="f"><span>해가 가장 높은 시각</span><b>${esc(sun?.transit || "–")}</b></div>
    <div class="f"><span>과거 같은 시기와 비교</span><b>${a ? esc(a.label) : "–"}</b></div>`;
  $("#heroNote").textContent = `${lv.now} 막대는 기상청 ${dayWord} 시간대별(3시간 간격) 자외선지수 예보, 점선은 해의 경로(모식도)입니다. ${s.uv.issued.slice(5, 13).replace("T", " ").replace("-", "/")}시 발표.`;
}
function kstToday() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }

// ------------------------------------------------------------------ 1. 배경: 실제 진료 통계 숫자
async function loadWhyFacts() {
  const box = $("#whyFacts");
  box.innerHTML = '<p class="loading">건강보험심사평가원 진료 통계 불러오는 중… (기관 서버가 느려 20초 정도 걸릴 수 있습니다)</p>';
  const codes = [["C44", "기타 피부암(기저·편평세포암 등)"], ["H25", "노년백내장"], ["L55", "일광화상"]];
  const res = await Promise.allSettled(codes.map(([c]) => api(`/api/disease/agerate?code=${c}`)));
  const parts = res.map((r, i) => {
    if (r.status !== "fulfilled") return "";
    const tot = r.value.groups.reduce((s, g) => s + (g.patients || 0), 0);
    return `<h3>${esc(codes[i][1])}</h3><div class="fact-num">${num(tot)}명</div><p>${r.value.year}년 진료인원</p>`;
  }).join("");
  box.innerHTML = parts
    ? parts + '<p class="small">출처: 건강보험심사평가원 질병정보서비스. 진료인원은 실제 발생자 수와 다르며, 자외선이 원인이라는 뜻이 아닙니다.</p>'
    : '<p class="err">진료 통계를 받지 못했습니다. 잠시 후 새로고침해 주세요.</p>';
}

// ------------------------------------------------------------------ 2. 자료
const APIS = [
  ["기상청", "자외선지수 예보 (생활기상지수)", "첫 화면, 지도, 누적 노출량"],
  ["기상청 API허브", "지상 자외선 관측 (UV-A·UV-B, 10분)", "이상 탐지 모형"],
  ["기상청", "지상관측 일·시간 자료 (ASOS)", "판정한 날의 구름·일조·비"],
  ["기상청", "단기예보·중기예보", "적설 확인, 날씨"],
  ["한국천문연구원", "출몰시각·특일 정보", "일출·남중·일몰"],
  ["건강보험심사평가원", "질병정보·병원정보", "진료 현황"],
  ["행정안전부", "주민등록 인구", "인구 10만 명당 계산"],
  ["산림청", "산정보·산악기상·산불통계", "등산 안내"],
  ["디지털트윈국토", "배경지도·주소", "지도, 주소 표시"],
  ["Open-Meteo", "고도 (키 없음)", "위치 고도"],
  ["기상청", "전국 해수욕장 날씨 (수온·파고)", "물놀이 안내"],
  ["행정안전부·기상청", "법정동코드 · 작물별 농업주산지 상세날씨", "야외 근로(농사일) 안내"],
  ["질병관리청", "국민건강영양조사 통계", "만성질환 유병률 참고"],
  ["행정안전부 생활안전지도", "자외선지수·단기예보", "자료 상태 점검 (아래)"],
];
// 같은 자외선 정보를 주는 생활안전지도 자료의 최신 발표 시각을 확인해, 왜 기상청 자료로 판단하는지 보여 줌
async function loadDataCheck() {
  const box = $("#dataCheck");
  if (!box) return;
  try {
    const s = await api("/api/safemap/status");
    const uv = s.uv || {};
    const when = uv.latest ? `${uv.latest.slice(0, 4)}년 ${+uv.latest.slice(4, 6)}월 ${+uv.latest.slice(6, 8)}일 ${uv.latest.slice(8, 10)}시` : "확인 불가";
    const row = (name, used, when, why) => `<li><div class="st-top"><b>${esc(name)}</b><span class="st-tag ${used ? "use" : "skip"}">${used ? "사용 중" : "판단에 안 씀"}</span><span class="st-when">${when}</span></div><span>${why}</span></li>`;
    const iss = state.region?.uv?.issued;
    box.innerHTML = `<h3 class="fig-title">자료 상태 점검 <small>같은 자외선 정보를 주는 기관 자료 비교</small></h3>
      <ul class="st-list">
        ${row("기상청 생활기상지수", true, iss ? `${esc(iss.slice(0, 10))} ${esc(iss.slice(11, 13))}시 발표` : "매일 발표", "최신 자료라 화면의 자외선지수로 씁니다.")}
        ${row("생활안전지도 자외선지수", !!uv.usable, `${esc(when)} 발표${uv.ageDays != null ? ` · 약 ${Math.round(uv.ageDays)}일 전` : ""}`, uv.usable ? "최신 자료입니다." : "업데이트가 멈춰 오래된 자료라 판단에 쓰지 않습니다.")}
        ${row("생활안전지도 단기예보", !!s.forecast?.hasDate, s.forecast?.ok ? `시·군·구 ${s.forecast.count}곳 응답` : "응답 없음", s.forecast?.hasDate ? "날짜가 있습니다." : "언제 자료인지 날짜가 없어 쓰지 않습니다.")}
      </ul>`;
  } catch (e) {
    box.innerHTML = `<h3 class="fig-title">자료 상태 점검</h3><p class="small">생활안전지도 응답 없음 (${esc(e.message)})</p>`;
  }
}
async function loadDataSection() {
  $("#apiList").innerHTML = APIS.map(([o, n, u]) => `<li><b>${esc(o)}</b><div>${esc(n)}<br><span>${esc(u)}</span></div></li>`).join("");
  loadDataCheck();
  let s;
  try { s = await api("/api/obs/summary"); } catch (e) { $("#dataStats").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  state.summary = s;
  const sum = (v) => Object.values(s.byVariable[v] || {}).reduce((a, b) => a + b, 0);
  $("#dataStats").innerHTML = `
    <div><b>${s.stations.length}곳</b><span>기상청 자외선 관측소</span></div>
    <div><b>${s.period[0].slice(0, 4)}~${s.period[1].slice(0, 4)}</b><span>${s.period[0]} ~ ${s.period[1]}</span></div>
    <div><b>${s.snapshots ? num(s.snapshots) : "–"}</b><span>API로 받은 관측 시각 (매일 10~14시 정각)</span></div>
    <div><b>${num(s.okRows)}</b><span>쓸 수 있는 하루 값 (관측소×항목×날짜)</span></div>`;
  // 관측소×연도 자료 일수 (단일 색 진하기)
  const years = []; for (let y = +s.period[0].slice(0, 4); y <= +s.period[1].slice(0, 4); y++) years.push(String(y));
  const shade = (n) => { const t = Math.min(1, n / 366); return n ? `rgba(75,53,201,${(0.12 + 0.88 * t).toFixed(2)})` : "#EDEFF6"; };
  $("#coverage").innerHTML = `<table><thead><tr><th></th>${years.map((y) => `<th>${y.slice(2)}</th>`).join("")}</tr></thead><tbody>${
    s.stations.map((st) => `<tr><th>${esc(st.name)}</th>${years.map((y) => {
      const n = (s.coverage[st.id] || {})[y] || 0;
      return `<td style="background:${shade(n)}" title="${esc(st.name)} ${y}년: ${n}일"></td>`;
    }).join("")}</tr>`).join("")}</tbody></table>
    <p class="small">진할수록 그 해 자료가 많습니다(최대 365일). 비어 있는 칸은 관측소가 없었거나 자료가 없던 해입니다.</p>`;
  renderSummaryBars(s);
  $("#parityNote").textContent = `검증: 같은 모형을 JavaScript와 파이썬으로 따로 구현해 ${num(s.parity.compared)}건을 대조했고, 판정이 다른 경우는 ${s.parity.mismatches}건이었습니다.`;
  // 모형 시연 관측소 목록
  $("#mStn").innerHTML = s.stations.map((st) => `<option value="${st.id}">${esc(st.name)}</option>`).join("");
  if (!state.modelLoaded) runPreset(0);
}

function renderSummaryBars(s) {
  const order = ["normal", "high", "low", "discordant", "undetermined"];
  const names = { "UV-A": "UV-A", "UV-B": "UV-B", UVI: "자외선지수" };
  const rows = Object.keys(names).filter((v) => s.byVariable[v]).map((v) => {
    const c = s.byVariable[v], tot = order.reduce((a, k) => a + (c[k] || 0), 0);
    return `<div class="sbar"><span>${names[v]}</span><div class="track">${order.map((k) => {
      const n = c[k] || 0; if (!n) return "";
      return `<span class="${k === "undetermined" ? "hatch" : ""}" style="flex:${n};${k === "undetermined" ? "" : `background:${TONE[k]}`}" title="${names[v]} ${FINAL[k]} ${num(n)}건 (${((n / tot) * 100).toFixed(1)}%)"></span>`;
    }).join("")}</div></div>`;
  }).join("");
  const both = (k) => (s.byVariable["UV-A"]?.[k] || 0) + (s.byVariable["UV-B"]?.[k] || 0);
  $("#summaryBars").innerHTML = rows + `<div class="s-legend">${order.map((k) =>
    `<span><i class="${k === "undetermined" ? "hatch" : ""}" style="${k === "undetermined" ? "" : `background:${TONE[k]}`}"></i>${FINAL[k]} ${num(both(k))}</span>`).join("")}</div>
    <p class="small">범례 숫자는 개요서의 분석 대상인 UV-A와 UV-B를 합친 건수입니다. 판정 보류는 대부분 과거 자료가 2년 미만인 초기 기간과 결측일입니다.</p>`;
}

// ------------------------------------------------------------------ 3. 모형 시연
const PRESETS = [
  { label: "평소보다 높았던 날", stn: "108", v: "UV-B", d: "2024-01-25" },
  { label: "예년 수준이었던 날", stn: "108", v: "UV-B", d: "2025-07-01" },
  { label: "평소보다 낮았던 날", stn: "133", v: "UV-B", d: "2026-05-28" },
  { label: "판단이 엇갈린 날", stn: "159", v: "UV-B", d: "2025-07-01" },
  { label: "자료가 부족한 날", stn: "104", v: "UV-B", d: "2026-11-01" },
  { label: "값 수준이 바뀐 관측소(목포)", stn: "165", v: "UV-B", d: "2026-02-02" },
];
const PLAIN = {
  normal: { word: "예년 수준이에요", emoji: "🙂", color: "#2E7D4F" },
  high: { word: "예년보다 이례적으로 높아요", emoji: "🔺", color: "#C0392B" },
  low: { word: "예년보다 이례적으로 낮아요", emoji: "🔻", color: "#2F6BB0" },
  discordant: { word: "판단이 엇갈려요", emoji: "🤔", color: "#B8701A" },
  undetermined: { word: "아직 판단할 수 없어요", emoji: "⏸️", color: "#5D5A78" },
};
function initModel() {
  $("#presets").innerHTML = '<span class="small">예시 날짜 바로 보기:</span>' + PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join("");
  $$("#presets button").forEach((b) => b.addEventListener("click", () => runPreset(+b.dataset.i)));
  ["#mStn", "#mVar", "#mDate"].forEach((s) => $(s).addEventListener("change", loadModel));
  $("#mDate").min = "2016-01-01";
  $("#mDate").max = "2026-12-09";
}
function runPreset(i) {
  const p = PRESETS[i];
  state.modelLoaded = true;
  if (![...$("#mStn").options].some((o) => o.value === p.stn)) $("#mStn").innerHTML += `<option value="${p.stn}">${p.stn}</option>`;
  $("#mStn").value = p.stn; $("#mVar").value = p.v; $("#mDate").value = p.d;
  loadModel();
}
let modelSeq = 0;
async function loadModel() {
  const stn = $("#mStn").value, v = $("#mVar").value, d = $("#mDate").value;
  if (!stn || !d) return;
  const my = ++modelSeq;
  $("#verdict").innerHTML = '<p class="loading">계산 중…</p>';
  $("#dayWeather").innerHTML = "";
  let r;
  try { r = await api(`/api/obs/anomaly?station=${stn}&variable=${encodeURIComponent(v)}&date=${d}&samples=1`); }
  catch (e) { if (my === modelSeq) $("#verdict").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (my !== modelSeq) return;
  drawHist(r);
  const k = r.final_result, digits = v === "UVI" ? 1 : 3, pl = PLAIN[k];
  const varName = { "UV-B": "UV-B(피부를 태우는 자외선)", "UV-A": "UV-A(피부 깊이 들어가는 자외선)", UVI: "자외선지수" }[v] || r.label;
  const day = `${r.date.slice(0, 4)}년 ${+r.date.slice(5, 7)}월 ${+r.date.slice(8, 10)}일`;
  const smp = r.samples || [];
  const lower = r.observed_value == null ? null : smp.filter((x) => x < r.observed_value).length;
  $("#verdict").innerHTML = `
    <p class="plain-word" style="color:${pl.color}">${pl.emoji} ${pl.word}</p>
    <p class="plain-say">${esc(day)} <b>${esc(r.station_name)}</b> 관측소의 ${esc(varName)}는
      ${r.observed_value == null ? "관측값이 없습니다." : `<b>${fmt(r.observed_value, digits)}</b> <small>${esc(r.unit)}</small>였어요.`}</p>
    ${smp.length && lower != null ? `<p class="plain-say">같은 곳 과거 같은 시기 <b>${smp.length}일</b> 중 이보다 낮았던 날은 <b>${lower}일</b>(${Math.round((lower / smp.length) * 100)}%)이에요.
      ${k === "normal" ? "보라색 평소 범위 안이라 흔한 값이에요." : k === "high" || k === "low" ? `평소 범위를 벗어나 드문 값이에요.` : ""}</p>` : ""}
    <p class="why">${esc(r.undetermined_reason || (k === "discordant" ? "두 가지 통계 방법의 결론이 서로 달라 한쪽으로 판단하지 않았어요." : "평소와 다른지만 알려 줘요. 건강 위험이나 측정 오류를 뜻하지는 않아요. 건강 위험은 기상청 자외선지수 단계로 봐요."))}</p>
    ${r.historical_mean != null ? `<details class="more-stat"><summary>통계 수치 보기 (판정: ${FINAL[k]})</summary><dl>
      <dt>과거 평균</dt><dd>${fmt(r.historical_mean, digits)}</dd>
      <dt>표본 표준편차</dt><dd>${fmt(r.historical_std, digits)}</dd>
      <dt>Z-score</dt><dd>${r.z_score == null ? "–" : fmt(r.z_score, 2)} → ${FINAL[r.z_score_result] === "정상" ? "정상 범위" : FINAL[r.z_score_result]}</dd>
      <dt>IQR 정상 범위</dt><dd>${fmt(r.iqr_lower_bound, digits)} ~ ${fmt(r.iqr_upper_bound, digits)} → ${FINAL[r.iqr_result] === "정상" ? "정상 범위" : FINAL[r.iqr_result]}</dd>
      <dt>비교 표본</dt><dd>${r.sample_count}개 · 과거 ${r.historical_year_count}개 연도 · ±${r.baseline_window_days}일</dd>
    </dl></details>` : ""}`;
  if (r.observed_value != null) loadDayWeather(stn, d, my);
}
async function loadDayWeather(stn, d, my) {
  $("#dayWeather").innerHTML = '<p class="loading">그날 날씨(기상청 지상관측) 불러오는 중…</p>';
  try {
    const w = await api(`/api/obs/weather?station=${stn}&date=${d}`);
    if (my !== modelSeq) return;
    const ratio = w.possibleSunshine ? Math.round((w.sunshineHours / w.possibleSunshine) * 100) : null;
    $("#dayWeather").innerHTML = `<b>그날 날씨</b> <small>(${esc(w.stationName)} 지상관측소)</small>
      <div class="row"><span>일조 <b>${fmt(w.sunshineHours)}시간${ratio != null ? ` (${ratio}%)` : ""}</b></span><span>평균 구름 <b>${fmt(w.cloudAvg)}/10</b></span>
      <span>비 <b>${w.rain == null || +w.rain === 0 ? "없음" : fmt(w.rain) + "mm"}</b></span><span>적설 <b>${w.snowDepth == null ? "없음" : fmt(w.snowDepth) + "cm"}</b></span>
      <span>최고기온 <b>${fmt(w.taMax)}°</b></span></div>
      <p class="small">구름·비가 많은 날은 관측값이 낮게, 맑거나 눈이 쌓인 날은 높게 나올 수 있어 판정과 함께 봅니다.</p>`;
  } catch (e) {
    if (my === modelSeq) $("#dayWeather").innerHTML = `<p class="small">그날 날씨: ${esc(e.message)}</p>`;
  }
}
function drawHist(r) {
  const svg = $("#hist"), fig = svg.parentNode, tip = $("#histTip");
  svg.innerHTML = "";
  const W = 640, H = 300, L = 44, R = 16, T = 30, B = 44;
  const s = r.samples || [];
  if (!s.length) { txt(svg, W / 2, H / 2, "비교할 과거 표본이 없습니다", { "text-anchor": "middle", style: "font-size:16px" }); return; }
  const obs = r.observed_value;
  const lo = Math.min(...s, obs ?? Infinity, r.iqr_lower_bound ?? Infinity), hi = Math.max(...s, obs ?? -Infinity, r.iqr_upper_bound ?? -Infinity);
  const span = hi - lo || 1, a = lo - span * 0.04, b = hi + span * 0.04;
  const nb = 24, w = (b - a) / nb, bins = new Array(nb).fill(0);
  s.forEach((v) => { bins[Math.min(nb - 1, Math.floor((v - a) / w))]++; });
  const maxC = Math.max(...bins);
  const x = (v) => L + ((v - a) / (b - a)) * (W - L - R);
  const y = (c) => H - B - (c / maxC) * (H - B - T);
  // IQR 정상 범위 띠
  if (r.iqr_lower_bound != null) {
    el("rect", { x: x(Math.max(a, r.iqr_lower_bound)), y: T, width: Math.max(0, x(Math.min(b, r.iqr_upper_bound)) - x(Math.max(a, r.iqr_lower_bound))), height: H - B - T, fill: "#E6E2FB" }, svg);
    txt(svg, x(Math.max(a, r.iqr_lower_bound)) + 6, T + 14, "평소 범위", { style: "font-size:13px;font-weight:700;fill:#4B35C9" });
  }
  // 막대 (2px 간격)
  bins.forEach((c, i) => {
    const bx = x(a + i * w) + 1, bw = Math.max(1, x(a + (i + 1) * w) - x(a + i * w) - 2);
    const g = el("g", {}, svg);
    if (c) el("rect", { x: bx, y: y(c), width: bw, height: H - B - y(c), rx: 2, fill: "#8C88A8" }, g);
    const hit = el("rect", { x: bx - 1, y: T, width: bw + 2, height: H - B - T, fill: "transparent" }, g);
    hit.addEventListener("mousemove", (e) => showTip(tip, fig, e, `${fmt(a + i * w, 3)} ~ ${fmt(a + (i + 1) * w, 3)}: ${c}일`));
    hit.addEventListener("mouseleave", () => { tip.hidden = true; });
  });
  // 평균 ±2σ
  if (r.historical_mean != null && r.historical_std) {
    [[-2, "−2σ"], [0, "평균"], [2, "+2σ"]].forEach(([k, n]) => {
      const v = r.historical_mean + k * r.historical_std;
      if (v < a || v > b) return;
      el("line", { x1: x(v), x2: x(v), y1: T, y2: H - B, stroke: "#5D5A78", "stroke-width": 1.5, "stroke-dasharray": k ? "4 4" : "" }, svg);
      txt(svg, x(v), H - B + 34, n, { "text-anchor": "middle", style: "font-size:12px" });
    });
  }
  // 축
  el("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: "#C9CCDC" }, svg);
  [a, (a + b) / 2, b].forEach((v) => txt(svg, x(v), H - B + 16, fmt(v, r.uv_variable === "UVI" ? 1 : 3), { "text-anchor": "middle" }));
  txt(svg, L - 6, T + 4, `${maxC}일`, { "text-anchor": "end" });
  txt(svg, L - 6, H - B, "0", { "text-anchor": "end" });
  // 이 날의 값
  if (obs != null) {
    const col = TONE[r.final_result] === TONE.undetermined || r.final_result === "normal" ? "#1C1838" : TONE[r.final_result];
    el("line", { x1: x(obs), x2: x(obs), y1: T - 8, y2: H - B, stroke: col, "stroke-width": 3 }, svg);
    const left = x(obs) > W * 0.7;
    txt(svg, x(obs) + (left ? -8 : 8), T + 2, `이 날 ${fmt(obs, r.uv_variable === "UVI" ? 1 : 3)}`, { "text-anchor": left ? "end" : "start", style: `font-size:14px;font-weight:700;fill:${col}` });
  }
  $("#histCap").textContent = `회색 막대: 과거 같은 시기 ${s.length}일 동안 관측된 값 (막대가 높을수록 그런 날이 많았음) · 보라 띠: 평소 범위(IQR) · 점선: 평균과 ±2 표준편차 · 굵은 선: 이 날의 값`;
}

// ------------------------------------------------------------------ 4. 오늘 전국 지도
let map, pinLayer;

// 확대·이동한 뒤 버튼 하나로 처음 지도(전국)로 돌아가기
function addHomeButton(map, goHome) {
  const Home = L.Control.extend({
    options: { position: "topleft" },
    onAdd() {
      const box = L.DomUtil.create("div", "leaflet-bar home-ctl");
      const a = L.DomUtil.create("a", "", box);
      a.href = "#"; a.role = "button"; a.title = "처음 지도로 (전국 보기)";
      a.setAttribute("aria-label", "처음 지도로 돌아가기");
      a.innerHTML = '<span aria-hidden="true">⟲</span> 전국';
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.on(a, "click", (e) => { L.DomEvent.preventDefault(e); goHome(); });
      return box;
    },
  });
  new Home().addTo(map);
}
const homeBounds = () => (state.overview?.length ? L.latLngBounds(state.overview.map((x) => [x.region.lat, x.region.lon])).pad(0.08) : L.latLngBounds([33.0, 124.5], [38.75, 131.95]));
function initMap() {
  map = L.map("map", { minZoom: 6, maxZoom: 12, scrollWheelZoom: false, zoomSnap: 0.25 }).setView([36.1, 127.8], 6.75);
  const vw = L.tileLayer("/api/tiles/white/{z}/{y}/{x}", { minZoom: 6, maxZoom: 19, attribution: "디지털트윈국토(브이월드)" });
  let failed = 0;
  vw.on("tileerror", () => { // 브이월드 키가 없거나 응답이 없으면 기본 지도로
    if (++failed === 4) { map.removeLayer(vw); L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap" }).addTo(map); }
  });
  vw.addTo(map);
  pinLayer = L.layerGroup().addTo(map);
  addHomeButton(map, () => map.flyToBounds(homeBounds(), { duration: 0.6 }));
  $$(".seg button").forEach((b) => b.addEventListener("click", () => {
    state.layer = b.dataset.layer;
    $$(".seg button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    drawPins();
  }));
  loadOverview();
}
async function loadOverview() {
  try {
    const ov = await api("/api/overview");
    state.overview = ov.regions.filter((x) => !x.error);
    const iss = state.overview[0]?.uv?.issued;
    $("#mapTime").textContent = iss ? `기상청 ${iss.slice(5, 13).replace("T", " ").replace("-", "/")}시 발표 · ${state.overview.length}/17개 시·도` : "";
    drawPins();
    map.fitBounds(L.latLngBounds(state.overview.map((x) => [x.region.lat, x.region.lon])).pad(0.08));
  } catch (e) {
    $("#legend").innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}
function pinStyle(item) {
  if (state.layer === "abs") { const u = item.absolute.uvi; const lv = levelOf(u); return { color: lv.color, text: u, dark: lv.key === "보통" }; }
  const a = item.anomaly;
  if (!a || !a.final || a.final === "undetermined") return { color: TONE.undetermined, text: "–", dark: true };
  const t = a.diff == null ? "–" : (a.diff > 0 ? "+" : a.diff < 0 ? "−" : "") + Math.abs(a.diff).toFixed(1);
  return { color: TONE[a.final] || TONE.normal, text: t, dark: a.final === "normal" };
}
function drawPins() {
  pinLayer.clearLayers();
  state.overview.forEach((item) => {
    const st = pinStyle(item);
    const sel = item.region.areaNo === state.areaNo ? " sel" : "";
    const html = `<div class="pin${sel}${st.dark ? " dark" : ""}" style="background:${st.color}"><span>${st.text}<small>${esc(item.region.name)}</small></span></div>`;
    L.marker([item.region.lat, item.region.lon], { icon: L.divIcon({ className: "", html, iconSize: [40, 40], iconAnchor: [20, 20] }), title: item.region.full, keyboard: true })
      .on("click", () => selectRegion(item.region.areaNo)).addTo(pinLayer);
  });
  if (state.layer === "abs") {
    $("#legend").innerHTML = "<b>기상청 자외선지수 단계</b>" + LEVELS.map((l) => `<div><i style="background:${l.color}"></i>${l.key} (${l.min}${l.max < 99 ? "–" + l.max : "+"})</div>`).join("");
  } else {
    $("#legend").innerHTML = "<b>오늘 예보 − 과거 같은 시기 관측 평균</b>" +
      [[TONE.high, "높은 이상 후보 (두 방법 모두)"], [TONE.discordant, "방법 간 불일치 (한 방법만 이상)"], [TONE.normal, "정상"], [TONE.low, "낮은 이상 후보 (두 방법 모두)"], [TONE.undetermined, "판정 보류"]]
        .map(([c, t]) => `<div><i style="background:${c}"></i>${t}</div>`).join("") +
      '<p class="small">원 안의 숫자: 예보 최대 자외선지수 − 과거 같은 시기 관측 평균. 비교 기준: 그 지역 자외선 관측소의 과거 연도 같은 날짜 ±15일 관측 자외선지수</p>';
  }
  const list = [...state.overview].sort((a, b) => state.layer === "abs"
    ? b.absolute.uvi - a.absolute.uvi
    : (b.anomaly?.z ?? -99) - (a.anomaly?.z ?? -99));
  $("#rank").innerHTML = list.map((x) => {
    const v = state.layer === "abs" ? `${x.absolute.uvi} <small>${levelOf(x.absolute.uvi).key}</small>` : `${x.anomaly?.z == null ? "–" : "Z " + fmt(x.anomaly.z, 2)} <small>${esc(x.anomaly?.label || "")}</small>`;
    return `<li data-a="${x.region.areaNo}" class="${x.region.areaNo === state.areaNo ? "sel" : ""}" tabindex="0"><span>${esc(x.region.full)}</span><b>${v}</b></li>`;
  }).join("");
  $$("#rank li").forEach((li) => {
    li.addEventListener("click", () => selectRegion(li.dataset.a));
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") selectRegion(li.dataset.a); });
  });
}
function highlightMap() { if (state.overview.length) drawPins(); }

// ------------------------------------------------------------------ 5. 위치·활동 맞춤 안내
const ACTS = [
  { id: "daily", name: "일상·산책", tips: ["가까운 거리도 한낮에는 그늘로 이동하기", "외출 전 자외선차단제 바르기"] },
  { id: "worker", name: "야외 근로", tips: ["작업 시간이 길면 자외선이 강한 시간대에 그늘 휴식 넣기", "챙 넓은 모자와 긴소매 작업복", "땀에 지워진 차단제는 2시간마다 다시 바르기"] },
  { id: "hiking", name: "등산", tips: ["능선·정상처럼 그늘이 없는 구간을 미리 생각하기", "모자·선글라스는 바람에 대비해 고정하기", "바람이 시원해도 자외선은 줄지 않음"] },
  { id: "sport", name: "달리기·자전거", tips: ["자외선이 약한 이른 아침·저녁 시간 활용", "땀에 강한 차단제 사용", "스포츠 선글라스로 눈 보호"] },
  { id: "water", name: "물놀이·해변", tips: ["물에 들어간 뒤에는 차단제를 다시 바르기", "파라솔 그늘도 모래·물의 반사광은 막지 못함", "래시가드 등 몸을 가리는 옷"] },
  { id: "kids", name: "어린이·보호자", tips: ["놀이터·운동장의 그늘 시설 이용", "어린이는 모자·긴소매를 먼저, 차단제는 보조로", "어린 시절 일광화상을 특히 피하기"] },
];
const ENVS = [
  { id: "snow", name: "❄️ 눈 위", refl: true, note: "WHO 가이드: 새로 내린 눈은 자외선을 최대 80%까지 반사합니다. 선글라스(고글)가 꼭 필요합니다." },
  { id: "water", name: "🌊 물가·바다", refl: true, note: "WHO 가이드: 바다 거품은 약 25% 반사합니다. 물속에 있어도 자외선은 닿습니다." },
  { id: "sand", name: "🏖️ 모래", refl: true, note: "WHO 가이드: 마른 해변 모래는 약 15% 반사합니다. 그늘에서도 반사광에 노출됩니다." },
  ...["pave", "swim", "glass", "cloud"].map((id) => {
    const b = (window.UV_BOOSTERS || []).find((x) => x.id === id) || { icon: "", name: id, note: "" };
    return { id, name: `${b.icon} ${b.name.replace(" (콘크리트 등)", "").replace(" (수영 중)", "")}`, note: b.note };
  }),
];
function initAct() {
  $("#actChips").innerHTML = ACTS.map((a) => `<button type="button" role="radio" aria-checked="${a.id === state.activity}" data-id="${a.id}">${esc(a.name)}</button>`).join("");
  $$("#actChips button").forEach((b) => b.addEventListener("click", () => {
    state.activity = b.dataset.id;
    $$("#actChips button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    renderGuide();
  }));
  $("#envChips").innerHTML = ENVS.map((e) => `<button type="button" aria-pressed="false" data-id="${e.id}">${esc(e.name)}</button>`).join("");
  const B = window.UV_BOOSTERS || [];
  $("#envMore").innerHTML = `<summary>자외선이 강해지는 그 밖의 요인</summary><ul>${B.filter((b) => b.inIndex || b.low || b.id === "alt").map((b) =>
    `<li><b>${b.icon} ${esc(b.name)}</b> — ${esc(b.note.replace("계산에 반영합니다.", "위 '산에 가나요?'에서 고도를 안내합니다."))}${b.inIndex ? " <small>(기상청 예보에 이미 반영)</small>" : ""}</li>`).join("")}</ul>
    <p class="small">출처: ${esc(window.UV_BOOSTER_SRC || "WHO Global Solar UV Index")}. 확인된 보정 수치가 없는 요인은 숫자를 바꾸지 않고 주의사항으로만 안내합니다.</p>`;
  $$("#envChips button").forEach((b) => b.addEventListener("click", () => {
    const on = !state.env.has(b.dataset.id);
    on ? state.env.add(b.dataset.id) : state.env.delete(b.dataset.id);
    b.setAttribute("aria-pressed", String(on));
    renderGuide();
  }));
  $("#mntForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#mntQ").value.trim();
    if (!q) return;
    $("#mntList").innerHTML = '<p class="loading">산림청 산정보 검색 중…</p>';
    try {
      const r = await api(`/api/mountains?q=${encodeURIComponent(q)}`);
      if (!r.items.length) { $("#mntList").innerHTML = `<p class="small">'${esc(q)}' 검색 결과가 없습니다. 산 이름만 넣어 보세요.</p>`; return; }
      $("#mntList").innerHTML = `<div class="mnt-results">${r.items.slice(0, 6).map((m, i) => `<button type="button" data-i="${i}">${esc(m.name.replace("_", " "))} ${num(m.height)}m</button>`).join("")}</div>`;
      $$("#mntList button").forEach((b) => b.addEventListener("click", () => pickMountain(r.items[+b.dataset.i])));
    } catch (err) { $("#mntList").innerHTML = `<p class="err">${esc(err.message)}</p>`; }
  });
}
const OLD_SIDO = { 강원도: "강원특별자치도", 전라북도: "전북특별자치도", 제주도: "제주특별자치도" };
function regionOfAddr(addr) {
  const first = String(addr || "").split(" ")[0];
  const full = OLD_SIDO[first] || first;
  return state.regions.find((r) => r.full === full) || null;
}
async function pickMountain(m) {
  state.mountain = { ...m, name: m.name.replace("_", " "), wx: null };
  const r = regionOfAddr(m.addr); // 산이 있는 시·도의 예보·산불로 바꾸기
  if (r && r.areaNo !== state.areaNo) await selectRegion(r.areaNo, null, true);
  if (state.activity !== "hiking") { state.activity = "hiking"; $$("#actChips button").forEach((x) => x.setAttribute("aria-checked", String(x.dataset.id === "hiking"))); }
  $("#mntList").innerHTML = "";
  renderGuide();
  try {
    state.mountain.wx = await api(`/api/mtweather?q=${encodeURIComponent(m.name)}&addr=${encodeURIComponent(m.addr || "")}`);
    renderGuide();
  } catch (_) { /* 산악기상은 보조 정보 */ }
}
function forecastHours(day) {
  // 자외선지수 3 이상(보통 단계 이상)으로 예보된 3시간 구간
  const slots = state.region.uv.slots.filter((x) => x.time.startsWith(day) && x.uvi >= 3).map((x) => +x.time.slice(11, 13));
  return slots.length ? `${String(Math.min(...slots)).padStart(2, "0")}시~${String(Math.max(...slots) + 3).padStart(2, "0")}시` : null;
}
async function renderGuide() {
  const g = $("#guide");
  if (!state.region) { g.innerHTML = '<p class="loading">불러오는 중…</p>'; return; }
  const s = state.region, u = s.absolute.uvi, lv = levelOf(u);
  const act = ACTS.find((a) => a.id === state.activity);
  const hrs = forecastHours(s.targetDay);
  const elev = state.mountain ? { m: state.mountain.height, src: `${state.mountain.name} 정상 (산림청 산정보)` }
    : state.elevation ? { m: state.elevation.elevation, src: `선택 위치 (${state.elevation.source})` } : null;
  const snowGround = state.weather?.snow?.likelyOnGround;
  const cloudy = /구름많음/.test(state.weather?.sky || "");
  const envs = ENVS.filter((e) => state.env.has(e.id) || (e.id === "snow" && snowGround) || (e.id === "cloud" && cloudy));
  const tips = [...lv.act, ...act.tips];
  const wx = state.mountain?.wx;
  g.innerHTML = `
    <h3>${esc(act.name)} · ${state.mountain ? `${esc(state.mountain.name)} <small>${esc(s.region.full)}</small>` : esc(s.region.full)}</h3>
    <p class="ctx">${s.targetDay === kstToday() ? "오늘" : "내일"} 최대 자외선지수 <b>${u}</b> (${lv.key})${hrs ? ` · 보통 단계 이상 예보: <b>${hrs}</b>` : ""}${state.sun?.transit ? ` · 남중 ${esc(state.sun.transit)}` : ""}</p>
    <ul>${tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    ${elev ? `<div class="info">고도 <b>${num(elev.m)}m</b> — ${esc(elev.src)}. 고도가 높을수록 공기층이 얇아 자외선이 강해질 수 있습니다. 기상청 지수에 고도 영향이 반영돼 있는지 확인되지 않아, 숫자를 보정하지 않고 주의사항으로만 안내합니다.</div>` : ""}
    ${wx && wx.items?.length ? `<div class="info">산 현재 날씨 (${wx.match === "name" ? "같은 산" : "같은 시·군"} 산악기상 관측소, ${esc(wx.tm)}): ${wx.items.slice(0, 2).map((x) => `${esc(x.name)} ${x.ta ?? "–"}°C·바람 ${x.ws ?? "–"}m/s`).join(" / ")}</div>` : ""}
    ${envs.map((e) => `<div class="warn">${e.id === "snow" && snowGround && !state.env.has("snow") ? "<b>기상청 단기예보상 눈이 쌓였을 수 있습니다.</b> " : ""}${e.id === "cloud" && cloudy && !state.env.has("cloud") ? `<b>오늘 하늘: ${esc(state.weather.sky)}.</b> ` : ""}${esc(e.note)}${e.refl ? " 반사율은 계산에 넣지 않았습니다." : ""}</div>`).join("")}
    <div id="fireBox"></div>
    <div id="seaBox"></div>
    <div id="farmBox"></div>
    <p class="src">출처: 기상청 자외선지수 대응요령, ${esc(window.WHO_GUIDE_NAME || "WHO Global Solar UV Index")}</p>`;
  renderGuideExtras();
  if (state.activity === "hiking") {
    const areaNo = state.areaNo;
    try {
      const f = await api(`/api/fires?areaNo=${areaNo}`);
      if (state.activity === "hiking" && state.areaNo === areaNo && $("#fireBox")) {
        $("#fireBox").innerHTML = `<div class="warn">${esc(f.region)} 최근 1년 산불 <b>${f.count}건</b>${f.recent[0] ? ` (최근 ${f.recent[0].date} ${esc(f.recent[0].gungu)})` : ""}. 산에서는 화기 사용·흡연이 금지됩니다. <small>산림청 산불발생통계</small></div>`;
      }
    } catch (_) { /* 보조 정보 */ }
  }
}

// 물놀이: 가까운 해수욕장 바다 상태 / 야외 근로: 시·군 농업주산지 날씨
async function renderGuideExtras() {
  const areaNo = state.areaNo, act = state.activity;
  if (act === "water" && $("#seaBox")) {
    const p = state.point || state.region?.region;
    try {
      const b = await api(`/api/beach?lat=${(+p.lat).toFixed(4)}&lon=${(+p.lon).toFixed(4)}`);
      if (state.activity !== "water" || !$("#seaBox")) return;
      const f = b.fcst || {};
      $("#seaBox").innerHTML = `<div class="info">가까운 해수욕장 예보 지점(${b.num}번, 약 ${b.km}km): 수온 <b>${b.waterTemp ?? "–"}°C</b> · 파고 <b>${b.wave ?? "–"}m</b> · 오늘 최고기온 ${f.tmpMax ?? "–"}°C · 최대 풍속 ${f.windMax ?? "–"}m/s.
        물속에 있어도 자외선은 닿으니 물에서 나온 뒤 차단제를 다시 바르세요.${b.km > 30 ? " 가까운 해수욕장이 멀어 참고용입니다." : ""} <small>기상청 전국 해수욕장 날씨 (API가 이름을 주지 않아 번호로 표시)</small></div>`;
    } catch (_) { /* 보조 정보 */ }
  }
  if (act === "worker" && $("#farmBox")) {
    try {
      const sg = await api(`/api/sigungu?areaNo=${areaNo}`);
      if (state.activity !== "worker" || state.areaNo !== areaNo || !$("#farmBox")) return;
      const items = sg.items.filter((x) => !/\S+시 \S+구$/.test(x.name));
      $("#farmBox").innerHTML = `<div class="info">농사일이라면 — 시·군·구 <select id="farmSel" aria-label="시·군·구">${items.map((x) => `<option value="${x.code}">${esc(x.name)}</option>`).join("")}</select>
        <span id="farmOut"></span> <small>법정동코드(행정안전부) · 작물별 농업주산지 상세날씨(기상청)</small></div>`;
      const load = async (code) => {
        $("#farmOut").textContent = " 불러오는 중…";
        try {
          const f = await api(`/api/farmwx?areaId=${code}`);
          if ($("#farmSel")?.value !== code) return;
          $("#farmOut").innerHTML = f.isMainArea
            ? ` 어제 최고 <b>${f.taMax ?? "–"}°C</b>·습도 ${f.rhm ?? "–"}%·강수 ${f.rain ?? "–"}mm · 주산지 작물: ${f.crops.slice(0, 5).map(esc).join(", ")}${f.crops.length > 5 ? " 외" : ""}. 밭일은 한낮에 오래 밖에 있어 누적 노출이 커집니다.`
            : " 이 시·군·구는 농업주산지 상세날씨 대상이 아닙니다.";
        } catch (e) { $("#farmOut").textContent = ` (${e.message})`; }
      };
      $("#farmSel").addEventListener("change", (e) => load(e.target.value));
      if (items[0]) load(items[0].code);
    } catch (_) { /* 보조 정보 */ }
  }
}

// ------------------------------------------------------------------ 6. 누적 노출량 SED
function initSed() {
  const opts = (sel) => Array.from({ length: 15 }, (_, i) => i + 6).map((h) => `<option value="${h}">${String(h).padStart(2, "0")}시</option>`).join("");
  $("#sedFrom").innerHTML = opts(); $("#sedTo").innerHTML = opts();
  $("#sedFrom").value = "10"; $("#sedTo").value = "16";
  ["#sedFrom", "#sedTo"].forEach((s) => $(s).addEventListener("change", renderSed));
  $("#sedTable").innerHTML = "<tr><th>자외선지수</th><th>1 SED까지</th><th>단계</th></tr>" +
    Array.from({ length: 11 }, (_, i) => i + 1).map((u) => `<tr data-u="${u}"><td>${u}</td><td>${fmt(66.67 / u, 0)}분</td><td>${levelOf(u).key}</td></tr>`).join("");
}
function uviAt(day, h) {
  const slot = state.region.uv.slots.filter((x) => x.time.startsWith(day)).find((x) => { const s = +x.time.slice(11, 13); return h >= s && h < s + 3; });
  return slot ? slot.uvi : null;
}
function renderSed() {
  if (!state.region) return;
  let h0 = +$("#sedFrom").value, h1 = +$("#sedTo").value;
  if (h1 <= h0) { h1 = Math.min(20, h0 + 1); $("#sedTo").value = h1; }
  const day = state.region.targetDay;
  const pts = [{ h: h0, sed: 0, u: null }];
  let sed = 0, missing = 0, oneAt = null;
  for (let h = h0; h < h1; h++) {
    const u = uviAt(day, h);
    if (u == null) missing++;
    const add = ((u ?? 0) * 60) / 66.67;
    if (oneAt == null && sed + add >= 1 && u) oneAt = h + (1 - sed) / (u / 66.67) / 60;
    sed += add;
    pts.push({ h: h + 1, sed, u });
  }
  const svg = $("#sedChart"), fig = svg.parentNode, tip = $("#sedTip");
  svg.innerHTML = "";
  const W = 640, H = 280, L = 46, R = 20, T = 20, B = 40;
  const maxS = Math.max(1, Math.ceil(sed));
  const x = (h) => L + ((h - h0) / (h1 - h0)) * (W - L - R);
  const y = (v) => H - B - (v / maxS) * (H - B - T);
  for (let k = 0; k <= maxS; k += Math.max(1, Math.ceil(maxS / 5))) {
    el("line", { x1: L, x2: W - R, y1: y(k), y2: y(k), stroke: "#E6E8F1" }, svg);
    txt(svg, L - 8, y(k) + 4, `${k}`, { "text-anchor": "end" });
  }
  txt(svg, L - 8, T - 6, "SED", { "text-anchor": "end" });
  for (let h = h0; h <= h1; h++) txt(svg, x(h), H - B + 20, `${h}시`, { "text-anchor": "middle" });
  el("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${x(p.h).toFixed(1)},${y(p.sed).toFixed(1)}`).join(""), fill: "none", stroke: "#4B35C9", "stroke-width": 2.5, "stroke-linejoin": "round" }, svg);
  const end = pts[pts.length - 1];
  el("circle", { cx: x(end.h), cy: y(end.sed), r: 5, fill: "#4B35C9", stroke: "#fff", "stroke-width": 2 }, svg);
  txt(svg, x(end.h) - 8, y(end.sed) - 10, `${fmt(end.sed, 1)} SED`, { "text-anchor": "end", style: "font-size:14px;font-weight:700;fill:#1C1838" });
  // 십자선 + 툴팁
  const cross = el("line", { y1: T, y2: H - B, stroke: "#1C1838", "stroke-width": 1, visibility: "hidden" }, svg);
  const hit = el("rect", { x: L, y: T, width: W - L - R, height: H - B - T, fill: "transparent" }, svg);
  hit.addEventListener("mousemove", (e) => {
    const r = svg.getBoundingClientRect();
    const hh = h0 + ((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (h1 - h0);
    const p = pts.reduce((a, b) => (Math.abs(b.h - hh) < Math.abs(a.h - hh) ? b : a));
    cross.setAttribute("x1", x(p.h)); cross.setAttribute("x2", x(p.h)); cross.setAttribute("visibility", "visible");
    showTip(tip, fig, e, `${p.h}시까지 ${fmt(p.sed, 2)} SED${p.u != null ? ` · 직전 1시간 지수 ${p.u}` : ""}`);
  });
  hit.addEventListener("mouseleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
  const oneTxt = oneAt == null ? "도달 안 함" : `${Math.floor(oneAt)}시 ${String(Math.round((oneAt % 1) * 60)).padStart(2, "0")}분`;
  $("#sedResult").innerHTML = `
    <div><b>${fmt(sed, 1)}</b><span>${h0}~${h1}시 예상 누적 SED</span></div>
    <div><b>${oneTxt}</b><span>1 SED가 되는 예상 시각</span></div>`;
  $("#sedCap").textContent = `${state.region.region.full} ${day} 기상청 3시간 간격 예보값을 그 3시간 동안 같다고 가정해 1시간씩 더했습니다${missing ? ` (예보 없는 ${missing}시간은 0으로 계산)` : ""}.`;
  const maxU = state.region.absolute.uvi;
  $$("#sedTable tr[data-u]").forEach((tr) => tr.classList.toggle("now", +tr.dataset.u === maxU));
}

// ------------------------------------------------------------------ 7. 건강영향과 진료 현황
const DZ = [["C44", "기타 피부암"], ["C43", "악성 흑색종"], ["L55", "일광화상"], ["L57", "만성 자외선 피부변화"], ["H25", "노년백내장"], ["H110", "군날개"]];
async function loadChronic() {
  const box = $("#chronic");
  if (!box) return;
  try {
    const k = await api("/api/knhanes");
    if (!k.items.length) return;
    box.innerHTML = `<h3 class="sub">자외선 걱정에 야외활동을 끊지는 마세요</h3>
      <p class="small">성인 만성질환 유병률(${esc(k.items[0].year)}년): ${k.items.map((x) => `${esc(x.name)} <b>${x.all ?? "–"}%</b>`).join(" · ")}.
      만성질환 관리에는 꾸준한 신체활동이 권장됩니다(WHO 신체활동 지침). 자외선이 강한 한낮을 피해 아침·저녁에 활동하고, 낮에는 모자·차단제를 챙기세요.
      이 통계는 자외선과 이 질환들의 관련을 보여 주는 자료가 아닙니다. <span class="muted">출처: ${esc(k.source)}</span></p>`;
  } catch (_) { /* 보조 정보 */ }
}
function initHealth() {
  loadChronic();
  $("#dzChips").innerHTML = DZ.map(([c, n]) => `<button type="button" role="radio" aria-checked="${c === state.disease}" data-c="${c}">${esc(n)}</button>`).join("");
  $$("#dzChips button").forEach((b) => b.addEventListener("click", () => {
    state.disease = b.dataset.c;
    $$("#dzChips button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    loadAge();
  }));
  loadAge();
}
function renderEffects() {
  const u = state.region.absolute.uvi, lv = levelOf(u);
  $("#effects").innerHTML = `<p><b class="lv"><i style="background:${lv.color}"></i>${lv.key}</b> 단계 (${esc(state.region.region.full)} 최대 ${u})</p>` +
    [["피부", lv.skin], ["눈", lv.eye], ["오래 반복되면", lv.longTerm]].map(([h, t]) => `<div class="effect"><h4>${h}</h4><p>${esc(t)}</p></div>`).join("") +
    '<p class="small">출처: 기상청 자외선지수 대응요령, WHO Global Solar UV Index (2002)</p>';
}
let ageSeq = 0;
let regionSeq = 0;
async function loadRegionChart() {
  const my = ++regionSeq, code = state.disease, areaNo = state.areaNo;
  const svg = $("#regionChart");
  if (!svg) return;
  svg.innerHTML = "";
  txt(svg, 320, 40, "건강보험심사평가원 자료 불러오는 중…", { "text-anchor": "middle", style: "font-size:15px" });
  let d;
  try { d = await api(`/api/disease/area?code=${code}`); }
  catch (e) { if (my === regionSeq) { svg.innerHTML = ""; txt(svg, 320, 40, `자료를 받지 못했습니다: ${e.message}`, { "text-anchor": "middle", style: "font-size:14px;fill:#C0392B" }); } return; }
  if (my !== regionSeq) return;
  svg.innerHTML = "";
  const rows = d.regions.filter((x) => x.per100k != null).sort((a, b) => b.per100k - a.per100k);
  const fig = svg.parentNode, tip = $("#regionTip");
  const W = 640, L = 52, R = 56, T = 10, rh = 22, H = T + rows.length * rh + 30;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const maxV = Math.max(...rows.map((x) => x.per100k), d.national.per100k || 0) || 1;
  const x = (v) => L + (v / maxV) * (W - L - R);
  rows.forEach((r, i) => {
    const yy = T + i * rh, sel = r.areaNo === areaNo;
    const g = el("g", { style: "cursor:pointer" }, svg);
    txt(g, L - 8, yy + 15, r.name, { "text-anchor": "end", style: `font-size:13px;${sel ? "font-weight:800;fill:#1C1838" : ""}` });
    el("rect", { x: L, y: yy + 4, width: Math.max(2, x(r.per100k) - L), height: rh - 8, rx: 4, fill: sel ? "#E8833A" : "#8C88A8" }, g);
    txt(g, x(r.per100k) + 6, yy + 15, fmt(r.per100k, 1), { style: `font-size:12.5px;${sel ? "font-weight:800;fill:#1C1838" : ""}` });
    const hit = el("rect", { x: 0, y: yy, width: W, height: rh, fill: "transparent" }, g);
    hit.addEventListener("mousemove", (e) => showTip(tip, fig, e, `${esc(r.name)}: 10만 명당 ${fmt(r.per100k, 1)}명 · 진료 ${num(r.patients)}명 · 인구 ${num(r.population)}명 (누르면 이 지역 선택)`));
    hit.addEventListener("mouseleave", () => { tip.hidden = true; });
    hit.addEventListener("click", () => { tip.hidden = true; selectRegion(r.areaNo); });
  });
  if (d.national.per100k) {
    const nx = x(d.national.per100k);
    el("line", { x1: nx, x2: nx, y1: T, y2: T + rows.length * rh, stroke: "#1C1838", "stroke-width": 1.5, "stroke-dasharray": "4 4" }, svg);
    txt(svg, nx, T + rows.length * rh + 18, `전국 평균 ${fmt(d.national.per100k, 1)}`, { "text-anchor": "middle", style: "font-size:12.5px;font-weight:700" });
  }
  const rank = rows.findIndex((r) => r.areaNo === areaNo) + 1;
  const sel = rows[rank - 1];
  $("#regionCap").textContent = `${d.name} — 시·도별 인구 10만 명당 진료인원 (${d.year}년)${sel ? ` · ${sel.name}은(는) 17곳 중 ${rank}위` : ""} · 막대를 누르면 그 지역으로 바뀝니다`;
}
async function loadAge() {
  loadRegionChart();
  const my = ++ageSeq, code = state.disease;
  const svg = $("#ageChart");
  svg.innerHTML = "";
  txt(svg, 320, 160, "건강보험심사평가원 자료 불러오는 중… (최대 20초)", { "text-anchor": "middle", style: "font-size:15px" });
  let d;
  try { d = await api(`/api/disease/agerate?code=${code}`); }
  catch (e) { if (my === ageSeq) { svg.innerHTML = ""; txt(svg, 320, 160, `자료를 받지 못했습니다: ${e.message}`, { "text-anchor": "middle", style: "font-size:14px;fill:#C0392B" }); } return; }
  if (my !== ageSeq) return;
  svg.innerHTML = "";
  const fig = svg.parentNode, tip = $("#ageTip");
  const W = 640, H = 320, L = 50, R = 12, T = 24, B = 44;
  const g = d.groups.filter((x) => x.per100k != null);
  const maxV = Math.max(...g.map((x) => x.per100k)) * 1.12 || 1;
  const bw = (W - L - R) / g.length;
  const y = (v) => H - B - (v / maxV) * (H - B - T);
  [0, maxV / 2, maxV].forEach((v) => { el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "#E6E8F1" }, svg); txt(svg, L - 8, y(v) + 4, fmt(v, v < 10 ? 1 : 0), { "text-anchor": "end" }); });
  const top = g.reduce((a, b) => (b.per100k > a.per100k ? b : a));
  g.forEach((x, i) => {
    const bx = L + i * bw + 4, w = bw - 8;
    const gg = el("g", {}, svg);
    el("rect", { x: bx, y: y(x.per100k), width: w, height: H - B - y(x.per100k), rx: 4, fill: "#4B35C9" }, gg);
    txt(svg, bx + w / 2, H - B + 18, x.label.replace("세", ""), { "text-anchor": "middle" });
    if (x === top) txt(svg, bx + w / 2, y(x.per100k) - 8, fmt(x.per100k, x.per100k < 10 ? 1 : 0), { "text-anchor": "middle", style: "font-size:13px;font-weight:700;fill:#1C1838" });
    const hit = el("rect", { x: bx - 4, y: T, width: bw, height: H - B - T, fill: "transparent" }, gg);
    hit.addEventListener("mousemove", (e) => showTip(tip, fig, e, `${esc(x.label)}: 10만 명당 ${fmt(x.per100k, 1)}명 · 진료인원 ${num(x.patients)}명 (남 ${num(x.m)}, 여 ${num(x.f)})`));
    hit.addEventListener("mouseleave", () => { tip.hidden = true; });
  });
  txt(svg, L, H - 6, "연령대(세)", {});
  $("#ageCap").textContent = `${d.name} — 연령대별 인구 10만 명당 진료인원 (${d.year}년)`;
  $("#ageSrc").textContent = `출처: 건강보험심사평가원 질병정보서비스(${d.year}년 진료인원) ÷ 행정안전부 주민등록 인구(${String(d.popYm || "").slice(0, 4)}년 ${String(d.popYm || "").slice(4)}월). 막대에 마우스를 올리면 남녀 진료인원이 보입니다.`;
}

// ------------------------------------------------------------------ 발표용 키보드 이동·진행 표시
function setupNav() {
  const ids = ["top", ...$$(".step").map((s) => s.id)];
  const links = $$("#railList a");
  const io = new IntersectionObserver((ents) => {
    ents.forEach((e) => {
      if (e.isIntersecting) links.forEach((a) => a.setAttribute("aria-current", String(a.getAttribute("href") === "#" + e.target.id)));
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  ids.forEach((id) => io.observe(document.getElementById(id)));
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    const next = ["ArrowDown", "PageDown", "ArrowRight"].includes(e.key), prev = ["ArrowUp", "PageUp", "ArrowLeft"].includes(e.key);
    if (!next && !prev) return;
    if (e.target.closest("#map")) return; // 지도 안에서는 지도 이동
    e.preventDefault();
    const tops = ids.map((id) => document.getElementById(id).getBoundingClientRect().top);
    let i = tops.findIndex((t) => t > 8);
    if (i === -1) i = ids.length;
    const cur = i - 1;
    const to = next ? Math.min(ids.length - 1, cur + 1) : Math.max(0, tops[cur] < -8 ? cur : cur - 1);
    document.getElementById(ids[to]).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
}
