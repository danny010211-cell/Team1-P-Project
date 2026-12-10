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
  { id: "child", name: "어린이", hours: [10, 16], env: {},
    focus: "어린 시절 노출과 일광화상",
    tips: ["놀이터·운동장 활동은 오전 이른 시간이나 늦은 오후로", "모자·긴소매로 먼저 가리고 차단제는 보조", "6개월 미만 영아는 직사광선을 피하고 옷·그늘로 보호", "땀·물놀이 뒤 차단제 다시 바르기"],
    evidence: [
      { claim: "어린 시절의 햇빛 노출은 이후 흑색종 위험과 관련된다는 체계적 고찰 결과가 있습니다.",
        cite: "Whiteman DC 외 (2001). Cancer Causes Control", url: pubmed("Childhood sun exposure as a risk factor for melanoma: a systematic review of epidemiologic studies") },
      { claim: "일광화상 경험은 생애 어느 시기든 흑색종 위험 증가와 연관되었습니다(메타분석).",
        cite: "Dennis LK 외 (2008). Ann Epidemiol", url: pubmed("Sunburns and risk of cutaneous melanoma: does age matter? A comprehensive meta-analysis") },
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

// 질환 통계에서 보여줄 상병 (심평원 질병정보서비스)
window.DISEASE_INFO = {
  L55: { short: "일광화상", type: "급성 · 피부", why: "자외선 과다 노출의 가장 직접적인 결과" },
  L57: { short: "만성 광노출 피부변화", type: "만성 · 피부", why: "광선각화증 등 오랜 누적 노출로 생기는 변화" },
  C43: { short: "흑색종", type: "만성 · 피부암", why: "간헐적 강한 노출·일광화상 경험과 연관" },
  C44: { short: "기타 피부암", type: "만성 · 피부암", why: "기저세포암·편평세포암 포함, 누적 노출과 연관" },
  H25: { short: "노년백내장", type: "만성 · 눈", why: "자외선 B 장기 노출이 위험요인 중 하나" },
  H110: { short: "군날개", type: "만성 · 눈", why: "야외 자외선 노출이 많은 사람에게 흔함" },
};
