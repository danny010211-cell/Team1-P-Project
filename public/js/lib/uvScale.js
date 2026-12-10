/**
 * 자외선 지수 단계 (WHO Global Solar UV Index 및 기상청 생활기상지수 5단계 기준)
 * upper: 이 값 미만이면 해당 단계입니다.
 */
export const UV_LEVELS = [
  {
    key: 'low',
    label: '낮음',
    range: '0–2',
    upper: 3,
    color: 'var(--uv-low)',
    textOnColor: '#ffffff',
    summary: '햇볕 노출로 인한 위험이 낮습니다.',
    actions: ['특별한 보호 조치는 필요하지 않습니다.', '눈·물가처럼 빛이 반사되는 곳에서는 선글라스를 쓰세요.'],
  },
  {
    key: 'moderate',
    label: '보통',
    range: '3–5',
    upper: 6,
    color: 'var(--uv-mod)',
    textOnColor: '#16202d',
    summary: '피부가 흰 사람은 2~3시간 노출 시 붉어질 수 있습니다.',
    actions: ['모자와 선글라스를 쓰세요.', '외출 전 자외선 차단제를 바르세요.'],
  },
  {
    key: 'high',
    label: '높음',
    range: '6–7',
    upper: 8,
    color: 'var(--uv-high)',
    textOnColor: '#16202d',
    summary: '1~2시간 노출로도 피부 화상을 입을 수 있습니다.',
    actions: ['오전 10시~오후 3시에는 그늘에 머무르세요.', '긴 소매 옷, 모자, 선글라스를 함께 쓰세요.', '차단제는 2시간마다 다시 바르세요.'],
  },
  {
    key: 'veryHigh',
    label: '매우 높음',
    range: '8–10',
    upper: 11,
    color: 'var(--uv-vhigh)',
    textOnColor: '#ffffff',
    summary: '수십 분 노출로도 피부 화상을 입을 수 있습니다.',
    actions: ['오전 10시~오후 3시에는 외출을 줄이세요.', '외출할 때는 모든 보호 수단을 함께 쓰세요.', '어린이와 노약자는 특히 주의하세요.'],
  },
  {
    key: 'extreme',
    label: '위험',
    range: '11 이상',
    upper: Infinity,
    color: 'var(--uv-ext)',
    textOnColor: '#ffffff',
    summary: '짧은 시간 노출로도 피부와 눈에 손상을 입을 수 있습니다.',
    actions: ['가능하면 실내에 머무르세요.', '외출이 꼭 필요하면 모든 보호 수단을 쓰고 그늘을 찾으세요.'],
  },
];

export function getUvLevel(value) {
  const v = Math.max(0, Number(value) || 0);
  return UV_LEVELS.find((level) => v < level.upper);
}

/** 막대·띠 그래프에서 쓰는 최대 눈금 */
export const UV_SCALE_MAX = 12;
