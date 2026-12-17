# 소논문 v7 기반 발표 PPT 생성 (python-pptx)
# 실행: python make_ppt.py  → 자외선건강지도_발표.pptx
import os
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION
from pptx.oxml.ns import qn
from lxml import etree

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "자외선건강지도_발표.pptx")
FONT = "맑은 고딕"

DARK = RGBColor(0x2B, 0x1B, 0x4F)     # 짙은 보라(자외선)
VIOLET = RGBColor(0x5B, 0x3F, 0xA0)
LAV = RGBColor(0xEF, 0xEB, 0xF8)      # 연보라 카드
LAV2 = RGBColor(0xDD, 0xD5, 0xF0)
ORANGE = RGBColor(0xE8, 0x7A, 0x1A)   # 햇빛 강조
ORLT = RGBColor(0xFD, 0xEF, 0xE0)
TEXT = RGBColor(0x22, 0x22, 0x2A)
MUTED = RGBColor(0x6B, 0x6B, 0x7B)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
GRAY = RGBColor(0xF4, 0xF4, 0xF7)

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
BLANK = prs.slide_layouts[6]
STATE = {"n": 0}


def _font(run, size, color, bold=False, italic=False):
    f = run.font
    f.size = Pt(size); f.bold = bold; f.italic = italic; f.color.rgb = color; f.name = FONT
    rPr = run._r.get_or_add_rPr()
    for tag in ("a:ea", "a:cs"):
        el = rPr.find(qn(tag))
        if el is None:
            el = etree.SubElement(rPr, qn(tag))
        el.set("typeface", FONT)


def text(slide, x, y, w, h, paras, size=16, color=TEXT, bold=False, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, space=6, bullet=False, line=None):
    """paras: str | list[str | list[(text, {opts})]]"""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(0.05); tf.margin_top = tf.margin_bottom = Inches(0.03)
    tf.vertical_anchor = anchor
    if isinstance(paras, str):
        paras = [paras]
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align
        para._p.get_or_add_pPr().set("eaLnBrk", "0")   # 한글 단어 단위 줄바꿈
        para.space_after = Pt(space)
        if line:
            para.line_spacing = line
        runs = p if isinstance(p, list) else [(p, {})]
        if bullet:
            runs = [("·  ", {"color": ORANGE, "bold": True})] + list(runs)
        for t, o in runs:
            r = para.add_run(); r.text = t
            _font(r, o.get("size", size), o.get("color", color), o.get("bold", bold), o.get("italic", False))
    return tb


def box(slide, x, y, w, h, fill, line=None, rounded=True, radius=0.08):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE,
                                 Inches(x), Inches(y), Inches(w), Inches(h))
    if rounded:
        shp.adjustments[0] = radius
    shp.fill.solid(); shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line; shp.line.width = Pt(1.5)
    shp.shadow.inherit = False
    return shp


def badge(slide, x, y, d, label, fill=ORANGE, color=WHITE, size=14):
    c = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d))
    c.fill.solid(); c.fill.fore_color.rgb = fill; c.line.fill.background(); c.shadow.inherit = False
    tf = c.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
    r = p.add_run(); r.text = label; _font(r, size, color, True)
    return c


def arrow(slide, x, y, w=0.45, h=0.4, color=ORANGE):
    a = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Inches(x), Inches(y), Inches(w), Inches(h))
    a.fill.solid(); a.fill.fore_color.rgb = color; a.line.fill.background(); a.shadow.inherit = False


def new_slide(section_no=None, section=None, title=None, dark=False):
    STATE["n"] += 1
    s = prs.slides.add_slide(BLANK)
    bg = s.background.fill; bg.solid(); bg.fore_color.rgb = DARK if dark else WHITE
    if title:
        if section:
            badge(s, 0.6, 0.42, 0.36, str(section_no), size=13)
            text(s, 1.05, 0.42, 8, 0.36, section, size=14, color=ORANGE, bold=True, anchor=MSO_ANCHOR.MIDDLE)
        text(s, 0.6, 0.85, 12.1, 0.75, title, size=30, color=WHITE if dark else DARK, bold=True)
    if STATE["n"] > 1:
        text(s, 0.6, 7.0, 6, 0.3, "자외선 건강지도 · 가천대학교 의료산업경영학과 Team1", size=10,
             color=LAV2 if dark else MUTED)
        text(s, 11.7, 7.0, 1.0, 0.3, str(STATE["n"]), size=10, color=LAV2 if dark else MUTED, align=PP_ALIGN.RIGHT)
    return s


def table(slide, x, y, w, rows, col_w, size=14, row_h=0.5, head_fill=DARK, hl_rows=(), center_cols=()):
    nr, nc = len(rows), len(rows[0])
    gt = slide.shapes.add_table(nr, nc, Inches(x), Inches(y), Inches(w), Inches(row_h * nr))
    tbl = gt.table
    tblPr = tbl._tbl.tblPr
    sid = tblPr.find(qn("a:tableStyleId"))
    if sid is None:
        sid = etree.SubElement(tblPr, qn("a:tableStyleId"))
    sid.text = "{5940675A-B579-460E-94D1-54222C63F5DA}"   # No Style, Table Grid
    for j, cw in enumerate(col_w):
        tbl.columns[j].width = Inches(cw)
    for i in range(nr):
        tbl.rows[i].height = Inches(row_h)
        for j in range(nc):
            cell = tbl.cell(i, j)
            v = rows[i][j]
            cell.fill.solid()
            if i == 0:
                cell.fill.fore_color.rgb = head_fill
            elif i in hl_rows:
                cell.fill.fore_color.rgb = ORLT
            else:
                cell.fill.fore_color.rgb = WHITE if i % 2 else GRAY
            cell.margin_left = cell.margin_right = Inches(0.1)
            cell.margin_top = cell.margin_bottom = Inches(0.04)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            tf = cell.text_frame; tf.word_wrap = True
            p = tf.paragraphs[0]
            p._p.get_or_add_pPr().set("eaLnBrk", "0")
            p.alignment = PP_ALIGN.CENTER if (i == 0 or center_cols and j in center_cols) else PP_ALIGN.LEFT
            r = p.add_run(); r.text = str(v)
            _font(r, size, WHITE if i == 0 else TEXT, bold=(i == 0 or j == 0))
            # 테두리 연하게
            tcPr = cell._tc.get_or_add_tcPr()
            for ln in ("a:lnL", "a:lnR", "a:lnT", "a:lnB"):
                e = etree.SubElement(tcPr, qn(ln), w="9525")
                sf = etree.SubElement(e, qn("a:solidFill"))
                etree.SubElement(sf, qn("a:srgbClr"), val="D9D6E3")
    return tbl


def style_chart(ch, colors, legend=True, label_fmt='0.0', size=12):
    ch.font.size = Pt(size); ch.font.name = FONT; ch.font.color.rgb = TEXT
    ch.has_legend = legend
    if legend:
        ch.legend.position = XL_LEGEND_POSITION.TOP; ch.legend.include_in_layout = False
        ch.legend.font.size = Pt(size)
    plot = ch.plots[0]
    plot.has_data_labels = True
    dl = plot.data_labels; dl.number_format = label_fmt; dl.number_format_is_linked = False
    dl.font.size = Pt(size); dl.position = XL_LABEL_POSITION.OUTSIDE_END
    for s, c in zip(plot.series, colors):
        s.format.fill.solid(); s.format.fill.fore_color.rgb = c
    va = ch.value_axis
    va.has_major_gridlines = True
    va.major_gridlines.format.line.color.rgb = RGBColor(0xE4, 0xE2, 0xEA)
    va.format.line.fill.background()
    va.tick_labels.font.size = Pt(size); va.tick_labels.font.color.rgb = MUTED
    ca = ch.category_axis
    ca.tick_labels.font.size = Pt(size); ca.format.line.color.rgb = RGBColor(0xC8, 0xC4, 0xD4)
    return plot


def notes(s, t):
    s.notes_slide.notes_text_frame.text = t


# ============================================================ 1. 표지
s = new_slide(dark=True)
badge(s, 0.9, 1.25, 0.7, "UV", size=18)
text(s, 0.9, 2.15, 11.5, 0.6, "자외선 건강지도 (UV Health Guide)", size=22, color=ORANGE, bold=True)
text(s, 0.9, 2.8, 11.6, 1.8, "공공데이터 기반 자외선 환경 이상 탐지와\n활동·누적 노출 맞춤형 예방 웹서비스 개발",
     size=38, color=WHITE, bold=True, line=1.1)
text(s, 0.9, 5.3, 11, 0.4, "가천대학교 의료산업경영학과 Team1", size=18, color=LAV2)
text(s, 0.9, 5.8, 11, 0.4, "https://team1-p-project.onrender.com/", size=14, color=LAV2)

# ============================================================ 2. 목차
s = new_slide(title="목차")
items = ["연구 배경", "연구 목적", "연구 가설", "데이터셋", "통계분석 및 머신러닝 기법",
         "조작적 정의 · 변수 설명", "연구 결과", "고찰", "참고문헌"]
for i, it in enumerate(items):
    col, row = divmod(i, 5)
    x, y = 0.9 + col * 6.1, 2.0 + row * 0.92
    badge(s, x, y, 0.56, f"{i+1:02d}", fill=DARK if col == 0 else VIOLET, size=14)
    text(s, x + 0.8, y, 4.8, 0.56, it, size=20, color=TEXT, bold=True, anchor=MSO_ANCHOR.MIDDLE)

# ============================================================ 3. 연구 배경 ①
SEC = "연구 배경"
s = new_slide(1, SEC, "저속노화에서 자외선으로")
steps = [("저속노화", "노화 속도를 늦추는\n생활습관에 대한 관심"), ("피부 노화", "얼굴 노화 징후의 상당 부분이\n햇빛에 의한 광노화"),
         ("선크림", "가장 기본적이고\n근거가 분명한 실천"), ("자외선", "언제·어디서·얼마나\n조심해야 하는가")]
for i, (h, d) in enumerate(steps):
    x = 0.6 + i * 3.15
    box(s, x, 1.95, 2.6, 1.9, LAV if i < 3 else ORLT)
    text(s, x + 0.15, 2.1, 2.3, 0.5, h, size=20, color=DARK if i < 3 else ORANGE, bold=True, align=PP_ALIGN.CENTER)
    text(s, x + 0.15, 2.7, 2.3, 1.0, d.replace("\n", " "), size=14, color=TEXT, align=PP_ALIGN.CENTER)
    if i < 3:
        arrow(s, x + 2.65, 2.7)
# 근거 통계 3개
stats = [("약 80%", "얼굴 노화 징후 중\n햇빛 노출(광노화)로 설명되는 비율 [1]"),
         ("노화 ↓", "선크림 매일 사용 집단의\n피부 노화 감소 (무작위 대조시험) [2]"),
         ("흑색종 ↓", "같은 시험의 추적 연구에서\n흑색종 발생 감소 [8]")]
for i, (big, small) in enumerate(stats):
    x = 0.6 + i * 4.15
    text(s, x, 4.35, 3.9, 0.9, big, size=40, color=ORANGE if i == 0 else VIOLET, bold=True)
    text(s, x, 5.3, 3.9, 0.9, small, size=14, color=MUTED)
notes(s, "팀의 관심사인 저속노화에서 출발해, 피부 노화의 핵심 원인인 자외선으로 관심이 이어진 흐름")

# ============================================================ 4. 연구 배경 ②
s = new_slide(1, SEC, "기상청 자외선 예보만으로는 부족한 점")
lims = [("1", "하루 누적량을 모른다", "자외선지수는 '지금 이 순간의 세기'만 알려 줄 뿐,\n오늘 몇 시간 밖에 있으면 얼마나 쌓이는지는\n알려 주지 않는다."),
        ("2", "환경과 고도가 빠져 있다", "같은 지수라도 활동 유형, 노출 시간,\n눈·모래·물의 반사, 장소의 고도에 따라\n실제 노출은 크게 달라진다 [3]."),
        ("3", "평소와 비교할 수 없다", "예보 등급만으로는 오늘이 '평소보다'\n이례적인 날인지 알 수 없다.")]
for i, (n, h, d) in enumerate(lims):
    x = 0.6 + i * 4.1
    box(s, x, 1.95, 3.85, 3.3, GRAY)
    badge(s, x + 0.3, 2.2, 0.6, n, fill=VIOLET, size=18)
    text(s, x + 0.3, 3.0, 3.3, 0.5, h, size=20, color=DARK, bold=True)
    text(s, x + 0.3, 3.6, 3.4, 1.6, d.replace("\n", " "), size=14, color=TEXT, line=1.15)
box(s, 0.6, 5.6, 12.1, 1.05, ORLT)
text(s, 0.9, 5.6, 11.6, 1.05, [[("→ ", {"color": ORANGE, "bold": True}),
     ("선크림을 언제·얼마나 바를지 판단해야 하는 사용자에게 이 한계가 특히 크게 느껴진다", {"bold": True})]],
     size=18, color=DARK, anchor=MSO_ANCHOR.MIDDLE)

# ============================================================ 5. 연구 목적
s = new_slide(2, "연구 목적", "예보를 실제 건강관리 행동으로 연결하는 다섯 가지 목적")
goals = [("과거 자외선 관측자료를 기반으로 지역별 자외선 정보를 제공하고, 자체 통계적 이상 탐지 모형으로 평년과 다른 자외선 환경을 파악한다", "지도 · ① 환경 분석"),
         ("사용자가 입력한 위치와 해당 지역의 고도 정보를 고려하여 자외선 노출 특성을 안내한다", "② 맞춤 안내"),
         ("야외활동 유형, 주변 기상환경, 연령에 따른 맞춤형 자외선 예방수칙을 제공한다", "② 맞춤 안내"),
         ("자외선 관련 질환의 건강영향과 연령대별 진료 현황을 연계해 건강정보를 제공한다", "③ 건강·질환"),
         ("WHO 국제표준에 근거한 SED 계산식으로 예상 누적 자외선 노출량을 계산하고 시각화한다", "④ 누적 노출")]
for i, (g, where) in enumerate(goals):
    y = 1.9 + i * 0.98
    box(s, 0.6, y, 12.1, 0.82, LAV if i % 2 == 0 else GRAY)
    badge(s, 0.8, y + 0.13, 0.56, str(i + 1), fill=ORANGE if i == 0 else VIOLET, size=16)
    text(s, 1.55, y, 8.6, 0.82, g, size=15, color=TEXT, anchor=MSO_ANCHOR.MIDDLE)
    pill = box(s, 10.35, y + 0.18, 2.15, 0.46, WHITE, line=VIOLET, radius=0.5)
    text(s, 10.35, y + 0.18, 2.15, 0.46, where, size=13, color=VIOLET, bold=True, align=PP_ALIGN.CENTER,
         anchor=MSO_ANCHOR.MIDDLE)

# ============================================================ 6. 연구 가설
s = new_slide(3, "연구 가설", "네 가지 가설: 환경 보정(H3)과 진료 통계(H4)를 중심으로")
small = [("H1", "관측소 간 연평균 일최대 자외선지수의 차이는 위도보다 일조시간과 운량으로 더 많이 설명된다."),
         ("H2", "등급 조건 없이 보면, 평년 대비 이상 높은 날(z ≥ 1.5)의 비율은 계절에 따라 다르지 않다.")]
for i, (h, d) in enumerate(small):
    y = 1.95 + i * 2.4
    box(s, 0.6, y, 4.2, 2.15, GRAY)
    text(s, 0.85, y + 0.15, 1.2, 0.45, h, size=20, color=MUTED, bold=True)
    text(s, 0.85, y + 0.65, 3.75, 1.45, d, size=14, color=TEXT, line=1.1)
big = [("H3", "평지 관측망에 기반한 공식 자외선지수는 눈 반사에 의한 노출 증가를 반영하지 못하므로, 겨울 적설·산간 환경에 WHO 보정을 적용하면 ‘높음’ 이상인 날이 크게 늘어난다.",
        "국내 자외선 관측소 15곳은 모두 해발 223m 이하의 평지 → 눈 반사·고도 환경을 관측하는 기준이 없음"),
       ("H4", "20~50대 일광화상(L55) 진료인원은 여성이 남성보다 많다.",
        "진료 통계는 노출이 아니라 의료 이용을 반영 → 노출이 많은 남성보다 여성 진료가 많다면 노출과 의료 이용이 따로 움직인다는 근거")]
for i, (h, d, why) in enumerate(big):
    y = 1.95 + i * 2.4
    box(s, 5.1, y, 7.6, 2.15, ORLT)
    badge(s, 5.35, y + 0.15, 0.62, h, size=15)
    text(s, 6.15, y + 0.12, 6.35, 1.0, d, size=15, color=DARK, bold=True, line=1.1)
    text(s, 6.15, y + 1.2, 6.35, 0.9, [[("설정 근거  ", {"color": ORANGE, "bold": True}), (why, {})]],
         size=13, color=TEXT)

# ============================================================ 7. 데이터셋
s = new_slide(4, "데이터셋", "기상청과 건강보험심사평가원의 공공데이터 API")
box(s, 0.6, 1.9, 7.4, 4.35, LAV)
text(s, 0.9, 2.05, 6, 0.5, "기상청", size=22, color=DARK, bold=True)
kma = [("생활기상지수(자외선지수)", "지도, 절대 위험도, 누적 노출 계산"),
       ("단기예보", "오늘의 날씨, 적설(눈 반사) 확인"),
       ("지상관측(ASOS) 일자료·시간자료", "일조·구름·강수·적설, H1 일조율·운량, H3 적설일"),
       ("API허브 지상 자외선 관측(UV-A, UV-B)", "예년 비교, 이상 탐지 모형, H1~H3 검증")]
for i, (a, b) in enumerate(kma):
    y = 2.7 + i * 0.86
    text(s, 0.9, y, 6.9, 0.4, a, size=16, color=TEXT, bold=True)
    text(s, 0.9, y + 0.38, 6.9, 0.4, b, size=13, color=MUTED)
box(s, 8.3, 1.9, 4.4, 4.35, ORLT)
text(s, 8.6, 2.05, 4, 0.5, "건강보험심사평가원", size=22, color=DARK, bold=True)
hira = [("질병정보서비스", "성별·연령대별 진료 현황 (H4)"), ("병원정보서비스", "주변 피부과 찾기")]
for i, (a, b) in enumerate(hira):
    y = 2.7 + i * 0.86
    text(s, 8.6, y, 3.9, 0.4, a, size=16, color=TEXT, bold=True)
    text(s, 8.6, y + 0.38, 3.9, 0.4, b, size=13, color=MUTED)
text(s, 0.6, 6.4, 12.1, 0.5, [[("가설 검증 범위  ", {"bold": True, "color": DARK}),
     ("자외선 관측소 15곳 · 2019~2025년 공통 분석 기간 · 52,140개 지점·일  |  L55 진료인원 2022~2025년", {})]],
     size=13, color=MUTED)

# ============================================================ 8. 통계분석 기법
SEC5 = "통계분석 및 머신러닝 기법"
s = new_slide(5, SEC5, "가설별 통계분석 기법")
rows = [["가설", "기법", "무엇을 보는가"],
        ["H1", "회귀모형 비교, 우세도 분석", "관측소 간 차이를 위도와 일조율·운량 중 무엇이 더 설명하는지"],
        ["H2", "카이제곱검정, Cramér's V, 동등성 검정", "계절별 이상 고값일 비율의 차이와 그 크기"],
        ["H3", "회귀분석, 시나리오 분석", "적설일·무적설일의 실측 지수 차이, WHO 보정 전후 ‘높음’ 이상 일수"],
        ["H4", "이항검정(단측)", "20~59세 일광화상 진료인원 중 여성 비율이 50%보다 큰지"]]
table(s, 0.6, 1.95, 12.1, rows, [1.2, 4.3, 6.6], size=14, row_h=0.78, hl_rows=(3, 4))
text(s, 0.6, 6.15, 12.1, 0.4, "유의수준 0.05 · Python(SciPy, statsmodels)으로 분석", size=13, color=MUTED)

# ============================================================ 9. 이상 탐지 모형
s = new_slide(5, SEC5, "자체 통계적 이상 탐지 모형")
cols = [("① 기준 분포", ["같은 관측소", "해당 연도를 뺀 과거 연도", "같은 날짜 ±15일의 관측값"]),
        ("② 두 방법으로 판정", ["Z-score:  |Z| ≥ 2이면 이상", "IQR:  Q1 − 1.5×IQR ~ Q3 + 1.5×IQR 밖이면 이상"]),
        ("③ 최종 판정", ["두 방법이 같은 방향 → ‘이상’", "두 방법이 다름 → ‘불일치’", "기준 표본 부족 → ‘판정 보류’"])]
for i, (h, lines) in enumerate(cols):
    x = 0.6 + i * 4.15
    box(s, x, 1.9, 3.65, 2.75, LAV if i < 2 else ORLT)
    text(s, x + 0.25, 2.05, 3.2, 0.5, h, size=19, color=DARK if i < 2 else ORANGE, bold=True)
    text(s, x + 0.25, 2.65, 3.25, 1.95, lines, size=14, color=TEXT, bullet=True, space=8)
    if i < 2:
        arrow(s, x + 3.7, 3.05)
text(s, 0.6, 4.85, 6.0, 0.45, "Z = (그날 값 − 평년 평균) ÷ 평년 표준편차", size=16, color=DARK, bold=True)
text(s, 0.6, 5.35, 6.0, 1.3, ["두 방법이 같은 결론일 때만 ‘이상’으로 판정해 오판을 줄임",
                              "통계적 이상은 건강 위험과 다르므로 절대 위험도와 분리해 표시",
                              "판정 근거(Z, IQR 범위, 표본 수)를 펼쳐 볼 수 있음"], size=14, bullet=True, space=4)
box(s, 6.95, 4.85, 5.75, 1.85, GRAY)
text(s, 7.2, 4.95, 5.3, 0.4, "판정 사례 · 2026년 12월 9일 서울 UV-B", size=14, color=VIOLET, bold=True)
text(s, 7.2, 5.4, 5.3, 1.3, ["관측값 0.024, 과거 같은 시기 306일 평균 0.112",
                             "평소 범위 0.000~0.243 안 → ‘예년 수준’",
                             "그날 ASOS: 운량 10/10, 일조 0시간"], size=13, bullet=True, space=3)

# ============================================================ 10. 머신러닝 미사용
s = new_slide(5, SEC5, "머신러닝 대신 통계분석 기법을 택한 이유")
why = [("예측은 이미 있다", "기상청이 수치예보 기반의 자외선 예보를 제공한다.\n별도의 예측모형(머신러닝 회귀 등)을 만들기보다\n과거 관측자료를 이용한 이상 탐지에 집중하였다."),
       ("근거를 보여 줘야 한다", "건강정보 서비스에서는 사용자가 ‘왜 이상인지’를\n이해할 수 있어야 한다. 판정 근거(평균·표준편차·\n사분위수)를 그대로 보여 줄 수 있는 통계적 방법을 택하였다.")]
for i, (h, d) in enumerate(why):
    x = 0.6 + i * 6.15
    box(s, x, 1.95, 5.95, 3.4, LAV if i == 0 else ORLT)
    badge(s, x + 0.3, 2.2, 0.62, str(i + 1), fill=VIOLET if i == 0 else ORANGE, size=18)
    text(s, x + 1.1, 2.2, 4.6, 0.62, h, size=21, color=DARK, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x + 0.3, 3.1, 5.45, 2.1, d.replace("\n", " "), size=15, color=TEXT, line=1.2)
text(s, 0.6, 5.7, 12.1, 0.8, [[("후속 연구  ", {"bold": True, "color": VIOLET}),
     ("구름·일조 같은 관측 변수를 함께 쓸 때 Isolation Forest 등 비지도 이상 탐지 기법을 검토할 수 있다", {})]],
     size=15, color=TEXT)

# ============================================================ 11. 조작적 정의
SEC6 = "조작적 정의 · 변수 설명"
s = new_slide(6, SEC6, "조작적 정의")
defs = [("일최대 자외선지수", "관측소별 10·11·12·13·14시 정시 자외선지수 중 최댓값", "5회 중 3회 이상 관측된 날만 사용"),
        ("연평균 일최대 자외선지수", "관측일이 80% 이상인 연도의 일최대 자외선지수 평균을 2019~2025년으로 다시 평균", "H1은 일조율·운량이 함께 관측된 날만 사용"),
        ("WHO 환경 보정", "M = (1 + 반사율) × (1 + 0.1 × 고도/1,000m)", "반사율: 새로 내린 눈 0.8, 마른 모래 0.15, 바다 거품 0.25 [3]"),
        ("SED (표준 홍반량)", "1 SED = 홍반 가중 자외선 100 J/m² [5]", "지수 1 = 0.025 W/m² → 1시간 노출 시 0.9 SED")]
for i, (h, d, sub) in enumerate(defs):
    col, row = i % 2, i // 2
    x, y = 0.6 + col * 6.15, 1.9 + row * 2.45
    box(s, x, y, 5.95, 2.2, LAV if i < 2 else ORLT)
    text(s, x + 0.3, y + 0.15, 5.4, 0.5, h, size=19, color=DARK if i < 2 else ORANGE, bold=True)
    text(s, x + 0.3, y + 0.7, 5.4, 0.85, d, size=15, color=TEXT, bold=(i >= 2))
    text(s, x + 0.3, y + 1.5, 5.4, 0.65, sub, size=13, color=MUTED)

# ============================================================ 12. 변수 설명
s = new_slide(6, SEC6, "변수 설명")
rows = [["변수", "유형", "사용", "설명"],
        ["연평균 일최대 UVI", "연속형", "H1 종속", "관측소별 2019~2025년 평균"],
        ["일조율 · 운량", "연속형", "H1 독립", "관측소별 2019~2025년 평균 일조율(%)과 평균 전운량(0~10)"],
        ["성별", "범주형(2)", "H4 독립", "여성 · 남성 (심평원 진료인원의 성별 구분)"],
        ["예상 누적 노출량", "연속형", "서비스 ④", "시간대별 예보 지수를 5분 간격으로 보간·합산한 SED"]]
table(s, 0.6, 2.0, 12.1, rows, [2.9, 1.6, 1.6, 6.0], size=15, row_h=0.85, center_cols=(1, 2))

# ============================================================ 13. 결과 요약
SEC7 = "연구 결과"
s = new_slide(7, SEC7, "가설 검증 결과 한눈에 보기")
res = [("H1", "기각", "위도로도, 일조율·운량으로도\n관측소 간 차이가 설명되지 않음", MUTED, GRAY),
       ("H2", "지지", "이상 고값일은 네 계절 모두 4~6%\n계절 차이는 무시할 수준", VIOLET, LAV),
       ("H3", "조건부 지지", "WHO 보정 시 ‘높음’ 이상 0일 →\n최대 109일, 새 눈·2월·고지대에 집중", ORANGE, ORLT),
       ("H4", "지지", "20~59세 진료인원 여성이\n남성보다 1.30배 많음", ORANGE, ORLT)]
for i, (h, v, d, c, f) in enumerate(res):
    x = 0.6 + i * 3.1
    box(s, x, 1.95, 2.85, 4.4, f)
    text(s, x + 0.25, 2.15, 2.4, 0.6, h, size=26, color=c, bold=True)
    box(s, x + 0.25, 2.9, 2.35, 0.55, c, radius=0.5)
    text(s, x + 0.25, 2.9, 2.35, 0.55, v, size=17, color=WHITE, bold=True, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x + 0.25, 3.75, 2.45, 2.4, d.replace("\n", " "), size=14, color=TEXT, line=1.15)

# ============================================================ 14. H1·H2
s = new_slide(7, SEC7, "H1·H2 지역 차이는 미설명, 이상일은 계절에 고르게")
text(s, 0.6, 1.85, 6, 0.4, "H1 · 회귀모형 비교, 우세도 분석", size=16, color=VIOLET, bold=True)
cd = CategoryChartData(); cd.categories = ["위도", "일조율+운량", "셋 모두"]; cd.add_series("R²", (0.139, 0.090, 0.145))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.6), Inches(2.3), Inches(5.9), Inches(2.9), cd)
ch = gf.chart; style_chart(ch, [MUTED], legend=False, label_fmt="0.00")
ch.value_axis.maximum_scale = 0.3; ch.value_axis.minimum_scale = 0
ch.has_title = True; ch.chart_title.text_frame.text = "관측소 간 차이 설명력(R²)"
_font(ch.chart_title.text_frame.paragraphs[0].runs[0], 13, TEXT, True)
text(s, 0.6, 5.3, 5.9, 1.5, ["모두 유의하지 않음 (날씨 변수 추가 시 R² +0.005, p = 0.966)",
                             "같은 관측소의 일별 변동은 일조율·운량이 크게 설명 (R² 0.52 → 0.67)"], size=13, bullet=True, space=4)
text(s, 6.9, 1.85, 6, 0.4, "H2 · 카이제곱검정, Cramér's V, 동등성 검정", size=16, color=VIOLET, bold=True)
cd = CategoryChartData(); cd.categories = ["봄", "여름", "가을", "겨울"]; cd.add_series("이상 고값일 비율(%)", (4.06, 4.36, 4.31, 5.66))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(6.9), Inches(2.3), Inches(5.8), Inches(2.9), cd)
ch = gf.chart; style_chart(ch, [VIOLET], legend=False, label_fmt='0.00"%"')
ch.value_axis.maximum_scale = 8; ch.value_axis.minimum_scale = 0
ch.has_title = True; ch.chart_title.text_frame.text = "계절별 이상 고값일(z ≥ 1.5) 비율"
_font(ch.chart_title.text_frame.paragraphs[0].runs[0], 13, TEXT, True)
text(s, 6.9, 5.3, 5.8, 1.5, ["χ² = 45.3 (p < 0.001)이지만 Cramér's V = 0.029로 무시할 수준",
                             "관측소 군집 보정 시 계절 차이 p = 0.135"], size=13, bullet=True, space=4)

# ============================================================ 15. H3 ①
s = new_slide(7, SEC7, "H3 ① 공식 지수는 눈이 쌓인 날에도 높아지지 않았다")
text(s, 0.6, 1.85, 12, 0.4, "기법 · 강릉 겨울 적설일과 무적설일의 실측 지수를 같은 달·같은 일조율 조건에서 비교(회귀)",
     size=15, color=VIOLET, bold=True)
st3 = [("223m", "국내 자외선 관측소 15곳의\n최고 해발고도 (모두 평지)", DARK),
       ("191일 vs 766일", "강릉 겨울 957일 중\n적설일 vs 무적설일", VIOLET),
       ("−0.02", "적설일의 지수 차이\n(95% CI −0.14~0.10, p = 0.74)", ORANGE),
       ("+0.07", "맑은 날(일조율 80% 이상)만\n보아도 차이 없음 (p = 0.41)", ORANGE)]
for i, (b, d, c) in enumerate(st3):
    x = 0.6 + i * 3.1
    box(s, x, 2.5, 2.85, 2.6, GRAY)
    text(s, x + 0.2, 2.7, 2.5, 0.9, b, size=30 if len(b) < 8 else 22, color=c, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x + 0.2, 3.75, 2.5, 1.2, d.replace("\n", " "), size=14, color=TEXT)
box(s, 0.6, 5.45, 12.1, 1.2, ORLT)
text(s, 0.9, 5.45, 11.6, 1.2, "→ 기상청 자외선지수만 보면 강릉 겨울(957일)에 ‘높음’ 이상인 날은 0일.\n    눈 반사에 의한 노출 증가가 공식 지수에 거의 나타나지 않는다.",
     size=16, color=DARK, bold=True, anchor=MSO_ANCHOR.MIDDLE)

# ============================================================ 16. H3 ②
s = new_slide(7, SEC7, "H3 ② WHO 보정을 적용하면 ‘높음’ 이상인 날이 늘어난다")
text(s, 0.6, 1.85, 7, 0.4, "기법 · 보정 전후 ‘높음’ 이상 일수 시나리오 분석", size=15, color=VIOLET, bold=True)
cd = CategoryChartData(); cd.categories = ["눈(평지)\n×1.80", "눈+772m\n×1.94", "눈+1,000m\n×1.98", "눈+1,708m\n×2.11"]
cd.add_series("실제 적설일에만 적용", (5, 7, 10, 15)); cd.add_series("매일 새 눈 가정", (60, 75, 90, 109))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.6), Inches(2.3), Inches(7.0), Inches(4.4), cd)
ch = gf.chart; style_chart(ch, [VIOLET, ORANGE], legend=True, label_fmt="0")
ch.value_axis.maximum_scale = 130; ch.value_axis.minimum_scale = 0
text(s, 8.0, 1.85, 4.7, 0.4, "반사율 민감도 (‘높음’ 이상 일수)", size=15, color=VIOLET, bold=True)
rows = [["반사율", "평지", "1,000m", "1,708m"], ["30%", "1", "11", "22"], ["50%", "22", "33", "52"], ["80%", "60", "90", "109"]]
table(s, 8.0, 2.35, 4.7, rows, [1.4, 1.1, 1.1, 1.1], size=14, row_h=0.5, center_cols=(1, 2, 3))
box(s, 8.0, 4.6, 4.7, 2.1, ORLT)
text(s, 8.25, 4.7, 4.3, 0.45, "판정: 조건부 지지", size=17, color=ORANGE, bold=True)
text(s, 8.25, 5.2, 4.3, 1.5, ["증가한 날은 모두 2월 (12·1월 0일)", "오래된 눈(30%)·평지면 1일뿐",
                              "새 눈이 쌓인 늦겨울 고지대에서만 성립"], size=13, bullet=True, space=3)

# ============================================================ 17. H4 ①
s = new_slide(7, SEC7, "H4 ① 20~50대 일광화상 진료인원은 여성이 더 많았다")
text(s, 0.6, 1.85, 6, 0.4, "기법 · 단측 이항검정 (여성 비율 0.5 기준)", size=15, color=VIOLET, bold=True)
text(s, 0.6, 2.4, 4.3, 1.2, "1.30배", size=60, color=ORANGE, bold=True)
text(s, 0.6, 3.65, 4.3, 0.9, "2025년 20~59세 일광화상(L55)\n진료인원 여성 ÷ 남성", size=15, color=TEXT)
box(s, 0.6, 4.75, 4.3, 1.9, GRAY)
text(s, 0.85, 4.85, 3.9, 1.7, [[("여성  ", {"color": ORANGE, "bold": True}), ("5,869명", {"bold": True})],
                               [("남성  ", {"color": VIOLET, "bold": True}), ("4,520명", {"bold": True})],
                               [("이항검정 p < 0.001", {"color": MUTED, "size": 14})]], size=20, space=6)
cd = CategoryChartData(); cd.categories = ["20대", "30대", "40대", "50대"]
cd.add_series("여성", (1729, 2201, 1306, 633)); cd.add_series("남성", (1391, 1666, 1012, 451))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(5.3), Inches(2.3), Inches(7.4), Inches(4.4), cd)
ch = gf.chart; style_chart(ch, [ORANGE, VIOLET], legend=True, label_fmt="#,##0")
ch.value_axis.minimum_scale = 0; ch.value_axis.maximum_scale = 2600
ch.has_title = True; ch.chart_title.text_frame.text = "연령대별 진료인원 (2025년, 명) · 네 연령대 모두 여성이 많음"
_font(ch.chart_title.text_frame.paragraphs[0].runs[0], 13, TEXT, True)

# ============================================================ 18. H4 ②
s = new_slide(7, SEC7, "H4 ② 성별 차이는 20~50대에서만 두드러졌다")
text(s, 0.6, 1.85, 12, 0.4, "대조 연령대 비교 (2025년 진료인원)", size=15, color=VIOLET, bold=True)
grp = [("0~19세", "여 1,496 · 남 1,841", "남성이 더 많음", "보호자가 진료 여부를 결정", GRAY, MUTED),
       ("20~59세", "여 5,869 · 남 4,520", "여성이 1.30배", "스스로 의료 이용을 결정", ORLT, ORANGE),
       ("60세 이상", "여 525 · 남 449", "차이 작음", "", GRAY, MUTED)]
for i, (a, n, v, d, f, c) in enumerate(grp):
    x = 0.6 + i * 4.1
    box(s, x, 2.4, 3.85, 2.5, f)
    text(s, x + 0.3, 2.55, 3.3, 0.5, a, size=20, color=DARK, bold=True)
    text(s, x + 0.3, 3.1, 3.3, 0.45, n, size=15, color=TEXT)
    text(s, x + 0.3, 3.6, 3.3, 0.6, v, size=24, color=c, bold=True)
    if d:
        text(s, x + 0.3, 4.25, 3.3, 0.5, d, size=13, color=MUTED)
box(s, 0.6, 5.2, 12.1, 1.45, LAV)
text(s, 0.9, 5.25, 11.6, 1.35, ["진료인원 1명당 내원일수는 여성 1.24일, 남성 1.22일로 거의 같음",
                                "→ 차이는 진료 후의 이용 강도가 아니라 ‘진료를 받으러 가는지’에서 생김",
                                "성별 자외선 노출량은 직접 측정하지 않음 (야외 근로자 성별 구성에 근거한 추정)"],
     size=14, bullet=True, space=4)

# ============================================================ 19~24. 고찰
SEC8 = "고찰"
s = new_slide(8, SEC8, "고찰 1. 기상청 예보의 한계에 대한 보완 (H3)")
flow = [("문제", "자외선 관측소는 모두 평지에 있고,\n강릉의 실측 지수는 눈이 쌓인 날에도\n높아지지 않았다"),
        ("발견", "WHO 보정 시 ‘높음’ 이상 일수가\n실제 적설일 기준 5~15일,\n매일 새 눈이면 최대 109일(2월 약 30%)"),
        ("서비스 연결", "② 맞춤 안내의 환경 보정과\n① 환경 분석의 눈 반사 경고에\n근거를 제공")]
for i, (h, d) in enumerate(flow):
    x = 0.6 + i * 4.15
    box(s, x, 1.95, 3.65, 2.8, LAV if i < 2 else ORLT)
    text(s, x + 0.25, 2.1, 3.2, 0.5, h, size=19, color=DARK if i < 2 else ORANGE, bold=True)
    text(s, x + 0.25, 2.7, 3.25, 1.95, d.replace("\n", " "), size=14, color=TEXT, line=1.15)
    if i < 2:
        arrow(s, x + 3.7, 3.1)
text(s, 0.6, 5.05, 12.1, 1.6, ["실측이 아닌 WHO 경험식 추정이며, 해안 평지 관측소 값에 고도 보정을 곱한 외삽",
                               "오래된 눈·12~1월에는 효과가 거의 없음 → 눈 반사 경고는 ‘적설 직후·늦겨울·고지대’에 집중",
                               "후속 연구: 스키장·산 정상에서 반사 자외선을 직접 측정해 보정식 검증"], size=14, bullet=True, space=5)

s = new_slide(8, SEC8, "고찰 2. 이상 탐지의 계절 공정성 (H2)")
cmp_ = [("평년 대비 z (본 연구)", "네 계절 모두 4~6%", "일 년 내내 고르게 이상을 판정", ORLT, ORANGE),
        ("‘보통’ 이하 등급 조건 결합", "겨울 5.38% vs 여름 0%", "등급이 낮은 날이 많은 겨울에 몰림", GRAY, MUTED),
        ("절대 차이(평년 +1 이상)", "여름에 38% 집중", "변동폭이 큰 여름에 몰림", GRAY, MUTED)]
for i, (h, b, d, f, c) in enumerate(cmp_):
    x = 0.6 + i * 4.1
    box(s, x, 1.95, 3.85, 2.7, f)
    text(s, x + 0.25, 2.1, 3.4, 0.8, h, size=17, color=DARK, bold=True)
    text(s, x + 0.25, 2.9, 3.4, 0.7, b, size=22, color=c, bold=True)
    text(s, x + 0.25, 3.65, 3.4, 0.9, d, size=14, color=TEXT)
box(s, 0.6, 4.95, 12.1, 1.7, LAV)
text(s, 0.9, 5.0, 11.6, 1.6, ["같은 시기의 평년 분포로 표준화하면 계절에 따른 평균·변동폭 차이가 제거된다",
                              "→ ‘평년 대비 이상’과 ‘절대 위험도’를 하나의 지표로 섞지 않고 분리해 제시해야 한다",
                              "단, 겨울의 이상 고값일은 ‘평소보다 강하다’는 정보일 뿐 위험하다는 뜻은 아니다"],
     size=14, bullet=True, space=5)

s = new_slide(8, SEC8, "고찰 3. 진료 통계 연계의 의미와 한계 (H4)")
box(s, 0.6, 1.95, 5.6, 1.9, GRAY)
text(s, 0.85, 2.05, 5.1, 0.5, "노출이 많을 집단", size=16, color=MUTED, bold=True)
text(s, 0.85, 2.55, 5.1, 1.2, "남성 야외 근로자\n(야외 근로자의 다수가 남성)", size=20, color=VIOLET, bold=True)
text(s, 6.3, 2.55, 0.7, 0.8, "≠", size=40, color=ORANGE, bold=True, align=PP_ALIGN.CENTER)
box(s, 7.1, 1.95, 5.6, 1.9, ORLT)
text(s, 7.35, 2.05, 5.1, 0.5, "진료가 많은 집단", size=16, color=MUTED, bold=True)
text(s, 7.35, 2.55, 5.1, 1.2, "20~50대 여성\n(예방 행동[18]·의료 이용[19]이 많음)", size=20, color=ORANGE, bold=True)
text(s, 0.6, 4.05, 12.1, 0.5, "진료인원은 ‘노출’이나 ‘질병 발생’이 아니라 ‘의료 이용’을 반영한다", size=18, color=DARK, bold=True)
for i, (h, d) in enumerate([("과소평가 위험", "진료 통계로 질환 부담을 추정하면 의료 이용이 적은 집단,\n특히 노출이 많은 남성 야외 근로자의 위험이 과소평가될 수 있다"),
                            ("직접 전달", "예방 정보는 진료 현장을 기다리기보다 노출이 많은 사람에게\n직접 전달되어야 한다 → ② 야외 근로자 수칙, ④ 누적 노출")]):
    x = 0.6 + i * 6.15
    box(s, x, 4.7, 5.95, 1.95, LAV)
    text(s, x + 0.25, 4.8, 5.5, 0.45, f"시사점 {i+1}. {h}", size=16, color=VIOLET, bold=True)
    text(s, x + 0.25, 5.3, 5.5, 1.3, d, size=13, color=TEXT, line=1.15)

s = new_slide(8, SEC8, "고찰 4. 저속노화 관점의 시사점")
box(s, 0.6, 2.0, 5.2, 2.6, GRAY)
text(s, 0.85, 2.15, 4.7, 0.45, "기존 권고", size=16, color=MUTED, bold=True)
text(s, 0.85, 2.8, 4.7, 1.6, "“선크림을 발라라”", size=28, color=MUTED, bold=True, anchor=MSO_ANCHOR.MIDDLE)
arrow(s, 6.0, 3.05, w=0.8, h=0.55)
box(s, 7.0, 2.0, 5.7, 2.6, ORLT)
text(s, 7.25, 2.15, 5.2, 0.45, "자외선 건강지도", size=16, color=ORANGE, bold=True)
text(s, 7.25, 2.7, 5.25, 1.8, "“오늘 이 활동을 몇 시간 하면 내 피부 기준의 몇 %가 쌓이고, SPF 30을 바르면 얼마나 줄어드는지”",
     size=18, color=DARK, bold=True, line=1.15)
box(s, 0.6, 5.0, 12.1, 1.6, LAV)
text(s, 0.9, 5.05, 11.6, 1.5, [[("한계  ", {"bold": True, "color": VIOLET}),
     ("SED는 피부를 붉게 만드는 UV-B 중심의 단위이므로, 광노화의 주요 원인인 UV-A 누적은 따로 계산하지 못한다 → 후속 과제", {})]],
     size=15, color=TEXT, anchor=MSO_ANCHOR.MIDDLE)

s = new_slide(8, SEC8, "고찰 5. 연구의 한계")
lim = [("측정 시점", "일최대 지수는 10~14시 정시 5회의 최댓값이라\n실제 최대보다 약간 낮을 수 있다"),
       ("관측소 수", "관측소가 15곳뿐이어서 H1의 검정력이 낮다\n(‘효과 없음’이 아니라 ‘확인되지 않음’)"),
       ("시간 불일치", "H1의 일조율·운량은 하루 전체 값이라\n10~14시의 구름 상태와 다를 수 있다"),
       ("자료 독립성", "H2의 지점·일 자료는 서로 독립이 아니어서\n관측소 군집 보정 분석을 함께 제시하였다"),
       ("집계 자료", "H4는 전국 집계 자료로 개인 인과 해석이 불가하며\n성별 노출량·피부 유형을 직접 측정하지 못했다"),
       ("대표값 사용", "누적 노출의 활동 노출 비율과 보호 계수는\n문헌 범위를 참고한 대표값으로 추가 검증이 필요하다")]
for i, (h, d) in enumerate(lim):
    col, row = i % 3, i // 3
    x, y = 0.6 + col * 4.1, 1.95 + row * 2.4
    box(s, x, y, 3.85, 2.15, GRAY)
    badge(s, x + 0.25, y + 0.2, 0.48, str(i + 1), fill=VIOLET, size=14)
    text(s, x + 0.9, y + 0.2, 2.8, 0.48, h, size=17, color=DARK, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x + 0.25, y + 0.85, 3.45, 1.25, d.replace("\n", " "), size=14, color=TEXT, line=1.1)

s = new_slide(8, SEC8, "결론", dark=True)
chain = ["현재 위험", "평소와의 차이", "개인 상황", "누적량", "건강 결과"]
subs = ["절대 위험도", "이상 탐지", "활동·고도·연령", "SED", "진료 현황"]
for i, (a, b) in enumerate(zip(chain, subs)):
    x = 0.6 + i * 2.5
    box(s, x, 1.95, 2.2, 1.3, VIOLET)
    text(s, x, 2.05, 2.2, 0.55, a, size=18, color=WHITE, bold=True, align=PP_ALIGN.CENTER)
    text(s, x, 2.6, 2.2, 0.5, b, size=13, color=LAV2, align=PP_ALIGN.CENTER)
text(s, 0.6, 3.4, 12.1, 0.45, "공공데이터 API로 다섯 가지를 한 화면에서 연결하는 웹서비스 구현", size=16, color=ORANGE, bold=True,
     align=PP_ALIGN.CENTER)
conc = [("H2", "평년 대비 이상 탐지는 계절에 치우치지 않고 일 년 내내 고르게 작동"),
        ("H3", "새 눈이 쌓인 늦겨울 고지대에서는 공식 예보가 노출을 과소평가할 수 있음"),
        ("H4", "진료 통계는 노출보다 의료 이용을 반영 → 노출 집단에 예방 정보를 직접 전달할 필요"),
        ("H1", "관측소 간 차이는 위도·일조·운량으로 설명되지 않음 → 관측자료 대표성은 후속 과제")]
for i, (h, d) in enumerate(conc):
    y = 4.05 + i * 0.58
    text(s, 0.9, y, 0.8, 0.5, h, size=16, color=ORANGE, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 1.7, y, 10.9, 0.5, d, size=15, color=WHITE, anchor=MSO_ANCHOR.MIDDLE)
text(s, 0.6, 6.4, 12.1, 0.5, "자외선 정보를 단순한 기상정보에서 예방 중심의 건강관리 정보로 확장", size=17, color=WHITE, bold=True,
     align=PP_ALIGN.CENTER)

# ============================================================ 25~26. 참고문헌
refs = [
    "[1] Flament F, et al. Effect of the sun on visible clinical signs of aging in Caucasian skin. Clin Cosmet Investig Dermatol. 2013;6:221-232.",
    "[2] Hughes MCB, et al. Sunscreen and prevention of skin aging: a randomized trial. Ann Intern Med. 2013;158(11):781-790.",
    "[3] WHO, WMO, UNEP, ICNIRP. Global Solar UV Index: A Practical Guide. Geneva: WHO; 2002.",
    "[4] Yam JC, Kwok AK. Ultraviolet light and ocular diseases. Int Ophthalmol. 2014;34(2):383-400.",
    "[5] CIE. Erythema reference action spectrum and standard erythema dose (CIE S 007/E:1998). Vienna: CIE; 1998.",
    "[6] Fitzpatrick TB. The validity and practicality of sun-reactive skin types I through VI. Arch Dermatol. 1988;124(6):869-871.",
    "[7] ICNIRP. Guidelines on limits of exposure to ultraviolet radiation of wavelengths between 180 nm and 400 nm. Health Phys. 2004;87(2):171-186.",
    "[8] Green AC, et al. Reduced melanoma after regular sunscreen use: randomized trial follow-up. J Clin Oncol. 2011;29(3):257-263.",
    "[9] Dennis LK, et al. Sunburns and risk of cutaneous melanoma: does age matter? Ann Epidemiol. 2008;18(8):614-627.",
    "[10] Tukey JW. Exploratory Data Analysis. Reading, MA: Addison-Wesley; 1977.",
    "[11] Whiteman DC, et al. Childhood sun exposure as a risk factor for melanoma. Cancer Causes Control. 2001;12(1):69-82.",
    "[12] Moehrle M. Outdoor sports and skin cancer. Clin Dermatol. 2008;26(1):12-15.",
    "[13] Schmitt J, et al. Occupational ultraviolet light exposure increases the risk for cutaneous squamous cell carcinoma. Br J Dermatol. 2011;164(2):291-307.",
    "[14] 기상청 API허브. 지상 자외선 관측자료(kma_sfctm_uv). https://apihub.kma.go.kr",
    "[15] 공공데이터포털. 기상청 생활기상지수·단기예보 조회서비스; 건강보험심사평가원 질병정보서비스, 병원정보서비스. https://www.data.go.kr",
    "[16] 질병관리청 국가건강정보포털. 피부암, 백내장. https://health.kdca.go.kr",
    "[17] Calbó J, Pagès D, González JA. Empirical studies of cloud effects on UV radiation: a review. Rev Geophys. 2005;43(2):RG2002.",
    "[18] Holman DM, et al. Patterns of sunscreen use on the face and other exposed skin among US adults. J Am Acad Dermatol. 2015;73(1):83-92.",
    "[19] Bertakis KD, et al. Gender differences in the utilization of health care services. J Fam Pract. 2000;49(2):147-152.",
]
for part, chunk in enumerate((refs[:10], refs[10:])):
    s = new_slide(9, "참고문헌", "참고문헌" + (" (계속)" if part else ""))
    text(s, 0.6, 1.85, 12.1, 4.9, chunk, size=13, color=TEXT, space=6)

prs.save(OUT)
print("saved", OUT, STATE["n"], "slides")
