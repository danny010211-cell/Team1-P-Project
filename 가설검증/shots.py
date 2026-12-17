# 최종 사이트 화면 캡처 (소논문 결과 그림용)
import os, sys, time
from playwright.sync_api import sync_playwright
URL = "https://team1-p-project.onrender.com/"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "그림")
os.makedirs(OUT, exist_ok=True)

def shot(page, sel, name):
    try:
        el = page.locator(sel).first
        el.scroll_into_view_if_needed(timeout=10000)
        time.sleep(0.8)
        el.screenshot(path=os.path.join(OUT, name))
        print("ok", name)
    except Exception as e:
        print("FAIL", name, str(e)[:200])

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    page = b.new_page(viewport={"width": 1500, "height": 1300}, device_scale_factor=1.5, locale="ko-KR",
                      timezone_id="Asia/Seoul")
    if len(sys.argv) > 1:   # 예: 2026-12-14T09:00:00+09:00 (낮 시간 화면 캡처용)
        from datetime import datetime
        page.clock.install(time=datetime.fromisoformat(sys.argv[1]))
    page.goto(URL, wait_until="networkidle", timeout=180000)
    page.wait_for_function("document.querySelector('#absCard') && document.querySelector('#absCard').innerText.length > 40", timeout=120000)
    time.sleep(4)
    page.screenshot(path=os.path.join(OUT, "1_전체화면.png"))
    print("ok full")
    shot(page, "#absCard", "1a_절대위험도.png")
    shot(page, "#anoCard", "1b_예년비교.png")
    # 관측 이상 탐지: 저장된 관측자료가 있는 날짜 중 판정이 나오는 날을 찾음
    for d in ["2026-05-08", "2026-04-20", "2026-06-02", "2026-03-15", "2026-09-10", "2025-05-20"]:
        try:
            page.fill("#obsDate", d); page.dispatch_event("#obsDate", "change")
            page.wait_for_function("document.querySelector('#obsResult').innerText.length > 60", timeout=60000)
            time.sleep(3)
            t = page.inner_text("#obsResult")
            print("obs", d, t[:60].replace("\n", " "))
            if "판단할 수 없" not in t: break
        except Exception as e:
            print("obs", d, str(e)[:100])
    shot(page, "#obsCard", "2_이상탐지.png")
    # 맞춤 안내: 등산 + 산 검색
    page.click("[data-tab=act]")
    time.sleep(1)
    page.click("#actChips [data-id=hiking]")
    time.sleep(1)
    try:
        page.fill("#mntQ", "북한산")
        page.press("#mntQ", "Enter")
        page.wait_for_selector("#mntList button", timeout=60000)
        page.locator("#mntList button").first.click()
        time.sleep(3)
    except Exception as e:
        print("mnt", str(e)[:200])
    shot(page, "#tab-act .card >> nth=0", "3a_활동선택_고도.png")
    shot(page, "#actResult", "3b_환경반영노출.png")
    shot(page, "#actTips", "4a_활동별수칙.png")
    try:
        page.locator("#ageChips button").nth(4).click(); time.sleep(1)
    except Exception as e:
        print("age", e)
    shot(page, "#ageCard", "4b_연령대별수칙.png")
    # 누적 노출
    page.click("[data-tab=dose]"); time.sleep(2)
    shot(page, "#doseResult", "5a_누적노출결과.png")
    shot(page, "#doseChart", "5b_누적노출그래프.png")
    shot(page, "#sedTable", "5c_도달시간표.png")
    # 건강·질환
    page.click("[data-tab=health]"); time.sleep(2)
    try:
        page.wait_for_function("document.querySelector('#dzBody').innerText.length > 80", timeout=120000)
    except Exception as e:
        print("dz wait", str(e)[:100])
    time.sleep(2)
    shot(page, "#dzBody", "6a_지역별진료.png")
    try:
        page.wait_for_function("document.querySelector('#ageBody').innerText.length > 80", timeout=120000)
    except Exception as e:
        print("age wait", str(e)[:100])
    time.sleep(1)
    shot(page, "#ageStatCard", "6b_연령대별진료.png")
    b.close()
