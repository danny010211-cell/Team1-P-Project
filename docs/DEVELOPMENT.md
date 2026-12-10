# UV Health Guide 개발 안내

## 실행 방법

추가로 설치할 패키지는 없습니다. Node.js 21 이상만 있으면 됩니다.

```bash
npm start          # http://localhost:5173 에서 실행
npm test           # 이상 탐지·자외선 단계 계산 테스트
```

Node.js가 없다면 `public/` 폴더를 아무 정적 서버로 열어도 됩니다.
예: `python3 -m http.server 5173 -d public`
(ES 모듈을 쓰기 때문에 `index.html` 파일을 더블클릭해서 열면 동작하지 않습니다.)

## 기술 스택

- HTML, CSS, JavaScript(ES 모듈)만 사용합니다. 빌드 과정과 외부 라이브러리가 없습니다.
- 그래프는 `components/charts/` 에서 SVG로 직접 그립니다.
- 글꼴은 Pretendard(CDN)를 쓰고, 불러오지 못하면 시스템 한글 글꼴로 표시됩니다.

## 폴더 구조

```
public/                     실제 웹사이트
├── index.html
├── css/
│   ├── tokens.css          색상·글꼴·간격 (디자인 값은 여기서만 바꿉니다)
│   ├── base.css            기본 요소
│   ├── layout.css          헤더·푸터·그리드
│   ├── components.css      공통 부품
│   └── pages.css           화면별 스타일
└── js/
    ├── main.js             앱 시작, 화면 전환
    ├── router.js           해시(#) 라우터
    ├── config.js           ★ DATA_MODE (mock / real)
    ├── store.js            선택한 지역 기억
    ├── data/
    │   ├── dataSource.js   화면이 데이터를 가져오는 유일한 입구
    │   ├── regions.js      지역 목록 (법정동코드 포함)
    │   ├── mock/           ⚠️ 테스트 데이터 (예시값 생성기)
    │   └── real/           실제 공공데이터 연동 자리 (아직 비어 있음)
    ├── services/           여러 화면이 함께 쓰는 계산
    ├── lib/                순수 계산 함수 (자외선 단계, 통계, 이상 탐지, 집계)
    ├── components/         재사용 UI 부품 (헤더, 패널, 자외선 띠, 그래프 등)
    ├── content/            건강정보 본문과 참고문헌
    └── pages/              화면 4개 + 없는 주소 안내
scripts/serve.mjs           개발용 정적 서버
tests/                      node:test 단위 테스트
```

## 화면

| 주소 | 파일 | 내용 |
| --- | --- | --- |
| `#/` | `pages/dashboard.js` | 오늘의 자외선, 시간대별 예보, 핵심 정보, 전국 현황, 바로가기 |
| `#/analysis` | `pages/analysis.js` | 연도별, 월별·계절별, 지역별 비교 |
| `#/anomaly` | `pages/anomaly.js` | 예보 vs 과거 같은 시기 정상 수준, 판단 근거 |
| `#/health` | `pages/health.js` | 단계별 행동 요령, 피부·눈 건강, 예방 가이드, 연구자료 |

## 테스트 데이터와 실제 데이터 구분

- `js/config.js` 의 `DATA_MODE` 가 `'mock'` 이면 모든 수치는 `data/mock/` 에서 만든 **예시값**입니다.
- 예시값을 쓰는 동안에는 페이지 상단 안내 띠와 각 패널의 **"예시 데이터"** 표시(빗금 배지)가 항상 보입니다.
- 이상 탐지 화면 확인을 위해 `mockGenerator.js` 의 `INJECTED_ANOMALIES` 에서 일부 지역에 일부러 높은 예보를 넣었습니다.
- 건강정보 본문(`content/healthContent.js`)은 수치 데이터가 아니므로 예시 표시를 붙이지 않습니다.

## 실제 데이터 연동 순서 (다음 단계)

1. 인증키는 `.env` 의 `DATA_GO_KR_KEY` 에만 두고, 브라우저 코드에는 넣지 않습니다.
2. 공공데이터 API를 대신 호출하는 작은 서버(프록시)를 만듭니다. `scripts/serve.mjs` 를 확장해도 됩니다.
3. `js/data/real/realDataSource.js` 의 함수들이 `mockDataSource.js` 와 **같은 형식**의 값을 돌려주도록 구현합니다.
   - `getDailyHistory(regionId)` → `[{ year, month, day, doy, uv }]`
   - `getForecasts(baseDate, days)` → `[{ regionId, date, doy, offset, dailyMax }]`
   - `getHourlyForecast(regionId, baseDate)` → `[{ hour, uv }]`
4. `config.js` 의 `DATA_MODE` 를 `'real'` 로 바꾸면 예시 표시가 사라지고 실제 값이 표시됩니다.

## 이상 탐지 기준

`js/lib/anomaly.js` 의 `ANOMALY_RULES` 에서 조정합니다.

- 정상 수준: 2016~2025년, 같은 날짜 앞뒤 7일의 일 최고 자외선 지수
- z = (예보 − 평균) ÷ 표준편차 (표준편차 하한 0.3)
- z ≥ 2.0 평소보다 높음, z ≥ 1.5 관찰 필요, z ≤ −2.0 평소보다 낮음
