export function renderFooter(el) {
  el.innerHTML = `
    <footer class="site-footer">
      <div class="container site-footer__grid">
        <div>
          <h2>UV Health Guide</h2>
          <p>기상청과 행정안전부의 공공데이터로 국내 자외선 환경을 분석하고, 자외선 노출에 따른 건강·예방 정보를 제공합니다.</p>
          <p style="margin-top: var(--sp-3)">이 사이트의 건강정보는 일반적인 안내이며, 진단이나 치료를 대신하지 않습니다. 피부나 눈에 이상이 있으면 전문의와 상담하세요.</p>
        </div>
        <div>
          <h2>데이터 출처</h2>
          <ul>
            <li>기상청 자외선지수 관측·예보 (연동 예정)</li>
            <li>행정안전부 법정동코드 (연동 예정)</li>
            <li>현재 화면의 수치는 모두 테스트 데이터입니다.</li>
          </ul>
        </div>
      </div>
    </footer>`;
}
