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
  ageGroup: "young",     // 연령대 (② 예방수칙, ③ 연령대별 진료 현황 공통)
  ageRate: {},           // code -> /api/disease/agerate 결과
  elevation: null,       // 선택 지점 고도 (m)
  alt: { kind: "none" }, // 고도 입력 출처: auto(지도 위치) | mountain(산 정상) | manual | none
  skin: "III",           // 누적 노출: 피부 유형
};

const levelOf = (uvi) => UV_LEVELS.find((l) => uvi >= l.min && uvi <= l.max) || UV_LEVELS[0];
const ANO_COLORS = { very_low: "#2f6bb0", low: "#7fa7d6", normal: "#9aa3ad", high: "#f08a5d", very_high: "#c0392b", none: "#c9ced4" };
// 관측 이상 탐지 최종 판정 → 색 (uv_obs.py: normal/high/low/discordant/undetermined)
const OBS_TONE = { normal: "#9aa3ad", high: "#c0392b", low: "#2f6bb0", discordant: "#d68a2e", undetermined: "#c9ced4" };
const fmtN = (v, d = 2) => (v == null || !Number.isFinite(+v) ? "–" : (+v).toFixed(d));
const signed = (v, d = 1) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d));

// ------------------------------------------------------------------ 지도
// 지도 화면은 남한 범위로 고정: 배경지도(주변 나라 포함)는 그대로 보이되, 남한 밖으로 끌거나
// 남한 전체가 보이는 정도보다 더 축소할 수 없음
const KOREA_BOUNDS = L.latLngBounds([33.0, 124.5], [38.75, 131.95]); // 마라도~강원 북단, 백령도~독도
const map = L.map("map", {
  zoomControl: true, minZoom: 5, maxZoom: 16, zoomSnap: 0.25,
  maxBounds: KOREA_BOUNDS.pad(0.04), maxBoundsViscosity: 1.0,
});
function fitKoreaMinZoom(first) {
  const z = Math.max(4, Math.floor(map.getBoundsZoom(KOREA_BOUNDS, false, L.point(12, 12)) * 4) / 4);
  map.setMinZoom(z);
  if (first) map.fitBounds(KOREA_BOUNDS, { padding: [6, 6] });
  else if (map.getZoom() < z) map.setZoom(z);
}
fitKoreaMinZoom(true);
map.on("resize", () => fitKoreaMinZoom(false));
// 글꼴·패널이 다 그려진 뒤 지도 크기가 바뀌므로 한 번 더 남한 전체(제주 포함)에 맞춤
window.addEventListener("load", () => { map.invalidateSize(); fitKoreaMinZoom(true); });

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
addHomeButton(map, () => { map.closePopup(); map.flyToBounds(KOREA_BOUNDS, { padding: [6, 6], duration: 0.6 }); });
const osmLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', className: "base-tiles",
}).addTo(map);
// 배경지도: 기본(OSM) + 디지털트윈국토(브이월드). 브이월드 타일은 서버(/api/tiles)가 인증키를 붙여 대신 받아 옴
(function addBaseMaps() {
  const vw = (layer) => L.tileLayer(`/api/tiles/${layer}/{z}/{y}/{x}`, {
    minZoom: 6, maxZoom: 19, attribution: "디지털트윈국토(브이월드)",
  });
  const hybrid = L.layerGroup([vw("Satellite"), vw("Hybrid")]);
  L.control.layers({ "기본 지도": osmLayer, "디지털트윈국토 지도": vw("Base"), "디지털트윈국토 흰색": vw("white"), "위성 사진": hybrid },
    null, { position: "topright", collapsed: true }).addTo(map);
})();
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
    if (!a || !a.key) return { color: ANO_COLORS.none, html: "-", sub: r.name };
    return { color: ANO_COLORS[a.key], html: signed(a.diff), sub: r.name };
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

// 지도를 축소해도 시·도 원이 겹치지 않게:
// ① 확대 정도에 따라 원 크기를 줄이고 ② 그래도 겹치는 원은 화면에서 살짝 밀어 띄운 뒤
//    실제 위치(작은 점)와 가는 선으로 이어 줌. 값과 위치 자료는 바꾸지 않음(그리는 자리만 이동).
function pinSizeForZoom(z) {
  if (map.getSize().x < 520) return z < 8 ? 28 : z < 9 ? 36 : 44; // 휴대폰: 숫자만 보이는 작은 원
  return z < 7 ? 34 : z < 8 ? 40 : z < 9 ? 46 : 52;
}
function spreadPins(points, size) {
  const gap = size + 4;
  const pos = points.map((p) => ({ x: p.x, y: p.y }));
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
      const dx = pos[j].x - pos[i].x, dy = pos[j].y - pos[i].y;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d < gap) {
        const push = (gap - d) / 2, ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0;
        pos[i].x -= ux * push; pos[i].y -= uy * push;
        pos[j].x += ux * push; pos[j].y += uy * push;
        moved = true;
      }
    }
    // 원래 자리로 조금씩 당겨서 필요 이상 멀어지지 않게
    pos.forEach((q, k) => { q.x += (points[k].x - q.x) * 0.04; q.y += (points[k].y - q.y) * 0.04; });
    if (!moved) break;
  }
  return pos;
}
function drawRegions() {
  regionLayer.clearLayers();
  const size = pinSizeForZoom(map.getZoom());
  const items = state.overview;
  const real = items.map((it) => map.latLngToLayerPoint([it.region.lat, it.region.lon]));
  const shown = spreadPins(real, size);
  items.forEach((item, k) => {
    const p = regionPinHtml(item);
    const sel = state.selected && state.selected.region.areaNo === item.region.areaNo ? " sel" : "";
    const fb = item.fallbackFrom && state.layer !== "disease" ? "*" : "";
    const html = p.color
      ? `<div class="uv-pin z${size}${sel}" style="background:${p.color};width:${size}px;height:${size}px"><span class="v">${p.html}${fb}</span><small>${esc(p.sub)}</small></div>`
      : p.html.replace('class="uv-pin', `style="width:${size}px;height:${size}px" class="uv-pin z${size}`);
    const at = map.layerPointToLatLng(shown[k]);
    if (Math.hypot(shown[k].x - real[k].x, shown[k].y - real[k].y) > size * 0.45) {
      const trueLL = [item.region.lat, item.region.lon];
      L.polyline([trueLL, at], { color: "#142f4c", weight: 1.2, opacity: 0.55, interactive: false }).addTo(regionLayer);
      L.circleMarker(trueLL, { radius: 3, color: "#fff", weight: 1.5, fillColor: "#142f4c", fillOpacity: 0.9, interactive: false }).addTo(regionLayer);
    }
    const m = L.marker(at, {
      icon: L.divIcon({ className: "", html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
      title: item.region.full,
    });
    m.on("click", (e) => { L.DomEvent.stopPropagation(e); selectPoint(item.region.lat, item.region.lon, item.region.areaNo); });
    m.addTo(regionLayer);
  });
  drawLegend();
}
map.on("zoomend", () => { if (state.overview) drawRegions(); });

function drawLegend() {
  let h = "";
  if (state.layer === "absolute") {
    h = "<b>오늘 최대 자외선지수 (기상청 단계)</b>" + UV_LEVELS.map((l) =>
      `<div class="sw"><i style="background:${l.color}"></i>${l.key} (${l.min}${l.max < 99 ? "–" + l.max : "+"})</div>`).join("") +
      (state.overview.some((x) => x.fallbackFrom) ? '<div class="note">* 기상청 자료 결측 → 인접 시·도 값으로 대체</div>' : "");
  } else if (state.layer === "anomaly") {
    h = "<b>오늘 예보 − 과거 같은 시기 관측 평균 (지수)</b>" + [["very_high", "높은 이상 후보 (Z·IQR 모두)"], ["high", "높은 쪽 불일치 (한 방법만)"], ["normal", "정상 범위"],
      ["low", "낮은 쪽 불일치 (한 방법만)"], ["very_low", "낮은 이상 후보 (Z·IQR 모두)"], ["none", "판정 보류"]].map(([k, t]) =>
      `<div class="sw"><i style="background:${ANO_COLORS[k]}"></i>${t}</div>`).join("") +
      `<div class="note">기준: 기상청 자외선 관측소 실측(2016~), 과거 연도 같은 날짜 ±15일</div>`;
  } else {
    const dz = state.diseaseArea[state.disease];
    h = `<b>${esc(DISEASE_INFO[state.disease].short)} 진료인원<br>인구 10만 명당 ${dz ? "(" + dz.year + "년)" : ""}</b>` +
      `<div class="sw"><i style="background:rgb(244,190,140)"></i>적음</div><div class="sw"><i style="background:rgb(140,40,30)"></i>많음</div>` +
      `<div class="note">건강보험심사평가원 질병정보 ÷ ${esc(dz?.popSource || "인구")}</div>`;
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
  hereMarker = L.marker([lat, lon], { icon: L.divIcon({ className: "", html: '<div class="here-pin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false, zIndexOffset: -1000 }).addTo(map);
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
  followObsStation();
  loadExtras(lat, lon);

  $("#wxBox").innerHTML = '<span class="loading">날씨 확인 중…</span>';
  // 고도: 지도에서 고른 지점의 고도를 자동으로 가져와 ② 탭 고도에 넣음
  state.elevation = null;
  state.alt = { kind: "loading" };
  renderAltSrc();
  const elevP = api(`/api/elevation?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`)
    .then((r) => { if (state.point?.lat === lat && state.point?.lon === lon) { state.elevation = r.elevation; state.elevSource = r.source; setAltitude(r.elevation, { kind: "auto" }); } })
    .catch(() => { state.alt = { kind: "none" }; renderAltSrc(); });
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
    (s.fallbackFrom ? `<br><span class="badge">기상청 결측 → 인접 ${esc(s.fallbackFrom)} 자료로 대체</span>` : "") +
    (s.kmaRegion && !s.fallbackFrom ? `<br><span class="badge">자외선지수: 기상청 ${esc(s.kmaRegion)} 발표값</span>` : "");
  if (state.address?.text) $("#placeSub").innerHTML += `<div class="place-addr">📍 ${esc(state.address.text)} <small>(디지털트윈국토)</small></div>`;
  const w = state.weather;
  $("#wxBox").innerHTML = w
    ? `<b>${w.tmpMax != null ? Math.round(w.tmpMax) + "°" : "-"}</b> / ${w.tmpMin != null ? Math.round(w.tmpMin) + "°" : "-"}<br>${esc(w.sky)}${w.pty && w.pty !== "없음" ? " · " + esc(w.pty) : ""}`
    : "";
  renderTodayWx();
}

// ------------------------------------------------------------------ 지도 오른쪽 아래: 오늘의 날씨 + 옷차림 한마디
// 옷차림은 흔히 쓰는 '기온별 옷차림' 구간(하루 최고·최저 기온의 평균 기준)을 참고한 생활 안내이며 건강 판정이 아님
const CLOTHES = [
  { min: 28, wear: "민소매나 반팔, 반바지 같은 가벼운", mood: "무더운" },
  { min: 23, wear: "반팔이나 얇은 셔츠, 면바지", mood: "더운" },
  { min: 20, wear: "얇은 긴팔이나 가디건, 면바지", mood: "포근한" },
  { min: 17, wear: "얇은 니트나 맨투맨, 가디건", mood: "선선한" },
  { min: 12, wear: "가벼운 재킷이나 가디건", mood: "쌀쌀한" },
  { min: 9, wear: "재킷이나 트렌치코트, 니트", mood: "꽤 쌀쌀한" },
  { min: 5, wear: "코트에 니트, 내복", mood: "추운" },
  { min: -99, wear: "패딩이나 두꺼운 코트, 목도리와 장갑", mood: "매우 추운" },
];
function skyIcon(sky, pty) {
  if (pty && pty !== "없음" && pty !== "-") return /눈/.test(pty) ? "🌨️" : "🌧️";
  return { 맑음: "☀️", 구름많음: "⛅", 흐림: "☁️" }[sky] || "🌤️";
}
// 넓은 화면: 지도 오른쪽 아래 / 좁은 화면·휴대폰: 패널 맨 위 (지도를 가리지 않게)
const wxMQ = window.matchMedia("(max-width: 1100px)"); // 지도 폭이 좁으면 제주 등을 가리므로 패널로
function placeTodayWx() {
  const box = $("#todayWx");
  if (!box) return;
  const target = wxMQ.matches ? document.querySelector(".panel") : document.querySelector(".map-wrap");
  if (box.parentElement !== target) target.prepend(box);
}
wxMQ.addEventListener("change", placeTodayWx);
placeTodayWx();
function renderTodayWx() {
  const box = $("#todayWx");
  if (!box) return;
  const w = state.weather, s = state.selected;
  if (!w || !s) { box.innerHTML = s ? '<span class="loading">오늘의 날씨 확인 중…</span>' : ""; return; }
  const now = w.now || {};
  const sky = now.sky || w.sky, pty = now.pty || w.pty;
  const hi = w.tmpMax, lo = w.tmpMin;
  const base = hi != null && lo != null ? (hi + lo) / 2 : (now.tmp ?? hi ?? lo);
  const c = base == null ? null : CLOTHES.find((x) => base >= x.min);
  const tips = [];
  const wet = pty && pty !== "없음" && pty !== "-";
  const skyWord = wet ? `${pty} 소식이 있는` : { 맑음: "맑고", 구름많음: "구름이 많고", 흐림: "흐리고" }[sky] || "";
  let line = c ? `오늘은 ${skyWord} ${c.mood} 날이에요. ${c.wear} 차림을 추천해요.` : `오늘 날씨: ${esc(sky || "-")}`;
  if (wet || +(now.pop ?? w.pop) >= 60) tips.push("☂️ 우산을 챙기세요");
  if (hi != null && lo != null && hi - lo >= 10) tips.push("🧥 일교차가 커요, 겉옷을 하나 더");
  if (now.wind != null && now.wind >= 7) tips.push("💨 바람이 강해 더 춥게 느껴질 수 있어요");
  if (w.snow?.likelyOnGround) tips.push("❄️ 눈길 미끄럼 주의, 눈에 반사된 자외선도 조심");
  const uvi = s.absolute?.uvi;
  if (uvi != null) {
    const lv = levelOf(uvi);
    tips.push(uvi >= 3 ? `🧴 자외선 ${lv.key}: 모자·선글라스·차단제` : `🌤️ 자외선 ${lv.key}: 오래 밖에 있으면 차단제`);
  }
  box.innerHTML = `
    <div class="tw-head"><b>오늘의 날씨</b><span>${esc(s.region.name)}${now.time ? ` · ${now.time} 예보` : ""}</span></div>
    <div class="tw-main">
      <span class="tw-ico" aria-hidden="true">${skyIcon(sky, pty)}</span>
      <span class="tw-tmp">${now.tmp != null ? Math.round(now.tmp) : "–"}<small>°</small></span>
      <span class="tw-meta">${esc(sky || "-")}${wet ? " · " + esc(pty) : ""}<br>
        최고 ${hi != null ? Math.round(hi) + "°" : "–"} · 최저 ${lo != null ? Math.round(lo) + "°" : "–"}</span>
    </div>
    <p class="tw-line">${line}</p>
    ${tips.length ? `<ul class="tw-tips">${tips.map((t) => `<li>${t}</li>`).join("")}</ul>` : ""}
    <div class="tw-src">기상청 단기예보 · 옷차림은 흔히 쓰는 기온별 기준을 참고한 안내</div>`;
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
    $("#anoCard").innerHTML = `<div class="lbl">② 평년 대비</div><div class="sub">비교할 관측 자료 없음</div>`;
    $("#anoDetail").innerHTML = "";
  } else if (a.final === "undetermined") {
    $("#anoCard").innerHTML = `
      <span class="bar" style="background:${OBS_TONE.undetermined}"></span>
      <div class="lbl">② 평년 대비</div>
      <div class="big" style="color:#8a929b">–</div>
      <span class="chip" style="background:${OBS_TONE.undetermined};color:#333">판정 보류</span>
      <div class="sub">${esc(a.reason)}</div>`;
    $("#anoDetail").innerHTML = `<p class="src">${esc(a.station.name)} 관측소 · ${esc(a.period)}</p>`;
  } else {
    const n = a.normal;
    const tone = OBS_TONE[a.final];
    const pos = Math.max(0, Math.min(100, ((a.z + 3) / 6) * 100));
    $("#anoCard").innerHTML = `
      <span class="bar" style="background:${tone}"></span>
      <div class="lbl">② 평년 대비 <span class="badge ok">실측 기준</span></div>
      <div class="big" style="color:${tone}">${signed(a.diff)}</div>
      <span class="chip" style="background:${tone}">${esc(a.label)}</span>
      <div class="sub">과거 같은 시기 평균 ${n.mean} · 과거 표본 중 ${a.percentile >= 50 ? `상위 ${Math.max(1, 100 - a.percentile).toFixed(0)}%` : `하위 ${Math.max(1, a.percentile).toFixed(0)}%`} 수준</div>`;
    $("#anoDetail").innerHTML = `
      <div class="zscale"><span class="mk" style="left:${pos}%"></span></div>
      <div class="zticks"><span>−3σ</span><span>과거 평균</span><span>+3σ</span></div>
      <ol class="steps">
        <li>입력: 기상청 예보 오늘 일최대 자외선지수 <code>${v}</code></li>
        <li>비교 기준: <b>${esc(a.station.name)}</b> 관측소 실측 자외선지수(10~14시 최댓값), 과거 <code>${n.years}</code>개 연도 같은 날짜 ±${a.window}일, 표본 <code>${n.n}</code>개
          ${a.station.note ? `<br><small>${esc(a.station.note)}</small>` : ""}</li>
        <li>Z-score = (${v} − ${n.mean}) ÷ ${n.sd} = <code>${a.z}</code> → ${a.zResult === "normal" ? "정상 범위" : a.zResult === "high" ? "높은 이상" : "낮은 이상"} (기준 |Z| ≥ 2)</li>
        <li>IQR 정상 범위: Q1 ${n.q1} − 1.5×IQR ~ Q3 ${n.q3} + 1.5×IQR = <code>${n.lower} ~ ${n.upper}</code> → ${a.iqrResult === "normal" ? "정상 범위" : a.iqrResult === "high" ? "높은 이상" : "낮은 이상"}</li>
        <li>최종: 두 방법이 같으면 그 결과, 다르면 "방법 간 불일치" → <b>${esc(a.label)}</b></li>
      </ol>
      <details class="more"><summary>기준 기간 보기</summary><p class="src">${esc(a.period)}</p></details>
      <p class="src">통계적으로 드문 값인지만 봅니다. 건강 위험은 ① 절대 위험도로 판단하세요. 출처: 기상청 API허브 자외선 관측(kma_sfctm_uv).</p>`;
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
  $("#envAlt").addEventListener("input", () => {
    $("#altOut").textContent = $("#envAlt").value + " m";
    state.alt = { kind: "manual" };
    renderAltSrc();
    renderActivity();
  });
  $("#mntForm").addEventListener("submit", (e) => { e.preventDefault(); searchMountain(); });
  setActivity("daily");
}

// ------------------------------------------------------------------ 고도: 지도 위치 자동 입력 + 산 정상 고도 검색
function setAltitude(m, src) {
  const v = Math.max(0, Math.min(2000, Math.round(m)));
  $("#envAlt").value = v;
  $("#altOut").textContent = v + " m";
  state.alt = src;
  renderAltSrc();
  renderActivity();
}

function renderAltSrc() {
  const a = state.alt;
  const hiking = state.activity === "hiking";
  let h = "";
  if (a.kind === "loading") h = '<span class="loading">선택 지점 고도 확인 중…</span>';
  else if (a.kind === "auto") h = `<span class="tagi">자동</span> 지도에서 고른 지점의 고도 ${state.elevation}m <small>(${esc(state.elevSource || "고도 API")})</small>`;
  else if (a.kind === "mountain") h = `<span class="tagi">산 정상</span> ${esc(a.name)} ${a.height}m <small>(산림청 산정보)</small>` +
    (state.elevation != null ? ` <button class="link-btn" id="altBack">지도 위치 고도로 되돌리기</button>` : "");
  else if (a.kind === "manual") h = `<span class="tagi">직접 입력</span>` + (state.elevation != null ? ` <button class="link-btn" id="altBack">지도 위치 고도(${state.elevation}m)로 되돌리기</button>` : "");
  else h = '<small>고도를 자동으로 가져오지 못했습니다. 직접 조절하거나 산 이름으로 찾아 주세요.</small>';
  if (hiking && a.kind !== "mountain") h += '<div class="hint">등산은 출발 지점보다 <b>오르는 높이</b>가 중요합니다. 아래에서 산 이름으로 정상 고도를 넣어 보세요.</div>';
  $("#altSrc").innerHTML = h;
  $("#altBack")?.addEventListener("click", () => setAltitude(state.elevation, { kind: "auto" }));
}

async function searchMountain() {
  const q = $("#mntQ").value.trim();
  const box = $("#mntList");
  if (!q) { box.innerHTML = ""; return; }
  box.innerHTML = '<div class="loading">산림청 산정보 검색 중…</div>';
  try {
    const r = await api(`/api/mountains?q=${encodeURIComponent(q)}`);
    if (!r.items.length) { box.innerHTML = `<p class="loading">'${esc(q)}' 검색 결과가 없습니다. 산 이름만 넣어 보세요 (예: 지리산).</p>`; return; }
    box.innerHTML = `<div class="mnt-list">${r.items.map((m, i) => `
      <button data-i="${i}"><b>${esc(m.name.replace("_", " "))}</b><span>${m.height.toLocaleString()}m</span><small>${esc(m.addr)}</small></button>`).join("")}</div>
      <p class="src">출처: 산림청 산정보 서비스. 고르면 정상 높이가 고도에 들어갑니다.</p>`;
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      const m = r.items[+b.dataset.i];
      setAltitude(m.height, { kind: "mountain", name: m.name.replace("_", " "), height: m.height });
      box.innerHTML = "";
      loadMtWx(m);
    }));
  } catch (e) {
    box.innerHTML = `<p class="err-msg">산 정보를 불러오지 못했습니다 (${esc(e.message)}).</p>`;
  }
}

function setActivity(id) {
  state.activity = id;
  renderFire();
  renderSea();
  renderFarm();
  const a = ACTIVITIES.find((x) => x.id === id);
  document.querySelectorAll("#actChips button").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
  $("#hStart").value = a.hours[0];
  $("#hEnd").value = a.hours[1];
  $("#envSnow").checked = !!a.env.snow || !!state.weather?.snow?.likelyOnGround;
  $("#envSand").checked = !!a.env.sand;
  $("#envWater").checked = !!a.env.water;
  // 고도: 산 정상을 골랐으면 유지, 아니면 지도 위치 고도(없으면 활동 기본값)
  if (state.alt.kind !== "mountain") {
    const v = state.elevation ?? (a.env.altitude || 0);
    $("#envAlt").value = Math.min(2000, Math.round(v));
    if (state.elevation == null && state.alt.kind !== "loading") state.alt = { kind: a.env.altitude ? "manual" : "none" };
    else if (state.elevation != null) state.alt = { kind: "auto" };
  }
  $("#altOut").textContent = $("#envAlt").value + " m";
  renderAltSrc();
  renderActivity();
}

// 활동 시간·환경 선택값 (② 탭 입력을 ④ 누적 노출 계산에서도 함께 사용)
function actInputs() {
  let h0 = +$("#hStart").value, h1 = +$("#hEnd").value;
  if (h1 < h0) [h0, h1] = [h1, h0];
  const F = ENV_FACTORS;
  const reasons = [];
  let refl = 0;
  if ($("#envSnow").checked) { refl += F.snow.add; reasons.push(`${F.snow.label} +${F.snow.add * 100}%`); }
  if ($("#envSand").checked) { refl += F.sand.add; reasons.push(`${F.sand.label} +${F.sand.add * 100}%`); }
  if ($("#envWater").checked) { refl += F.water.add; reasons.push(`${F.water.label} +${F.water.add * 100}%`); }
  const alt = +$("#envAlt").value;
  const altF = 1 + (alt / 1000) * F.altitudePer1000;
  if (alt) reasons.push(`고도 ${alt}m +${Math.round((altF - 1) * 100)}%`);
  return { h0, h1, reasons, mult: (1 + refl) * altF };
}

function renderActivity() {
  const s = state.selected;
  if (!s) return;
  const a = ACTIVITIES.find((x) => x.id === state.activity);
  const { h0, h1, reasons, mult } = actInputs();
  // 활동 시간과 겹치는 3시간 구간(예보 시각 t ~ t+3)
  const inWin = s.uv.slots.filter((x) => x.time.startsWith(s.targetDay)).filter((x) => {
    const h = +x.time.slice(11, 13);
    return h + 3 > h0 && h <= h1;
  });
  const base = inWin.length ? Math.max(...inWin.map((x) => x.uvi)) : s.absolute.uvi;
  const peak = inWin.find((x) => x.uvi === base);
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
  renderAgeTips();
  renderDose();
}

// ------------------------------------------------------------------ 기능 2 추가: 연령대별 예방수칙 (②) / 연령대별 진료 현황 (③)
function initAge() {
  const chips = AGE_GROUPS.map((g) => `<button data-id="${g.id}">${g.name}<small> ${g.range}</small></button>`).join("");
  $("#ageChips").innerHTML = chips;
  $("#ageChips2").innerHTML = chips;
  ["#ageChips", "#ageChips2"].forEach((s) => $(s).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    setAgeGroup(b.dataset.id);
  }));
}

function setAgeGroup(id) {
  state.ageGroup = id;
  renderAgeTips();
  renderAgeStats();
}

// ② 연령대별 예방수칙
function renderAgeTips() {
  const g = AGE_GROUPS.find((x) => x.id === state.ageGroup);
  const a = ACTIVITIES.find((x) => x.id === state.activity);
  document.querySelectorAll("#ageChips button, #ageChips2 button").forEach((b) => b.classList.toggle("on", b.dataset.id === g.id));
  const extra = a.id !== "daily" ? `<li class="combo"><b>${esc(a.name)}</b>을(를) 할 때: ${esc(a.tips[0])}</li>` : "";
  $("#ageTips").innerHTML = `<div class="sub-h">${esc(g.name)}(${g.range}) 예방수칙</div>
    <ul class="tips">${g.tips.map((t) => `<li>${esc(t)}</li>`).join("")}${extra}</ul>
    <p class="src">출처: ${esc(g.src)}</p>
    ${g.evidence ? `<details class="more inner"><summary>이 연령대의 연구 근거 보기</summary>${g.evidence.map((e) => `
      <article class="evi"><div class="tag">연구 근거 · ${esc(g.name)}</div>
        <p>${esc(e.claim)}</p><a href="${e.url}" target="_blank" rel="noopener">${esc(e.cite)} ↗</a></article>`).join("")}</details>` : ""}
    <button class="link-btn" id="ageToStats">이 연령대의 질환 진료 현황 보기 →</button>`;
  $("#ageToStats").addEventListener("click", () => {
    document.querySelector('.tab[data-tab="health"]').click();
    $("#ageStatCard").scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

// ③ 연령대별 진료 현황 (질환은 ③ 탭 위쪽 '자외선 관련 질환 진료 현황'에서 고른 것과 같음)
async function renderAgeStats() {
  const g = AGE_GROUPS.find((x) => x.id === state.ageGroup);
  const code = state.disease;
  const info = DISEASE_INFO[code];
  $("#ageStatDz").textContent = `· ${info.short}`;
  const box = $("#ageBody");
  box.innerHTML = '<div class="loading">심평원 진료인원 · 행정안전부 주민등록인구 불러오는 중…</div>';
  try {
    if (!state.ageRate[code]) {
      const url = `/api/disease/agerate?code=${code}`;
      state.ageRate[code] = await api(url).catch(() => api(url)); // 기관 서버 일시 지연 시 한 번 더
    }
    const d = state.ageRate[code];
    if (state.disease !== code || state.ageGroup !== g.id) return;
    const sel = d.groups.filter((x) => g.lows.includes(x.lo));
    const pts = sel.reduce((s, x) => s + x.patients, 0);
    const pop = sel.reduce((s, x) => s + x.population, 0);
    const rate = pop ? (pts / pop) * 1e5 : null;
    const ratio = rate != null && d.overall ? rate / d.overall : null;
    const max = Math.max(...d.groups.map((x) => x.per100k || 0));
    const top = d.groups.reduce((a, b) => ((b.per100k || 0) > (a.per100k || 0) ? b : a));
    const ym = `${d.popYm.slice(0, 4)}.${d.popYm.slice(4)}`;
    box.innerHTML = `
      <div class="dz-sum">
        <div><div class="k">${esc(g.name)} 10만 명당</div><div class="n">${rate != null ? rate.toFixed(1) : "-"}<small>명</small></div></div>
        <div><div class="k">전 연령 10만 명당</div><div class="n">${d.overall}<small>명</small></div></div>
        <div><div class="k">전 연령 대비</div><div class="n">${ratio != null ? ratio.toFixed(2) : "-"}<small>배</small></div></div>
      </div>
      <div class="agebars">${d.groups.map((x) => `
        <div class="agebar${g.lows.includes(x.lo) ? " hi" : ""}"><span>${x.label}</span>
          <span class="track" title="진료 ${x.patients.toLocaleString()}명 (남 ${x.m.toLocaleString()} · 여 ${x.f.toLocaleString()}) · 인구 ${x.population.toLocaleString()}명"><i class="r" style="width:${max ? ((x.per100k || 0) / max) * 100 : 0}%"></i></span>
          <span class="cnt">${x.per100k ?? "-"}</span></div>`).join("")}</div>
      <p class="dz-note"><b>${esc(info.short)}</b>은(는) 인구 대비 <b>${top.label}</b>에서 진료가 가장 많았습니다.
        값 = 연령대 진료인원 ÷ 연령대 인구 × 10만 (전국, 남녀 합계). 막대에 마우스를 올리면 남녀 인원이 보입니다.<br>
        출처: 건강보험심사평가원 질병정보서비스 ${d.year}년 진료인원 ÷ 행정안전부 주민등록인구 ${ym}.
        진료인원은 병원 이용을 반영하므로 실제 발생 규모나 개인의 위험을 뜻하지 않습니다.</p>`;
  } catch (e) {
    box.innerHTML = `<p class="err-msg">연령대별 통계를 불러오지 못했습니다 (${esc(e.message)}). 기관 서버가 혼잡할 수 있습니다.
      <button class="link-btn" id="ageRetry">다시 시도</button></p>`;
    $("#ageRetry").addEventListener("click", renderAgeStats);
  }
}

// ------------------------------------------------------------------ 핵심 기능 4: 누적 노출 관리 (SED)
function initDose() {
  state.skin = DOSE.defaultSkin;
  $("#skinChips").innerHTML = DOSE.skinTypes.map((t) => `<button data-id="${t.id}" title="${esc(t.desc)}">${t.name}<small> ${esc(t.desc)}</small></button>`).join("");
  $("#skinChips").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.skin = b.dataset.id;
    renderDose();
  });
  ["#protShade", "#protSpf"].forEach((s) => $(s).addEventListener("change", renderDose));
}

// 일출·일몰(시, KST) 근사: 태양 적위 + 경도 보정 (균시차 무시)
function sunTimes(lat, lon, dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  const doy = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
  const decl = (23.44 * Math.PI / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const phi = lat * Math.PI / 180;
  const H = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(decl)))) * 180 / Math.PI / 15;
  const noon = 12 + (135 - lon) / 15;
  return { rise: noon - H, set: noon + H };
}

// 3시간 간격 예보 → 시각별 자외선지수 (선형 보간, 일출·일몰에 0)
function uviAt(t, pts) {
  if (t <= pts[0][0] || t >= pts[pts.length - 1][0]) return 0;
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i][0]) {
      const [t0, v0] = pts[i - 1], [t1, v1] = pts[i];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return 0;
}

function fmtMin(m) {
  if (!isFinite(m) || m > 600) return "10시간 이상";
  m = Math.round(m);
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? " " + (m % 60) + "분" : ""}`;
}
const fmtClock = (t) => `${Math.floor(t)}:${String(Math.round((t % 1) * 60)).padStart(2, "0")}`;

function computeDose() {
  const s = state.selected;
  const a = ACTIVITIES.find((x) => x.id === state.activity);
  const inp = actInputs();
  const skin = DOSE.skinTypes.find((x) => x.id === state.skin);
  const sun = sunTimes(state.point?.lat ?? s.region.lat, state.point?.lon ?? s.region.lon, s.targetDay);
  const base = new Date(s.targetDay + "T00:00:00+09:00").getTime();
  const pts = [[sun.rise, 0]];
  s.uv.slots.forEach((x) => {
    const h = (new Date(x.time + ":00+09:00").getTime() - base) / 36e5;
    if (h > sun.rise && h < sun.set) pts.push([h, x.uvi]);
  });
  pts.push([sun.set, 0]);
  const er = DOSE.exposureRatio[a.id] ?? 0.3;
  const spf = +$("#protSpf").value;
  const prot = ($("#protShade").checked ? 1 - DOSE.shade : 1) / (spf ? Math.max(1, spf * DOSE.spfEffective) : 1);
  const perHour = (3600 * DOSE.uviW) / DOSE.sedJ; // UVI 1로 1시간 = 0.9 SED
  const personal = er * inp.mult;
  const step = 5 / 60;
  const series = [];
  let cumRaw = 0, cumProt = 0, cross = null, crossRaw = null;
  for (let t = inp.h0; t <= inp.h1 + 1e-9; t += step) {
    if (t > inp.h0) {
      const u = uviAt(t - step / 2, pts);
      const dose = u * perHour * step * personal;
      cumRaw += dose;
      cumProt += dose * prot;
      if (crossRaw == null && cumRaw >= skin.med) crossRaw = t;
      if (cross == null && cumProt >= skin.med) cross = t;
    }
    series.push({ t, uvi: uviAt(t, pts), raw: cumRaw, prot: cumProt });
  }
  const peakU = Math.max(0, ...series.map((x) => x.uvi));
  return { a, inp, skin, er, spf, prot, personal, perHour, series, pts, sun, cumRaw, cumProt, cross, crossRaw, peakU,
    protected: prot < 1, worker: a.id === "worker" };
}

function renderDose() {
  if (!state.selected || !$("#doseResult")) return;
  const r = computeDose();
  const { a, inp, skin } = r;
  document.querySelectorAll("#skinChips button").forEach((b) => b.classList.toggle("on", b.dataset.id === skin.id));
  $("#doseCond").innerHTML = `<b>${esc(a.name)}</b> · ${inp.h0}시~${inp.h1}시 · 환경 보정 ×${inp.mult.toFixed(2)}
    ${inp.reasons.length ? `<small>(${esc(inp.reasons.join(", "))})</small>` : ""}
    <button class="link-btn" id="doseToAct">② 탭에서 활동·시간·환경 바꾸기 →</button>`;
  $("#doseToAct").addEventListener("click", () => document.querySelector('.tab[data-tab="act"]').click());

  const final = r.protected ? r.cumProt : r.cumRaw;
  const pct = (final / skin.med) * 100;
  const st = pct >= 100 ? { k: "over", t: "예방 참고 기준 초과 예상", c: "#c0392b" }
    : pct >= 50 ? { k: "warn", t: "주의 — 기준의 절반 이상", c: "#e06c1f" }
    : { k: "ok", t: "기준 이내", c: "#3a9d5d" };
  const crossT = r.protected ? r.cross : r.crossRaw;
  const peakMin = r.peakU > 0 ? (skin.med / (r.peakU * r.perHour * r.personal * r.prot)) * 60 : Infinity;
  const workerOver = r.worker && final > DOSE.workerLimit;
  $("#doseResult").innerHTML = `
    <div class="headline">나의 예상 누적 노출량 <span class="chip st" style="background:${st.c}">${st.t}</span></div>
    <div class="nums">
      <div class="num"><div class="k">예상 누적 노출</div><div class="n" style="color:${st.c}">${final.toFixed(1)}<small> SED</small></div>
        <div class="k">${r.protected ? `보호 안 하면 ${r.cumRaw.toFixed(1)} SED` : "보호 수단 미적용"}</div></div>
      <div class="num"><div class="k">${skin.name} 예방 참고 기준</div><div class="n">${skin.med}<small> SED</small></div>
        <div class="k">기준의 <b>${Math.round(pct)}%</b></div></div>
      <div class="num"><div class="k">기준 도달 예상</div><div class="n">${crossT ? fmtClock(crossT) : "-"}</div>
        <div class="k">${crossT ? "이 시각 이후 추가 노출 줄이기" : "활동 시간 안에는 도달 안 함"}</div></div>
    </div>
    <div class="why">한낮 최고 지수(${r.peakU.toFixed(1)}) 기준으로 지금 조건에서 <b>${fmtMin(peakMin)}</b>이면 ${skin.name} 기준에 도달합니다.
      ${workerOver ? `<br><span class="warn-t">야외근로 참고선(ICNIRP 노출한계 ≈ ${DOSE.workerLimit} SED)을 넘는 노출이 예상됩니다. 그늘 휴식·교대 배치·보호구를 고려하세요.</span>` : ""}
      ${pct >= 100 && !r.protected ? "<br>그늘·자외선차단제를 선택하면 얼마나 줄어드는지 바로 확인할 수 있습니다." : ""}</div>`;

  renderDoseChart(r);
  renderSedTable(r);
  renderDoseMethod(r);
}

function renderDoseChart(r) {
  const W = 340, H = 190, L = 34, R = 10, T = 12, B = 26;
  const { series, skin, inp } = r;
  const yMax = Math.max(skin.med * 1.25, r.cumRaw * 1.08, r.worker ? DOSE.workerLimit * 1.2 : 0, 0.5);
  const x = (t) => L + ((t - inp.h0) / Math.max(1, inp.h1 - inp.h0)) * (W - L - R);
  const y = (v) => H - B - (v / yMax) * (H - T - B);
  const line = (k) => series.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const uMax = Math.max(1, ...series.map((p) => p.uvi));
  const area = `M${x(inp.h0)},${H - B}` + series.map((p) => `L${x(p.t).toFixed(1)},${(H - B - (p.uvi / uMax) * (H - T - B) * 0.35).toFixed(1)}`).join("") + `L${x(inp.h1)},${H - B}Z`;
  const ticks = [];
  const stepH = inp.h1 - inp.h0 > 8 ? 2 : 1;
  for (let h = inp.h0; h <= inp.h1; h += stepH) ticks.push(`<text x="${x(h)}" y="${H - 8}" text-anchor="middle">${h}시</text>`);
  const yt = [0, skin.med, Math.floor(yMax)].filter((v, i, arr) => i === 0 || Math.abs(y(v) - y(arr[i - 1])) > 14)
    .map((v) => `<text x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${+v.toFixed(1)}</text>`).join("");
  const crossT = r.protected ? r.cross : r.crossRaw;
  $("#doseChart").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="dose-svg" role="img" aria-label="시간에 따른 누적 노출량 그래프">
      <path d="${area}" class="uv-area"/>
      <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
      <line x1="${L}" x2="${W - R}" y1="${y(skin.med)}" y2="${y(skin.med)}" class="thr"/>
      <text x="${W - R}" y="${y(skin.med) - 4}" text-anchor="end" class="thr-t">${skin.name} 기준 ${skin.med} SED</text>
      <line x1="${L}" x2="${W - R}" y1="${y(skin.med / 2)}" y2="${y(skin.med / 2)}" class="half"/>
      ${r.worker ? `<line x1="${L}" x2="${W - R}" y1="${y(DOSE.workerLimit)}" y2="${y(DOSE.workerLimit)}" class="wk"/>
        <text x="${W - R}" y="${y(DOSE.workerLimit) + 11}" text-anchor="end" class="wk-t">근로자 참고선 ${DOSE.workerLimit} SED</text>` : ""}
      ${r.protected ? `<path d="${line("raw")}" class="ln-raw"/>` : ""}
      <path d="${line(r.protected ? "prot" : "raw")}" class="ln-main"/>
      ${crossT ? `<circle cx="${x(crossT)}" cy="${y(skin.med)}" r="4.5" class="cross"/>` : ""}
      ${ticks.join("")}${yt}
    </svg>
    <div class="dz-legend"><span><i style="background:var(--accent)"></i>${r.protected ? "보호 적용" : "나의 누적 노출"}</span>
      ${r.protected ? '<span><i style="background:#9aa3ad"></i>보호 안 할 때</span>' : ""}
      <span><i style="background:#c0392b"></i>예방 참고 기준</span><span><i style="background:#f3d9b8"></i>시간대별 자외선지수</span></div>`;
}

function renderSedTable(r) {
  const peak = Math.round(r.peakU);
  const k = r.personal * r.prot;
  $("#sedTable").innerHTML = `<table class="sed">
    <thead><tr><th>지수</th><th>1 SED 도달<br><small>맨살·수평면</small></th><th>${r.skin.name} 기준 도달<br><small>맨살·수평면</small></th><th>내 조건 반영<br><small>활동·환경·보호</small></th></tr></thead>
    <tbody>${Array.from({ length: 11 }, (_, i) => i + 1).map((u) => {
      const one = 60 / (u * r.perHour);
      return `<tr class="${u === peak ? "cur" : ""}"><td><i style="background:${levelOf(u).color}"></i>${u}${u === 11 ? "+" : ""}</td>
        <td>${fmtMin(one)}</td><td>${fmtMin(one * r.skin.med)}</td><td>${fmtMin((one * r.skin.med) / k)}</td></tr>`;
    }).join("")}</tbody></table>
    <p class="src">1 SED 도달 시간(분) = 100 J/m² ÷ (지수 × 0.025 W/m²) ÷ 60 ≈ 66.7 ÷ 지수. 굵은 줄은 오늘 이 지역 한낮 최고 지수입니다.<br>
    SED(표준 홍반량)는 피부를 붉게 만드는 힘으로 가중한 자외선 양이라 주로 UV-B를 반영합니다. 광노화를 일으키는 UV-A 누적은 따로 계산하지 않습니다.</p>`;
}

function renderDoseMethod(r) {
  const badge = DOSE.verified ? "" : '<span class="badge">문헌 확인 필요</span>';
  const spfTxt = r.spf ? `SPF ${r.spf} × ${DOSE.spfEffective.toFixed(2)} → ÷${Math.max(1, r.spf * DOSE.spfEffective).toFixed(1)}` : "차단제 없음";
  $("#doseMethod").innerHTML = `
    <ol class="steps">
      <li>기상청 3시간 간격 자외선지수 예보를 선형 보간 (일출 ${fmtClock(r.sun.rise)}·일몰 ${fmtClock(r.sun.set)}에 0)</li>
      <li>주변 노출량: 지수 1로 1시간 = 0.025 W/m² × 3,600초 ÷ 100 J/m² = <code>0.9 SED</code></li>
      <li>개인 보정: 활동 노출비율 <code>${r.er}</code> × 환경 보정 <code>${r.inp.mult.toFixed(2)}</code>
        ${r.protected ? ` × 보호 <code>${r.prot.toFixed(3)}</code> (${$("#protShade").checked ? "그늘 ×0.5, " : ""}${spfTxt})` : ""}</li>
      <li>${r.inp.h0}시~${r.inp.h1}시를 5분 단위로 더함 → <code>${(r.protected ? r.cumProt : r.cumRaw).toFixed(2)} SED</code></li>
      <li>${r.skin.name} 최소홍반량(MED ${r.skin.range} SED)의 하한 <code>${r.skin.med} SED</code>와 비교 → 50% 이상 주의, 100% 이상 초과</li>
    </ol>
    <table class="params">
      <tr><th>항목</th><th>값</th><th>근거</th></tr>
      <tr><td>SED 정의 · 지수 환산</td><td>100 J/m² · 0.025 W/m²</td><td>${esc(DOSE.constSrc)}</td></tr>
      <tr><td>피부 유형별 기준(MED)</td><td>${r.skin.name} ${r.skin.med} SED</td><td>${esc(DOSE.skinSrc)} ${badge}</td></tr>
      <tr><td>활동 노출비율</td><td>${esc(r.a.name)} ${r.er}</td><td>${esc(DOSE.exposureSrc)} ${badge}</td></tr>
      <tr><td>반사·고도 보정</td><td>×${r.inp.mult.toFixed(2)}</td><td>${esc(WHO_GUIDE_NAME)}</td></tr>
      <tr><td>그늘 · 차단제 효과</td><td>×0.5 · SPF×1/3</td><td>${esc(DOSE.protectSrc)} ${badge}</td></tr>
      <tr><td>야외근로자 참고선</td><td>${DOSE.workerLimit} SED</td><td>${esc(DOSE.workerSrc)} ${badge}</td></tr>
    </table>`;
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
    renderAgeStats();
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
    const area = await loadDiseaseArea(code);
    if (state.disease !== code) return;
    const r = state.selected.region;
    const row = area.regions.find((x) => x.areaNo === r.areaNo) || {};
    const ratio = row.per100k && area.national.per100k ? row.per100k / area.national.per100k : null;
    box.innerHTML = `
      <p style="margin:10px 0 0;font-size:12.5px;color:var(--ink-2)"><b>${esc(area.name)}</b> (${code}) · ${esc(info.type)} — ${esc(info.why)}</p>
      <div class="dz-sum">
        <div><div class="k">${esc(r.name)} 인구 10만 명당</div><div class="n">${row.per100k ?? "-"}<small>명</small></div></div>
        <div><div class="k">전국 인구 10만 명당</div><div class="n">${area.national.per100k}<small>명</small></div></div>
        <div><div class="k">전국 대비</div><div class="n">${ratio ? ratio.toFixed(2) : "-"}<small>배</small></div></div>
      </div>
      <p class="dz-note">출처: 건강보험심사평가원 질병정보서비스 (${area.year}년 진료인원). 진료인원은 지역의 질환 부담을 보여주는 맥락 정보이며,
        자외선만의 영향이나 개인의 발병 위험을 뜻하지 않습니다. 인구 10만 명당 값의 분모: ${esc(area.popSource)}.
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

// ------------------------------------------------------------------ 핵심 기능 1-2: 관측소 실측 이상 탐지 (UV-A·UV-B)
const obs = { meta: null, userPicked: false, seq: 0 };

async function initObs() {
  try {
    obs.meta = await api("/api/obs/meta");
  } catch (e) {
    $("#obsResult").innerHTML = `<p class="err-msg">관측 자료를 불러오지 못했습니다 (${esc(e.message)}).</p>`;
    return;
  }
  $("#obsStn").innerHTML = obs.meta.stations.map((st) =>
    `<option value="${st.id}">${esc(st.name)} (${st.id})</option>`).join("");
  const last = obs.meta.lastDate;
  const d = $("#obsDate");
  d.min = "2016-01-01";
  // 저장 자료 이후 최근 날짜는 서버가 기상청 API허브에서 직접 받아 판정 (어제까지)
  const yesterday = new Date(Date.now() + 9 * 3600e3 - 86400e3).toISOString().slice(0, 10);
  d.max = obs.meta.liveEnabled && yesterday > last ? yesterday : last;
  d.value = d.max;
  $("#obsStn").addEventListener("change", () => { obs.userPicked = true; loadObs(); });
  $("#obsVar").addEventListener("change", loadObs);
  d.addEventListener("change", loadObs);
  followObsStation(true);
}

function followObsStation(force) {
  if (!obs.meta || (obs.userPicked && !force)) return;
  const area = state.selected?.region?.areaNo;
  const m = area && obs.meta.regionStation[area];
  if (m) $("#obsStn").value = m.station;
  loadObs();
}

async function loadObs() {
  const stn = $("#obsStn").value, v = $("#obsVar").value, date = $("#obsDate").value;
  if (!stn || !date) return;
  const my = ++obs.seq;
  $("#obsResult").innerHTML = '<div class="loading">계산 중… (최근 날짜는 기상청 관측을 받아 오느라 몇 초 걸릴 수 있습니다)</div>';
  let r;
  try {
    r = await api(`/api/obs/anomaly?station=${encodeURIComponent(stn)}&variable=${encodeURIComponent(v)}&date=${date}`);
  } catch (e) {
    if (my === obs.seq) $("#obsResult").innerHTML = `<p class="err-msg">${esc(e.message)}</p>`;
    return;
  }
  if (my !== obs.seq) return; // 더 최근 요청이 있으면 버림
  renderObs(r);
}

function renderObs(r) {
  const meta = obs.meta.variables[r.uv_variable];
  const d = meta.digits;
  const tone = OBS_TONE[r.final_result];
  const textTone = r.final_result === "undetermined" ? "#555" : "#fff";
  let html = `<div class="obs-head">
      <span class="chip" style="background:${tone};color:${textTone}">${esc(r.final_label)}</span>
      <span class="val">${r.observed_value == null ? "–" : fmtN(r.observed_value, d)}</span><span class="unit">${esc(r.unit)}</span>
      <span class="unit">${esc(r.station_name)} · ${r.date} · ${esc(r.label)}</span>
    </div>`;
  if (r.historical_mean != null) {
    const lo = Math.min(r.iqr_lower_bound, r.observed_value, r.historical_q1) , hi = Math.max(r.iqr_upper_bound, r.observed_value, r.historical_q3);
    const span = hi - lo || 1;
    const at = (x) => Math.max(0, Math.min(100, ((x - lo) / span) * 100));
    html += `
      <div class="obs-range" title="초록: IQR 정상 범위, 검은 막대: 이 날 값">
        <span class="band" style="left:${at(r.iqr_lower_bound)}%;width:${at(r.iqr_upper_bound) - at(r.iqr_lower_bound)}%"></span>
        <span class="mk" style="left:${at(r.observed_value)}%"></span>
      </div>
      <div class="obs-grid">
        <div>과거 평균<b>${fmtN(r.historical_mean, d)}</b></div>
        <div>표본 표준편차<b>${fmtN(r.historical_std, d)}</b></div>
        <div>Z-score<b>${r.z_score == null ? "–" : fmtN(r.z_score, 2)}</b></div>
        <div>IQR 정상 범위<b>${fmtN(r.iqr_lower_bound, d)} ~ ${fmtN(r.iqr_upper_bound, d)}</b></div>
        <div>표본 / 연도<b>${r.sample_count}개 / ${r.historical_year_count}년</b></div>
      </div>`;
  }
  html += `<ul class="obs-reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  if (r.liveNote) html += `<p class="err-msg">${esc(r.liveNote)}</p>`;
  html += `<details class="more"><summary>기준 기간 보기</summary><p class="src">${esc(r.baseline_period)}</p></details>
    <p class="src">하루 값: 10·11·12·13·14시 정각 관측 ${r.uv_variable === "UVI" ? "중 최댓값" : "평균"} (유효 4개 미만이면 결측). 출처: 기상청 API허브 자외선 관측(kma_sfctm_uv).</p>`;
  $("#obsResult").innerHTML = html + '<div class="obs-wx" id="obsWx"><div class="loading">그날 지상관측 날씨 불러오는 중…</div></div>';
  loadObsWeather(r.station_id, r.date);
}

// 관측 이상 판정을 해석할 때 필요한 그날 날씨 (구름·일조·강수·적설) — 기상청 지상(ASOS) 일자료·시간자료
async function loadObsWeather(station, date) {
  const my = obs.seq;
  let w;
  try {
    w = await api(`/api/obs/weather?station=${encodeURIComponent(station)}&date=${date}`);
  } catch (e) {
    if (my === obs.seq && $("#obsWx")) $("#obsWx").innerHTML = `<p class="src">그날 지상관측 날씨: ${esc(e.message.replace(/^[A-Z_0-9]+: /, ""))}</p>`;
    return;
  }
  if (my !== obs.seq || !$("#obsWx")) return;
  const f = (v, d = 1, u = "") => (v == null ? "–" : `${(+v).toFixed(d)}${u}`);
  const ratio = w.possibleSunshine ? Math.round((w.sunshineHours / w.possibleSunshine) * 100) : null;
  $("#obsWx").innerHTML = `
    <h4>그날 날씨 <small>(${esc(w.stationName)} 지상관측소${w.substitute ? " · 같은 번호 관측소가 없어 가장 가까운 곳" : ""})</small></h4>
    <div class="obs-grid">
      <div>일조시간<b>${f(w.sunshineHours)}시간${ratio != null ? ` (${ratio}%)` : ""}</b></div>
      <div>평균 운량<b>${f(w.cloudAvg)} / 10</b></div>
      <div>강수량<b>${f(w.rain, 1, "mm")}</b></div>
      <div>적설<b>${w.snowDepth == null ? "없음" : f(w.snowDepth, 1, "cm")}</b></div>
      <div>합계 일사량<b>${f(w.solarMJ, 2, " MJ/m²")}</b></div>
    </div>
    ${w.hours.length ? `<div class="wx-hours">${w.hours.map((h) => `<div>${h.time}<b>${h.cloud == null ? "–" : h.cloud}</b>운량</div>`).join("")}</div>` : ""}
    <p class="src">구름이 많거나 비·눈이 온 날은 자외선이 평소보다 낮게, 맑은 날이나 눈이 쌓인 날은 높게 관측될 수 있습니다. 출처: ${esc(w.source)}</p>`;
}

// ------------------------------------------------------------------ 추가 연동: 주소·해의 시각·중기예보·산악기상·산불
async function loadExtras(lat, lon) {
  const areaNo = state.selected?.region?.areaNo;
  state.address = null;
  api(`/api/address?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`)
    .then((a) => { if (state.point?.lat === lat && state.point?.lon === lon) { state.address = a; renderPlace(); } })
    .catch(() => {});
  $("#sunCard").innerHTML = '<h3>오늘 해의 시각</h3><div class="loading">불러오는 중…</div>';
  api(`/api/sun?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`).then(renderSun)
    .catch((e) => { $("#sunCard").innerHTML = `<h3>오늘 해의 시각</h3><p class="err-msg">${esc(e.message)}</p>`; });
  if (areaNo && areaNo !== state.midArea) {
    state.midArea = areaNo;
    $("#midCard").innerHTML = '<h3>5~10일 뒤 날씨 전망</h3><div class="loading">불러오는 중…</div>';
    api(`/api/midterm?areaNo=${areaNo}`).then((m) => { if (state.midArea === areaNo) renderMid(m); })
      .catch((e) => { $("#midCard").innerHTML = `<h3>5~10일 뒤 날씨 전망</h3><p class="err-msg">${esc(e.message)}</p>`; });
  }
  renderFire();
  renderSea();
  renderFarm();
}

function renderSun(s) {
  $("#sunCard").innerHTML = `<h3>오늘 해의 시각</h3>
    <div class="sun-row">
      <div>일출<b>${s.sunrise || "–"}</b></div>
      <div class="peak">남중<b>${s.transit || "–"}</b></div>
      <div>일몰<b>${s.sunset || "–"}</b></div>
    </div>
    <p class="src">해가 가장 높이 뜨는 <b>남중 시각</b> 앞뒤로 자외선이 가장 강합니다. 위 시간대별 예보와 함께 보세요. 출처: ${esc(s.source)}</p>`;
}

function renderMid(m) {
  const wd = "일월화수목금토";
  const icon = (t) => (!t ? "" : t.includes("비") || t.includes("눈") || t.includes("소나기") ? "🌧" : t.includes("흐림") ? "☁️" : t.includes("구름") ? "⛅" : "☀️");
  $("#midCard").innerHTML = `<h3>5~10일 뒤 날씨 전망</h3>
    <div class="mid-list">${m.days.map((d) => {
      const day = wd[new Date(d.date + "T00:00:00Z").getUTCDay()];
      return `<div class="${d.holiday || day === "일" ? "hol" : ""}" title="${esc(d.holiday || "")}">
        <b>${d.date.slice(5).replace("-", "/")}(${day})</b>${icon(d.wfPm || d.wfAm)} ${esc(d.wfPm || d.wfAm || "")}<br>
        ${d.taMin ?? "–"}° / ${d.taMax ?? "–"}°<br>비 ${Math.max(d.rnAm ?? 0, d.rnPm ?? 0)}%${d.holiday ? `<br><small>${esc(d.holiday)}</small>` : ""}</div>`;
    }).join("")}</div>
    <p class="src">맑은 날이 이어지는 주말·공휴일 야외활동은 자외선 대비를 미리 계획하세요. 기온 기준: ${esc(m.tempPoint)} · ${m.issued.replace("T", " ")} 발표. 출처: ${esc(m.source)}</p>`;
}

async function loadMtWx(m) {
  const box = $("#mntWx");
  box.innerHTML = '<div class="loading">산악기상 관측 확인 중…</div>';
  try {
    const r = await api(`/api/mtweather?q=${encodeURIComponent(m.name)}&addr=${encodeURIComponent(m.addr || "")}`);
    if (!r.items.length) { box.innerHTML = '<p class="src">이 산 근처의 산림청 산악기상 관측소를 찾지 못했습니다.</p>'; return; }
    box.innerHTML = `<h4>산 현재 날씨 <small>(${r.match === "name" ? "같은 산 관측소" : "같은 시·군의 산악 관측소"} · ${esc(r.tm)} 관측)</small></h4>
      <div class="mtwx">${r.items.slice(0, 3).map((x) => `<div><b>${esc(x.name)}</b> ${x.ta ?? "–"}°C · 습도 ${x.hm ?? "–"}% · 바람 ${esc(x.wd || "")} ${x.ws ?? "–"}m/s</div>`).join("")}</div>
      <p class="src">산 위는 바람이 강하고 기온이 낮아 햇볕이 약하게 느껴지지만 자외선은 줄지 않습니다. 출처: ${esc(r.source)}</p>`;
  } catch (e) {
    box.innerHTML = `<p class="err-msg">산악기상 정보를 불러오지 못했습니다 (${esc(e.message)}).</p>`;
  }
}

async function renderFire() {
  const card = $("#fireCard");
  const areaNo = state.selected?.region?.areaNo;
  if (state.activity !== "hiking" || !areaNo) { card.hidden = true; return; }
  card.hidden = false;
  card.innerHTML = '<h4>산행 안전: 최근 1년 산불 발생</h4><div class="loading">불러오는 중…</div>';
  try {
    const f = await api(`/api/fires?areaNo=${areaNo}`);
    if (state.activity !== "hiking" || state.selected?.region?.areaNo !== areaNo) return;
    card.innerHTML = `<h4>산행 안전: 최근 1년 산불 발생 (${esc(f.region)})</h4>
      <p>${esc(f.from)} 이후 <b>${f.count}건</b> (피해 면적 ${f.area}ha) · 전국 ${f.nationCount}건</p>
      ${f.recent.length ? `<ul class="fire-list">${f.recent.map((x) => `<li>${x.date} ${esc(x.gungu)} — ${esc(x.cause || "원인 미상")}</li>`).join("")}</ul>` : ""}
      <p class="src">산에서는 화기 사용·흡연이 금지됩니다. 출처: ${esc(f.source)}</p>`;
  } catch (e) {
    card.innerHTML = `<h4>산행 안전: 산불 발생</h4><p class="err-msg">${esc(e.message)}</p>`;
  }
}

// ------------------------------------------------------------------ ② 물놀이: 가까운 해수욕장 바다 상태 (기상청 전국 해수욕장 날씨)
async function renderSea() {
  const card = $("#seaCard");
  const p = state.point;
  if (state.activity !== "water" || !p) { card.hidden = true; return; }
  card.hidden = false;
  card.innerHTML = '<h4>가까운 해수욕장 바다 상태</h4><div class="loading">불러오는 중…</div>';
  try {
    const b = await api(`/api/beach?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`);
    if (state.activity !== "water" || state.point !== p) return;
    const t = (x) => (x ? `${x.slice(8, 10)}:${x.slice(10, 12)}` : "");
    const f = b.fcst || {};
    card.innerHTML = `<h4>가까운 해수욕장 바다 상태 <small class="h-sub">기상청 해수욕장 예보 지점 ${b.num}번 · 약 ${b.km}km${b.tideStation ? " · " + esc(b.tideStation) + " 조위 권역" : ""}</small></h4>
      <div class="mtwx">
        <div>수온 <b>${b.waterTemp ?? "–"}°C</b>${b.waterTempTime ? ` <small>${t(b.waterTempTime)} 관측</small>` : ""}</div>
        <div>파고 <b>${b.wave ?? "–"}m</b>${b.waveTime ? ` <small>${t(b.waveTime)} 관측</small>` : ""}</div>
        <div>오늘 최고기온 <b>${f.tmpMax ?? "–"}°C</b></div>
        <div>최대 풍속 <b>${f.windMax ?? "–"}m/s</b> · 최대 파고 예보 <b>${f.waveMax ?? "–"}m</b></div>
      </div>
      ${b.km > 30 ? `<p class="src">선택한 위치에서 가장 가까운 해수욕장 지점도 ${b.km}km 떨어져 있어 참고용입니다.</p>` : ""}
      <p class="src">물 위에서는 바닷물 반사가 더해지고, 물속에 있어도 자외선은 닿습니다. 물에서 나온 뒤에는 차단제를 다시 바르세요. 기상청 API가 해수욕장 이름은 주지 않아 번호와 거리로 표시합니다. 출처: ${esc(b.source)}</p>`;
  } catch (e) {
    card.innerHTML = `<h4>가까운 해수욕장 바다 상태</h4><p class="err-msg">${esc(e.message)}</p>`;
  }
}

// ------------------------------------------------------------------ ② 야외 근로(농사일): 시·군 농업주산지 날씨 (법정동코드 + 농업주산지 상세날씨)
async function renderFarm() {
  const card = $("#farmCard");
  const areaNo = state.selected?.region?.areaNo;
  if (state.activity !== "worker" || !areaNo) { card.hidden = true; return; }
  card.hidden = false;
  if (state.farmArea !== areaNo) {
    state.farmArea = areaNo;
    card.innerHTML = '<h4>농사일이라면: 우리 시·군 농업주산지 날씨</h4><div class="loading">시·군·구 목록 불러오는 중…</div>';
    try {
      const sg = await api(`/api/sigungu?areaNo=${areaNo}`);
      if (state.farmArea !== areaNo) return;
      const want = state.address?.sigungu || "";
      const items = sg.items.filter((x) => !/\S+시 \S+구$/.test(x.name)); // 시 아래 구는 주산지 단위가 아니므로 제외
      const pick = items.find((x) => want && want.startsWith(x.name)) || items[0];
      card.innerHTML = `<h4>농사일이라면: 우리 시·군 농업주산지 날씨</h4>
        <label class="row-lbl">시·군·구 <select id="farmSel">${items.map((x) =>
          `<option value="${x.code}" ${x === pick ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
        <div id="farmBody"></div>
        <p class="src">지역 코드: ${esc(sg.source)}</p>`;
      $("#farmSel").addEventListener("change", (e) => loadFarm(e.target.value));
      if (pick) loadFarm(pick.code);
    } catch (e) {
      card.innerHTML = `<h4>농사일이라면</h4><p class="err-msg">${esc(e.message)}</p>`;
    }
  }
}
async function loadFarm(code) {
  const box = $("#farmBody");
  if (!box) return;
  box.innerHTML = '<div class="loading">불러오는 중…</div>';
  try {
    const f = await api(`/api/farmwx?areaId=${code}`);
    if ($("#farmSel")?.value !== code) return;
    if (!f.isMainArea) {
      box.innerHTML = '<p class="src">이 시·군·구는 기상청 농업주산지 상세날씨 대상 지역이 아닙니다. 다른 시·군을 골라 보세요.</p>';
      return;
    }
    box.innerHTML = `<div class="mtwx">
        <div>${esc(f.date)} 최고 <b>${f.taMax ?? "–"}°C</b> · 최저 <b>${f.taMin ?? "–"}°C</b></div>
        <div>평균 습도 <b>${f.rhm ?? "–"}%</b> · 강수 <b>${f.rain ?? "–"}mm</b> · 바람 <b>${f.wind ?? "–"}m/s</b></div>
        ${f.warnings ? `<div>기상특보 <b>${f.warnings}건</b></div>` : ""}
      </div>
      <p class="src">주산지 작물: ${f.crops.map(esc).join(", ")}</p>
      <p class="src">밭일·과수원 일은 한낮에 오래 밖에 있게 되어 하루 누적 노출이 커집니다. 작업 시간을 ④ 누적 노출 탭에 넣어 보세요. 출처: ${esc(f.source)} (어제 일통계)</p>`;
  } catch (e) {
    box.innerHTML = `<p class="err-msg">${esc(e.message)}</p>`;
  }
}

// ------------------------------------------------------------------ ③ 건강: 성인 만성질환 유병률 (질병관리청 국민건강영양조사)
async function renderChronic() {
  const card = $("#chronicCard");
  try {
    const k = await api("/api/knhanes");
    if (!k.items.length) { card.hidden = true; return; }
    card.innerHTML = `<h3>자외선 걱정에 야외활동을 끊지는 마세요 <small class="h-sub">성인 만성질환 유병률 (${esc(k.items[0].year)}년)</small></h3>
      <div class="dz-sum">${k.items.map((x) => `<div><div class="k">${esc(x.name)}</div><div class="n">${x.all ?? "–"}<small>%</small></div>
        <div class="k">남 ${x.male ?? "–"} · 여 ${x.female ?? "–"}</div></div>`).join("")}</div>
      <p class="src">우리나라 성인 열 명 중 두세 명이 고혈압·고콜레스테롤혈증을 가지고 있고, 이런 만성질환 관리에는 꾸준한 신체활동이 권장됩니다(WHO 신체활동 지침). 자외선이 강한 한낮을 피해 아침·저녁에 걷고, 낮에 나갈 때는 모자·차단제를 챙기세요.</p>
      <p class="src">이 통계는 자외선과 이 질환들의 관련을 보여 주는 자료가 아닙니다. 출처: ${esc(k.source)}</p>`;
  } catch (e) {
    card.hidden = true;
  }
}

// ------------------------------------------------------------------ ① 자료 상태 점검: 생활안전지도 자외선지수 최신 발표 시각
async function renderDataStatus() {
  const box = $("#dataStatusBody");
  try {
    const s = await api("/api/safemap/status");
    const uv = s.uv || {};
    const when = uv.latest ? `${uv.latest.slice(0, 4)}-${uv.latest.slice(4, 6)}-${uv.latest.slice(6, 8)} ${uv.latest.slice(8, 10)}시` : "확인 불가";
    box.innerHTML = `<table class="params">
        <tr><td>기상청 생활기상지수</td><td>${esc(state.selected?.uv?.issued?.replace("T", " ") || "–")} 발표 · <b>화면의 자외선지수로 사용</b></td></tr>
        <tr><td>생활안전지도 자외선지수</td><td>${esc(when)} 발표${uv.ageDays != null ? ` (약 ${Math.round(uv.ageDays)}일 전)` : ""} · ${uv.usable ? "최신" : "<b>오래된 자료라 판단에 쓰지 않음</b>"}</td></tr>
        <tr><td>생활안전지도 단기예보</td><td>${s.forecast?.ok ? `시·군·구 ${s.forecast.count}곳 응답` : "응답 없음"} · ${s.forecast?.hasDate ? "날짜 있음" : "<b>날짜 정보가 없어 쓰지 않음</b>"}</td></tr>
      </table>
      <p class="src">같은 자외선 정보를 주는 기관 자료를 함께 확인해서, 가장 최신이고 날짜가 분명한 기상청 자료로 판단합니다. 출처: 기상청, ${esc(s.source)}</p>`;
  } catch (e) {
    box.innerHTML = `<p class="err-msg">${esc(e.message)}</p>`;
  }
}

// ------------------------------------------------------------------ 탭
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
  document.querySelectorAll(".tabpane").forEach((p) => p.classList.toggle("on", p.id === "tab-" + t.dataset.tab));
}));

// ------------------------------------------------------------------ 시작
(async function init() {
  // 한 부분이 실패해도 나머지 기능은 동작하도록 각각 분리
  [initAge, initDose, initActivity, initHealth, () => setAgeGroup(state.ageGroup), initObs].forEach((fn) => {
    try { fn(); } catch (e) { console.error("초기화 실패:", fn.name, e); }
  });
  renderChronic();
  $("#uvTypes").innerHTML = `<details class="more inner" open><summary>자외선 A·B란?</summary><dl>${UV_TYPES.map((t) =>
    `<dt>${t.k} <small>${t.nm}</small></dt><dd>${esc(t.d)}</dd>`).join("")}</dl>
    <p class="src">출처: ${esc(WHO_GUIDE_NAME)} · 질병관리청 국가건강정보포털</p></details>`;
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
    renderDataStatus();
  } catch (e) {
    $("#topMeta").textContent = "자료 수신 실패";
    $("#placeName").textContent = "서버에 연결하지 못했습니다";
    $("#placeSub").innerHTML = `<span class="err-msg">${esc(e.message)} — python server.py 로 실행했는지 확인하세요.</span>`;
  }
})();
