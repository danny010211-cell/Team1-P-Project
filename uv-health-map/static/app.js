// 자외선 건강지도 - 화면 로직
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const api = async (path) => {
  const r = await fetch(path);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j;
};

const state = {
  layer: "absolute",
  overview: [],          // 17개 시도 요약
  selected: null,        // /api/region 결과
  point: null,           // {lat, lon}
  weather: null,
  activity: "daily",
  disease: "L55",
  diseaseArea: {},       // code -> /api/disease/area 결과
  levelView: null,
};

const levelOf = (uvi) => UV_LEVELS.find((l) => uvi >= l.min && uvi <= l.max) || UV_LEVELS[0];
const ANO_COLORS = { very_low: "#2f6bb0", low: "#7fa7d6", normal: "#9aa3ad", high: "#f08a5d", very_high: "#c0392b" };

// ------------------------------------------------------------------ 지도
const map = L.map("map", { zoomControl: true, minZoom: 6, maxZoom: 16 }).setView([36.2, 127.8], 7);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', className: "base-tiles",
}).addTo(map);
const regionLayer = L.layerGroup().addTo(map);
const dermLayer = L.layerGroup().addTo(map);
let hereMarker = null;

function regionPinHtml(item) {
  const r = item.region;
  if (item.error) return { html: `<div class="uv-pin err"><span class="v">-</span><small>${r.name}</small></div>` };
  if (state.layer === "absolute") {
    const v = item.absolute.uvi;
    return { color: levelOf(v).color, html: v, sub: r.name };
  }
  if (state.layer === "anomaly") {
    const a = item.anomaly;
    if (!a) return { color: "#aab0b7", html: "-", sub: r.name };
    return { color: ANO_COLORS[a.key], html: (a.diff > 0 ? "+" : "") + a.diff, sub: r.name };
  }
  const dz = state.diseaseArea[state.disease];
  const row = dz && dz.regions.find((x) => x.areaNo === r.areaNo);
  if (!row || row.per100k == null) return { color: "#aab0b7", html: "-", sub: r.name };
  return { color: diseaseColor(row.per100k, dz), html: fmtShort(row.per100k), sub: r.name };
}

function fmtShort(v) { return v >= 100 ? Math.round(v) : v.toFixed(1); }

function diseaseColor(v, dz) {
  const vals = dz.regions.map((x) => x.per100k).filter((x) => x != null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
  // 연한 주황 → 진한 적갈색
  const a = [244, 190, 140], b = [140, 40, 30];
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * t));
  return `rgb(${c.join(",")})`;
}

function drawRegions() {
  regionLayer.clearLayers();
  state.overview.forEach((item) => {
    const p = regionPinHtml(item);
    const sel = state.selected && state.selected.region.areaNo === item.region.areaNo ? " sel" : "";
    const fb = item.fallbackFrom && state.layer !== "disease" ? "*" : "";
    const html = p.color
      ? `<div class="uv-pin${sel}" style="background:${p.color}"><span class="v">${p.html}${fb}</span><small>${esc(p.sub)}</small></div>`
      : p.html;
    const m = L.marker([item.region.lat, item.region.lon], {
      icon: L.divIcon({ className: "", html, iconSize: [52, 52], iconAnchor: [26, 26] }),
      title: item.region.full,
    });
    m.on("click", (e) => { L.DomEvent.stopPropagation(e); selectPoint(item.region.lat, item.region.lon, item.region.areaNo); });
    m.addTo(regionLayer);
  });
  drawLegend();
}

function drawLegend() {
  let h = "";
  if (state.layer === "absolute") {
    h = "<b>오늘 최대 자외선지수 (기상청 단계)</b>" + UV_LEVELS.map((l) =>
      `<div class="sw"><i style="background:${l.color}"></i>${l.key} (${l.min}${l.max < 99 ? "–" + l.max : "+"})</div>`).join("") +
      (state.overview.some((x) => x.fallbackFrom) ? '<div class="note">* 기상청 자료 결측 → 인접 시·도 값으로 대체</div>' : "");
  } else if (state.layer === "anomaly") {
    const prov = state.overview.find((x) => x.anomaly)?.anomaly?.source === "provisional";
    h = "<b>평년 대비 차이 (지수)</b>" + [["very_high", "이례적으로 높음 (z≥2)"], ["high", "평년보다 높음"], ["normal", "평년 수준"],
      ["low", "평년보다 낮음"], ["very_low", "이례적으로 낮음 (z≤-2)"]].map(([k, t]) =>
      `<div class="sw"><i style="background:${ANO_COLORS[k]}"></i>${t}</div>`).join("") +
      (prov ? `<div class="note">현재 임시 평년값 사용 중 (관측자료로 교체 예정)</div>` : "");
  } else {
    const dz = state.diseaseArea[state.disease];
    h = `<b>${esc(DISEASE_INFO[state.disease].short)} 진료인원<br>인구 10만 명당 ${dz ? "(" + dz.year + "년)" : ""}</b>` +
      `<div class="sw"><i style="background:rgb(244,190,140)"></i>적음</div><div class="sw"><i style="background:rgb(140,40,30)"></i>많음</div>` +
      `<div class="note">건강보험심사평가원 질병정보 · 인구는 근사값</div>`;
  }
  $("#legend").innerHTML = h;
}

map.on("click", (e) => selectPoint(e.latlng.lat, e.latlng.lng));

document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", async () => {
  document.querySelectorAll(".seg button").forEach((x) => x.classList.toggle("on", x === b));
  state.layer = b.dataset.layer;
  if (state.layer === "disease") await loadDiseaseArea(state.disease);
  drawRegions();
}));

$("#locateBtn").addEventListener("click", () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((p) => {
    map.setView([p.coords.latitude, p.coords.longitude], 10);
    selectPoint(p.coords.latitude, p.coords.longitude);
  }, () => alert("위치를 가져오지 못했습니다."));
});

// ------------------------------------------------------------------ 위치 선택
async function selectPoint(lat, lon, areaNo) {
  state.point = { lat, lon };
  if (hereMarker) hereMarker.remove();
  hereMarker = L.marker([lat, lon], { icon: L.divIcon({ className: "", html: '<div class="here-pin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false }).addTo(map);
  dermLayer.clearLayers();
  $("#dermList").innerHTML = "";

  const region = areaNo ? state.overview.find((x) => x.region.areaNo === areaNo) : null;
  try {
    state.selected = region && !region.error ? region
      : await api(`/api/region?${areaNo ? "areaNo=" + areaNo : `lat=${lat}&lon=${lon}`}`);
  } catch (e) {
    $("#placeName").textContent = "자료를 불러오지 못했습니다";
    $("#placeSub").innerHTML = `<span class="err-msg">${esc(e.message)}</span>`;
    return;
  }
  state.levelView = null;
  drawRegions();
  renderPlace();
  renderEnv();
  renderActivity();
  renderHealth();

  $("#wxBox").innerHTML = '<span class="loading">날씨 확인 중…</span>';
  try {
    state.weather = await api(`/api/weather?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`);
  } catch (e) {
    state.weather = null;
  }
  renderPlace();
  renderSnow();
  // 눈이 쌓였을 가능성이 높으면 활동 안내의 '눈 위' 보정을 자동으로 켬
  if (state.weather?.snow?.likelyOnGround) $("#envSnow").checked = true;
  renderActivity();
}

function renderPlace() {
  const s = state.selected;
  const r = s.region;
  const isPoint = state.point && (Math.abs(state.point.lat - r.lat) > 0.01 || Math.abs(state.point.lon - r.lon) > 0.01);
  $("#placeName").textContent = isPoint ? `${r.full} 내 선택 지점` : r.full;
  const day = s.targetDay === todayStr() ? "오늘" : "내일";
  $("#placeSub").innerHTML = `${day}(${s.targetDay.slice(5).replace("-", "/")}) 기준 · 자외선 발표 ${s.uv.issued.slice(5, 13).replace("T", " ").replace("-", "/")}시` +
    (s.fallbackFrom ? `<br><span class="badge">기상청 결측 → 인접 ${esc(s.fallbackFrom)} 자료로 대체</span>` : "");
  const w = state.weather;
  $("#wxBox").innerHTML = w
    ? `<b>${w.tmpMax != null ? Math.round(w.tmpMax) + "°" : "-"}</b> / ${w.tmpMin != null ? Math.round(w.tmpMin) + "°" : "-"}<br>${esc(w.sky)}${w.pty && w.pty !== "없음" ? " · " + esc(w.pty) : ""}`
    : "";
}

function todayStr() {
  const d = new Date(Date.now() + 9 * 3600e3);
  return d.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ 핵심 기능 1: 환경 분석 및 이상 탐지
function renderEnv() {
  const s = state.selected;
  const v = s.absolute.uvi;
  const lv = levelOf(v);
  $("#absCard").innerHTML = `
    <span class="bar" style="background:${lv.color}"></span>
    <div class="lbl">① 절대 위험도</div>
    <div class="big">${v}<small>/ 11+</small></div>
    <span class="chip" style="background:${lv.color}">${lv.key}</span>
    <div class="sub">${esc(lv.now)}</div>`;

  const a = s.anomaly;
  if (!a) {
    $("#anoCard").innerHTML = `<div class="lbl">② 평년 대비</div><div class="sub">평년값 자료 없음</div>`;
    $("#anoDetail").innerHTML = "";
  } else {
    const prov = a.source === "provisional" ? '<span class="badge">임시 평년값</span>' : "";
    const pos = Math.max(0, Math.min(100, ((a.z + 3) / 6) * 100));
    $("#anoCard").innerHTML = `
      <span class="bar" style="background:${ANO_COLORS[a.key]}"></span>
      <div class="lbl">② 평년 대비 ${prov}</div>
      <div class="big" style="color:${ANO_COLORS[a.key]}">${a.diff > 0 ? "+" : ""}${a.diff}</div>
      <span class="chip" style="background:${ANO_COLORS[a.key]}">${a.label}</span>
      <div class="sub">${a.month}월 평년 ${a.normal.mean} · ${a.percentile >= 50 ? `상위 ${Math.max(1, 100 - a.percentile).toFixed(0)}%` : `하위 ${Math.max(1, a.percentile).toFixed(0)}%`} 수준</div>`;
    $("#anoDetail").innerHTML = `
      <div class="zscale"><span class="mk" style="left:${pos}%"></span></div>
      <div class="zticks"><span>-3σ 이례적 낮음</span><span>평년</span><span>+3σ 이례적 높음</span></div>
      <ol class="steps">
        <li>입력: 기상청 오늘 예보 일최대 자외선지수 <code>${v}</code></li>
        <li>평년값(${esc(s.region.name)}·${a.month}월): 평균 <code>${a.normal.mean}</code>, 표준편차 <code>${a.normal.sd}</code>, 90백분위 <code>${a.normal.p90}</code></li>
        <li>표준점수 z = (${v} − ${a.normal.mean}) ÷ ${a.normal.sd} = <code>${a.z}</code></li>
        <li>판정: |z|&lt;1 평년 수준, 1≤|z|&lt;2 평년보다 높음/낮음, |z|≥2 이례적 → <b>${a.label}</b></li>
      </ol>
      ${a.source === "provisional" ? '<p class="src">현재 평년값은 시연용 임시값입니다. 기상자료개방포털 자외선 관측자료로 <code>tools/build_normals.py</code>를 실행하면 실제 값으로 바뀝니다.</p>' : ""}`;
  }
  renderHourly();
  renderSnow();
}

function renderHourly() {
  const slots = state.selected.uv.slots.filter((x) => {
    const h = +x.time.slice(11, 13);
    return h >= 6 && h <= 18;
  }).slice(0, 10);
  if (!slots.length) { $("#hourly").innerHTML = '<div class="loading">예보 자료 없음</div>'; return; }
  const max = Math.max(8, ...slots.map((s) => s.uvi));
  let prevDay = "";
  const bars = slots.map((s) => {
    const day = s.time.slice(0, 10);
    const sep = prevDay && prevDay !== day ? " day-sep" : "";
    prevDay = day;
    const lv = levelOf(s.uvi);
    return `<div class="h${sep}" title="${s.time.replace("T", " ")} · ${s.uvi} (${lv.key})">
      <span class="v">${s.uvi}</span>
      <i style="height:${(s.uvi / max) * 85 + 2}%;background:${lv.color}"></i>
      <span>${day === todayStr() ? "" : "내일 "}${+s.time.slice(11, 13)}시</span></div>`;
  }).join("");
  $("#hourly").innerHTML = `<div class="hours">${bars}</div>
    <div class="hours-cap"><span>3시간 간격 · 기상청 생활기상지수</span><span>내일 최대 ${state.selected.uv.tomorrowMax ?? "-"}</span></div>`;
}

function renderSnow() {
  const w = state.weather;
  const el = $("#snowCard");
  if (!w) { el.innerHTML = '<h3>적설·반사 환경</h3><div class="loading">날씨 자료 확인 중…</div>'; return; }
  const s = w.snow;
  const v = state.selected.absolute.uvi;
  const est = Math.round(v * 1.8 * 10) / 10;
  el.innerHTML = s.likelyOnGround
    ? `<h3>적설·반사 환경</h3>
       <p><span class="flag">눈 반사 주의</span> · 어제부터 예보된 신적설 ${s.recentCm}cm${s.todayCm ? `, 오늘 ${s.todayCm}cm` : ""}</p>
       <p>새로 내린 눈은 자외선을 <b>최대 80%</b> 반사합니다. 지수 ${v}이라도 눈 위에서는 위아래로 받는 양이 <b>최대 약 ${est}</b> 수준까지 늘 수 있습니다.
       겨울에도 선글라스·고글과 얼굴 아래쪽 차단제가 필요합니다.</p>
       <p class="src">근거: <a href="${WHO_GUIDE}" target="_blank" rel="noopener">${WHO_GUIDE_NAME}</a> · 적설: 기상청 단기예보(신적설)</p>`
    : `<h3>적설·반사 환경</h3>
       <p>최근 예보된 적설이 없습니다 (어제~오늘 신적설 ${s.recentCm}cm).</p>
       <p class="src">눈이 쌓인 곳, 모래사장, 물가에서는 반사광 때문에 실제 노출이 지수보다 커집니다. ② 활동 맞춤 안내에서 환경을 직접 선택할 수 있습니다.</p>`;
}

// ------------------------------------------------------------------ 핵심 기능 2: 활동·기상환경별 맞춤 안내
function initActivity() {
  $("#actChips").innerHTML = ACTIVITIES.map((a) => `<button data-id="${a.id}">${a.name}</button>`).join("");
  const opts = Array.from({ length: 15 }, (_, i) => i + 6).map((h) => `<option value="${h}">${h}시</option>`).join("");
  $("#hStart").innerHTML = opts;
  $("#hEnd").innerHTML = opts;
  $("#actChips").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    setActivity(b.dataset.id);
  });
  ["#hStart", "#hEnd", "#envSnow", "#envSand", "#envWater"].forEach((s) => $(s).addEventListener("change", renderActivity));
  $("#envAlt").addEventListener("input", () => { $("#altOut").textContent = $("#envAlt").value + " m"; renderActivity(); });
  setActivity("daily");
}

function setActivity(id) {
  state.activity = id;
  const a = ACTIVITIES.find((x) => x.id === id);
  document.querySelectorAll("#actChips button").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
  $("#hStart").value = a.hours[0];
  $("#hEnd").value = a.hours[1];
  $("#envSnow").checked = !!a.env.snow || !!state.weather?.snow?.likelyOnGround;
  $("#envSand").checked = !!a.env.sand;
  $("#envWater").checked = !!a.env.water;
  $("#envAlt").value = a.env.altitude || 0;
  $("#altOut").textContent = $("#envAlt").value + " m";
  renderActivity();
}

function renderActivity() {
  const s = state.selected;
  if (!s) return;
  const a = ACTIVITIES.find((x) => x.id === state.activity);
  let h0 = +$("#hStart").value, h1 = +$("#hEnd").value;
  if (h1 < h0) [h0, h1] = [h1, h0];
  // 활동 시간과 겹치는 3시간 구간(예보 시각 t ~ t+3)
  const inWin = s.uv.slots.filter((x) => x.time.startsWith(s.targetDay)).filter((x) => {
    const h = +x.time.slice(11, 13);
    return h + 3 > h0 && h <= h1;
  });
  const base = inWin.length ? Math.max(...inWin.map((x) => x.uvi)) : s.absolute.uvi;
  const peak = inWin.find((x) => x.uvi === base);

  const F = ENV_FACTORS;
  const reasons = [];
  let refl = 0;
  if ($("#envSnow").checked) { refl += F.snow.add; reasons.push(`${F.snow.label} +${F.snow.add * 100}%`); }
  if ($("#envSand").checked) { refl += F.sand.add; reasons.push(`${F.sand.label} +${F.sand.add * 100}%`); }
  if ($("#envWater").checked) { refl += F.water.add; reasons.push(`${F.water.label} +${F.water.add * 100}%`); }
  const alt = +$("#envAlt").value;
  const altF = 1 + (alt / 1000) * F.altitudePer1000;
  if (alt) reasons.push(`고도 ${alt}m +${Math.round((altF - 1) * 100)}%`);
  const mult = (1 + refl) * altF;
  const adj = Math.round(base * mult * 10) / 10;
  const lvB = levelOf(base), lvA = levelOf(Math.round(adj));

  $("#actResult").innerHTML = `
    <div class="headline">${esc(a.name)} · ${h0}시~${h1}시 · ${esc(a.focus)}</div>
    <div class="nums">
      <div class="num"><div class="k">예보 최대 지수</div><div class="n" style="color:${lvB.color}">${base}</div><div class="k">${lvB.key}${peak ? ` · ${+peak.time.slice(11, 13)}시경` : ""}</div></div>
      <div class="arrow">→</div>
      <div class="num"><div class="k">환경 반영 추정 노출</div><div class="n" style="color:${lvA.color}">${adj}</div><div class="k">${lvA.key} 수준 · ×${mult.toFixed(2)}</div></div>
    </div>
    <div class="why">${reasons.length ? "반영 요인: " + reasons.join(", ") : "추가 노출 요인 없음 (위에서 눈·모래·물가·고도를 선택할 수 있음)"}.
    WHO 가이드의 반사율·고도 수치를 곱한 <b>참고용 추정치</b>이며 공식 예보값이 아닙니다.</div>`;

  const tips = [...a.tips];
  if (lvA.key !== "낮음") tips.unshift(...lvA.act.slice(0, 2));
  $("#actTips").innerHTML = `<h3>${esc(a.name)} 맞춤 예방수칙</h3><ul class="tips">${[...new Set(tips)].map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
  $("#actEvidence").innerHTML = a.evidence.map((e) => `
    <article class="evi"><div class="tag">연구 근거 · ${esc(a.name)}</div>
      <p>${esc(e.claim)}</p><a href="${e.url}" target="_blank" rel="noopener">${esc(e.cite)} ↗</a></article>`).join("");
}

// ------------------------------------------------------------------ 핵심 기능 3: 건강영향·질환 정보
function initHealth() {
  $("#lvlPick").innerHTML = UV_LEVELS.map((l, i) => `<button data-i="${i}" style="background:${l.color}" title="${l.key}">${l.min}${l.max < 99 ? "" : "+"}</button>`).join("");
  $("#lvlPick").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.levelView = +b.dataset.i;
    renderLevelCard();
  });
  $("#dzChips").innerHTML = Object.entries(DISEASE_INFO).map(([c, d]) => `<button data-c="${c}">${d.short}</button>`).join("");
  $("#dzChips").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.disease = b.dataset.c;
    renderDisease();
  });
  $("#abcde").innerHTML = SKIN_SIGNS.map((s) => `<div><b>${s.k}</b><strong>${s.t}</strong>${s.d}</div>`).join("");
  $("#otherSigns").innerHTML = SKIN_OTHER.map((s) => `<li>${esc(s)}</li>`).join("");
  $("#skinSrc").innerHTML = `출처: <a href="${SKIN_SOURCE.url}" target="_blank" rel="noopener">${SKIN_SOURCE.label}</a> 안내를 요약. 진단이 아닌 상담 권고입니다.`;
  $("#findDerm").addEventListener("click", findDerm);
}

function renderHealth() {
  renderLevelCard();
  renderDisease();
}

function renderLevelCard() {
  const cur = UV_LEVELS.indexOf(levelOf(state.selected.absolute.uvi));
  const i = state.levelView ?? cur;
  const l = UV_LEVELS[i];
  document.querySelectorAll("#lvlPick button").forEach((b) => b.classList.toggle("on", +b.dataset.i === i));
  $("#levelCard").innerHTML = `
    <div class="lvl-head" style="background:${l.color}">지수 ${l.min}${l.max < 99 ? "–" + l.max : " 이상"} · ${l.key}
      <span class="range">${i === cur ? "· 오늘 이 지역" : "· 다른 단계 보기"}</span></div>
    <div class="effects">
      <div class="wide"><b>지금 노출되면</b>${esc(l.now)}</div>
      <div><b>피부 · 단기</b>${esc(l.skin)}</div>
      <div><b>눈</b>${esc(l.eye)}</div>
      <div class="wide"><b>오래 반복되면 (장기)</b>${esc(l.longTerm)}</div>
      <div class="wide"><b>권장 행동</b>${l.act.map(esc).join(" · ")}</div>
    </div>
    <p class="src">출처: ${UV_LEVEL_SOURCE.map((s) => `<a href="${s.url}" target="_blank" rel="noopener">${s.label}</a>`).join(", ")}</p>`;
}

async function loadDiseaseArea(code) {
  if (!state.diseaseArea[code]) state.diseaseArea[code] = await api(`/api/disease/area?code=${code}`);
  return state.diseaseArea[code];
}

async function renderDisease() {
  const code = state.disease;
  document.querySelectorAll("#dzChips button").forEach((b) => b.classList.toggle("on", b.dataset.c === code));
  const info = DISEASE_INFO[code];
  const box = $("#dzBody");
  box.innerHTML = '<div class="loading">건강보험심사평가원 자료 불러오는 중…</div>';
  try {
    const [area, age] = await Promise.all([loadDiseaseArea(code), api(`/api/disease/age?code=${code}`)]);
    if (state.disease !== code) return;
    const r = state.selected.region;
    const row = area.regions.find((x) => x.areaNo === r.areaNo) || {};
    const ratio = row.per100k && area.national.per100k ? row.per100k / area.national.per100k : null;
    const ages = {};
    age.rows.forEach((x) => {
      const k = x.age.replace("세", "").replace("_", "–");
      ages[k] = ages[k] || { m: 0, f: 0 };
      ages[k][x.sex === "남" ? "m" : "f"] += x.patients;
    });
    const maxAge = Math.max(...Object.values(ages).map((x) => x.m + x.f));
    box.innerHTML = `
      <p style="margin:10px 0 0;font-size:12.5px;color:var(--ink-2)"><b>${esc(area.name)}</b> (${code}) · ${esc(info.type)} — ${esc(info.why)}</p>
      <div class="dz-sum">
        <div><div class="k">${esc(r.name)} 인구 10만 명당</div><div class="n">${row.per100k ?? "-"}<small>명</small></div></div>
        <div><div class="k">전국 인구 10만 명당</div><div class="n">${area.national.per100k}<small>명</small></div></div>
        <div><div class="k">전국 대비</div><div class="n">${ratio ? ratio.toFixed(2) : "-"}<small>배</small></div></div>
      </div>
      <div style="font-size:12px;font-weight:700;color:var(--ink-2)">연령·성별 진료인원 (전국, ${age.year}년)</div>
      <div class="agebars">${Object.entries(ages).map(([k, v]) => `
        <div class="agebar"><span>${k}세</span>
          <span class="track" title="남 ${v.m} · 여 ${v.f}"><i class="m" style="width:${(v.m / maxAge) * 100}%"></i><i class="f" style="width:${(v.f / maxAge) * 100}%"></i></span>
          <span class="cnt">${(v.m + v.f).toLocaleString()}</span></div>`).join("")}</div>
      <div class="dz-legend"><span><i style="background:#5b84b8"></i>남</span><span><i style="background:#e0896a"></i>여</span></div>
      <p class="dz-note">출처: 건강보험심사평가원 질병정보서비스 (${area.year}년 진료인원). 진료인원은 지역의 질환 부담을 보여주는 맥락 정보이며,
        자외선만의 영향이나 개인의 발병 위험을 뜻하지 않습니다. 인구 10만 명당 값은 시·도 인구 근사값으로 계산했습니다.
        <button class="link-btn" id="dzToMap">지도에서 시·도별 비교 보기 →</button></p>`;
    $("#dzToMap").addEventListener("click", () => document.querySelector('.seg button[data-layer="disease"]').click());
    if (state.layer === "disease") drawRegions();
  } catch (e) {
    box.innerHTML = `<p class="err-msg">질병 통계를 불러오지 못했습니다: ${esc(e.message)}</p>`;
  }
}

async function findDerm() {
  const p = state.point;
  if (!p) return;
  const list = $("#dermList");
  list.innerHTML = '<div class="loading">건강보험심사평가원 병원정보 검색 중… (기관 서버 응답이 느려 최대 1분 걸릴 수 있습니다)</div>';
  dermLayer.clearLayers();
  try {
    let res = await api(`/api/hospitals?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}&radius=3000`);
    if (!res.items.length) res = await api(`/api/hospitals?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}&radius=10000`);
    const items = res.items.slice(0, 10);
    if (!items.length) { list.innerHTML = '<p class="loading">반경 10km 안에 피부과 진료 기관이 없습니다.</p>'; return; }
    items.forEach((h, i) => {
      L.marker([h.lat, h.lon], { icon: L.divIcon({ className: "", html: '<div class="derm-pin"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }) })
        .bindPopup(`<b>${esc(h.name)}</b><br>${esc(h.type)} · ${esc(h.tel || "")}<br>${esc(h.addr)}`).addTo(dermLayer);
    });
    map.fitBounds(L.latLngBounds(items.map((h) => [h.lat, h.lon]).concat([[p.lat, p.lon]])), { padding: [40, 40], maxZoom: 15 });
    list.innerHTML = items.map((h, i) => `
      <div class="derm" data-i="${i}"><div><b>${esc(h.name)}</b><span class="t">${esc(h.type)} · ${esc(h.tel || "전화 정보 없음")}</span></div>
      <span class="d">${h.distance >= 1000 ? (h.distance / 1000).toFixed(1) + "km" : h.distance + "m"}</span></div>`).join("") +
      '<p class="src">출처: 건강보험심사평가원 병원정보서비스 (진료과목: 피부과). 진료 가능 여부는 기관에 확인하세요.</p>';
    list.querySelectorAll(".derm").forEach((el) => el.addEventListener("click", () => {
      const h = items[+el.dataset.i];
      map.setView([h.lat, h.lon], 16);
    }));
  } catch (e) {
    list.innerHTML = `<p class="err-msg">병원 정보를 불러오지 못했습니다 (${esc(e.message)}). 심평원 서버가 혼잡할 수 있습니다.
      <button class="link-btn" id="dermRetry">다시 시도</button></p>`;
    $("#dermRetry").addEventListener("click", findDerm);
  }
}

// ------------------------------------------------------------------ 탭
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
  document.querySelectorAll(".tabpane").forEach((p) => p.classList.toggle("on", p.id === "tab-" + t.dataset.tab));
}));

// ------------------------------------------------------------------ 시작
(async function init() {
  initActivity();
  initHealth();
  try {
    const ov = await api("/api/overview");
    state.overview = ov.regions;
    const ok = ov.regions.filter((x) => !x.error);
    const issued = ok[0]?.uv.issued;
    $("#topMeta").innerHTML = `기상청 자외선지수 ${issued ? issued.slice(5, 13).replace("T", " ").replace("-", "/") + "시 발표" : ""}<br>
      ${ok.length}/17개 시·도 수신 · 질병통계 건강보험심사평가원`;
    drawRegions();
    const seoul = ov.regions[0].region;
    await selectPoint(seoul.lat, seoul.lon, seoul.areaNo);
  } catch (e) {
    $("#topMeta").textContent = "자료 수신 실패";
    $("#placeName").textContent = "서버에 연결하지 못했습니다";
    $("#placeSub").innerHTML = `<span class="err-msg">${esc(e.message)} — python server.py 로 실행했는지 확인하세요.</span>`;
  }
})();
