const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** '2026-12-10' 또는 Date → '12월 10일 (목)' */
export function formatDateKo(value) {
  const d = typeof value === 'string' ? new Date(`${value}T00:00:00`) : value;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
}

export function formatHour(h) {
  return `${h}시`;
}

export const DAY_NAMES = ['오늘', '내일', '모레'];
