/**
 * 건강정보 본문
 * 수치가 아닌 일반 건강정보이므로 테스트 데이터가 아닙니다.
 * 내용을 고칠 때는 아래 references 의 출처를 기준으로 확인하세요.
 */

export const SKIN_EFFECTS = [
  {
    title: '일광화상',
    body: '주로 UVB가 피부 겉층을 손상시켜 생깁니다. 노출 후 몇 시간 안에 피부가 붉어지고 따갑거나 물집이 잡힙니다. 어릴 때 반복된 화상은 나중의 피부암 위험을 높입니다.',
  },
  {
    title: '피부 노화(광노화)',
    body: 'UVA는 피부 깊은 곳까지 들어가 탄력을 만드는 조직을 손상시킵니다. 오랜 기간 쌓이면 주름, 기미, 잡티가 늘어납니다. 유리창을 통과하므로 실내나 차 안에서도 노출될 수 있습니다.',
  },
  {
    title: '피부암',
    body: '기저세포암, 편평세포암, 흑색종의 가장 중요한 위험 요인이 자외선입니다. 국제암연구소(IARC)는 태양 자외선을 사람에게 암을 일으키는 1군 물질로 분류합니다.',
  },
  {
    title: '광과민 반응',
    body: '일부 항생제, 소염진통제, 여드름 치료제, 향수 성분은 햇빛에 대한 피부 반응을 강하게 만듭니다. 복용 중인 약이 있다면 약사나 의사에게 확인하세요.',
  },
];

export const EYE_EFFECTS = [
  {
    title: '광각막염(설맹)',
    body: '눈, 물, 모래에 반사된 강한 자외선이 각막을 다치게 합니다. 노출 후 몇 시간이 지나 통증, 눈물, 이물감, 눈부심이 나타나며 보통 하루 이틀이면 회복됩니다.',
  },
  {
    title: '백내장',
    body: '눈의 수정체가 흐려져 시야가 뿌옇게 되는 질환입니다. 오랜 기간 자외선에 노출되면 생길 위험이 커진다는 연구 결과가 있습니다.',
  },
  {
    title: '익상편(군날개)',
    body: '흰자위의 결막 조직이 검은자위 쪽으로 자라 들어오는 질환입니다. 햇빛이 강한 곳에서 야외 활동을 많이 하는 사람에게 흔합니다.',
  },
];

export const HIGH_RISK_GROUPS = [
  '어린이와 청소년: 피부가 얇고 야외 활동이 많습니다. 생후 6개월 미만 아기는 차단제 대신 그늘과 옷으로 가려 주세요.',
  '야외에서 일하는 사람: 농어업, 건설, 배달 등 오랜 시간 햇볕 아래에 있는 직업',
  '피부가 희거나 쉽게 붉어지는 사람, 주근깨나 점이 많은 사람',
  '피부암을 앓았거나 가족 중에 피부암 환자가 있는 사람',
  '산, 바다, 스키장처럼 자외선이 강하거나 반사가 많은 곳에서 활동하는 사람',
];

export const PREVENTION_STEPS = [
  { title: '자외선 지수 확인하기', body: '외출 전 오늘의 자외선 단계를 확인하세요. 보통(3) 이상이면 보호가 필요합니다.' },
  { title: '한낮에는 그늘 찾기', body: '오전 10시부터 오후 3시 사이가 가장 강합니다. 그림자가 키보다 짧을 때는 그늘로 피하세요.' },
  { title: '옷과 모자로 가리기', body: '촘촘한 소재의 긴 소매 옷과 얼굴·목·귀를 가리는 챙 넓은 모자가 효과적입니다.' },
  { title: '자외선 차단 선글라스 쓰기', body: '자외선 차단 기능(UV400 등)이 표시된 제품을 고르세요. 색이 진하다고 자외선을 더 막는 것은 아닙니다.' },
  { title: '자외선 차단제 바르기', body: 'SPF 30 이상, PA+++ 이상 제품을 외출 15~30분 전에 넉넉히 바르고 2시간마다, 땀을 흘리거나 물놀이 후에는 다시 바르세요.' },
  { title: '흐린 날에도 방심하지 않기', body: '구름이 자외선을 모두 막지는 못합니다. 눈, 모래, 물은 자외선을 반사해 노출량을 늘립니다.' },
];

/** 흑색종 자가 점검 (ABCDE) */
export const ABCDE = [
  { letter: 'A', name: '비대칭', body: '점의 양쪽 모양이 다릅니다.' },
  { letter: 'B', name: '경계', body: '가장자리가 울퉁불퉁하거나 흐릿합니다.' },
  { letter: 'C', name: '색', body: '한 점 안에 여러 색이 섞여 있습니다.' },
  { letter: 'D', name: '크기', body: '지름이 6mm보다 큽니다.' },
  { letter: 'E', name: '변화', body: '크기, 모양, 색이 변하거나 가렵고 피가 납니다.' },
];

export const SEE_A_DOCTOR = [
  '화상 부위가 넓고 물집이 많거나, 열·오한·두통이 함께 있을 때',
  '점이나 반점이 새로 생기거나 모양·색·크기가 변할 때',
  '잘 낫지 않는 상처나 각질이 같은 자리에 계속 생길 때',
  '눈 통증, 충혈, 시야 흐림이 하루 이상 계속될 때',
];

export const REFERENCES = [
  {
    citation: 'IARC Working Group. Radiation. IARC Monographs on the Evaluation of Carcinogenic Risks to Humans, Vol. 100D. Lyon: International Agency for Research on Cancer; 2012.',
    summary: '태양 자외선이 사람에게 피부암을 일으킨다는 근거를 정리하고 1군 발암 요인으로 분류했습니다.',
  },
  {
    citation: 'World Health Organization. Global Solar UV Index: A Practical Guide. Geneva: WHO; 2002.',
    summary: '자외선 지수의 계산 방법과 낮음~위험 5단계, 단계별 보호 수칙의 국제 기준입니다. 이 사이트의 단계 구분도 이 기준을 따릅니다.',
  },
  {
    citation: 'Lucas R, McMichael T, Smith W, Armstrong B. Solar Ultraviolet Radiation: Global Burden of Disease from Solar Ultraviolet Radiation. Environmental Burden of Disease Series, No. 13. Geneva: WHO; 2006.',
    summary: '자외선 노출로 생기는 피부암, 백내장 등 질병 부담을 전 세계 규모로 추정했습니다.',
  },
  {
    citation: 'Green AC, Williams GM, Logan V, Strutton GM. Reduced melanoma after regular sunscreen use: randomized trial follow-up. Journal of Clinical Oncology. 2011;29(3):257–263.',
    summary: '호주 성인을 대상으로 한 무작위 시험 추적 결과, 자외선 차단제를 매일 바른 집단에서 흑색종 발생이 줄었습니다.',
  },
  {
    citation: 'Taylor HR, West SK, Rosenthal FS, et al. Effect of ultraviolet radiation on cataract formation. New England Journal of Medicine. 1988;319(22):1429–1433.',
    summary: '어업 종사자를 조사해 UVB 노출이 많을수록 피질 백내장 위험이 높다는 연관성을 보고했습니다.',
  },
];
