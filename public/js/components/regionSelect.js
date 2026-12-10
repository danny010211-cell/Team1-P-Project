import { REGIONS } from '../data/regions.js';
import { getRegionId, setRegionId } from '../store.js';

/** 지역 선택 상자. 선택이 바뀌면 onChange(id) 를 호출합니다. */
export function regionSelectHTML(id = 'region-select') {
  const current = getRegionId();
  return `
    <label class="field" for="${id}">
      <span class="field__label">지역</span>
      <select id="${id}" class="select">
        ${REGIONS.map((r) => `<option value="${r.id}" ${r.id === current ? 'selected' : ''}>${r.name}</option>`).join('')}
      </select>
    </label>`;
}

export function bindRegionSelect(root, onChange, id = 'region-select') {
  const select = root.querySelector(`#${id}`);
  select.addEventListener('change', () => {
    setRegionId(select.value);
    onChange(select.value);
  });
}
