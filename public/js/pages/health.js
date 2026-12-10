import { UV_LEVELS } from '../lib/uvScale.js';
import {
  SKIN_EFFECTS,
  EYE_EFFECTS,
  HIGH_RISK_GROUPS,
  PREVENTION_STEPS,
  ABCDE,
  SEE_A_DOCTOR,
  REFERENCES,
} from '../content/healthContent.js';

const TOC = [
  { id: 'levels', label: '단계별 행동 요령' },
  { id: 'skin', label: '피부' },
  { id: 'eye', label: '눈' },
  { id: 'prevent', label: '예방 가이드' },
  { id: 'research', label: '연구자료' },
];

function effectList(items) {
  return `<div class="effects">${items
    .map((i) => `<article class="effect"><h3>${i.title}</h3><p>${i.body}</p></article>`)
    .join('')}</div>`;
}

export default {
  title: '건강정보',

  async render(main) {
    main.innerHTML = `
      <header class="page-head">
        <div>
          <h1>자외선과 건강</h1>
          <p class="page-head__desc">자외선이 피부와 눈에 미치는 영향, 그리고 일상에서 할 수 있는 예방 방법을 정리했습니다.</p>
        </div>
      </header>

      <nav class="toc" aria-label="이 페이지의 내용">
        ${TOC.map((t) => `<a href="#/health" data-target="${t.id}">${t.label}</a>`).join('')}
      </nav>

      <section class="section health-section" id="levels" aria-labelledby="levels-title">
        <h2 id="levels-title">자외선 단계별 행동 요령</h2>
        <div class="levels">
          ${UV_LEVELS.map(
            (l) => `
            <article class="level" style="--level:${l.color}; --level-text:${l.textOnColor}">
              <header class="level__head">
                <span class="level__name">${l.label}</span>
                <span class="level__range num">${l.range}</span>
              </header>
              <p class="level__summary">${l.summary}</p>
              <ul>${l.actions.map((a) => `<li>${a}</li>`).join('')}</ul>
            </article>`,
          ).join('')}
        </div>
        <p class="footnote">화상까지 걸리는 시간은 피부 유형, 장소, 반사 환경에 따라 크게 다릅니다.</p>
      </section>

      <section class="section health-section" id="skin" aria-labelledby="skin-title">
        <h2 id="skin-title">피부 건강</h2>
        ${effectList(SKIN_EFFECTS)}
        <div class="callout">
          <h3>흑색종 자가 점검 (ABCDE)</h3>
          <p>아래 특징이 하나라도 보이면 피부과 진료를 받아 보세요.</p>
          <dl class="abcde">
            ${ABCDE.map((x) => `<div><dt><span class="abcde__letter">${x.letter}</span>${x.name}</dt><dd>${x.body}</dd></div>`).join('')}
          </dl>
        </div>
      </section>

      <section class="section health-section" id="eye" aria-labelledby="eye-title">
        <h2 id="eye-title">눈 건강</h2>
        ${effectList(EYE_EFFECTS)}
      </section>

      <section class="section health-section" id="prevent" aria-labelledby="prevent-title">
        <h2 id="prevent-title">예방 및 건강관리 가이드</h2>
        <div class="grid-2">
          <ol class="steps">
            ${PREVENTION_STEPS.map((s) => `<li><h3>${s.title}</h3><p>${s.body}</p></li>`).join('')}
          </ol>
          <div class="stack">
            <div class="callout">
              <h3>특히 조심해야 할 사람</h3>
              <ul>${HIGH_RISK_GROUPS.map((g) => `<li>${g}</li>`).join('')}</ul>
            </div>
            <div class="callout callout--alert">
              <h3>이럴 때는 병원에 가세요</h3>
              <ul>${SEE_A_DOCTOR.map((g) => `<li>${g}</li>`).join('')}</ul>
            </div>
          </div>
        </div>
      </section>

      <section class="section health-section" id="research" aria-labelledby="research-title">
        <h2 id="research-title">의학 연구자료</h2>
        <p class="page-head__desc">이 페이지의 내용은 아래 자료를 바탕으로 했습니다. 국립암센터 암 발생 통계를 활용한 국내 분석은 데이터 정리 후 추가할 예정입니다.</p>
        <ol class="refs">
          ${REFERENCES.map((r) => `<li><p class="refs__summary">${r.summary}</p><p class="refs__cite">${r.citation}</p></li>`).join('')}
        </ol>
        <p class="footnote">이 정보는 일반적인 건강 안내이며 진단이나 치료를 대신하지 않습니다.</p>
      </section>`;

    // 해시 라우터와 겹치지 않도록 목차는 스크롤로 이동합니다.
    main.querySelectorAll('[data-target]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const target = main.querySelector(`#${a.dataset.target}`);
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.querySelector('h2').setAttribute('tabindex', '-1');
        target.querySelector('h2').focus({ preventScroll: true });
      }),
    );
  },
};
