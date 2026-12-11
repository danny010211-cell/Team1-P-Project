/**
 * 이상 탐지 화면의 "관측값 이상 탐지 (UV-A · UV-B)" 영역
 * 지역(관측 지점) · 날짜 · 변수를 고르면 Z-score와 IQR 판정, 최종 결과, 판정 근거를 보여 줍니다.
 */
import { loadUvObservations, analyzeUv } from '../services/anomalyService.js';
import { UV_VARIABLES } from '../lib/uvObservation.js';
import { FINAL_LABELS, METHOD_LABELS, DETECTION_RULES, RESULT } from '../lib/anomalyDetection.js';
import { formatDateKo } from '../lib/format.js';
import { esc } from '../lib/dom.js';
import { panel } from './panel.js';

const state = { stationId: null, variable: 'UV-A', date: null };

const fmt = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '–');

function syntheticBadge() {
  return '<span class="sample-badge" title="알고리즘 확인용 가상 자료입니다. 실제 관측값이 아닙니다">테스트용 가상 자료</span>';
}

function rangeBar(r, d) {
  const lo = Math.min(r.iqr_lower_bound, r.observed_value, r.historical_mean - DETECTION_RULES.zThreshold * r.historical_std);
  const hi = Math.max(r.iqr_upper_bound, r.observed_value, r.historical_mean + DETECTION_RULES.zThreshold * r.historical_std);
  const pad = (hi - lo) * 0.08 || 1;
  const min = Math.max(0, lo - pad);
  const max = hi + pad;
  const p = (v) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  const tone = FINAL_LABELS[r.final_result].tone;
  return `
    <div class="range" aria-hidden="true">
      <span class="range__normal" style="left:${p(r.iqr_lower_bound)}; width:calc(${p(r.iqr_upper_bound)} - ${p(r.iqr_lower_bound)})"></span>
      <span class="range__mean" style="left:${p(r.historical_mean)}"></span>
      <span class="range__dot range__dot--${tone}" style="left:${p(r.observed_value)}"></span>
    </div>
    <p class="range__legend num">초록 막대 = IQR 정상 범위 ${fmt(r.iqr_lower_bound, d)}~${fmt(r.iqr_upper_bound, d)}, 세로선 = 과거 평균 ${fmt(r.historical_mean, d)}, 점 = 이 날 관측값</p>`;
}

function resultHTML(r) {
  const meta = UV_VARIABLES[r.uv_variable];
  const d = meta.digits;
  const final = FINAL_LABELS[r.final_result];
  const determined = r.final_result !== RESULT.undetermined;
  const stat = (label, value, sub = '') => `<div class="obs-stat"><dt>${label}</dt><dd class="num">${value}${sub ? `<small>${sub}</small>` : ''}</dd></div>`;
  return `
    <article class="result result--${final.tone === 'ok' ? 'ok' : final.tone} obs-result">
      <div class="result__head">
        <h3 class="result__region">${esc(r.station_name || r.station_id)} · ${esc(meta.label)}</h3>
        <span class="status status--${final.tone}">${final.label}</span>
      </div>
      <p class="obs-result__date">${formatDateKo(r.date)} · ${esc(r.date)}</p>
      <dl class="obs-grid">
        ${stat('실제 관측값', r.observed_value === null ? '없음' : fmt(r.observed_value, d), r.observed_value === null ? `품질 상태: ${esc(r.quality_flag)}` : meta.unit)}
        ${stat('과거 기준 평균', fmt(r.historical_mean, d), Number.isFinite(r.historical_mean) ? meta.unit : '')}
        ${stat('정상 범위 (IQR)', determined || Number.isFinite(r.iqr_lower_bound) ? `${fmt(r.iqr_lower_bound, d)} ~ ${fmt(r.iqr_upper_bound, d)}` : '–', Number.isFinite(r.iqr_lower_bound) ? meta.unit : '')}
        ${stat('Z-score', r.z_score === null ? '–' : fmt(r.z_score, 2), METHOD_LABELS[r.z_score_result])}
        ${stat('IQR 판정', METHOD_LABELS[r.iqr_result], Number.isFinite(r.historical_q1) ? `Q1 ${fmt(r.historical_q1, d)} · Q3 ${fmt(r.historical_q3, d)}` : '')}
        ${stat('기준 표본', `${r.sample_count}개`, `과거 ${r.historical_year_count}개 연도 · ±${r.baseline_window_days}일`)}
      </dl>
      ${Number.isFinite(r.historical_mean) && r.observed_value !== null ? rangeBar(r, d) : ''}
      <details class="result__why" open>
        <summary>판정 근거와 해석</summary>
        <ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <p class="obs-period">기준 기간: ${esc(r.baseline_period)}</p>
      </details>
    </article>`;
}

/**
 * @param {HTMLElement} root 영역을 그릴 자리
 */
export async function mountUvObsAnomaly(root) {
  const data = await loadUvObservations();
  const synthetic = data.mode !== 'real';
  if (!data.stations.length) {
    root.innerHTML = panel({ title: '관측값 이상 탐지 (UV-A · UV-B)', body: '<p>표시할 관측 자료가 없습니다.</p>' });
    return;
  }
  // 처음에는 서울(108)을 보여 줍니다. 없으면 첫 지점.
  if (!data.stations.some((s) => s.id === state.stationId)) state.stationId = (data.stations.find((s) => s.id === '108') ?? data.stations[0]).id;
  const station = () => data.stations.find((s) => s.id === state.stationId);
  // 가상 자료일 때는 일부러 넣은 이상값이 있는 날을 먼저 보여 줍니다.
  if (!state.date && synthetic && station().first <= '2025-07-15' && station().last >= '2025-07-15') state.date = '2025-07-15';
  if (!state.date || state.date < station().first || state.date > station().last) state.date = station().last;

  const desc = synthetic
    ? '실제 API 관측 자료가 아직 없어, 알고리즘 동작을 보여 주는 <strong>가상 자료</strong>로 계산했습니다. 아래 수치는 실제 자외선 관측값이 아닙니다.'
    : `기상청 API허브 자외선 관측 자료(${data.period?.first ?? ''} ~ ${data.period?.last ?? ''}, 매일 10~14시 정각 관측값 평균)를 같은 지점의 과거 같은 시기와 비교합니다. 실제 관측값입니다.`;

  root.innerHTML = panel({
    title: `관측값 이상 탐지 (UV-A · UV-B) ${synthetic ? syntheticBadge() : ''}`,
    desc,
    body: `
      <div class="obs-controls">
        <label class="field" for="obs-station">
          <span class="field__label">관측 지점</span>
          <select id="obs-station" class="select">
            ${data.stations.map((s) => `<option value="${esc(s.id)}" ${s.id === state.stationId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </label>
        <label class="field" for="obs-date">
          <span class="field__label">분석 날짜</span>
          <input id="obs-date" class="select obs-date" type="date" value="${state.date}" min="${station().first}" max="${station().last}" />
        </label>
        <div class="tabs" role="tablist" aria-label="분석 변수">
          ${Object.values(UV_VARIABLES).map((v) => `<button type="button" role="tab" class="tab" aria-selected="${v.key === state.variable}" data-var="${v.key}">${v.key}</button>`).join('')}
        </div>
      </div>
      <div class="obs-output" aria-live="polite"></div>
      <ol class="method obs-method">
        <li><strong>정상 기준.</strong> 같은 지점의 <em>과거 연도</em> 같은 날짜 ±${DETECTION_RULES.windowDays}일 관측값을 모읍니다. 분석 날짜와 그 이후 자료, 올해 같은 시기 자료는 넣지 않습니다. ±${DETECTION_RULES.windowDays}일로 부족할 때만 ±${DETECTION_RULES.fallbackWindowDays}일을 쓰고 표시합니다.</li>
        <li><strong>Z-score.</strong> (관측값 − 과거 평균) ÷ 과거 표본 표준편차. ${DETECTION_RULES.zThreshold} 이상이면 높은 이상, −${DETECTION_RULES.zThreshold} 이하이면 낮은 이상 후보입니다.</li>
        <li><strong>IQR.</strong> Q1 − ${DETECTION_RULES.iqrK}×IQR 보다 작거나 Q3 + ${DETECTION_RULES.iqrK}×IQR 보다 크면 이상 후보입니다. 사분위수는 선형 보간(type 7)으로 구합니다.</li>
        <li><strong>최종 판정.</strong> 두 방법이 같으면 그 결과, 다르면 '방법 간 불일치', 표본이 ${DETECTION_RULES.minSamples}개 미만이거나 과거 연도가 ${DETECTION_RULES.minYears}개 미만이면 '판정 불가'입니다.</li>
      </ol>
      <p class="footnote">UV-A(J/cm²/10min)와 UV-B(홍반 자외선량, MED/10min)는 단위가 달라 따로 판정하며, 하루 값은 10~14시 정각 관측값 평균입니다. '이상 후보'는 통계적으로 드문 값이라는 뜻이며 건강 위험이나 측정 오류를 뜻하지 않습니다.${synthetic ? ' 가상 자료에는 확인용으로 일부 날짜(예: 가상 지점 A의 2025-07-15)에 일부러 높은 값을 넣었습니다.' : ''}</p>`,
  });

  const out = root.querySelector('.obs-output');
  const dateInput = root.querySelector('#obs-date');

  async function update() {
    const r = await analyzeUv(state);
    out.innerHTML = resultHTML(r);
  }

  root.querySelector('#obs-station').addEventListener('change', (e) => {
    state.stationId = e.target.value;
    const s = station();
    dateInput.min = s.first;
    dateInput.max = s.last;
    if (state.date < s.first || state.date > s.last) state.date = s.last;
    dateInput.value = state.date;
    update();
  });
  dateInput.addEventListener('change', () => {
    if (!dateInput.value) return;
    state.date = dateInput.value;
    update();
  });
  root.querySelectorAll('[data-var]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.variable = btn.dataset.var;
      root.querySelectorAll('[data-var]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      update();
    }),
  );
  await update();
}
