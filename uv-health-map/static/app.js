// 자외선 건강지도 - 화면 로직
const $ = (s) => document.querySelector(s);
const f1 = (v) => (v == null || isNaN(+v) ? "-" : (+v).toFixed(1));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// 한국어 조사 고르기: josa("2", "은는") → "2는", josa("0.0", "으로") → "0.0으로"
function josa(word, pair) {
  const w = String(word).replace(/[\s)\]%+]+$/, "");
  const last = w.slice(-1);
  let jong = 0; // 0 받침 없음, 1 받침 있음, 2 ㄹ받침
  if (/[0-9]/.test(last)) jong = { 0: 1, 1: 2, 2: 0, 3: 1, 4: 0, 5: 0, 6: 1, 7: 2, 8: 2, 9: 0 }[last];
  else if (/[가-힣]/.test(last)) { const j = (last.charCodeAt(0) - 0xac00) % 28; jong = j === 0 ? 0 : j === 8 ? 2 : 1; }
  else if (/[a-zA-Z]/.test(last)) jong = /[lmnr]/i.test(last) ? 1 : 0;
  const [a, b] = pair === "으로" ? ["으로", "로"] : [pair[0], pair[1]];
  if (pair === "으로") return word + (jong === 1 ? a : b);
  return word + (jong ? a : b);
}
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
// 지도용: 같은 단계 안에서도 지수 1점마다 옅은 색 → 짙은 색 (ink = 숫자 글자색)
const UV_SHADES = [
  { bg: "#a8dcb5", ink: "#1d4a2c" }, { bg: "#3a9d5d", ink: "#fff" }, { bg: "#1f6b3a", ink: "#fff" },   // 낮음 0·1·2
  { bg: "#f4d774", ink: "#5a4300" }, { bg: "#d4a20f", ink: "#fff" }, { bg: "#9c7300", ink: "#fff" },   // 보통 3·4·5
  { bg: "#f0a06a", ink: "#5a2a08" }, { bg: "#c4550f", ink: "#fff" },                                   // 높음 6·7
  { bg: "#ec7b73", ink: "#fff" }, { bg: "#d1352b", ink: "#fff" }, { bg: "#9a1f18", ink: "#fff" },      // 매우높음 8·9·10
  { bg: "#b48ad0", ink: "#fff" }, { bg: "#7b3fa0", ink: "#fff" }, { bg: "#4b2069", ink: "#fff" },      // 위험 11·12·13+
];
const uviShade = (uvi) => UV_SHADES[Math.max(0, Math.min(UV_SHADES.length - 1, Math.round(uvi)))];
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
    const sh = uviShade(v);
    return { color: sh.bg, ink: sh.ink, html: v, sub: r.name };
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
      ? `<div class="uv-pin z${size}${sel}" style="background:${p.color};color:${p.ink || "#fff"};width:${size}px;height:${size}px"><span class="v">${p.html}${fb}</span><small>${esc(p.sub)}</small></div>`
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
  const hh = (iso) => iso.slice(5, 13).replace("T", " ").replace("-", "/") + "시";
  const merged = s.uv.todayIssued && s.uv.todayIssued !== s.uv.issued && day === "오늘";
  const issuedTxt = merged ? `기상청 ${hh(s.uv.todayIssued)} 발표 <small>(최신 ${s.uv.issued.slice(11, 13)}시)</small>` : `기상청 ${hh(s.uv.issued)} 발표`;
  $("#placeSub").innerHTML = `${day}(${s.targetDay.slice(5).replace("-", "/")}) 예보 최대 기준 · ${issuedTxt}` +
    (s.fallbackFrom ? `<br><span class="badge">기상청 결측 → 인접 ${esc(s.fallbackFrom)} 자료로 대체</span>` : "") +
    (s.kmaRegion && !s.fallbackFrom ? `<br><span class="badge">자외선지수: 기상청 ${esc(s.kmaRegion)} 발표값</span>` : "");
  if (state.address?.text) $("#placeSub").innerHTML += `<div class="place-addr">📍 ${esc(state.address.text)} <small>(디지털트윈국토)</small></div>`;
  const w = state.weather;
  $("#wxBox").innerHTML = w
    ? `<span class="wx-t"><b>${w.tmpMax != null ? Math.round(w.tmpMax) + "°" : "-"}</b> / ${w.tmpMin != null ? Math.round(w.tmpMin) + "°" : "-"}</span><br>${esc(w.sky)}${w.pty && w.pty !== "없음" ? " · " + esc(w.pty) : ""}`
    : "";
  renderTodayWx();
}

// ------------------------------------------------------------------ 지도 오른쪽 아래: 오늘의 날씨 + 옷차림 한마디
// 옷차림은 흔히 쓰는 '기온별 옷차림' 구간(하루 최고·최저 기온의 평균 기준)을 참고한 생활 안내이며 건강 판정이 아님
// look: 캐릭터에 입힐 옷 (top 상의, sleeve short|long|none, outer 겉옷, bottom 하의, shoes 신발, extra 소품)
const CLOTHES = [
  { min: 28, wear: "민소매나 반팔, 반바지 같은 가벼운", mood: "무더운",
    items: ["민소매·반팔", "반바지", "샌들"],
    look: { top: "#7cc6e8", sleeve: "none", bottom: "shorts", bottomColor: "#4f7fb3", shoes: "sandal" } ,
    itemsF: ["민소매 블라우스", "플레어 스커트", "샌들"],
    lookF: { top: "#f7a8b8", sleeve: "none", bottom: "skirt", bottomColor: "#f3e3a6", shoes: "sandal" } },
  { min: 23, wear: "반팔이나 얇은 셔츠, 면바지", mood: "더운",
    items: ["반팔", "얇은 면바지", "운동화"],
    look: { top: "#9fd8a8", sleeve: "short", bottom: "pants", bottomColor: "#d9c49a", shoes: "sneaker" } ,
    itemsF: ["반팔 블라우스", "미디 스커트", "운동화"],
    lookF: { top: "#c9b6e4", sleeve: "short", bottom: "skirt", bottomColor: "#5b7fb0", shoes: "sneaker" } },
  { min: 20, wear: "얇은 긴팔이나 가디건, 면바지", mood: "포근한",
    items: ["얇은 긴팔", "면바지", "운동화"],
    look: { top: "#f3e3a6", sleeve: "long", bottom: "pants", bottomColor: "#d9c49a", shoes: "sneaker" } ,
    itemsF: ["얇은 긴팔 블라우스", "롱스커트", "플랫슈즈"],
    lookF: { top: "#fbe1c8", sleeve: "long", bottom: "longskirt", bottomColor: "#8fb09a", shoes: "loafer" } },
  { min: 17, wear: "얇은 니트나 맨투맨, 가디건", mood: "선선한",
    items: ["얇은 니트·맨투맨", "가디건", "긴바지", "운동화"],
    look: { top: "#f4b8a4", sleeve: "long", outer: "cardigan", outerColor: "#8fa7c9", bottom: "pants", bottomColor: "#566a8a", shoes: "sneaker" } ,
    itemsF: ["얇은 니트", "가디건", "슬랙스", "운동화"],
    lookF: { top: "#f6c7d0", sleeve: "long", outer: "cardigan", outerColor: "#c7b3d9", bottom: "pants", bottomColor: "#566a8a", shoes: "sneaker" } },
  { min: 12, wear: "가벼운 재킷이나 가디건", mood: "쌀쌀한",
    items: ["긴팔 티", "가벼운 재킷", "청바지", "운동화"],
    look: { top: "#f2f2f2", sleeve: "long", outer: "jacket", outerColor: "#6f8f6a", bottom: "pants", bottomColor: "#3f5f8f", shoes: "sneaker" } ,
    itemsF: ["긴팔 티", "가벼운 재킷", "청바지", "운동화"],
    lookF: { top: "#f2f2f2", sleeve: "long", outer: "jacket", outerColor: "#c98f6a", bottom: "pants", bottomColor: "#3f5f8f", shoes: "sneaker" } },
  { min: 9, wear: "재킷이나 트렌치코트, 니트", mood: "꽤 쌀쌀한",
    items: ["니트", "트렌치코트", "긴바지", "구두"],
    look: { top: "#c96f5a", sleeve: "long", outer: "trench", outerColor: "#cdb083", bottom: "pants", bottomColor: "#4a4f5c", shoes: "loafer" } ,
    itemsF: ["니트", "트렌치코트", "슬랙스", "앵클부츠"],
    lookF: { top: "#7a8fb0", sleeve: "long", outer: "trench", outerColor: "#d8bf94", bottom: "pants", bottomColor: "#3b3f48", shoes: "boot" } },
  { min: 5, wear: "코트에 니트, 내복", mood: "추운",
    items: ["니트 + 내복", "울 코트", "기모 바지", "부츠"],
    look: { top: "#e2c9a0", sleeve: "long", outer: "coat", outerColor: "#34465f", bottom: "pants", bottomColor: "#3b3f48", shoes: "boot" } ,
    itemsF: ["니트 + 내복", "롱코트", "기모 바지", "부츠"],
    lookF: { top: "#f2f2f2", sleeve: "long", outer: "coat", outerColor: "#a8744f", bottom: "pants", bottomColor: "#3b3f48", shoes: "boot" } },
  { min: -99, wear: "패딩이나 두꺼운 코트, 목도리와 장갑", mood: "매우 추운",
    items: ["두꺼운 패딩", "목도리", "장갑", "털모자", "방한화"],
    look: { top: "#e2c9a0", sleeve: "long", outer: "padding", outerColor: "#2f4f7a", bottom: "pants", bottomColor: "#3b3f48", shoes: "boot",
      scarf: true, gloves: true, beanie: true } ,
    itemsF: ["두꺼운 패딩", "목도리", "장갑", "털모자", "방한화"],
    lookF: { top: "#f2f2f2", sleeve: "long", outer: "padding", outerColor: "#e6dccb", bottom: "pants", bottomColor: "#3b3f48", shoes: "boot", scarf: true, gloves: true, beanie: true } },
];

// 오늘의 옷차림 캐릭터 (직접 그린 단순 SVG)
function outfitSvg(look, ex, female) {
  const SKIN = "#f6d3b3", SKIN_D = "#e8b994", HAIR = "#3b2a22", INK = "#2b3440";
  const L = look, p = [];
  const shade = (hex, k) => { // 같은 색의 조금 어두운 톤
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return "#" + [n >> 16, (n >> 8) & 255, n & 255].map(f).map((v) => v.toString(16).padStart(2, "0")).join("");
  };
  // 우산 (뒤쪽)
  if (ex.umbrella) p.push(`<path d="M95 116 L102 40" stroke="${INK}" stroke-width="2.4"/>
    <path d="M68 44 Q102 4 138 38 Z" fill="#5b8def" stroke="${shade("#5b8def", .75)}" stroke-width="1.5"/>
    <path d="M68 44 Q85 32 102 40 Q120 28 138 38" fill="none" stroke="${shade("#5b8def", .75)}" stroke-width="1.5"/>`);
  // 여성: 뒷머리 (몸 뒤쪽)
  if (female) p.push(`<path d="M37 36 Q35 9 60 9 Q85 9 83 36 L87 76 Q60 84 33 76 Z" fill="${HAIR}"/>`);
  // 다리
  p.push(`<rect x="44" y="120" width="14" height="56" rx="6" fill="${SKIN}"/><rect x="62" y="120" width="14" height="56" rx="6" fill="${SKIN}"/>`);
  // 하의
  if (L.bottom === "skirt" || L.bottom === "longskirt") {
    const y = L.bottom === "skirt" ? 146 : 164;
    p.push(`<path d="M41 116 H79 L${L.bottom === "skirt" ? 88 : 84} ${y} H${L.bottom === "skirt" ? 32 : 36} Z" fill="${L.bottomColor}"/>
      <path d="M50 122 L46 ${y - 2} M70 122 L74 ${y - 2}" stroke="${shade(L.bottomColor, .85)}" stroke-width="1.2"/>`);
  } else if (L.bottom === "shorts") p.push(`<path d="M40 116 H80 L82 146 H62 L60 132 L58 146 H38 Z" fill="${L.bottomColor}"/>`);
  else p.push(`<path d="M40 116 H80 L80 176 H62 L60 132 L58 176 H40 Z" fill="${L.bottomColor}"/>
    <path d="M60 132 V170" stroke="${shade(L.bottomColor, .8)}" stroke-width="1.2"/>`);
  // 신발
  const shoe = { sandal: ["#c98a52", 5], sneaker: ["#ffffff", 8], loafer: ["#4a3328", 7], boot: ["#6b4a35", 16] }[L.shoes];
  [[51], [69]].forEach(([cx]) => {
    if (L.shoes === "sandal") p.push(`<rect x="${cx - 9}" y="176" width="18" height="4" rx="2" fill="${shoe[0]}"/><path d="M${cx - 5} 176 L${cx} 170 L${cx + 5} 176" stroke="${shoe[0]}" stroke-width="2.4" fill="none"/>`);
    else p.push(`<path d="M${cx - 8} ${182 - shoe[1]} H${cx + 6} Q${cx + 12} ${182 - shoe[1] / 2} ${cx + 12} 182 H${cx - 9} Z" fill="${shoe[0]}" stroke="${L.shoes === "sneaker" ? "#9aa5b1" : shade(shoe[0], .7)}" stroke-width="1.2"/>`
      + (L.shoes === "sneaker" ? `<path d="M${cx - 8} 179 H${cx + 11}" stroke="#5b8def" stroke-width="2"/>` : ""));
  });
  // 팔 (피부)
  p.push(`<rect x="22" y="66" width="13" height="50" rx="6.5" fill="${SKIN}" transform="rotate(8 28 66)"/>
    <rect x="85" y="66" width="13" height="50" rx="6.5" fill="${SKIN}" transform="rotate(-8 92 66)"/>`);
  // 상의 + 소매
  const sl = L.sleeve === "long" ? 50 : L.sleeve === "short" ? 20 : 0;
  if (sl) p.push(`<rect x="21" y="64" width="15" height="${sl}" rx="7" fill="${L.top}" transform="rotate(8 28 66)"/>
    <rect x="84" y="64" width="15" height="${sl}" rx="7" fill="${L.top}" transform="rotate(-8 92 66)"/>`);
  if (L.sleeve === "none") p.push(`<path d="M44 64 Q60 74 76 64 L82 120 H38 Z" fill="${L.top}"/>`);
  else p.push(`<path d="M36 68 Q60 58 84 68 L82 120 H38 Z" fill="${L.top}"/><path d="M52 62 Q60 70 68 62" fill="none" stroke="${shade(L.top, .8)}" stroke-width="1.5"/>`);
  // 겉옷
  const o = L.outer, oc = L.outerColor;
  if (o) {
    const len = { cardigan: 122, jacket: 124, trench: 150, coat: 146, padding: 132 }[o];
    const w = o === "padding" ? 4 : 0;
    const oSleeve = `<rect x="${20 - w / 2}" y="63" width="${17 + w}" height="52" rx="8" fill="${oc}" transform="rotate(8 28 66)"/>
      <rect x="${83 - w / 2}" y="63" width="${17 + w}" height="52" rx="8" fill="${oc}" transform="rotate(-8 92 66)"/>`;
    p.push(oSleeve);
    if (o === "cardigan" || o === "jacket") { // 앞이 열린 겉옷
      p.push(`<path d="M35 68 Q46 60 54 62 L56 ${len} H37 Z" fill="${oc}"/><path d="M85 68 Q74 60 66 62 L64 ${len} H83 Z" fill="${oc}"/>`);
      if (o === "jacket") p.push(`<path d="M54 62 L49 80 L55 84" fill="none" stroke="${shade(oc, .75)}" stroke-width="1.5"/><path d="M66 62 L71 80 L65 84" fill="none" stroke="${shade(oc, .75)}" stroke-width="1.5"/>`);
      else p.push(`<circle cx="53" cy="88" r="1.4" fill="${shade(oc, .6)}"/><circle cx="53" cy="100" r="1.4" fill="${shade(oc, .6)}"/>`);
    } else { // 앞을 여민 겉옷
      p.push(`<path d="M${34 - w} 68 Q60 56 ${86 + w} 68 L${88 + w} ${len} H${32 - w} Z" fill="${oc}"/>`);
      if (o === "padding") [80, 96, 112].forEach((y) => p.push(`<path d="M${33 - w} ${y} Q60 ${y + 4} ${87 + w} ${y}" fill="none" stroke="${shade(oc, .75)}" stroke-width="1.6"/>`));
      if (o === "padding") p.push(`<path d="M60 62 V${len}" stroke="${shade(oc, .65)}" stroke-width="1.6"/>`);
      if (o === "trench") p.push(`<path d="M32 108 H88" stroke="${shade(oc, .7)}" stroke-width="4"/><rect x="56" y="104" width="8" height="8" fill="none" stroke="${shade(oc, .55)}" stroke-width="1.5"/>
        <path d="M52 62 L58 84 L60 ${len}" fill="none" stroke="${shade(oc, .75)}" stroke-width="1.4"/><path d="M68 62 L62 84" fill="none" stroke="${shade(oc, .75)}" stroke-width="1.4"/>`);
      if (o === "coat") p.push(`<path d="M52 62 L58 82 L60 ${len}" fill="none" stroke="${shade(oc, .7)}" stroke-width="1.4"/><path d="M68 62 L62 82" fill="none" stroke="${shade(oc, .7)}" stroke-width="1.4"/>
        ${[92, 108, 124].map((y) => `<circle cx="65" cy="${y}" r="1.8" fill="${shade(oc, 1.6)}"/>`).join("")}`);
    }
  }
  // 손 / 장갑
  const hand = L.gloves || ex.gloves ? "#c0392b" : SKIN;
  p.push(`<circle cx="25" cy="118" r="6.5" fill="${hand}"/><circle cx="95" cy="118" r="6.5" fill="${hand}"/>`);
  // 목 · 머리 · 얼굴
  p.push(`<rect x="55" y="54" width="10" height="9" fill="${SKIN_D}"/>
    <circle cx="60" cy="36" r="21" fill="${SKIN}"/>
    ${female ? `<path d="M39 36 Q39 12 60 12 Q81 12 81 36 Q72 22 57 25 Q47 27 39 36 Z" fill="${HAIR}"/>`
      : `<path d="M39 36 Q38 13 60 13 Q83 13 81 36 Q74 24 60 25 Q47 24 39 36 Z" fill="${HAIR}"/>`}
    <circle cx="52" cy="38" r="2.3" fill="${INK}"/><circle cx="68" cy="38" r="2.3" fill="${INK}"/>
    <circle cx="47" cy="45" r="3" fill="#f2a5a0" opacity=".6"/><circle cx="73" cy="45" r="3" fill="#f2a5a0" opacity=".6"/>
    <path d="M55 47 Q60 51 65 47" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`);
  if (ex.sunglasses) p.push(`<rect x="45" y="34" width="13" height="8" rx="3" fill="${INK}"/><rect x="62" y="34" width="13" height="8" rx="3" fill="${INK}"/><path d="M58 37 H62" stroke="${INK}" stroke-width="1.6"/>`);
  if (L.beanie) p.push(`<path d="M38 30 Q38 8 60 8 Q82 8 82 30 Z" fill="#d1495b"/><rect x="37" y="26" width="46" height="7" rx="3.5" fill="#b33a4b"/><circle cx="60" cy="7" r="4.5" fill="#f4f1ee"/>`);
  else if (ex.cap) p.push(`<path d="M39 27 Q40 10 60 10 Q80 10 81 27 Z" fill="#f2c14e"/><path d="M76 25 Q92 24 96 29 L78 29 Z" fill="${shade("#f2c14e", .8)}"/>`);
  if (L.scarf || ex.scarf) p.push(`<rect x="44" y="54" width="32" height="10" rx="5" fill="#e07a5f"/><rect x="64" y="58" width="8" height="24" rx="3" fill="#d0684e"/>
    <path d="M65 76 H71" stroke="#f4d1c6" stroke-width="1.2"/>`);
  return `<svg class="wr-char" viewBox="0 0 140 190" role="img" aria-label="오늘의 옷차림 ${female ? "여성" : "남성"} 캐릭터">${p.join("")}</svg>`;
}

// 오늘의 옷차림: 설명은 날씨 문구 밑에 늘 보이고, 캐릭터 그림은 버튼을 눌러 펼침
function wearHtml(c, o) {
  const ex = {
    umbrella: !!o.wet,
    cap: o.uvi >= 3 && !c.look.beanie,  // 털모자 쓰는 날은 모자 대신
    sunglasses: o.uvi >= 3 || !!o.snow,
    scarf: o.wind != null && o.wind >= 7,
  };
  const extra = [];
  if (ex.umbrella) extra.push("우산");
  if (ex.cap) extra.push("모자");
  if (ex.sunglasses) extra.push(o.uvi >= 3 ? "선글라스" : "선글라스 (눈 반사광)");
  if (o.uvi >= 3) extra.push("자외선차단제");
  if (ex.scarf && !c.look.scarf) extra.push("목도리 (바람)");
  return `<details class="tw-wear"${state.wearOpen ? " open" : ""}>
      <summary><span class="wr-show">👕 오늘의 옷차림 보기</span><span class="wr-hide">옷차림 숨기기</span></summary>
      <div class="wr-body">
        ${[["남성", c.look, c.items, false], ["여성", c.lookF, c.itemsF, true]].map(([who, look, items, f]) => `
          <figure class="wr-col">
            ${outfitSvg(look, ex, f)}
            <figcaption><b>${who} 추천</b>${items.map((x) => esc(x)).join(" · ")}</figcaption>
          </figure>`).join("")}
      </div>
      ${extra.length ? `<p class="wr-extra"><b>함께 챙기기</b> ${extra.map((x) => esc(x)).join(" · ")}</p>` : ""}
    </details>`;
}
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
  const line = c ? `오늘은 ${skyWord} ${c.mood} 날이에요.` : `오늘 날씨: ${esc(sky || "-")}`;
  if (wet || +(now.pop ?? w.pop) >= 60) tips.push("☂️ 우산을 챙기세요");
  if (hi != null && lo != null && hi - lo >= 10) tips.push("🧥 일교차가 커요, 겉옷을 하나 더");
  if (now.wind != null && now.wind >= 7) tips.push("💨 바람이 강해 더 춥게 느껴질 수 있어요");
  if (w.snow?.likelyOnGround) tips.push("❄️ 눈길 미끄럼 주의, 눈에 반사된 자외선도 조심");
  box.innerHTML = `
    <div class="tw-head"><b>오늘의 날씨 · 자외선</b><span>${esc(s.region.name)}${now.time ? ` · ${now.time} 예보` : ""}</span></div>
    <div class="tw-main">
      <span class="tw-ico" aria-hidden="true">${skyIcon(sky, pty)}</span>
      <span class="tw-tmp">${now.tmp != null ? Math.round(now.tmp) : "–"}<small>°</small></span>
      <span class="tw-meta">${esc(sky || "-")}${wet ? " · " + esc(pty) : ""}<br>
        최고 ${hi != null ? Math.round(hi) + "°" : "–"} · 최저 ${lo != null ? Math.round(lo) + "°" : "–"}</span>
    </div>
    ${todayUvHtml(s)}
    <p class="tw-line">${line}${c ? `<span class="tw-wear-say">👕 ${esc(c.wear)} 차림을 추천해요.</span>` : ""}</p>
    ${c ? wearHtml(c, { wet, wind: now.wind, snow: w.snow?.likelyOnGround, uvi: s.uv?.todayMax, base }) : ""}
    ${tips.length ? `<ul class="tw-tips">${tips.map((t) => `<li>${t}</li>`).join("")}</ul>` : ""}
    <div class="tw-src">기상청 단기예보·자외선지수 예보 · 옷차림은 흔히 쓰는 기온별 기준을 참고한 안내</div>`;
}
document.addEventListener("toggle", (e) => {
  if (e.target.classList?.contains("tw-wear")) state.wearOpen = e.target.open;
}, true);
// 오늘의 자외선 예보 (기상청 자외선지수 예보, 3시간 간격)
function todayUvHtml(s) {
  const uv = s.uv || {};
  const max = uv.todayMax;
  if (max == null) return "";
  const lv = levelOf(max);
  const today = todayStr();
  const slots = (uv.slots || []).filter((x) => x.time.slice(0, 10) === today && x.uvi != null);
  const hour = (t) => +t.slice(11, 13);
  let when = "";
  const strong = slots.filter((x) => x.uvi >= 3);
  if (strong.length) {
    when = strong.length === 1 ? `강한 때 ${hour(strong[0].time)}시 전후` : `강한 시간 ${hour(strong[0].time)}~${hour(strong[strong.length - 1].time)}시`;
  } else {
    const peak = slots.find((x) => x.uvi === max);
    if (peak && max > 0) when = `가장 강한 때 ${hour(peak.time)}시 전후`;
  }
  const tip = max >= 8 ? "한낮 외출은 피하고, 모자·선글라스·차단제 꼭 챙기세요"
    : max >= 6 ? "한낮엔 그늘로, 모자·선글라스·차단제를 챙기세요"
    : max >= 3 ? "2시간 넘게 밖에 있으면 차단제를 바르세요"
    : "대부분 안전해요. 눈·물가에선 반사광에 선글라스";
  const tmr = uv.tomorrowMax;
  return `<div class="tw-uv">
      <span class="tw-uv-badge" style="background:${lv.color}">☀️ ${max}</span>
      <span class="tw-uv-txt"><b>자외선 ${esc(lv.key)}</b>${when ? " · " + when : ""}${tmr != null ? ` · 내일 ${tmr} ${esc(levelOf(tmr).key)}` : ""}<br>${tip}</span>
    </div>`;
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
    <div class="lbl">① 절대 위험도 <small>${s.targetDay === todayStr() ? "오늘" : "내일"} 예보 최대</small></div>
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
      <div class="big plain" style="color:#6b737c">${PLAIN.undetermined.word}</div>
      <div class="sub">${esc(a.reason)}</div>`;
    $("#anoDetail").innerHTML = `<p class="ano-say">${PLAIN.undetermined.emoji} 비교할 과거 자료가 부족해 판단을 미뤘어요. <small>${esc(a.reason)}</small></p>
      <p class="src">${esc(a.station.name)} 관측소 · ${esc(a.period)}</p>`;
  } else {
    const n = a.normal;
    const tone = OBS_TONE[a.final];
    const pl = PLAIN[a.final] || PLAIN.normal;
    const below = Math.round(a.percentile);
    const md = (iso) => `${+iso.slice(5, 7)}월 ${+iso.slice(8, 10)}일`;
    $("#anoCard").innerHTML = `
      <span class="bar" style="background:${tone}"></span>
      <div class="lbl">② 평년 대비 <span class="badge ok">실측 기준</span></div>
      <div class="big plain" style="color:${plainTone(a.final)}">${pl.word}</div>
      <div class="sub">오늘 예보 최대 <b>${v}</b> · 평년 <b>${(+n.mean).toFixed(1)}</b> (차이 <b>${signed(a.diff)}</b>)<br><small>평년 = 지난 ${n.years}년 같은 시기 실제 관측 평균</small></div>`;
    $("#anoDetail").innerHTML = `
      <p class="ano-say">${pl.emoji} <b>${esc(s.region.name)}</b>의 오늘 자외선지수 예보 최대 <b>${v}</b>${josa(v, "은는").slice(String(v).length)}
        평년(지난 ${n.years}년 같은 시기 ${md(s.targetDay)} 앞뒤 ${a.window}일, 실제 관측 <b>${n.n}일</b> 평균 <b>${(+n.mean).toFixed(1)}</b>)과의 차이가 <b>${signed(a.diff)}</b>${josa(signed(a.diff), "으로").slice(String(signed(a.diff)).length)}, <b style="color:${plainTone(a.final)}">${pl.word}</b>.
        ${a.final === "normal" || a.final === "discordant" ? "" : `과거 ${n.n}일 중 <b>${a.final === "high" ? Math.max(1, 100 - below) : Math.max(1, below)}%</b>만 이보다 ${a.final === "high" ? "높았어요" : "낮았어요"}.`}</p>
      ${normalGauge({ value: v, mean: n.mean, q1: n.q1, q3: n.q3, lower: n.lower, upper: n.upper, d: 1 })}
      <ul class="ano-facts">
        <li>지난 몇 년 같은 시기의 <b>정상 범위</b>를 벗어나면 "이례적"이라고 봐요. 범위 안이면 평년과 비슷한 날이에요.</li>
        <li>${a.final === "discordant" ? "두 가지 통계 방법의 결론이 서로 달라 한쪽으로 판단하지 않았어요." : "두 가지 통계 방법(Z-score, IQR)이 같은 결론을 낼 때만 '높음·낮음'으로 판단해요."}</li>
        <li>이 결과는 <b>평소와 다른지</b>만 알려줘요. 건강에 얼마나 해로운지는 ① 절대 위험도를 보세요.</li>
      </ul>
      <details class="more"><summary>전문가용: 계산 과정 자세히 보기</summary>
        <ol class="steps">
          <li>입력: 기상청 예보 오늘 일최대 자외선지수 <code>${v}</code></li>
          <li>비교 기준: <b>${esc(a.station.name)}</b> 관측소 실측 자외선지수(10~14시 최댓값), 과거 <code>${n.years}</code>개 연도 같은 날짜 ±${a.window}일, 표본 <code>${n.n}</code>개
            ${a.station.note ? `<br><small>${esc(a.station.note)}</small>` : ""}</li>
          <li>Z-score = (${v} − ${n.mean}) ÷ ${n.sd} = <code>${a.z}</code> → ${a.zResult === "normal" ? "정상 범위" : a.zResult === "high" ? "높은 이상" : "낮은 이상"} (기준 |Z| ≥ 2)</li>
          <li>IQR 정상 범위: Q1 ${n.q1} − 1.5×IQR ~ Q3 ${n.q3} + 1.5×IQR = <code>${n.lower} ~ ${n.upper}</code> → ${a.iqrResult === "normal" ? "정상 범위" : a.iqrResult === "high" ? "높은 이상" : "낮은 이상"}</li>
          <li>최종: 두 방법이 같으면 그 결과, 다르면 "방법 간 불일치" → <b>${esc(a.label)}</b></li>
        </ol>
        <p class="src">기준 기간: ${esc(a.period)}</p>
      </details>
      <p class="src">출처: 기상청 API허브 자외선 관측(kma_sfctm_uv). 통계적으로 드문 값인지만 보며, 측정 오류나 건강 위험을 뜻하지 않습니다.</p>`;
  }
  renderHourly();
  renderSnow();
}

// 이상 탐지 결과를 일반 사용자 말로
const plainTone = (k) => (k === "normal" ? "#2e7d4f" : k === "undetermined" ? "#6b737c" : OBS_TONE[k]);
const PLAIN = {
  normal: { word: "평년과 비슷해요", short: "평년 수준", emoji: "🙂" },
  high: { word: "평년보다 이례적으로 높아요", short: "높음", emoji: "🔺" },
  low: { word: "평년보다 이례적으로 낮아요", short: "낮음", emoji: "🔻" },
  discordant: { word: "판단이 엇갈려요", short: "애매", emoji: "🤔" },
  undetermined: { word: "아직 판단할 수 없어요", short: "보류", emoji: "⏸️" },
};
// 과거 같은 시기 값의 분포 위에 오늘(이 날) 값을 표시하는 막대
function normalGauge({ value, mean, q1, q3, lower, upper, d = 1, valueName = "오늘" }) {
  const lo0 = Math.max(0, lower), hi0 = upper;
  let lo = Math.min(lo0, value ?? lo0), hi = Math.max(hi0, value ?? hi0);
  const pad = (hi - lo) * 0.06 || 1; lo = Math.max(0, lo - pad); hi += pad;
  const at = (x) => Math.max(0, Math.min(100, ((x - lo) / (hi - lo)) * 100));
  const f = (x) => (+x).toFixed(d);
  return `<div class="ng">
      <div class="ng-track">
        <span class="ng-ok" style="left:${at(lo0)}%;width:${at(hi0) - at(lo0)}%" title="평소 범위 ${f(lo0)} ~ ${f(hi0)}"></span>
        <span class="ng-mid" style="left:${at(q1)}%;width:${Math.max(1, at(q3) - at(q1))}%" title="가장 흔한 값 ${f(q1)} ~ ${f(q3)}"></span>
        <span class="ng-mean" style="left:${at(mean)}%" title="평균 ${f(mean)}"></span>
        ${value == null ? "" : `<span class="ng-now" style="left:${at(value)}%"><em class="${at(value) < 15 ? "l" : at(value) > 85 ? "r" : ""}">${esc(valueName)} ${Number.isInteger(+value) ? value : f(value)}</em></span>`}
      </div>
      <div class="ng-legend">
        <span><i class="ng-k mid"></i>가장 흔한 값 ${f(q1)}~${f(q3)}</span>
        <span><i class="ng-k ok"></i>평소 범위 ${f(lo0)}~${f(hi0)}</span>
        <span><i class="ng-k mean"></i>평균 ${f(mean)}</span>
      </div>
    </div>`;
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
    const tag = prevDay !== day ? (day === todayStr() ? "오늘" : "내일") : "";
    prevDay = day;
    const lv = levelOf(s.uvi);
    return `<div class="h${sep}" title="${s.time.replace("T", " ")} · ${s.uvi} (${lv.key})">
      <span class="v">${s.uvi}</span>
      <i style="height:${(s.uvi / max) * 85 + 2}%;background:${lv.color}"></i>
      <span class="t">${+s.time.slice(11, 13)}시</span><span class="d">${tag || "&nbsp;"}</span></div>`;
  }).join("");
  $("#hourly").innerHTML = `<div class="hours">${bars}</div>
    <div class="hours-cap"><span>3시간 간격 · 기상청 생활기상지수</span><span>오늘 최대 ${state.selected.uv.todayMax ?? "-"} · 내일 최대 ${state.selected.uv.tomorrowMax ?? "-"}</span></div>`;
}

function renderSnow() {
  const w = state.weather;
  const el = $("#snowCard");
  const head = '<h3>자외선이 강해지는 환경 <small class="h-sub">오늘 이 위치에서 해당하는 것은 색으로 표시</small></h3>';
  if (!w) { el.innerHTML = head + '<div class="loading">날씨 자료 확인 중…</div>'; return; }
  const s = w.snow, sel = state.selected;
  const v = sel.absolute.uvi;
  const month = +sel.targetDay.slice(5, 7);
  const elev = state.elevation?.elevation ?? null;
  // 오늘 이 위치에서 확인되는 것
  const on = {
    snow: s.likelyOnGround ? `예보상 눈이 쌓였을 수 있음 (어제~오늘 신적설 ${s.recentCm}cm)` : null,
    cloud: /구름많음/.test(w.sky || "") ? `오늘 하늘: ${w.sky}` : null,
    season: month >= 4 && month <= 9 ? `${month}월은 자외선이 강한 계절` : (sel.region.areaNo === "5000000000" ? "남쪽(제주)이라 상대적으로 강함" : null),
    alt: elev != null && elev >= 500 ? `이 위치 고도 약 ${Math.round(elev)}m` : null,
    noon: v >= 3 ? `오늘 최대 ${v} (${levelOf(v).key}) — 한낮에 주의` : null,
  };
  const tag = (b) => b.inIndex ? '<span class="bt in">예보에 반영</span>'
    : b.calc ? '<span class="bt calc">② 계산에 반영</span>'
    : b.low ? '<span class="bt low">영향 작음</span>' : '<span class="bt care">주의만 안내</span>';
  const est = Math.round(v * 1.8 * 10) / 10;
  el.innerHTML = head + `
    ${s.likelyOnGround ? `<p class="boost-alert"><span class="flag">눈 반사 주의</span> 새로 내린 눈은 자외선을 <b>최대 80%</b> 반사해, 지수 ${v}이라도 눈 위에서는 <b>최대 약 ${est}</b> 수준까지 늘 수 있습니다. 선글라스·고글과 얼굴 아래쪽 차단제를 챙기세요.</p>` : ""}
    <div class="boosts">${UV_BOOSTERS.map((b) => `
      <div class="boost${on[b.id] ? " on" : ""}${b.low ? " dim" : ""}">
        <div class="bh"><span class="bi">${b.icon}</span><b>${esc(b.name)}</b>${tag(b)}</div>
        <p>${esc(b.note)}</p>
        ${on[b.id] ? `<p class="now">지금: ${esc(on[b.id])}</p>` : ""}
      </div>`).join("")}</div>
    <p class="src"><b>예보에 반영</b>: 기상청 자외선지수에 이미 들어 있어 다시 곱하지 않음 · <b>계산에 반영</b>: ② 맞춤 안내에서 고르면 WHO 수치로 추정치를 계산 · <b>주의만 안내</b>: 확인된 보정 수치가 없어 숫자는 바꾸지 않음.
      근거: <a href="${WHO_GUIDE}" target="_blank" rel="noopener">${esc(UV_BOOSTER_SRC)}</a> · 적설·하늘: 기상청 단기예보</p>`;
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
  else if (a.kind === "auto") h = `<span class="tagi">자동</span> 지도에서 고른 지점의 고도 ${state.elevation}m <small>(출처: ${/Open-Meteo/i.test(state.elevSource || "") ? "Open-Meteo 고도 자료" : esc(state.elevSource || "고도 API")})</small>`;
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
  const extra = a.id !== "daily" ? `<li class="combo"><b>${esc(a.name)}</b>${josa(a.name, "을를").slice(a.name.length)} 할 때: ${esc(a.tips[0])}</li>` : "";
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
        <div><div class="k">전 연령 10만 명당</div><div class="n">${f1(d.overall)}<small>명</small></div></div>
        <div><div class="k">전 연령 대비</div><div class="n">${ratio != null ? ratio.toFixed(2) : "-"}<small>배</small></div></div>
      </div>
      <div class="agebars">${d.groups.map((x) => `
        <div class="agebar${g.lows.includes(x.lo) ? " hi" : ""}"><span>${x.label}</span>
          <span class="track" title="진료 ${x.patients.toLocaleString()}명 (남 ${x.m.toLocaleString()} · 여 ${x.f.toLocaleString()}) · 인구 ${x.population.toLocaleString()}명"><i class="r" style="width:${max ? ((x.per100k || 0) / max) * 100 : 0}%"></i></span>
          <span class="cnt">${f1(x.per100k)}</span></div>`).join("")}</div>
      <p class="dz-note"><b>${esc(info.short)}</b>${josa(info.short, "은는").slice(info.short.length)} 인구 대비 <b>${top.label}</b>에서 진료가 가장 많았습니다.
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
      <div class="num"><div class="k">기준 도달 예상</div><div class="n">${crossT ? fmtClock(crossT) : `<span class="none">없음</span>`}</div>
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
  const EV = DOSE.evidence || {};
  const tag = (k) => (EV[k] ? `<span class="ev ev-${EV[k][0]}">${esc(EV[k][1])}</span>` : "");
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
      <tr><td>SED 정의 · 지수 환산</td><td>100 J/m² · 0.025 W/m²</td><td>${esc(DOSE.constSrc)} ${tag("constant")}</td></tr>
      <tr><td>피부 유형별 기준(MED)</td><td>${r.skin.name} ${r.skin.med} SED</td><td>${esc(DOSE.skinSrc)} ${tag("skin")}</td></tr>
      <tr><td>활동 노출비율</td><td>${esc(r.a.name)} ${r.er}</td><td>${esc(DOSE.exposureSrc)} ${tag("exposure")}</td></tr>
      <tr><td>반사·고도 보정</td><td>×${r.inp.mult.toFixed(2)}</td><td>${esc(WHO_GUIDE_NAME)}</td></tr>
      <tr><td>그늘 · 차단제 효과</td><td>×0.5 · SPF×1/3</td><td>${esc(DOSE.protectSrc)} ${tag("protect")}</td></tr>
      <tr><td>야외근로자 참고선</td><td>${DOSE.workerLimit} SED</td><td>${esc(DOSE.workerSrc)} ${tag("worker")}</td></tr>
    </table>
    <p class="src">근거 표시: <span class="ev ev-lit">국제 표준·문헌 값</span> <span class="ev ev-range">문헌 범위에서 고른 값</span> <span class="ev ev-assume">연구팀 가정</span> · 가정이 들어간 값이 있어 결과는 <b>추정치</b>입니다.</p>`;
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
  const groups = [...new Set(Object.values(DISEASE_INFO).map((d) => d.group))];
  $("#dzChips").innerHTML = groups.map((g) => `<div class="dz-group"><span class="dz-gname">${esc(g)}</span>${
    Object.entries(DISEASE_INFO).filter(([, d]) => d.group === g).map(([c, d]) => `<button data-c="${c}">${esc(d.short)}</button>`).join("")}</div>`).join("");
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

// 17개 시·도 인구 10만 명당 진료인원 가로 막대 (많은 순), 고른 지역 강조, 전국 평균 선
function regionBars(area, selArea) {
  const rows = area.regions.filter((x) => x.per100k != null).sort((a, b) => b.per100k - a.per100k);
  if (!rows.length) return "";
  const max = Math.max(...rows.map((x) => x.per100k), area.national.per100k || 0);
  const nat = area.national.per100k ? (area.national.per100k / max) * 100 : null;
  const rank = rows.findIndex((x) => x.areaNo === selArea) + 1;
  return `<div class="rg-head"><b>시·도별 인구 10만 명당 진료인원</b>${rank ? ` <span>· 고른 지역은 17곳 중 <b>${rank}위</b></span>` : ""}</div>
    <div class="rgbars" role="list">${rows.map((x) => `
      <button type="button" role="listitem" class="rgbar${x.areaNo === selArea ? " hi" : ""}" data-area="${x.areaNo}"
        title="${esc(x.name)} 진료 ${x.patients.toLocaleString()}명 · 인구 ${x.population.toLocaleString()}명 · 누르면 이 지역 선택">
        <span class="nm">${esc(x.name)}</span>
        <span class="track"><i style="width:${(x.per100k / max) * 100}%"></i>${nat != null ? `<s style="left:${nat}%"></s>` : ""}</span>
        <span class="cnt">${f1(x.per100k)}</span></button>`).join("")}</div>
    <div class="rg-cap"><span><i class="rg-k"></i>전국 평균 ${f1(area.national.per100k)}명</span><span>막대를 누르면 그 지역으로 이동</span></div>`;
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
        <div><div class="k">${esc(r.name)} 인구 10만 명당</div><div class="n">${f1(row.per100k)}<small>명</small></div></div>
        <div><div class="k">전국 인구 10만 명당</div><div class="n">${f1(area.national.per100k)}<small>명</small></div></div>
        <div><div class="k">전국 대비</div><div class="n">${ratio ? ratio.toFixed(2) : "-"}<small>배</small></div></div>
      </div>
      ${regionBars(area, r.areaNo)}
      <p class="dz-note">출처: 건강보험심사평가원 질병정보서비스 (${area.year}년 진료인원). 진료인원은 지역의 질환 부담을 보여주는 맥락 정보이며,
        자외선만의 영향이나 개인의 발병 위험을 뜻하지 않습니다. 인구 10만 명당 값의 분모: ${esc(area.popSource)}.
        <button class="link-btn" id="dzToMap">지도에서 시·도별 비교 보기 →</button></p>`;
    $("#dzToMap").addEventListener("click", () => document.querySelector('.seg button[data-layer="disease"]').click());
    box.querySelectorAll(".rgbar[data-area]").forEach((b) => b.addEventListener("click", () => {
      const o = state.overview.find((x) => x.region.areaNo === b.dataset.area);
      if (o) selectPoint(o.region.lat, o.region.lon, o.region.areaNo);
    }));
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
  const pl = PLAIN[r.final_result] || PLAIN.undetermined;
  const varName = { "UV-B": "UV-B(피부를 태우는 자외선)", "UV-A": "UV-A(피부 깊이 들어가는 자외선)", UVI: "자외선지수" }[r.uv_variable] || r.label;
  const day = `${r.date.slice(0, 4)}년 ${+r.date.slice(5, 7)}월 ${+r.date.slice(8, 10)}일`;
  let html = `<div class="obs-say" style="border-color:${tone}">
      <div class="obs-word" style="color:${plainTone(r.final_result)}">${pl.emoji} ${pl.word}</div>
      <div>${esc(day)} <b>${esc(r.station_name)}</b> 관측소의 ${esc(varName)}
        ${r.observed_value == null ? "값이 없습니다" : `<b>${fmtN(r.observed_value, d)}</b> <small>${esc(r.unit)}</small>`}${r.historical_mean != null ? ` · 같은 시기 과거 ${r.sample_count}일(${r.historical_year_count}년)과 비교` : ""}</div>
    </div>`;
  if (r.historical_mean != null) {
    html += normalGauge({ value: r.observed_value, mean: r.historical_mean, q1: r.historical_q1, q3: r.historical_q3,
      lower: r.iqr_lower_bound, upper: r.iqr_upper_bound, d, valueName: "이 날" });
  }
  html += `<details class="more"><summary>판정 이유와 통계 수치 보기</summary>
    <ul class="obs-reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    ${r.historical_mean != null ? `<div class="obs-grid">
        <div>과거 평균<b>${fmtN(r.historical_mean, d)}</b></div>
        <div>표본 표준편차<b>${fmtN(r.historical_std, d)}</b></div>
        <div>Z-score<b>${r.z_score == null ? "–" : fmtN(r.z_score, 2)}</b></div>
        <div>IQR 정상 범위<b>${fmtN(r.iqr_lower_bound, d)} ~ ${fmtN(r.iqr_upper_bound, d)}</b></div>
        <div>표본 / 연도<b>${r.sample_count}개 / ${r.historical_year_count}년</b></div>
        <div>통계 판정<b>${esc(r.final_label)}</b></div>
      </div>` : ""}
    <p class="src">기준 기간: ${esc(r.baseline_period)}</p></details>`;
  if (r.liveNote) html += `<p class="err-msg">${esc(r.liveNote)}</p>`;
  html += `<p class="src">하루 값: 10·11·12·13·14시 정각 관측 ${r.uv_variable === "UVI" ? "중 최댓값" : "평균"} (유효 4개 미만이면 결측). 출처: 기상청 API허브 자외선 관측(kma_sfctm_uv).</p>`;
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

// ------------------------------------------------------------------ 추가 연동: 주소·해의 시각·산악기상·산불
async function loadExtras(lat, lon) {
  state.address = null;
  api(`/api/address?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`)
    .then((a) => { if (state.point?.lat === lat && state.point?.lon === lon) { state.address = a; renderPlace(); } })
    .catch(() => {});
  $("#sunCard").innerHTML = '<h3>오늘 해의 시각</h3><div class="loading">불러오는 중…</div>';
  api(`/api/sun?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`).then(renderSun)
    .catch((e) => { $("#sunCard").innerHTML = `<h3>오늘 해의 시각</h3><p class="err-msg">${esc(e.message)}</p>`; });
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

// ------------------------------------------------------------------ ① 자료 상태 점검: 생활안전지도 자외선지수 최신 발표 시각
async function renderDataStatus() {
  const box = $("#dataStatusBody");
  try {
    const s = await api("/api/safemap/status");
    const uv = s.uv || {};
    const when = uv.latest ? `${uv.latest.slice(0, 4)}-${uv.latest.slice(4, 6)}-${uv.latest.slice(6, 8)} ${uv.latest.slice(8, 10)}시` : "확인 불가";
    const row = (name, used, when, why) => `<div class="st-row">
        <div class="st-name">${esc(name)} <span class="st-tag ${used ? "use" : "skip"}">${used ? "사용 중" : "판단에 안 씀"}</span></div>
        <div class="st-when">${when}</div><div class="st-why">${why}</div></div>`;
    const issued = state.selected?.uv?.issued;
    box.innerHTML = `<div class="st-list">
        ${row("기상청 생활기상지수 (자외선지수)", true, issued ? `${esc(issued.slice(0, 10))} ${esc(issued.slice(11, 13))}시 발표` : "–", "매일 발표되는 최신 자료라 화면의 자외선지수로 씁니다.")}
        ${row("행정안전부 생활안전지도 자외선지수", !!uv.usable, `${esc(when)} 발표${uv.ageDays != null ? ` · 약 ${Math.round(uv.ageDays)}일 전` : ""}`, uv.usable ? "최신 자료입니다." : "업데이트가 멈춰 오래된 자료라 판단에 쓰지 않습니다.")}
        ${row("행정안전부 생활안전지도 단기예보", !!s.forecast?.hasDate, s.forecast?.ok ? `시·군·구 ${s.forecast.count}곳 응답` : "응답 없음", s.forecast?.hasDate ? "날짜가 있습니다." : "언제 자료인지 날짜가 없어 쓰지 않습니다.")}
      </div>
      <p class="src">같은 자외선 정보를 주는 기관 자료를 함께 확인해서, 가장 최신이고 날짜가 분명한 기상청 자료로 판단합니다. 출처: 기상청, ${esc(s.source)}</p>`;
  } catch (e) {
    box.innerHTML = `<p class="err-msg">${esc(e.message)}</p>`;
  }
}

// ------------------------------------------------------------------ 탭
// 탭을 누르면 그 탭 내용의 맨 위(고정된 탭 버튼 바로 아래)로 이동.
// 넓은 화면은 오른쪽 패널이, 좁은 화면(모바일)은 페이지 전체가 스크롤되므로 둘 다 처리한다.
function scrollToPaneTop(pane) {
  const nav = document.querySelector(".tabs");
  const space = parseFloat(getComputedStyle(nav).marginBottom) || 0;
  const gap = pane.getBoundingClientRect().top - nav.getBoundingClientRect().bottom - space;
  if (gap >= 0) return;   // 이미 맨 위가 보이는 상태
  const panel = $("#panel");
  if (getComputedStyle(panel).overflowY !== "visible" && panel.scrollHeight > panel.clientHeight) panel.scrollTop += gap;
  else window.scrollBy(0, gap);
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
  document.querySelectorAll(".tabpane").forEach((p) => p.classList.toggle("on", p.id === "tab-" + t.dataset.tab));
  scrollToPaneTop($("#tab-" + t.dataset.tab));
}));

// ------------------------------------------------------------------ 시작
(async function init() {
  // 한 부분이 실패해도 나머지 기능은 동작하도록 각각 분리
  [initAge, initDose, initActivity, initHealth, () => setAgeGroup(state.ageGroup), initObs].forEach((fn) => {
    try { fn(); } catch (e) { console.error("초기화 실패:", fn.name, e); }
  });
  $("#uvTypes").innerHTML = `<details class="more inner"><summary>자외선 A·B란?</summary><dl>${UV_TYPES.map((t) =>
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
