export default {
  title: '페이지를 찾을 수 없음',
  async render(main) {
    main.innerHTML = `
      <section class="empty">
        <h1>찾는 페이지가 없습니다</h1>
        <p>주소가 바뀌었거나 잘못 입력되었습니다. 위 메뉴에서 원하는 화면을 고르세요.</p>
        <p><a class="button" href="#/">오늘의 자외선 보기</a></p>
      </section>`;
  },
};
