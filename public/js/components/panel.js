import { sampleBadge } from './dataNotice.js';

/**
 * 제목과 본문을 가진 기본 영역
 * @param {object} o
 * @param {string} o.title 제목
 * @param {string} [o.desc] 제목 아래 설명
 * @param {string} o.body 본문 HTML
 * @param {boolean} [o.sample] 테스트 데이터 표시 여부
 * @param {string} [o.id]
 */
export function panel({ title, desc = '', body, sample = false, id = '', className = '' }) {
  return `
    <section class="panel ${className}" ${id ? `id="${id}"` : ''}>
      <header class="panel__head">
        <h2 class="panel__title">${title}</h2>
        ${sample ? sampleBadge() : ''}
      </header>
      ${desc ? `<p class="panel__desc">${desc}</p>` : ''}
      <div class="panel__body">${body}</div>
    </section>`;
}
