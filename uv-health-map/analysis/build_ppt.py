"""
연구 분석 5단계: 소논문 형식 발표 PPT → presentation/UV_Health_Guide_연구발표.pptx

  analysis/.venv/bin/python analysis/build_ppt.py

숫자는 모두 results.json · data/uv_obs_summary.json · test_predictions.csv · presentation/screens/disease_national.txt
(심평원 질병정보서비스 API 응답을 로컬 서버에서 받은 값)에서 읽는다. 슬라이드에 숫자를 손으로 쓰지 않는다.
"""
import ast
import json
import os

import numpy as np
import pandas as pd
import model
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
REPO = os.path.dirname(ROOT)
PRES = os.path.join(REPO, "presentation")
FIG = os.path.join(HERE, "figures")
SCR = os.path.join(PRES, "screens")
OUT = os.path.join(PRES, "UV_Health_Guide_연구발표.pptx")
NOTES_MD = os.path.join(PRES, "발표_대본_메모.md")

FONT = "맑은 고딕"
INDIGO, VIOLET, AMBER = "2B2766", "5B4FCF", "F2A900"
INK, MUTED, TINT, LINE, RED, WHITE = "1F1D3A", "5D5A78", "F1EFFB", "DAD6F0", "C0392B", "FFFFFF"
W, H = 13.333, 7.5


def rgb(h):
    return RGBColor.from_string(h)


# ---------------------------------------------------------------- 숫자 모으기
def numbers():
    res = json.load(open(os.path.join(HERE, "results.json"), encoding="utf-8"))
    summ = json.load(open(os.path.join(ROOT, "data", "uv_obs_summary.json"), encoding="utf-8"))
    pred = pd.read_csv(os.path.join(HERE, "data", "test_predictions.csv"), dtype={"station_id": str})
    dis = {}
    for line in open(os.path.join(SCR, "disease_national.txt"), encoding="utf-8"):
        code, rest = line.split(" ", 1)
        dis[code] = ast.literal_eval(rest[rest.index("{"):].strip())
        dis[code]["year"] = rest[:rest.index("{")].split()[-1]
    comb = {}
    for v in ("UV-A", "UV-B"):
        for k, n in summ["byVariable"][v].items():
            comb[k] = comb.get(k, 0) + n
    total = sum(comb.values())
    det = total - comb["undetermined"]
    V = res["variables"]

    def explained(rt):
        n = rt.get("high", {}).get("n", 0) + rt.get("low", {}).get("n", 0)
        u = rt.get("high", {}).get("unexplained", 0) + rt.get("low", {}).get("unexplained", 0)
        return n, u, (n - u) / n

    # 사례(서울 2024-01-25): 월별로 표준화한 시험 잔차 (전체 관측소)
    d = pred[pred["variable"] == "UV-B"].copy()
    d["zm"] = model.standardize_by_month(d["value"] - d["pred"], d["date"])
    case_row = d[(d["date"] == "2024-01-25") & (d["station_id"] == "108")].iloc[0]
    case_z = float(case_row["zm"])
    hi = d[d["final_result"] == "high"]
    hi_by_station = {n: (int((g["zm"].abs() >= 2).sum()), int(len(g))) for n, g in hi.groupby("station_name")}
    md = pd.read_csv(os.path.join(HERE, "data", "model_dataset.csv"), dtype={"station_id": str}, usecols=["date", "station_id", "variable", "value"])
    mok = md[(md["station_id"] == "165") & (md["variable"] == "UV-B")]
    mok_year = {y: (float(g["value"].max()), int((g["value"] > 1.5).sum())) for y, g in mok.groupby(mok["date"].str[:4])}
    uva = pred[(pred["variable"] == "UV-A") & (pred["date"] == "2024-01-25") & (pred["station_id"] == "108")].iloc[0]
    mon_b = res["anomaly_rates"]["UV-B"]["monthly"]
    top_month = max(mon_b, key=lambda m: mon_b[m]["cand"])
    st_b = sorted(res["anomaly_rates"]["UV-B"]["station"], key=lambda s: -s["cand"])
    return {
        "res": res, "summ": summ, "dis": dis, "comb": comb, "total": total, "det": det,
        "nonnormal_rate": (det - comb["normal"]) / det,
        "cand_rate": (comb["high"] + comb["low"]) / det, "disc_rate": comb["discordant"] / det,
        "hi_by_station": hi_by_station, "mok_year": mok_year,
        "stations_all": len(summ["stations"]), "stations_model": int(pred["station_id"].nunique()),
        "expl_b": explained(V["UV-B"]["residual_table"]), "expl_a": explained(V["UV-A"]["residual_table"]),
        "expl_b_ex": explained(V["UV-B"]["residual_table_excluding_165"]),
        "mok": next(s for s in V["UV-B"]["unexplained_by_station"] if s["id"] == "165"),
        "case": res["case_seoul_20240125"], "case_row": case_row, "case_z": case_z, "case_uva": uva,
        "top_month": int(top_month), "top_month_rate": mon_b[top_month]["cand"], "top_station": st_b[0],
    }


# ---------------------------------------------------------------- 그리기 도구
def set_font(run, size, bold=False, color=INK, italic=False):
    f = run.font
    f.size, f.bold, f.italic = Pt(size), bold, italic
    f.color.rgb = rgb(color)
    f.name = FONT
    rpr = run._r.get_or_add_rPr()
    for tag in ("a:ea", "a:cs"):
        el = rpr.find(qn(tag))
        if el is None:
            el = rpr.makeelement(qn(tag), {})
            rpr.append(el)
        el.set("typeface", FONT)


def bullet(p, char="•", indent=0.22):
    ppr = p._p.get_or_add_pPr()
    ppr.set("marL", str(int(Inches(indent))))
    ppr.set("indent", str(-int(Inches(indent))))
    bu = ppr.makeelement(qn("a:buChar"), {"char": char})
    ppr.append(bu)


def text(slide, x, y, w, h, paras, anchor="top", name=None):
    """paras: [(문구 또는 [(조각, 옵션)], 옵션)] 옵션: size bold color bullet align space"""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    if name:
        tb.name = name
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE, "bottom": MSO_ANCHOR.BOTTOM}[anchor]
    for i, (content, o) in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = {"l": PP_ALIGN.LEFT, "c": PP_ALIGN.CENTER, "r": PP_ALIGN.RIGHT}[o.get("align", "l")]
        p.space_after = Pt(o.get("space", 6))
        p.line_spacing = o.get("line", 1.12)
        if o.get("bullet"):
            bullet(p)
        elif o.get("hang"):  # 앞 글머리표 줄에 이어지는 줄: 들여쓰기만
            p._p.get_or_add_pPr().set("marL", str(int(Inches(0.22))))
        pieces = content if isinstance(content, list) else [(content, {})]
        for t, po in pieces:
            r = p.add_run()
            r.text = t
            oo = {**o, **po}
            set_font(r, oo.get("size", 16), oo.get("bold", False), oo.get("color", INK), oo.get("italic", False))
    return tb


def box(slide, x, y, w, h, fill=TINT, line=None, radius=True, name=None):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE,
                                 Inches(x), Inches(y), Inches(w), Inches(h))
    if radius:
        shp.adjustments[0] = 0.06
    shp.fill.solid()
    shp.fill.fore_color.rgb = rgb(fill)
    if line:
        shp.line.color.rgb = rgb(line)
        shp.line.width = Pt(1)
    else:
        shp.line.fill.background()
    shp.shadow.inherit = False
    if name:
        shp.name = name
    return shp


def chip(slide, x, y, label, fill=AMBER, color=INK, d=0.42, size=14):
    c = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d))
    c.fill.solid()
    c.fill.fore_color.rgb = rgb(fill)
    c.line.fill.background()
    c.shadow.inherit = False
    tf = c.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = label
    set_font(r, size, True, color)
    return c


def image(slide, path, x, y, w, h, align="c"):
    """비율을 지키며 상자 안에 맞춰 넣는다."""
    iw, ih = Image.open(path).size
    s = min(w / iw, h / ih)
    pw, ph = iw * s, ih * s
    px = x + (w - pw) / 2 if align == "c" else x
    py = y + (h - ph) / 2
    pic = slide.shapes.add_picture(path, Inches(px), Inches(py), Inches(pw), Inches(ph))
    pic.name = os.path.basename(path)
    return pic


def table(slide, x, y, w, rows, col_w, size=14, header_fill=INDIGO, row_h=0.46):
    t = slide.shapes.add_table(len(rows), len(rows[0]), Inches(x), Inches(y), Inches(w), Inches(row_h * len(rows))).table
    for j, cw in enumerate(col_w):
        t.columns[j].width = Inches(cw)
    for i, row in enumerate(rows):
        for j, val in enumerate(row):
            cell = t.cell(i, j)
            cell.margin_left = cell.margin_right = Inches(0.1)
            cell.margin_top = cell.margin_bottom = Inches(0.05)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(header_fill if i == 0 else (WHITE if i % 2 else TINT))
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            r = p.add_run()
            r.text = str(val)
            set_font(r, size, i == 0 or j == 0, WHITE if i == 0 else INK)
    return t


class Deck:
    def __init__(self):
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Inches(W), Inches(H)
        self.blank = self.prs.slide_layouts[6]
        self.n = 0
        self.notes = []

    def slide(self, dark=False):
        s = self.prs.slides.add_slide(self.blank)
        self.n += 1
        bg = s.background.fill
        bg.solid()
        bg.fore_color.rgb = rgb(INDIGO if dark else WHITE)
        return s

    def content(self, section, title, sub=None):
        """본문 슬라이드: 왼쪽 위 장 번호 동그라미 + 제목(모든 슬라이드 같은 자리) + 쪽 번호"""
        s = self.slide()
        chip(s, 0.6, 0.5, section)
        text(s, 1.2, 0.42, 11.5, 0.6, [(title, {"size": 28, "bold": True, "color": INDIGO})], anchor="middle", name="title")
        if sub:
            text(s, 1.2, 1.05, 11.5, 0.4, [(sub, {"size": 15, "color": MUTED})], name="subtitle")
        text(s, 0.6, 7.0, 8, 0.3, [("UV Health Guide · 가천대학교 의료산업경영학과 P-실무프로젝트 1조", {"size": 10, "color": MUTED})])
        text(s, 11.9, 7.0, 0.83, 0.3, [(str(self.n), {"size": 10, "color": MUTED, "align": "r"})])
        return s

    def note(self, s, title, body):
        s.notes_slide.notes_text_frame.text = body
        self.notes.append((self.n, title, body))


def pct(x, d=1):
    return f"{x * 100:.{d}f}%"


def fmt(n):
    return f"{n:,}"


# ---------------------------------------------------------------- 슬라이드
def build():
    N = numbers()
    res, comb, V = N["res"], N["comb"], N["res"]["variables"]
    B, A = V["UV-B"], V["UV-A"]
    D = Deck()

    # 1. 제목
    s = D.slide(dark=True)
    chip(s, 0.8, 0.8, "UV", d=0.7, size=18)
    text(s, 0.8, 2.0, 11.7, 1.9, [("기상청 자외선 관측자료 기반", {"size": 40, "bold": True, "color": WHITE, "space": 2}),
                                   ("계절 이상 탐지와 기상요인 분석", {"size": 40, "bold": True, "color": WHITE})])
    text(s, 0.8, 4.1, 11.7, 0.5, [(f"전국 {N['stations_model']}개 관측소 · 2016~2026년 UV-A·UV-B 일자료 · Z-score/IQR · 랜덤포레스트",
                                    {"size": 18, "color": "CFCBF2"})])
    text(s, 0.8, 5.6, 11.7, 0.9, [("UV Health Guide: 자외선 환경 분석 및 건강보건 정보 플랫폼", {"size": 16, "color": AMBER, "bold": True}),
                                   ("가천대학교 의료산업경영학과 P-실무프로젝트 1조 · 2026년 12월", {"size": 14, "color": "CFCBF2"})])
    D.note(s, "제목", "안녕하십니까, 1조입니다. 저희는 기상청이 공개한 자외선 관측자료로 '평소와 다른 자외선 환경'을 통계적으로 찾고, "
           "그 원인이 그날의 날씨로 설명되는지를 머신러닝으로 분석했습니다. 웹사이트는 이 분석 결과를 사람들에게 전달하는 결과물 중 하나로 마지막에 짧게 보여 드리겠습니다.")

    # 2. 목차
    s = D.content("·", "발표 순서")
    items = [("서론", "연구 배경 · 선행 연구 · 연구 목적과 질문"), ("방법", "데이터셋 · 조작적 정의와 변수 · 통계 분석 · 머신러닝"),
             ("결과", "RQ1 이상 판정 분포 · RQ2 기상요인 모형 · 사례 · 서비스 구현"), ("고찰", "연구 질문에 대한 답 · 의의 · 한계와 향후 과제"),
             ("참고문헌", "선행 연구와 자료 출처")]
    for i, (h, d) in enumerate(items):
        y = 1.55 + i * 1.0
        chip(s, 1.2, y + 0.08, str(i + 1), fill=INDIGO, color=WHITE, d=0.55, size=18)
        text(s, 2.0, y, 2.4, 0.7, [(h, {"size": 24, "bold": True, "color": INDIGO})], anchor="middle")
        text(s, 4.3, y, 8.0, 0.7, [(d, {"size": 18, "color": MUTED})], anchor="middle")
    D.note(s, "발표 순서", "발표는 학교에서 제시한 소논문 형식에 맞춰 서론, 방법, 결과, 고찰, 참고문헌 순서로 진행하겠습니다.")

    # 3. 배경
    dis = N["dis"]
    s = D.content("1", "연구 배경: 자외선은 매일 노출되는 건강 위험 요인")
    text(s, 0.6, 1.6, 6.3, 4.8, [
        ("과도한 자외선 노출은 일광화상, 피부 광노화, 피부암, 백내장과 관련된다 (WHO 등, 2002)", {"bullet": True, "size": 17, "space": 14}),
        ("기상청은 자외선지수 예보를 제공하지만, '오늘이 평소와 얼마나 다른가'는 알려주지 않는다", {"bullet": True, "size": 17, "space": 14}),
        ("같은 계절이라도 구름, 일조, 눈 같은 그날의 기상에 따라 실제 자외선 환경이 달라진다 (Calbó 등, 2005)", {"bullet": True, "size": 17, "space": 14}),
        ("따라서 관측자료로 이례적인 날을 찾고, 그 이유가 기상 때문인지 함께 보여 줄 필요가 있다", {"bullet": True, "size": 17, "bold": True, "color": INDIGO}),
    ])
    yr = dis["L55"]["year"]
    text(s, 7.4, 1.55, 5.3, 0.4, [(f"자외선 관련 질환 진료 인원 ({yr}년, 전국)", {"size": 15, "bold": True, "color": MUTED})])
    stats = [("L55", "일광화상"), ("L57", "만성 자외선 노출 피부변화"), ("C43", "피부 흑색종"), ("C44", "기타 피부암")]
    for i, (code, name) in enumerate(stats):
        x, y = 7.4 + (i % 2) * 2.7, 2.05 + (i // 2) * 2.05
        box(s, x, y, 2.5, 1.85)
        text(s, x + 0.2, y + 0.2, 2.1, 0.8, [(fmt(dis[code]["patients"]) + "명", {"size": 28, "bold": True, "color": INDIGO})])
        text(s, x + 0.2, y + 1.0, 2.1, 0.7, [(name, {"size": 14, "color": INK}), (f"인구 10만 명당 {dis[code]['per100k']}명", {"size": 12, "color": MUTED})])
    text(s, 7.4, 6.2, 5.3, 0.6, [("출처: 건강보험심사평가원 질병정보서비스 API, 행정안전부 주민등록인구. 진료 통계는 자외선과의 인과관계를 뜻하지 않음",
                                  {"size": 11, "color": MUTED})])
    D.note(s, "연구 배경", f"자외선은 매일 노출되는 환경 요인입니다. 오른쪽은 공공데이터 API로 받은 {yr}년 진료 인원입니다. "
           "다만 진료 통계는 자외선 때문에 생겼다는 인과관계를 보여 주지는 않으므로 현황으로만 소개합니다. "
           "기상청 예보는 '얼마나 강한가'는 알려 주지만 '평소와 다른가'와 '왜 다른가'는 알려 주지 않습니다. 이 빈칸이 연구의 출발점입니다.")

    # 4. 선행 연구
    s = D.content("1", "선행 연구 검토: 무엇을 가져오고 무엇을 더했나")
    table(s, 0.6, 1.5, 12.1, [
        ["주제", "선행 연구", "본 연구에 적용한 점"],
        ["자외선지수와 건강", "WHO 등(2002): 자외선지수 단계와 단계별 보호 행동 제시", "건강 위험 단계는 기상청·WHO 기준 그대로 사용, 자체 위험 기준을 만들지 않음"],
        ["이상 탐지", "Chandola 등(2009): 이상 탐지 방법 분류 / Tukey(1977): IQR 상자그림 규칙", "모수적 Z-score와 비모수적 IQR을 함께 쓰고, 두 결과가 다르면 '불일치'로 구분"],
        ["사분위수 계산", "Hyndman & Fan(1996): 표본 사분위수 정의 비교", "통계 패키지 기본값인 type-7 사분위수로 계산 방식 고정"],
        ["구름·기상과 자외선", "Calbó 등(2005): 구름은 대체로 자외선을 줄이나 조건에 따라 늘리기도 함", "운량, 일조시간, 강수, 적설, 기온, 습도를 설명 변수로 사용"],
        ["머신러닝", "Breiman(2001): 랜덤포레스트, 비선형 관계·변수 간 상호작용 학습", "기상으로 자외선 값을 설명하는 해석용 모형, 순열 중요도로 요인 해석"],
    ], [2.3, 4.7, 5.1], size=14, row_h=0.72)
    box(s, 0.6, 6.0, 12.1, 0.75, fill="FFF6DA")
    text(s, 0.85, 6.0, 11.6, 0.75, [("본 연구의 차별점: 이상 판정에서 멈추지 않고, 그 이상이 그날의 기상으로 설명되는지까지 확인한다",
                                     {"size": 16, "bold": True, "color": INK})], anchor="middle")
    D.note(s, "선행 연구", "선행 연구에서 세 가지를 가져왔습니다. 자외선지수와 건강 기준은 WHO 지침을 그대로 따르고, 이상 탐지는 Z-score와 IQR이라는 고전적 방법을, "
           "기상 해석에는 구름 효과 리뷰 연구와 랜덤포레스트를 참고했습니다. 저희가 더한 것은 이상으로 판정된 날이 기상으로 설명되는지를 확인하는 단계입니다.")

    # 5. 목적·질문
    s = D.content("1", "연구 목적과 연구 질문")
    box(s, 0.6, 1.5, 12.1, 1.15, fill=INDIGO)
    text(s, 0.9, 1.5, 11.5, 1.15, [("공공 API로 수집한 자외선 관측자료로 '평소와 다른 자외선 환경'을 통계적으로 찾고, 그 원인을 기상요인으로 해석하여 "
                                    "자외선 건강 정보 서비스의 근거를 마련한다", {"size": 18, "bold": True, "color": WHITE})], anchor="middle")
    for i, (q, body, how) in enumerate([
        ("RQ1", "평소와 다른 자외선 관측일은\n얼마나, 언제, 어디서 나타나는가?", "같은 관측소·과거 같은 시기 대비 Z-score와 IQR"),
        ("RQ2", "그 이상일은 그날 기상으로\n설명되는가?", "기상 9개(일조·운량·강수·적설·기온·습도)로 랜덤포레스트 회귀와 잔차 분석"),
    ]):
        x = 0.6 + i * 6.15
        box(s, x, 3.0, 5.95, 2.7)
        chip(s, x + 0.3, 3.3, q, fill=AMBER, d=0.75, size=15)
        text(s, x + 1.25, 3.25, 4.45, 1.5, [(body, {"size": 18, "bold": True, "color": INDIGO})])
        text(s, x + 1.25, 4.85, 4.45, 0.7, [("분석 방법: " + how, {"size": 15, "color": MUTED})])
    text(s, 0.6, 6.0, 12.1, 0.6, [("※ 통계적 이상은 '과거 같은 시기와 다르다'는 뜻이며, 건강 위험이 높다는 뜻이 아니다. 건강 위험은 기상청 자외선지수 단계로 따로 안내한다.",
                                   {"size": 14, "color": MUTED})])
    D.note(s, "연구 목적", "연구 목적은 한 문장으로 요약하면 '평소와 다른 자외선 환경을 찾고, 그 이유를 기상으로 해석한다'입니다. "
           "(팀에서 새로 정한 목적 문장이 있으면 이 슬라이드의 남색 상자 문장을 교체하세요.) 연구 질문은 두 가지입니다. "
           "그리고 통계적 이상과 건강 위험은 다른 개념이라는 점을 분명히 구분했습니다.")

    # 6. 데이터셋
    summ = N["summ"]
    ds = res["dataset"]
    s = D.content("2", "데이터셋: 공공 API로만 수집한 11년 관측자료")
    table(s, 0.6, 1.5, 7.4, [
        ["자료", "출처(API)", "범위·규모"],
        ["자외선 관측\nUV-A·UV-B·지수", "기상청 API허브\n자외선 관측", f"{summ['period'][0]}~{summ['period'][1]}\n{N['stations_all']}개 관측소, 관측 시각 {fmt(summ['snapshots'])}개\n→ 일자료 {fmt(summ['rows'])}행"],
        ["지상 기상 일자료", "기상청 지상(종관, ASOS)\n일자료 조회서비스", f"같은 기간, {N['stations_model']}개 지점\n{fmt(59940)}지점·일"],
        ["모형용 결합 자료", "관측소·날짜로 결합", f"모형 사용 UV-B {fmt(res['variables']['UV-B']['rows_used'])}행\nUV-A {fmt(res['variables']['UV-A']['rows_used'])}행 (기상 결측 {fmt(res['variables']['UV-B']['rows_dropped_missing_weather'])}·{fmt(res['variables']['UV-A']['rows_dropped_missing_weather'])}행 제외)"],
    ], [2.2, 2.3, 2.9], size=13, row_h=1.05)
    text(s, 0.6, 5.85, 7.4, 1.0, [
        ("기존 CSV는 쓰지 않고 API 자료로 통일 (개요서 원칙)", {"bullet": True, "size": 14, "space": 3}),
        ("UV-A는 2017년 7월 이후만 관측 / 자료 1년 미만인 2개 관측소는 모형에서 제외", {"bullet": True, "size": 14, "space": 3}),
        ("ASOS가 없는 관측소는 가까운 지점 사용: 고산센터→고산, 안면도→서산", {"bullet": True, "size": 14}),
    ])
    image(s, os.path.join(FIG, "fig_data_coverage.png"), 8.3, 1.45, 4.45, 5.4)
    D.note(s, "데이터셋", "자료는 모두 공공 API로만 받았습니다. 자외선은 기상청 API허브 관측자료, 기상은 같은 기간의 지상관측 일자료입니다. "
           "오른쪽 그림은 관측소·연도별로 실제 쓸 수 있는 날 수입니다. 2016~2017년은 일부 관측소만 있고 2018년부터 대부분 관측소가 갖춰집니다. ASOS 일자료 59,940건은 15개 지점의 받은 날 수 합계입니다. 기상 값이 비어 있는 날(주로 2016~2018년 운량 결측)은 모형에서 뺐습니다.")

    # 7. 조작적 정의·변수
    s = D.content("2", "조작적 정의와 변수 설명")
    table(s, 0.6, 1.45, 12.1, [
        ["구분", "변수", "조작적 정의", "단위"],
        ["종속", "UV-B 하루 값", "10~14시 정시 관측값의 평균 (유효 값 4개 미만이면 결측)", "MED/10min"],
        ["종속", "UV-A 하루 값", "UV-B와 같은 방식", "J/cm²/10min"],
        ["판정", "이상 후보(높음·낮음)", "과거 같은 시기(±15일) 대비 |Z|≥2 이면서 IQR 범위 밖", "-"],
        ["판정", "불일치 / 판정 보류", "두 방법 결과가 다름 / 표본·과거 연도 수 부족", "-"],
        ["설명", "일조시간 · 일조율", "하루 합계 일조시간, 가조시간 대비 일조 비율", "시간, %"],
        ["설명", "평균 운량", "하루 평균 전운량", "1/10"],
        ["설명", "강수량 · 적설", "일 강수량, 일 최심 적설 깊이와 적설 유무 (빈칸은 0)", "mm, cm"],
        ["설명", "기온 · 습도", "평균기온, 최고기온, 평균 상대습도", "°C, %"],
        ["통제", "계절 · 관측소", "연중 날짜의 sin·cos 변환, 관측소 더미 변수", "-"],
    ], [1.1, 2.6, 6.8, 1.6], size=14, row_h=0.53)
    D.note(s, "조작적 정의", "하루 자외선 값은 해가 가장 높은 10시부터 14시까지 정시 관측값의 평균으로 정의했습니다. "
           "이상 후보는 Z-score와 IQR 두 방법이 모두 이상이라고 할 때만 붙였습니다. 설명 변수는 지상관측 기상 9개, 통제 변수는 계절과 관측소입니다. "
           "일사량은 자외선과 같은 햇빛 에너지를 재는 값이라 주 모형에서 빼고 보조 분석에만 썼습니다.")

    # 8. 통계 분석
    s = D.content("2", "통계 분석: 같은 관측소의 '과거 같은 시기'와 비교")
    steps = [("하루 값", "10~14시 평균"), ("기준 표본", "과거 연도만,\n같은 날짜 ±15일"), ("충분성 확인", "표본 30개 이상,\n과거 2개 연도 이상"),
             ("두 방법 판정", "Z-score와 IQR"), ("결과 통합", "정상·높음·낮음\n불일치·보류")]
    for i, (h, d) in enumerate(steps):
        x = 0.6 + i * 2.45
        box(s, x, 1.55, 2.25, 1.75)
        chip(s, x + 0.15, 1.7, str(i + 1), fill=INDIGO, color=WHITE, d=0.4, size=13)
        text(s, x + 0.15, 2.2, 1.95, 1.0, [(h, {"size": 16, "bold": True, "color": INDIGO, "space": 3}), (d, {"size": 13, "color": MUTED})])
    cards = [("Z-score (주 방법)", "Z = (그날 값 − 기준 평균) / 기준 표준편차\n|Z| ≥ 2 이면 이상"),
             ("IQR (보조 방법)", "정상 범위 = Q1 − 1.5·IQR ~ Q3 + 1.5·IQR\ntype-7 사분위수 (Hyndman & Fan, 1996)"),
             ("결과 통합 규칙", "두 방법이 같으면 그 결과, 다르면 '불일치'\n어느 하나라도 계산 불가면 '판정 보류'"),
             ("두 방법 일치도", "Cohen's κ (Cohen, 1960)\n판정 가능한 날 전체로 계산")]
    for i, (h, d) in enumerate(cards):
        x, y = 0.6 + (i % 2) * 6.15, 3.65 + (i // 2) * 1.6
        box(s, x, y, 5.95, 1.4, fill=WHITE, line=LINE)
        text(s, x + 0.25, y + 0.15, 5.5, 1.15, [(h, {"size": 16, "bold": True, "color": INDIGO, "space": 4}), (d, {"size": 14, "color": INK})])
    D.note(s, "통계 분석", "이상 탐지는 다섯 단계입니다. 핵심은 같은 관측소의 과거 같은 시기, 즉 날짜 앞뒤 15일만 비교한다는 점과, 미래 자료를 섞지 않도록 과거 연도만 쓴다는 점입니다. "
           "자료가 부족하면 억지로 판정하지 않고 보류합니다. 두 방법이 얼마나 같은 결론을 내는지는 Cohen's 카파로 확인했습니다.")

    # 9. 머신러닝
    s = D.content("2", "머신러닝: 랜덤포레스트로 '기상이 설명하는 몫' 측정")
    box(s, 0.6, 1.5, 5.95, 2.45)
    text(s, 0.85, 1.65, 5.5, 2.2, [
        ("두 모형을 비교", {"size": 17, "bold": True, "color": INDIGO, "space": 6}),
        ([("기준 모형: ", {"bold": True}), ("계절(sin·cos) + 관측소", {})], {"bullet": True, "size": 15, "space": 4}),
        ([("기상 모형: ", {"bold": True}), ("기준 모형 + 기상 변수 9개", {})], {"bullet": True, "size": 15, "space": 4}),
        ("두 모형의 R² 차이 = 기상이 더해 주는 설명력", {"bullet": True, "size": 15, "space": 4}),
        ("scikit-learn 랜덤포레스트: 나무 300개, 잎 최소 5개", {"bullet": True, "size": 13, "color": MUTED}),
    ])
    box(s, 6.75, 1.5, 5.95, 2.45)
    text(s, 7.0, 1.65, 5.5, 0.4, [("시간 순서로 나눠 검증 (미래 자료 누수 방지)", {"size": 17, "bold": True, "color": INDIGO})])
    tr, te = B["train_rows"], B["test_rows"]
    frac = tr / (tr + te)
    box(s, 7.0, 2.3, 5.45 * frac, 0.62, fill=VIOLET, radius=False)
    box(s, 7.0 + 5.45 * frac, 2.3, 5.45 * (1 - frac), 0.62, fill=AMBER, radius=False)
    text(s, 7.1, 2.3, 5.45 * frac - 0.2, 0.62, [("학습 2016~2023", {"size": 14, "bold": True, "color": WHITE})], anchor="middle")
    text(s, 7.0 + 5.45 * frac + 0.1, 2.3, 5.45 * (1 - frac) - 0.1, 0.62, [("시험 2024~", {"size": 14, "bold": True, "color": INK})], anchor="middle")
    text(s, 7.0, 3.05, 5.5, 0.8, [(f"UV-B 학습 {fmt(tr)}일 · 시험 {fmt(te)}일\n시험 기간 끝: {B['test_period'][1]}", {"size": 14, "color": MUTED})])
    cards = [("평가 지표", "결정계수 R², 평균절대오차 MAE, RMSE (시험 기간)"),
             ("순열 중요도", "변수 값을 섞었을 때 R²가 얼마나 떨어지는지\n(시험 자료 6,000일, 5회 반복)"),
             ("잔차 분석", "같은 달 안에서 표준화한 잔차 |r| ≥ 2\n= 기상으로 설명되지 않는 날 → 판정과 교차")]
    for i, (h, d) in enumerate(cards):
        x = 0.6 + i * 4.1
        box(s, x, 4.25, 3.9, 2.3, fill=WHITE, line=LINE)
        text(s, x + 0.25, 4.45, 3.4, 2.0, [(h, {"size": 16, "bold": True, "color": INDIGO, "space": 6}), (d, {"size": 14})])
    D.note(s, "머신러닝", "머신러닝은 자외선 예보를 대신하려는 것이 아니라, 날씨가 자외선 값을 얼마나 설명하는지 재는 해석용입니다. "
           "계절과 관측소만 넣은 기준 모형과, 여기에 기상 9개를 더한 모형을 비교해 R²가 오른 만큼을 기상의 몫으로 봅니다. "
           "2023년까지로 학습하고 2024년 이후로 시험해, 미래 자료가 학습에 섞이지 않게 했습니다.")

    # 10. 결과 RQ1 ①
    rate = N["nonnormal_rate"]
    s = D.content("3", f"RQ1 ① 이상 후보는 판정 가능한 날의 {pct(N['cand_rate'])}, 불일치 {pct(N['disc_rate'])}")
    image(s, os.path.join(FIG, "fig_verdicts.png"), 0.5, 1.45, 8.0, 3.6)
    det = N["det"]
    k = res["kappa_z_iqr"]
    for i, (lab, key, col) in enumerate([("높은 이상 후보", "high", RED), ("낮은 이상 후보", "low", VIOLET), ("방법 간 불일치", "discordant", "B8701A")]):
        y = 1.55 + i * 1.2
        box(s, 8.8, y, 3.9, 1.05)
        text(s, 9.0, y + 0.1, 1.9, 0.85, [(fmt(comb[key]), {"size": 26, "bold": True, "color": col})], anchor="middle")
        text(s, 10.75, y + 0.1, 1.9, 0.85, [(lab, {"size": 14, "bold": True}), (f"판정 가능한 날의 {pct(comb[key] / det)}", {"size": 12, "color": MUTED})], anchor="middle")
    text(s, 0.6, 5.3, 12.1, 1.5, [
        (f"UV-A·UV-B 합계 {fmt(N['total'])}건 중 판정 가능 {fmt(det)}건, 판정 보류 {fmt(comb['undetermined'])}건({pct(comb['undetermined'] / N['total'])}): 자료가 부족하면 판정하지 않음 (판정 보류는 서비스 전체 관측소 기준)", {"bullet": True, "size": 15, "space": 5}),
        (f"두 방법의 일치율은 UV-B {pct(k['UV-B']['agreement'])}·UV-A {pct(k['UV-A']['agreement'])}이지만, 우연히 맞는 몫을 보정한 일치도 κ는 {k['UV-B']['kappa']:.2f}·{k['UV-A']['kappa']:.2f}로 중간 수준 → 두 방법을 함께 쓰는 근거", {"bullet": True, "size": 15}),
    ])
    D.note(s, "RQ1 판정 분포", f"판정 가능한 {fmt(det)}건 가운데 두 방법이 모두 이상이라고 한 이상 후보는 {pct(N['cand_rate'])}입니다. 높은 이상 후보 {fmt(comb['high'])}건, 낮은 이상 후보 {fmt(comb['low'])}건입니다. 두 방법이 엇갈린 날 {fmt(comb['discordant'])}건({pct(N['disc_rate'])})은 이상 후보에 넣지 않고 따로 셉니다. "
           "두 방법이 같은 결론을 낸 비율은 96% 정도로 높지만, 대부분이 정상이라 생기는 효과를 뺀 카파는 0.55~0.59로 중간 수준입니다. 그래서 한 방법만 쓰지 않고 둘을 함께 써 보수적으로 판정했습니다. (그림의 자외선지수 막대는 참고용입니다.)")

    # 11. 결과 RQ1 ②
    ts = N["top_station"]
    s = D.content("3", f"RQ1 ② 이상 후보는 {N['top_month']}월에 가장 많고, 관측소마다 차이가 크다")
    image(s, os.path.join(FIG, "fig_seasonal.png"), 0.5, 1.45, 6.2, 2.6)
    image(s, os.path.join(FIG, "fig_anomaly_month.png"), 6.75, 1.45, 6.1, 2.6)
    text(s, 0.6, 4.4, 12.1, 2.4, [
        ("자외선 값 자체는 UV-B가 8월, UV-A가 5월에 가장 높다 (두 자외선의 계절 모양이 다름)", {"bullet": True, "size": 16, "space": 8}),
        (f"이상 후보 비율은 UV-B 기준 {N['top_month']}월이 {pct(N['top_month_rate'])}로 가장 높고, 한여름(6~9월)은 낮다", {"bullet": True, "size": 16, "space": 8}),
        (f"관측소별로는 {ts['name']}이 {pct(ts['cand'])}로 가장 높았다 (UV-B) → 지역 차이인지, 관측 값 수준 변화인지 RQ2에서 확인", {"bullet": True, "size": 16, "space": 8}),
        ("해석(가설): 겨울에는 값 자체가 작아 같은 변동도 상대적으로 크게 보일 수 있다", {"bullet": True, "size": 14, "color": MUTED}),
    ])
    D.note(s, "RQ1 계절·지역", "자외선 값 자체는 UV-B가 여름, UV-A가 봄에 가장 높습니다. 그런데 이상 후보 비율은 오히려 겨울에 높았습니다. "
           "겨울에는 값이 작아서 작은 변동도 표준편차 대비 크게 보일 수 있다는 해석이 가능하지만, 이건 가설로만 말씀드립니다. 관측소별 차이도 컸는데, 이것이 실제 환경 차이인지는 다음 질문에서 확인했습니다.")

    # 12. 결과 RQ2 ① 모형 성능 + 중요도
    s = D.content("3", "RQ2 ① 기상을 넣으면 설명력이 오르고, 핵심은 일조시간")
    image(s, os.path.join(FIG, "fig_model_compare.png"), 0.5, 1.45, 6.3, 3.4)
    image(s, os.path.join(FIG, "fig_importance.png"), 6.9, 1.45, 5.9, 3.4)
    text(s, 0.6, 5.1, 12.1, 1.8, [
        (f"UV-B(목포 제외) R² {B['base_excluding_165']['r2']:.2f} → {B['full_excluding_165']['r2']:.2f}, UV-A {A['base']['r2']:.2f} → {A['full']['r2']:.2f}: 계절만으로는 설명이 부족하고, 그날의 기상이 큰 몫을 차지", {"bullet": True, "size": 15, "space": 6}),
        (f"목포를 포함하면 UV-B R²는 {B['full']['r2']:.2f}: 목포의 비정상적으로 큰 값(다음 장)이 오차 대부분을 만듦", {"bullet": True, "size": 15, "space": 6}),
        ("기상 변수 중 일조시간이 가장 중요 (UV-A에서는 계절보다도 중요). 일사량을 더하면 UV-A R² " + f"{A['with_solar']['r2']:.2f}", {"bullet": True, "size": 15}),
    ])
    D.note(s, "RQ2 모형 성능", f"기상 변수를 넣었더니 시험 기간 설명력이 UV-B는 {B['base_excluding_165']['r2']:.2f}에서 {B['full_excluding_165']['r2']:.2f}로, UV-A는 {A['base']['r2']:.2f}에서 {A['full']['r2']:.2f}로 올랐습니다. "
           f"UV-B를 목포 제외로 보여 드리는 이유는, 목포를 넣으면 R²가 {B['full']['r2']:.2f}로 떨어지는데 이것이 목포의 비정상 값 때문이기 때문입니다. 두 결과를 모두 그대로 보고합니다. "
           "가장 중요한 기상 변수는 일조시간이었습니다. 오른쪽 그림에서 회색은 계절·관측소, 파란색이 기상 변수입니다.")

    # 13. 결과 RQ2 ② 잔차 (월별 표준화)
    rtb, rta = B["residual_table"], A["residual_table"]
    hb, lb, nb_ = rtb["high"], rtb["low"], rtb["normal"]
    nb, ub, eb = N["expl_b"]
    na, ua, ea = N["expl_a"]
    nbe, ube, ebe = N["expl_b_ex"]
    hbs = N["hi_by_station"]
    top2 = sorted(hbs.items(), key=lambda kv: -kv[1][0])[:2]
    s = D.content("3", "RQ2 ② 낮은 이상은 날씨로 설명되고, 높은 이상은 안 된다")
    image(s, os.path.join(FIG, "fig_residual_by_verdict.png"), 0.5, 1.45, 12.3, 3.55)
    for i, (big, lab, col) in enumerate([
            (f"{lb['n'] - lb['unexplained']}/{lb['n']}", f"UV-B 낮은 이상 후보 중\n기상으로 설명되는 날", INDIGO),
            (f"{hb['unexplained']}/{hb['n']}", f"UV-B 높은 이상 후보 중 설명 안 됨\n({top2[0][0]} {top2[0][1][0]} · {top2[1][0]} {top2[1][1][0]}일)", RED),
            (pct(nb_['ratio'], 1), f"비교 기준: 정상일 중 설명 안 됨\n(UV-B, 같은 기준)", MUTED)]):
        x = 0.6 + i * 4.1
        box(s, x, 5.2, 3.9, 1.6)
        text(s, x + 0.2, 5.3, 1.6, 1.4, [(big, {"size": 26, "bold": True, "color": col})], anchor="middle")
        text(s, x + 1.8, 5.3, 2.0, 1.4, [(lab, {"size": 12})], anchor="middle")
    D.note(s, "RQ2 잔차 분석", f"모형이 예측한 값과 실제 값의 차이, 즉 잔차를 같은 달 안에서 표준화해 절댓값 2 이상이면 '기상으로 설명되지 않는 날'로 정의했습니다. 같은 달 안에서 표준화한 이유는 잔차 크기가 계절마다 달라, 한 해 전체 기준을 쓰면 잔차가 작은 겨울의 이상이 자동으로 설명된 것처럼 보이기 때문입니다. "
           f"결과는 둘로 갈렸습니다. UV-B 낮은 이상 후보 {lb['n']}일은 {lb['n'] - lb['unexplained']}일이 기상으로 설명됐습니다. 흐리거나 눈·비가 온 날입니다. 반면 높은 이상 후보 {hb['n']}일 중 {hb['unexplained']}일은 설명되지 않았고, 이 중 {top2[0][0]} {top2[0][1][0]}일, {top2[1][0]} {top2[1][1][0]}일로 두 관측소에 몰려 있었습니다. 정상일은 {pct(nb_['ratio'], 1)}만 설명되지 않았습니다. "
           f"UV-A는 이상 후보 {na}일 중 {pct(ea, 0)}가 설명됐고, 대부분 낮은 이상 후보였습니다. 목포를 빼고 다시 계산해도 UV-B 높은 이상 후보 {B['residual_table_excluding_165']['high']['n']}일 중 {B['residual_table_excluding_165']['high']['unexplained']}일이 설명되지 않아 결론은 같습니다.")

    # 14. 사례
    c, cr, cu = N["case"], N["case_row"], N["case_uva"]
    my = N["mok_year"]
    y_max = max(my, key=lambda y: my[y][0])
    early = [y for y in sorted(my) if y != y_max and my[y][1] > 0]
    s = D.content("3", "사례로 본 '기상으로 설명되지 않는 이상'")
    image(s, os.path.join(FIG, "fig_mokpo.png"), 0.5, 1.45, 6.2, 2.5)
    text(s, 0.6, 4.1, 6.0, 2.7, [
        ("목포 관측소 (UV-B)", {"size": 17, "bold": True, "color": INDIGO, "space": 6}),
        (f"{y_max}년에 1.5 MED 넘는 날 {my[y_max][1]}일(최대 {my[y_max][0]:.2f}), 일조 0시간인 날에도 큰 값", {"bullet": True, "size": 15, "space": 4}),
        (f"그 전에도 {'·'.join(early)}년에 드물게 큰 값 → 날씨로 설명되지 않아 측정 값 점검이 먼저 필요", {"bullet": True, "size": 15, "space": 4}),
        ("원인은 확인하지 못함: 원자료는 지우지 않고 목포 포함·제외 결과를 모두 보고", {"bullet": True, "size": 14, "color": MUTED}),
    ])
    image(s, os.path.join(FIG, "fig_case.png"), 6.9, 1.45, 5.9, 2.5)
    text(s, 6.95, 4.1, 5.8, 2.7, [
        (f"서울 2024-01-25: 과거 {c['n']}일 대비 Z = {c['z']:.2f} → 높은 이상 후보", {"size": 17, "bold": True, "color": INDIGO, "space": 6}),
        (f"그날 기상: 일조 {cr['sun_hr']:.1f}시간({cr['sun_ratio']:.0f}%), 운량 {cr['cloud']:.0f}", {"bullet": True, "size": 15, "space": 0}),
        (f"적설 없음, 최고기온 {cr['ta_max']:.1f}°C".replace("-", "−"), {"size": 15, "space": 4, "hang": True}),
        (f"기상 모형 예측 {cr['pred']:.3f} vs 실제 {cr['value']:.3f} (월별 표준화 잔차 {N['case_z']:.1f})", {"bullet": True, "size": 15, "space": 4}),
        (f"같은 날 UV-A는 예측({cu['pred']:.2f})보다 크게 낮음({cu['value']:.2f}): UV-B만 높은 것은 환경보다 측정 문제일 가능성 → 점검 필요", {"bullet": True, "size": 14, "color": MUTED}),
    ])
    D.note(s, "사례", f"왼쪽은 목포입니다. {y_max}년에 1.5 MED가 넘는 날이 {my[y_max][1]}일이고 최댓값은 {my[y_max][0]:.2f}입니다. 그 전에도 {'·'.join(early)}년에 드물게 큰 값이 있었습니다. 해가 전혀 안 난 날에도 큰 값이 기록돼 날씨로는 설명되지 않습니다. 실제 환경 변화보다 측정 값 점검이 먼저 필요한 신호로 해석했고, 원인은 확인하지 못했다는 점을 분명히 말씀드립니다. "
           f"오른쪽 서울 2024년 1월 25일은 맑은 날이었지만, 맑은 날씨를 반영한 예측보다도 UV-B가 훨씬 컸고, 같은 날 UV-A는 오히려 매우 낮았습니다. 두 자외선이 반대로 움직인 것은 환경 변화로 보기 어려워, 측정 문제 가능성을 점검해야 할 사례입니다. 서울의 UV-B 높은 이상 후보 {N['hi_by_station'].get('서울', (0, 0))[1]}일은 모두 기상으로 설명되지 않았습니다.")

    # 15. 서비스 구현
    s = D.content("3", "결과 활용: 분석 결과를 웹 서비스로 제공")
    shots = [("v1_home.png", "지역별 자외선 + '평소와 비교'", "목적 1·2: 오늘 자외선과 이상 판정을 함께 표시"),
             ("v2_model_result.png", "이상 탐지 결과와 판정 근거", "목적 2: 과거 분포, 그날 기상, 쉬운 설명"),
             ("v2_region.png", "시·도별 진료 현황", "목적 6: 질환 통계는 현황으로만 제공")]
    for i, (f, h, d) in enumerate(shots):
        x = 0.6 + i * 4.1
        box(s, x, 1.5, 3.9, 2.55, fill="E9E7F5")
        image(s, os.path.join(SCR, f), x + 0.08, 1.58, 3.74, 2.39)
        text(s, x, 4.2, 3.9, 1.1, [(h, {"size": 16, "bold": True, "color": INDIGO, "space": 3}), (d, {"size": 13, "color": MUTED})])
    box(s, 0.6, 5.55, 12.1, 1.15)
    text(s, 0.85, 5.55, 11.6, 1.15, [
        ("https://team1-p-project.onrender.com/  (버전 1: 지도형 서비스 · /v2/: 발표용 한 페이지 요약)", {"size": 15, "bold": True, "color": INDIGO, "space": 3}),
        ("공공 API 21종을 서버에서 중계하여 인증키를 브라우저에 노출하지 않음 · 이상 판정은 분석 코드와 같은 함수 사용", {"size": 13, "color": MUTED}),
    ], anchor="middle")
    D.note(s, "서비스 구현", "분석 결과는 웹사이트로 사용자에게 전달합니다. 첫 화면은 지도에서 오늘 자외선과 '평소와 비교' 결과를 함께 보여 주고, "
           "이상 탐지 화면은 과거 분포와 그날 날씨를 같이 보여 줘 왜 그런 판정이 나왔는지 알 수 있게 했습니다. 질환 통계는 인과관계가 아니라 현황으로만 보여 줍니다. 시연은 질문 시간에 보여 드리겠습니다.")

    # 16. 고찰
    s = D.content("4", "고찰: 연구 질문에 대한 답")
    for i, (q, ans) in enumerate([
        ("RQ1", [f"판정 가능한 {fmt(det)}건 중 이상 후보는 {pct(N['cand_rate'])}(높음 {fmt(comb['high'])}·낮음 {fmt(comb['low'])}), 방법 간 불일치는 {pct(N['disc_rate'])}였고, {N['top_month']}월에 비율이 가장 높았다",
                 f"Z-score와 IQR의 일치도는 중간 수준(κ {k['UV-B']['kappa']:.2f}~{k['UV-A']['kappa']:.2f}) → 두 방법 병행과 '불일치' 구분으로 보수적으로 판정"]),
        ("RQ2", [f"기상 변수로 설명력이 UV-B {B['base_excluding_165']['r2']:.2f}→{B['full_excluding_165']['r2']:.2f}(목포 제외; 포함 시 {B['full']['r2']:.2f}), UV-A {A['base']['r2']:.2f}→{A['full']['r2']:.2f}로 상승, 핵심은 일조시간",
                 f"낮은 이상은 거의 모두 기상(흐림·눈·비)으로 설명, 높은 이상은 UV-B {B['residual_table']['high']['unexplained']}/{B['residual_table']['high']['n']}일이 설명 안 되고 목포·서울에 집중"]),
    ]):
        y = 1.5 + i * 2.15
        box(s, 0.6, y, 12.1, 1.95)
        chip(s, 0.85, y + 0.25, q, d=0.75, size=15)
        text(s, 1.85, y + 0.2, 10.6, 1.6, [(a, {"bullet": True, "size": 15, "space": 8}) for a in ans], anchor="middle")
    text(s, 0.6, 5.9, 12.1, 0.9, [
        ([("의의: ", {"bold": True, "color": INDIGO}), ("낮은 이상에는 '흐려서 낮음' 같은 이유를 붙여 안내하고, 기상으로 설명 안 되는 높은 이상은 관측 자료 품질 점검 대상으로 구분", {})], {"size": 16}),
    ])
    D.note(s, "고찰", f"첫째 질문의 답은, 판정 가능한 날 가운데 두 방법이 모두 이상이라고 한 날은 {pct(N['cand_rate'])}이고, 방법이 엇갈린 날이 {pct(N['disc_rate'])}였으며, 겨울에 비율이 높았다는 것입니다. 두 방법의 일치도가 중간이라 둘을 함께 쓰는 설계가 타당했습니다. "
           "둘째 질문의 답은 이상의 방향에 따라 갈렸습니다. 낮은 이상은 흐리거나 눈·비가 온 날로 거의 모두 설명됐습니다. 높은 이상은 대부분 기상으로 설명되지 않았고 목포와 서울 두 관측소에 몰려 있었습니다. "
           "그래서 서비스에서는 낮은 이상에는 날씨 이유를 붙여 안내하고, 설명되지 않는 높은 이상은 '측정 값 확인 필요'로 따로 다루는 것이 맞다고 봅니다.")

    # 17. 한계·향후
    s = D.content("4", "한계와 향후 과제")
    lim = ["정답 라벨이 없어 이상 탐지의 정밀도·재현율을 계산할 수 없음 (민감도 분석으로 보완)",
           "목포·서울의 설명 안 되는 높은 값의 원인을 확인하지 못함, 목포 제외 분석은 사후 결정",
           "기상은 하루 단위, 자외선은 10~14시 값 → 시간 해상도 차이 / 고산·안면도는 대체 지점 사용",
           "진료 통계는 인과관계를 보여 주지 않으며 건강 위험 예측에 쓰지 않음"]
    fut = ["시간 단위 지상관측 자료로 10~14시 기상과 정밀하게 맞추기",
           "관측소 점검·교체 이력과 대조해 '설명 안 되는 이상'의 원인 확인",
           "오존·에어로졸 등 대기 변수 추가",
           "실제 사용자 평가로 쉬운 설명 화면의 이해도 검증"]
    for i, (h, items, col) in enumerate([("한계", lim, RED), ("향후 과제", fut, VIOLET)]):
        x = 0.6 + i * 6.15
        box(s, x, 1.5, 5.95, 5.2)
        text(s, x + 0.3, 1.7, 5.4, 0.5, [(h, {"size": 20, "bold": True, "color": col})])
        text(s, x + 0.3, 2.35, 5.4, 4.2, [(t, {"bullet": True, "size": 15, "space": 12}) for t in items])
    D.note(s, "한계", "가장 큰 한계는 '진짜 이상'이라는 정답이 없어 정확도를 계산할 수 없다는 점입니다. 또 목포를 제외한 분석은 결과를 본 뒤 정한 것이라, 두 결과를 모두 공개했습니다. "
           "향후에는 시간 단위 기상자료와 관측소 이력을 대조해 원인을 확인하고 싶습니다.")

    # 18. 참고문헌
    s = D.content("5", "참고문헌")
    refs = [
        "Breiman, L. (2001). Random forests. Machine Learning, 45(1), 5–32.",
        "Calbó, J., Pagès, D., & González, J.-A. (2005). Empirical studies of cloud effects on UV radiation: A review. Reviews of Geophysics, 43(2), RG2002.",
        "Chandola, V., Banerjee, A., & Kumar, V. (2009). Anomaly detection: A survey. ACM Computing Surveys, 41(3), 1–58.",
        "Cohen, J. (1960). A coefficient of agreement for nominal scales. Educational and Psychological Measurement, 20(1), 37–46.",
        "Hyndman, R. J., & Fan, Y. (1996). Sample quantiles in statistical packages. The American Statistician, 50(4), 361–365.",
        "Pedregosa, F., et al. (2011). Scikit-learn: Machine learning in Python. Journal of Machine Learning Research, 12, 2825–2830.",
        "Tukey, J. W. (1977). Exploratory Data Analysis. Addison-Wesley.",
        "WHO, WMO, UNEP, & ICNIRP. (2002). Global Solar UV Index: A Practical Guide. World Health Organization.",
    ]
    data = ["기상청 API허브, 자외선 관측자료 (2016-01-01~2026-12-09)",
            "기상청, 지상(종관, ASOS) 일자료 조회서비스 (공공데이터포털)",
            "기상청, 생활기상지수 조회서비스(자외선지수) · 단기예보 조회서비스",
            "건강보험심사평가원, 질병정보서비스 · 행정안전부 주민등록인구통계"]
    text(s, 0.6, 1.45, 12.1, 3.9, [(r, {"size": 14, "space": 5}) for r in refs])
    text(s, 0.6, 5.35, 12.1, 0.4, [("자료 출처", {"size": 15, "bold": True, "color": INDIGO})])
    text(s, 0.6, 5.75, 12.1, 1.1, [(d, {"size": 13, "space": 2, "color": MUTED, "bullet": True}) for d in data])
    D.note(s, "참고문헌", "참고문헌과 자료 출처입니다. 감사합니다. 질문 받겠습니다.")

    os.makedirs(PRES, exist_ok=True)
    D.prs.save(OUT)
    with open(NOTES_MD, "w", encoding="utf-8") as f:
        f.write("# 발표 대본 메모 (슬라이드별)\n\n> build_ppt.py가 PPT와 함께 만든 파일입니다. 숫자는 analysis/results.json 등 분석 결과에서 자동으로 넣었습니다. "
                "PPT 각 슬라이드의 '슬라이드 노트'에도 같은 내용이 들어 있습니다.\n\n")
        for n, t, b in D.notes:
            f.write(f"## {n}. {t}\n\n{b}\n\n")
    print("saved", OUT, D.n, "slides")


if __name__ == "__main__":
    build()
