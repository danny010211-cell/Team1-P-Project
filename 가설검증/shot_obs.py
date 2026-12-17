# 그림 2(이상 탐지) 다시 캡처: python shot_obs.py 2026-12-09
import os, sys, time
from playwright.sync_api import sync_playwright
d = sys.argv[1] if len(sys.argv) > 1 else "2026-12-09"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "그림", "2_이상탐지.png")
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    page = b.new_page(viewport={"width": 1500, "height": 1300}, device_scale_factor=1.5, locale="ko-KR", timezone_id="Asia/Seoul")
    page.goto("https://team1-p-project.onrender.com/", wait_until="networkidle", timeout=180000)
    page.wait_for_function("document.querySelector('#obsResult') && document.querySelector('#obsResult').innerText.length > 60", timeout=120000)
    page.fill("#obsDate", d); page.dispatch_event("#obsDate", "change")
    page.wait_for_function(f"document.querySelector('#obsResult').innerText.includes('{int(d[5:7])}월 {int(d[8:10])}일')", timeout=90000)
    time.sleep(3)
    page.click("body", position={"x": 5, "y": 5})  # 날짜 입력칸 선택 표시 해제
    time.sleep(1)
    print(page.inner_text("#obsResult")[:400])
    el = page.locator("#obsCard"); el.scroll_into_view_if_needed(); time.sleep(1)
    el.screenshot(path=OUT)
    b.close()
