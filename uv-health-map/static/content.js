// 건강정보 콘텐츠 (근거 출처를 함께 기재). 진단·확률 계산은 하지 않는다는 비진단 원칙을 따른다.
const pubmed = (t) => "https://pubmed.ncbi.nlm.nih.gov/?term=" + encodeURIComponent(t);
const WHO_GUIDE = "https://www.who.int/publications/i/item/9241590076";
const WHO_GUIDE_NAME = "WHO 외, Global Solar UV Index: A Practical Guide (2002)";
const KMA_UV = "https://www.weather.go.kr/w/forecast/life/life-weather-index.do";
const KDCA = "https://health.kdca.go.kr";

// 1. 위험 단계별 건강영향 카드 (기상청 자외선지수 대응요령 + WHO 가이드)
window.UV_LEVELS = [
  { key: "낮음", min: 0, max: 2, color: "#3a9d5d",
    now: "햇볕 노출로 인한 위험은 낮은 편입니다.",
    skin: "대부분의 사람에게 일광화상 위험이 낮습니다.",
    eye: "눈 위나 물가에서는 반사광 때문에 실제 노출이 더 커질 수 있습니다.",
    longTerm: "낮은 단계라도 매일 쌓이는 누적 노출은 피부 노화에 영향을 줍니다.",
    act: ["눈·물가에서는 선글라스 착용", "피부가 민감하면 자외선차단제 사용"] },
  { key: "보통", min: 3, max: 5, color: "#d4a20f",
    now: "2~3시간 안에도 햇볕에 노출되면 피부 화상을 입을 수 있습니다.",
    skin: "오래 머물면 피부가 붉어지는 일광화상(홍반)이 생길 수 있습니다.",
    eye: "장시간 노출 시 눈의 피로·충혈이 생길 수 있어 선글라스가 도움이 됩니다.",
    longTerm: "반복되면 광노화(주름·색소침착)와 피부암 위험에 영향을 줍니다.",
    act: ["외출 시 모자·선글라스", "SPF 30 이상 자외선차단제", "한낮에는 그늘 이용"] },
  { key: "높음", min: 6, max: 7, color: "#e06c1f",
    now: "1~2시간 안에도 피부 화상을 입을 수 있어 위험합니다.",
    skin: "짧은 야외활동에도 일광화상이 생길 수 있습니다.",
    eye: "눈에 급성 손상(광각막염)이 생길 수 있고, 반복 노출은 백내장·군날개 위험과 관련됩니다.",
    longTerm: "반복되면 피부 노화와 피부암(편평세포암·기저세포암·흑색종) 위험에 영향을 줍니다.",
    act: ["10~15시 외출 줄이기", "긴소매·챙 넓은 모자", "차단제 2시간마다 덧바르기"] },
  { key: "매우높음", min: 8, max: 10, color: "#d1352b",
    now: "수십 분 안에도 피부 화상을 입을 수 있어 매우 위험합니다.",
    skin: "짧은 노출에도 일광화상이 생길 수 있습니다.",
    eye: "선글라스 없이 오래 있으면 눈 손상 위험이 커집니다.",
    longTerm: "오래 반복되면 피부 노화와 피부암 위험에 영향을 줍니다. 특히 어린 시절의 일광화상은 흑색종 위험과 연관됩니다.",
    act: ["10~15시 야외활동 자제", "그늘·실내 우선", "모자·선글라스·긴소매·차단제 모두 사용"] },
  { key: "위험", min: 11, max: 99, color: "#7b3fa0",
    now: "수십 분 안에도 피부 화상을 입을 수 있어 가장 위험한 단계입니다.",
    skin: "아주 짧은 노출에도 화상이 생길 수 있습니다.",
    eye: "눈과 피부 모두 보호하지 않으면 급성 손상 위험이 높습니다.",
    longTerm: "반복 노출은 피부암·백내장 위험을 높이는 요인입니다.",
    act: ["가능하면 야외활동 피하기", "부득이한 경우 모든 보호수단 동시 사용", "어린이는 실내 활동으로 대체"] },
];
window.UV_LEVEL_SOURCE = [
  { label: "기상청 자외선지수 단계·대응요령", url: KMA_UV },
  { label: WHO_GUIDE_NAME, url: WHO_GUIDE },
];

// 환경 반사·고도 보정 (WHO 가이드의 수치)
window.ENV_FACTORS = {
  snow: { add: 0.8, label: "새로 내린 눈", note: "신선한 눈은 자외선을 최대 80%까지 반사" },
  sand: { add: 0.15, label: "마른 모래(해변)", note: "마른 해변 모래는 약 15% 반사" },
  water: { add: 0.25, label: "바다 거품·물가", note: "바다 거품은 약 25% 반사" },
  altitudePer1000: 0.1, // 고도 1,000m 상승마다 약 10% 증가
};

// 자외선이 강해지는 그 밖의 상황. WHO가 수치를 제시한 반사·고도만 계산에 넣고(ENV_FACTORS),
// 나머지는 확인된 보정 수치가 없어 숫자를 바꾸지 않고 주의사항으로만 안내한다.
//  inIndex: true → 기상청 자외선지수 예보에 이미 반영되는 요인 (중복해서 곱하지 않음)
window.UV_BOOSTERS = [
  { id: "noon", icon: "☀️", name: "한낮 (해가 높을 때)", inIndex: true,
    note: "해가 높이 뜰수록 자외선이 강하고, 남중 시각 앞뒤로 가장 강합니다. 시간대별 예보에 이미 들어 있습니다." },
  { id: "season", icon: "🌸", name: "봄·여름, 남쪽 지역", inIndex: true,
    note: "해가 높이 뜨는 계절과 위도가 낮은 곳(예: 제주)일수록 강합니다. 지역·날짜별 예보에 이미 들어 있습니다." },
  { id: "ozone", icon: "🌐", name: "오존층이 얇을 때", inIndex: true,
    note: "오존은 자외선을 흡수합니다. 오존이 적으면 땅에 닿는 자외선이 늘어나며, 예보에 이미 반영됩니다." },
  { id: "cloud", icon: "⛅", name: "얇거나 흩어진 구름", inIndex: true,
    note: "얇은 구름은 자외선을 거의 막지 못하고, 산란 때문에 오히려 높아질 수도 있습니다. 흐린 날에도 방심하지 마세요." },
  { id: "snow", icon: "❄️", name: "눈 쌓인 곳", calc: "snow",
    note: "새로 내린 눈은 자외선을 최대 80% 반사합니다. 계산에 반영합니다." },
  { id: "water", icon: "🌊", name: "바다·물가 (물거품)", calc: "water",
    note: "바다 거품은 약 25% 반사합니다. 계산에 반영합니다." },
  { id: "sand", icon: "🏖️", name: "모래사장", calc: "sand",
    note: "마른 모래는 약 15% 반사합니다. 계산에 반영합니다." },
  { id: "alt", icon: "⛰️", name: "높은 곳 (산·고지대)", calc: "alt",
    note: "1,000m 높아질 때마다 약 10% 강해집니다. 계산에 반영합니다." },
  { id: "grass", icon: "🌱", name: "풀밭·흙·잔잔한 물", low: true,
    note: "반사가 10% 미만으로 작아 계산에 넣지 않습니다." },
  { id: "pave", icon: "🏙️", name: "밝은 바닥·흰 벽 (콘크리트 등)", caution: true,
    note: "밝은 바닥이나 벽은 자외선을 어느 정도 반사합니다. 확인된 수치가 없어 숫자는 바꾸지 않고 주의만 안내합니다." },
  { id: "swim", icon: "🏊", name: "물속 (수영 중)", caution: true,
    note: "물은 자외선을 일부만 막아, 물속에 있어도 자외선이 닿습니다. 물에서 나온 뒤 차단제를 다시 바르세요." },
  { id: "glass", icon: "🚗", name: "차 안·창가", caution: true,
    note: "일반 유리는 UV-B를 대부분 막지만 UV-A는 통과합니다. 오래 운전하거나 창가에 있으면 UV-A에 노출됩니다." },
];
window.UV_BOOSTER_SRC = "WHO 외, Global Solar UV Index: A Practical Guide (2002)";

// 2. 활동 유형별 맞춤 안내 + 연구 근거 카드
window.ACTIVITIES = [
  { id: "daily", name: "일상·출퇴근", hours: [8, 19], env: {},
    focus: "짧지만 매일 반복되는 노출",
    tips: ["출퇴근길 한낮 노출이 길면 자외선차단제", "운전 중에도 창으로 UV-A가 들어옴", "점심시간 야외 산책은 그늘 길로"],
    evidence: [
      { claim: "자외선차단제를 매일 바른 성인 집단은 그렇지 않은 집단보다 이후 흑색종 발생이 적었습니다(무작위 대조시험 추적 결과).",
        cite: "Green AC 외 (2011). J Clin Oncol", url: pubmed("Reduced melanoma after regular sunscreen use: randomized trial follow-up") },
    ] },
  { id: "hiking", name: "등산", hours: [9, 16], env: { altitude: 1000 },
    focus: "고도 상승 + 장시간 노출",
    tips: ["고도가 높을수록 자외선이 강해짐(1,000m마다 약 10%)", "능선·정상은 그늘이 없어 모자·선글라스 필수", "땀을 흘리면 차단제를 2시간마다 덧바르기", "겨울 산은 눈 반사까지 더해짐"],
    evidence: [
      { claim: "고도가 1,000m 높아질 때마다 자외선 수준은 약 10% 증가합니다.",
        cite: WHO_GUIDE_NAME, url: WHO_GUIDE },
      { claim: "등산 등 야외 스포츠 참여자는 자외선 노출이 많아 피부암 위험 요인을 갖기 쉽다는 문헌 고찰이 있습니다.",
        cite: "Moehrle M (2008). Clin Dermatol", url: pubmed("Outdoor sports and skin cancer Moehrle") },
    ] },
  { id: "worker", name: "야외 근로자", hours: [8, 17], env: {},
    focus: "직업적으로 매일 누적되는 노출",
    tips: ["10~15시 작업은 그늘막·교대 배치 고려", "챙 넓은 안전모 차양·목덮개", "긴소매 작업복과 자외선 차단 보안경", "점심·휴식 시간에 차단제 덧바르기"],
    evidence: [
      { claim: "직업적 자외선 노출은 피부 편평세포암 위험 증가와 연관되었습니다(메타분석, 통합 오즈비 약 1.8).",
        cite: "Schmitt J 외 (2011). Br J Dermatol", url: pubmed("Occupational ultraviolet light exposure increases the risk for the development of cutaneous squamous cell carcinoma") },
      { claim: "직업적 자외선 노출은 기저세포암 위험 증가와도 연관되었습니다(메타분석, 통합 오즈비 약 1.4).",
        cite: "Bauer A 외 (2011). Br J Dermatol", url: pubmed("Occupational solar UV exposure is a relevant risk factor for basal cell carcinoma") },
    ] },
  { id: "ski", name: "스키·스노보드", hours: [9, 16], env: { snow: true, altitude: 1000 },
    focus: "눈 반사 + 고도 = 겨울에도 높은 노출",
    tips: ["겨울이라도 고글·선글라스 필수 (설맹 예방)", "얼굴 아래쪽(턱·코 밑)도 반사광에 노출되므로 차단제", "리프트 대기 중에도 노출이 계속됨", "흐린 날에도 자외선은 상당 부분 통과"],
    evidence: [
      { claim: "새로 내린 눈은 자외선을 최대 80%까지 반사해, 위아래로 노출이 거의 두 배가 될 수 있습니다.",
        cite: WHO_GUIDE_NAME, url: WHO_GUIDE },
      { claim: "자외선은 광각막염(설맹), 백내장, 군날개 등 눈 질환과 관련됩니다.",
        cite: "Yam JC, Kwok AK (2014). Int Ophthalmol", url: pubmed("Ultraviolet light and ocular diseases Yam Kwok") },
    ] },
  { id: "water", name: "물놀이·해변", hours: [10, 17], env: { water: true, sand: true },
    focus: "모래·물 반사 + 물속에서도 계속되는 노출",
    tips: ["물속 0.5m에서도 수면 자외선의 약 40%가 닿음", "물놀이 후·수건으로 닦은 뒤 차단제 다시 바르기", "래시가드 등 몸을 가리는 옷 활용", "파라솔 그늘 아래도 모래 반사광이 있음"],
    evidence: [
      { claim: "마른 해변 모래는 약 15%, 바다 거품은 약 25%의 자외선을 반사합니다. 물속 0.5m에서도 수면 자외선의 약 40%가 남아 있습니다.",
        cite: WHO_GUIDE_NAME, url: WHO_GUIDE },
      { claim: "일광화상 경험은 흑색종 위험 증가와 연관됩니다(메타분석).",
        cite: "Dennis LK 외 (2008). Ann Epidemiol", url: pubmed("Sunburns and risk of cutaneous melanoma: does age matter? A comprehensive meta-analysis") },
    ] },
  { id: "sport", name: "러닝·자전거", hours: [6, 20], env: {},
    focus: "땀에 씻겨 나가는 차단제 + 장시간 훈련",
    tips: ["한낮보다 이른 아침·저녁 시간대 운동", "땀에 강한(내수성) 차단제를 2시간마다", "통기성 좋은 긴소매·모자·스포츠 선글라스"],
    evidence: [
      { claim: "마라톤 주자는 대조군보다 흑색종 위험 요인(비정형 점, 일광흑자)이 더 많았다는 연구가 있습니다.",
        cite: "Ambros-Rudolph CM 외 (2006). Arch Dermatol", url: pubmed("Malignant melanoma in marathon runners") },
    ] },
];

// 3. 피부 변화 안내 (흑색종 의심 신호 ABCDE, 국가건강정보포털 안내 요약)
window.SKIN_SIGNS = [
  { k: "A", t: "비대칭", d: "점의 양쪽 모양이 서로 다름" },
  { k: "B", t: "경계", d: "가장자리가 울퉁불퉁하거나 흐릿함" },
  { k: "C", t: "색", d: "한 점 안에 여러 색이 섞여 있음" },
  { k: "D", t: "크기", d: "지름이 6mm보다 큼" },
  { k: "E", t: "변화", d: "크기·모양·색이 변하거나, 피가 나거나 가려움" },
];
window.SKIN_OTHER = [
  "잘 낫지 않는 상처나 딱지가 반복되는 부위",
  "햇빛 노출 부위에 생긴 거칠고 각질이 일어나는 붉은 반점",
  "손발바닥·손발톱에 새로 생긴 검은 점이나 줄",
];
window.SKIN_SOURCE = { label: "질병관리청 국가건강정보포털 (흑색종·피부암 항목)", url: KDCA };

// 자외선 종류 (WHO, Global Solar UV Index 가이드 · 질병관리청)
window.UV_TYPES = [
  { k: "UV-B", nm: "280–315nm", d: "피부 겉층(표피)에 주로 작용하며 일광화상의 주원인입니다. 한낮·여름에 특히 강하고, 피부암·백내장과 관련됩니다. 자외선지수는 주로 UV-B의 영향을 반영합니다." },
  { k: "UV-A", nm: "315–400nm", d: "땅에 닿는 자외선의 대부분(약 95%)입니다. 피부 깊이(진피)까지 들어가 주름·색소침착 같은 광노화를 일으키고, 구름·유리창을 잘 통과합니다." },
  { k: "UV-C", nm: "100–280nm", d: "오존층에서 흡수되어 땅에 거의 도달하지 않습니다." },
];

// 2-추가. 연령대별 예방수칙 (연령대별 진료 현황 카드와 함께 표시)
// lows: 심평원·행안부 10세 단위 구간 중 이 연령대에 포함되는 시작 나이
window.AGE_GROUPS = [
  { id: "child", name: "영유아·어린이", range: "0–9세", lows: [0],
    tips: ["6개월 미만 영아는 직사광선을 피하고 옷·그늘·유모차 차양으로 보호",
      "모자·긴소매로 먼저 가리고, 자외선차단제는 보조 수단으로 (6개월 이상)",
      "놀이터·운동장 활동은 10~15시를 피해 오전 이른 시간이나 늦은 오후로",
      "땀·물놀이 뒤에는 차단제 다시 바르기",
      "어린 시절 일광화상은 성인기 흑색종 위험과 연관되므로 '화상 예방'이 가장 중요"],
    src: "WHO Sun protection: a primary teaching resource · 질병관리청 국가건강정보포털",
    evidence: [
      { claim: "어린 시절의 햇빛 노출은 이후 흑색종 위험과 관련된다는 체계적 고찰 결과가 있습니다.",
        cite: "Whiteman DC 외 (2001). Cancer Causes Control", url: pubmed("Childhood sun exposure as a risk factor for melanoma: a systematic review of epidemiologic studies") },
      { claim: "일광화상 경험은 생애 어느 시기든 흑색종 위험 증가와 연관되었습니다(메타분석).",
        cite: "Dennis LK 외 (2008). Ann Epidemiol", url: pubmed("Sunburns and risk of cutaneous melanoma: does age matter? A comprehensive meta-analysis") },
    ] },
  { id: "teen", name: "청소년", range: "10–19세", lows: [10],
    tips: ["체육·동아리 등 야외활동 전 차단제, 땀 흘린 뒤 덧바르기",
      "인공 선탠(태닝 기기)은 피하기 — WHO는 18세 미만 사용 금지를 권고",
      "스포츠 경기·관람 때 모자·선글라스 함께 사용"],
    src: "WHO Artificial tanning devices: public health interventions (2017)" },
  { id: "young", name: "청년", range: "20–39세", lows: [20, 30],
    tips: ["물놀이·캠핑·러닝 등 레저 활동 때 2시간마다 차단제 덧바르기",
      "짧은 시간 강하게 타는 '간헐적 강한 노출'(휴가철 화상)을 피하기",
      "태닝 목적의 장시간 일광욕·태닝 기기 피하기",
      "일광화상이 생기면 추가 노출을 피하고 증상이 심하면 진료 받기"],
    src: "WHO Global Solar UV Index 가이드 · 질병관리청 국가건강정보포털" },
  { id: "middle", name: "중장년", range: "40–59세", lows: [40, 50],
    tips: ["야외근로·등산·골프 등 장시간 활동 때 긴소매·챙 넓은 모자",
      "누적 노출로 광노화·광선각화증이 늘어나는 시기 — 얼굴·목·손등 차단",
      "점의 크기·모양·색 변화(ABCDE)를 정기적으로 스스로 살펴보기"],
    src: "질병관리청 국가건강정보포털 (피부암·광선각화증)" },
  { id: "senior", name: "고령층", range: "60세 이상", lows: [60, 70, 80],
    tips: ["새로 생기거나 잘 낫지 않는 피부 병변이 있으면 피부과 상담",
      "자외선 차단 선글라스(UV400)로 눈 보호 — 백내장 관련 위험요인 중 하나가 자외선",
      "농작업 등 야외 작업 때 챙 넓은 모자·목 가리개, 한낮 작업 줄이기",
      "더운 날에는 자외선과 함께 온열질환도 주의 (그늘·수분 섭취)"],
    src: "질병관리청 국가건강정보포털 (피부암·백내장)" },
];

// 4. 누적 노출 관리 (SED) 계산 파라미터
// verified: false 인 값은 문헌에서 흔히 쓰는 대표값을 넣어 둔 것 → 팀 문헌 검토 후 교체 (docs/누적노출_모형_파라미터.md)
window.DOSE = {
  // 1 SED = 100 J/m² 홍반가중 자외선량, UVI 1 = 0.025 W/m² → 1시간 노출 = UVI × 0.9 SED
  sedJ: 100, uviW: 0.025,
  constSrc: "WHO 외 Global Solar UV Index (2002), CIE S 007 (홍반 작용 스펙트럼), CIE 표준 홍반량(SED)",
  // 피부 유형(Fitzpatrick)별 최소홍반량 MED (SED). 범위의 하한을 '예방 참고 기준'으로 사용 (보수적)
  skinTypes: [
    { id: "I", name: "I형", desc: "항상 화상, 전혀 타지 않음", med: 2, range: "2–3" },
    { id: "II", name: "II형", desc: "쉽게 화상, 약간 탐", med: 2.5, range: "2.5–3" },
    { id: "III", name: "III형", desc: "가끔 화상, 서서히 탐", med: 3, range: "3–5" },
    { id: "IV", name: "IV형", desc: "드물게 화상, 잘 탐", med: 4.5, range: "4.5–6" },
    { id: "V", name: "V형", desc: "거의 화상 없음, 짙게 탐", med: 6, range: "6–20" },
    { id: "VI", name: "VI형", desc: "화상 없음", med: 10, range: "6–20" },
  ],
  skinSrc: "Fitzpatrick 피부 유형별 MED (Harrison & Young 2002, Photochem Photobiol Sci 등에서 인용되는 값)",
  defaultSkin: "III", // 한국인은 주로 III~IV형
  // 활동별 노출비율: 수평면 주변 자외선량 대비 실제 몸(노출 부위)이 받는 비율 + 실제 야외에 머무는 비율
  exposureRatio: { daily: 0.15, hiking: 0.5, worker: 0.4, ski: 0.5, water: 0.6, sport: 0.5 },
  exposureSrc: "개인 자외선 선량계(dosimeter) 연구의 수평면 대비 노출 비율 범위를 참고한 대표값",
  // 보호 수단
  shade: 0.5,            // 그늘: 자외선 약 50% 감소 (나무·파라솔 그늘, 산란광은 남음)
  spfEffective: 1 / 3,   // 실제 바르는 양이 시험량보다 적어 체감 SPF는 표시값의 약 1/3 수준
  protectSrc: "WHO Sun protection 안내(그늘), 차단제 실사용량 연구(시험량 2 mg/cm² 대비 실제 0.5~1 mg/cm²)",
  // 야외근로자 참고: ICNIRP 노출한계 30 J/m²(유효, 8시간) ≈ 홍반가중 약 1~1.3 SED → 1 SED를 근로자 참고선으로 사용
  workerLimit: 1.0,
  workerSrc: "ICNIRP Guidelines on limits of exposure to UV radiation (2004)",
  verified: false,
  // 항목별 근거 수준: 화면의 '근거' 칸에 그대로 표시 (문헌 값 / 문헌 범위에서 고른 값 / 연구팀 가정)
  evidence: {
    constant: ["lit", "국제 표준 정의"],
    skin: ["range", "문헌 범위의 하한(보수적)"],
    exposure: ["assume", "연구팀 가정 · 선량계 연구 범위의 대표값"],
    protect: ["range", "문헌 근거의 대략값"],
    worker: ["range", "문헌 한계를 SED로 환산"],
  },
};

// 질환 통계에서 보여줄 상병 (심평원 질병정보서비스)
// group: 버튼을 묶어 보여줄 분류
window.DISEASE_INFO = {
  L55: { group: "피부 · 급성", short: "일광화상", type: "급성 · 피부", why: "자외선 과다 노출의 가장 직접적인 결과" },
  L56: { group: "피부 · 급성", short: "광과민 피부반응", type: "급성 · 피부", why: "광독성·광알레르기 반응, 다형광발진 등 자외선이 일으키는 급성 피부 변화" },
  L57: { group: "피부 · 만성", short: "만성 광노출 피부변화", type: "만성 · 피부", why: "광선각화증 등 오랜 누적 노출로 생기는 변화" },
  L811: { group: "피부 · 만성", short: "기미", type: "만성 · 색소", why: "자외선이 멜라닌 생성을 늘려 생기거나 짙어짐 (호르몬 등 다른 요인도 함께 작용)" },
  L812: { group: "피부 · 만성", short: "주근깨", type: "만성 · 색소", why: "햇빛 노출로 짙어지는 작은 갈색 반점 (유전 소인과 함께 작용)" },
  D04: { group: "피부암", short: "피부 제자리암", type: "만성 · 피부암(초기)", why: "보웬병 등 표피에 머문 초기 피부암, 누적 자외선 노출과 연관" },
  C44: { group: "피부암", short: "기타 피부암", type: "만성 · 피부암", why: "기저세포암·편평세포암 포함, 누적 노출과 연관" },
  C43: { group: "피부암", short: "흑색종", type: "만성 · 피부암", why: "간헐적 강한 노출·일광화상 경험과 연관" },
  H25: { group: "눈", short: "노년백내장", type: "만성 · 눈", why: "자외선 B 장기 노출이 위험요인 중 하나" },
  H110: { group: "눈", short: "군날개", type: "만성 · 눈", why: "야외 자외선 노출이 많은 사람에게 흔함" },
  H111: { group: "눈", short: "검열반 등 결막 변성", type: "만성 · 눈", why: "검열반은 자외선 노출과 연관된 결막 변성. 이 상병코드에는 다른 원인의 결막 변성도 함께 들어 있어요" },
  L930: { group: "자외선이 악화시키는 병", short: "원반모양홍반루푸스", type: "만성 · 광과민", why: "자외선이 원인은 아니지만, 햇빛을 받으면 피부 병변이 생기거나 심해지는 자가면역 피부질환" },
};
