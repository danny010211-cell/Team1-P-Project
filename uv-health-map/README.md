# 자외선 건강지도

가천대학교 의료산업경영학과 팀 프로젝트. 전국 지도를 메인 화면으로 두고, 옆 패널의 탭 4개로 자외선 위험과 건강 정보를 보여 주는 웹사이트입니다.

- 배포 주소: https://team1-p-project.onrender.com/
- 코드: https://github.com/danny010211-cell/Team1-P-Project/tree/doyoung_feature/uv-health-map
- **업그레이드 버전**(`uv-health-upgrade` 브랜치): 위 사이트의 화면·기능을 그대로 두고, 기상청 API허브 **실제 자외선 관측 자료(2016~2026)**로 이상 탐지를 바꿨습니다. 아래 "업그레이드 내용" 참고.

## 기능

| 탭 | 기능 | 주요 내용 |
|---|---|---|
| 지도 | 전국 자외선 지도 | 17개 시·도 원 마커. 표시 기준 3가지: 절대 위험도 / 평년 대비 / 질환 통계(인구 10만 명당). 지도 아무 곳을 눌러 위치 선택, '내 위치' 버튼 |
| ① 환경 분석 | 자외선 환경 분석 및 이상 탐지 | 기상청 단계(절대 위험도)와 평년 대비 이상(관측소 실측 기준 Z-score + IQR)을 따로 표시, 계산 과정 공개, **관측소 실측 UV-A·UV-B 이상 탐지 카드**(관측소·항목·날짜 선택), 시간대별 예보 막대, UV-A·UV-B 설명, 단기예보 적설로 '눈 반사 주의' 자동 경고 |
| ② 맞춤 안내 | 활동·연령별 맞춤 예방 안내 | 야외활동 6종(일상, 등산, 야외근로, 스키, 물놀이, 러닝)과 시간·눈·모래·물가·고도 보정 → 추정 노출과 예방수칙. 고도는 지도 위치에서 자동 입력, 산 이름으로 정상 고도 검색. 연구 근거(접기). 연령대 5개별 예방수칙 |
| ③ 건강·질환 | 건강영향·질환 정보 연계 | 단계별 건강영향 카드, 자외선 관련 질환 6종의 지역별 진료 현황, 연령대별 진료 현황(인구 10만 명당), 피부 변화(ABCDE) 안내, 주변 피부과 찾기 |
| ④ 누적 노출 | 자외선 누적 노출 관리 | 시간대별 예보를 적분해 '나의 예상 누적 노출량(SED)' 계산, 피부 유형별 기준(MED) 대비 %·도달 예상 시각, 그늘·차단제 효과 비교 그래프, 지수별 도달 시간표, 계산 방법(접기) |

모든 건강정보는 **비진단 원칙**을 따릅니다. 진단이나 개인별 발병 확률은 계산하지 않고, 상담 권고에서 멈춥니다.

## 사용 데이터·API

| 출처 | API | 쓰이는 곳 |
|---|---|---|
| 기상청 | 생활기상지수 조회서비스(4.0) — 자외선지수 | ①②④ |
| 기상청 | 단기예보 조회서비스 — 적설·하늘상태 | ① 눈 반사, ② 자동 보정 |
| 건강보험심사평가원 | 질병정보서비스 — 지역별·연령별 진료인원 | ③, 지도 질환 레이어 |
| 건강보험심사평가원 | 병원정보서비스 — 피부과 | ③ 피부과 찾기 |
| 행정안전부 | 행정동별(통반단위) 성/연령별 주민등록 인구수 | 인구 10만 명당 계산의 분모 |
| 산림청 | 산정보 서비스 | ② 산 정상 고도 |
| Open-Meteo / OpenTopoData | 고도 API (무료, 키 없음) | ② 지도 위치 고도 자동 입력 |
| 기상청 API허브 | 지상 자외선 관측(`kma_sfctm_uv`) — UV-A·UV-B·자외선지수, 10분 간격 | ① 평년 대비, 관측소 실측 이상 탐지, 지도 평년 대비 레이어 |

위 공공데이터포털 API 5종은 **하나의 인증키**에서 모두 활용신청해야 합니다. 기상청 API허브는 따로 가입해 받은 키(`KMA_APIHUB_KEY`)를 씁니다. 입력값·분석 과정·출력은 [docs/데이터_API_명세.md](docs/데이터_API_명세.md), 누적 노출 계산 기준은 [docs/누적노출_모형_파라미터.md](docs/누적노출_모형_파라미터.md)에 정리했습니다.

## 내 컴퓨터에서 실행
Python 3.9 이상만 있으면 됩니다(추가 설치 없음).

1. 공공데이터포털에서 위 API를 활용신청하고 인증키를 받습니다.
2. 이 폴더에 `config.local.json` 파일을 만들고 키를 넣습니다.
   ```json
   {"serviceKey": "여기에_인증키"}
   ```
   (또는 환경변수 `DATA_GO_KR_KEY`에 키를 넣어도 됩니다.)
   기상청 API허브 키는 같은 파일에 `"kmaKey": "API허브_인증키"`로 넣거나 환경변수 `KMA_APIHUB_KEY`에 넣습니다.
   상위 폴더(저장소 맨 위)의 `.env` 파일에 `DATA_GO_KR_KEY=...`, `KMA_APIHUB_KEY=...`로 넣어도 읽습니다.
   API허브 키가 없어도 저장된 관측 자료(`data/uv_obs_daily.csv`)로 이상 탐지는 동작하고, 그 이후 최근 날짜만 보충하지 못합니다.
3. 이 폴더에서 실행합니다.
   ```
   python server.py
   ```
4. 브라우저에서 http://localhost:8000 을 엽니다.

인증키는 브라우저에 노출되지 않고 `server.py`가 대신 API를 호출합니다. **`config.local.json`은 GitHub 등에 올리지 마세요.**

## 팀원용: 받은 코드로 내 컴퓨터에서 이어서 개발하기

### 1. 준비
1. Python 3.9 이상 설치 (설치할 때 "Add Python to PATH" 체크). 터미널에서 `python --version`으로 확인.
2. 코드 받기: 압축 파일을 풀거나, GitHub Desktop에서 `danny010211-cell/Team1-P-Project`를 Clone한 뒤 `doyoung_feature` 브랜치로 바꿉니다. 수정한 내용을 팀 저장소에 다시 올리려면 Clone 방식이 편합니다.
3. 인증키 넣기: `uv-health-map` 폴더에 `config.local.json`을 만들고 `{"serviceKey": "내_인증키"}`를 넣습니다. 팀 공용 키를 써도 되고, 내 키를 쓰려면 위 API들을 공공데이터포털에서 모두 활용신청해야 합니다.
4. `uv-health-map` 폴더에서 `python server.py` → http://localhost:8000
5. 잘 되는지 확인: http://localhost:8000/api/health 에서 `keyLength`가 64이고 `kmaProbe`가 `ok`면 정상입니다. `kmaApihubKey`가 `true`면 API허브 키도 읽힌 것입니다.

### 2. 새 API 추가하는 방법 (예: 공공데이터포털 API 하나 더 붙이기)
공공데이터포털 API는 브라우저에서 바로 부를 수 없어서(CORS, 키 노출), **서버(`server.py`)가 대신 부르고 → 화면(`app.js`)은 우리 서버를 부르는** 구조입니다. 순서대로 세 곳만 고치면 됩니다.

**① `server.py` — API 호출 함수 추가** (기존 `search_mountains` 함수를 따라 하면 됩니다)
```python
NEW_URL = "https://apis.data.go.kr/기관코드/서비스명/오퍼레이션명"   # 공공데이터포털 '요청주소'

def fetch_new(param):
    def load():
        body = call_api(NEW_URL, {"pageNo": 1, "numOfRows": 10, "_type": "json", "검색변수": param})
        return {"items": [{"이름": it.get("필드명")} for it in items_of(body)]}
    return cached(f"new:{param}", 3600, load)   # 같은 요청은 1시간 동안 다시 부르지 않음
```
- 인증키는 `call_api`가 자동으로 붙입니다.
- 응답 형식이 JSON이 아니면 `_type=json` 또는 `dataType=JSON` 중 해당 API가 쓰는 이름을 넣습니다(활용가이드 참고).
- 응답이 `response > header/body` 형식이 아니면(예: 행안부 인구 API) `get_json`으로 원문을 받아 직접 꺼냅니다(`population` 함수 참고).

**② `server.py` — 주소(경로) 연결**: `route` 함수 안에 한 줄 추가
```python
        if path == "/api/new":
            return fetch_new(q.get("param", ""))
```
→ 서버를 다시 실행하고 브라우저에서 `http://localhost:8000/api/new?param=...`로 결과를 먼저 확인합니다.

**③ `static/app.js` — 화면에서 사용**
```js
const r = await api(`/api/new?param=${encodeURIComponent(값)}`);
$("#어떤요소").innerHTML = r.items.map((x) => esc(x.이름)).join(", ");
```
- 화면에 넣을 자리는 `static/index.html`에 `<div id="어떤요소"></div>`로 만듭니다.
- 문구·출처 같은 내용은 `static/content.js`에 두면 관리가 쉽습니다.
- 화면 파일을 바꾼 뒤 브라우저가 예전 파일을 쓰면 `Ctrl+F5`로 새로고침합니다.

### 3. 자주 나는 오류
| 증상 | 원인 / 해결 |
|---|---|
| "인증키가 없습니다" | `config.local.json` 위치(`uv-health-map` 폴더 바로 아래)와 내용 확인 |
| 403 / "SERVICE KEY IS NOT REGISTERED" | 그 API를 활용신청하지 않았거나 승인 전 (승인 후 1시간 정도 걸릴 수 있음) |
| 400 | 요청주소나 변수 이름이 틀림 → 활용가이드 확인 |
| "검색결과가 없습니다" | 변수 값이 틀림 (예: 광주·전남은 2026년 통합 후 지역코드가 바뀜) |
| 응답이 느리거나 시간 초과 | 심평원 API는 원래 10~40초 걸림. 다시 시도 |
| 포트 8000 사용 중 | 이미 켜 둔 서버를 끄거나, 다른 포트로 실행 (PowerShell: `$env:PORT=8001; python server.py`) |

## 인터넷에 공개하기 (Render 무료 서버)
1. render.com → New → Web Service → 저장소 연결(공개 저장소는 "Public Git Repository" URL 입력)
2. Branch: `doyoung_feature`, Root Directory: `uv-health-map`, Build: `pip install -r requirements.txt`, Start: `python server.py`
3. Environment에 `DATA_GO_KR_KEY` = 인증키, `KMA_APIHUB_KEY` = 기상청 API허브 인증키 추가
4. 코드를 바꾼 뒤에는 GitHub에 Push → Render에서 **Manual Deploy → Deploy latest commit**
5. 무료 서버는 15분간 접속이 없으면 잠들어 첫 접속이 30초~1분 걸립니다.
6. 화면 파일(`static/`)을 바꾸면 `static/index.html`의 `?v=` 버전 값을 올려 주세요(브라우저가 예전 파일을 쓰지 않게).

## 폴더 구조
```
server.py                   웹서버 + 공공데이터 API 프록시(키 숨김, 캐시, 재시도)
uv_obs.py                   [업그레이드] 실측 자외선 이상 탐지 (Z-score + IQR, 과거 연도 같은 날짜 ±15일)
tools/build_obs_daily.py    [업그레이드] 관측 원본 → 하루 값 CSV
data/raw/kma_uv_obs/        [업그레이드] 기상청 API허브 자외선 관측 원본 (10~14시 정각, 2016-01-01~2026-12-09, 인증키 가림)
data/uv_obs_daily.csv       [업그레이드] 관측소별 하루 값 (UV-A, UV-B, 자외선지수)
tests/test_uv_obs.py        [업그레이드] 모형 테스트 + JavaScript 구현과의 대조 (python -m unittest discover -s tests)
anomaly.py                  (이전 모형) 지역×월 평년값 z점수 — 지금은 예보 기록 저장(record_history)만 사용
tools/build_normals.py      (이전) 평년값 생성 도구
data/uv_normals.json        (이전) 지역×월 임시 평년값 — 지금은 쓰지 않음, 비교용으로 보존
static/index.html           화면 구조 (지도 + 패널 탭 4개)
static/style.css            디자인 (색·글꼴·카드·그래프)
static/app.js               화면 동작 (지도, 탭별 계산·그리기)
static/content.js           건강정보 문구·연구 근거·계산 파라미터 (내용 수정은 여기서)
docs/                       데이터·API 명세, 누적 노출 파라미터 근거표, 작업 기록
requirements.txt            외부 패키지 없음 (Render 빌드용)
```

## 업그레이드 내용 (`uv-health-upgrade`)

### 무엇이 바뀌었나
| 항목 | 이전 | 업그레이드 |
|---|---|---|
| 평년 대비 기준 | 지역×월 **임시** 평년값, z점수만 | 기상청 관측소 **실측** 자외선지수, 과거 연도 같은 날짜 ±15일, **Z-score + IQR** 두 방법 |
| 판정 | 5구간(|z| 1, 2 기준) | 정상 / 높은 이상 후보 / 낮은 이상 후보 / 방법 간 불일치 / 판정 보류 |
| 관측 UV-A·UV-B | 없음 | ① 탭에 관측소·항목·날짜를 골라 보는 실측 이상 탐지 카드 |
| 최근 날짜 | — | 저장 자료 이후 14일 이내 날짜는 서버가 API허브에서 받아 보충(키는 서버에만) |
| API 승인 전 안내 | 원문 오류 | "활용신청 승인 대기" 문구로 표시 |

### 판정 방법 (`uv_obs.py`)
1. 하루 값: 10·11·12·13·14시 정각 관측. UV-A·UV-B는 평균, 자외선지수는 최댓값. 유효값 4개 미만이면 결측.
2. 정상 기준: 같은 관측소·같은 항목의 **k년 전(k≥1) 같은 날짜 ±15일**. 대상 날짜와 그 이후 자료는 넣지 않음.
   표본 30개 미만이거나 표본 7개 이상인 과거 연도가 2개 미만이면 ±30일을 시도하고, 그래도 부족하면 **판정 보류**.
3. Z-score = (값 − 과거 평균) ÷ 과거 표본 표준편차(n−1), |Z| ≥ 2 → 이상 후보
4. IQR: Q1 − 1.5×IQR 미만, Q3 + 1.5×IQR 초과 → 이상 후보 (사분위수 선형 보간, Excel QUARTILE.INC와 같음)
5. 두 방법이 같으면 그 결과, 다르면 "방법 간 불일치", 하나라도 계산 불가면 "판정 보류"

- **이상 후보는 통계적으로 드문 값이라는 뜻일 뿐, 건강 위험이나 측정 오류를 뜻하지 않습니다.** 건강 위험은 ① 절대 위험도(기상청 단계)로 봅니다.
- 시·도와 관측소 연결: 관측소가 없는 세종·경기·경남은 가장 가까운 대전·서울·부산 관측소를 쓰고 화면에 그 사실을 적습니다. 강원은 강릉(2026-09-11부터 북강릉으로 이전) 관측소입니다.
- 이 파이썬 구현은 `UV_Health_Guide` 브랜치의 JavaScript 모형과 **같은 결과**를 냅니다. 전체 104,544건을 대조해 판정 불일치 0건이었고(수치 차이는 CSV 반올림 수준인 5×10⁻⁷ 이하), 그중 320건을 `tests/fixtures/js_results_sample.csv`로 저장해 테스트에서 다시 확인합니다.

### 관측 자료 새로 만들기
원본(`data/raw/kma_uv_obs/snapshots/*.jsonl`)이 바뀌었을 때만 실행합니다.
```
python tools/build_obs_daily.py
python -m unittest discover -s tests
```

### 알려진 한계
- 목포 UV-B(2026년), 서울 UV-B(2018~2020) 등 일부 관측소는 값 수준이 갑자기 바뀐 구간이 있어 이상 후보가 몰립니다. 장비·보정 변경 가능성이 있으나 확인하지 못했습니다.
- 고산(185)은 하루치 자료뿐이라 판정 보류가 나옵니다. 제주는 고산센터(13)를 씁니다.

## 남은 할 일
- 관측 자료 원본을 정기적으로 늘리기(현재 2026-12-09까지 저장, 이후는 서버가 최근 14일만 보충)
- 누적 노출 파라미터(활동 노출비율, MED, 차단제·그늘 효과) 문헌 확인 → `static/content.js`의 `DOSE` 수정 후 `verified: true`
