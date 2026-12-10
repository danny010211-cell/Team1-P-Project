# 자외선 건강지도

지도를 메인 화면으로 두고, 옆 패널에서 세 가지 핵심 기능을 보여 주는 웹사이트입니다.

1. **자외선 환경 분석 및 이상 탐지**: 절대 위험도와 평년 대비를 따로 표시, 적설 반사 경고
2. **활동·기상환경별 맞춤 위험 안내**: 활동 7종, 시간, 눈·모래·물가·고도 보정, 연구 근거 카드
3. **건강영향·질환 정보 연계**: 단계별 건강영향 카드, 심평원 진료 통계, 피부 변화 안내, 주변 피부과 찾기

## 실행
Python 3.9 이상만 있으면 됩니다(추가 설치 없음).
```
python server.py
```
브라우저에서 http://localhost:8000 을 엽니다.

## 인터넷에 공개하기 (Render 무료 서버)
`localhost` 주소는 내 컴퓨터에서만 열리므로, 다른 사람과 공유하려면 서버에 올려야 합니다.
1. GitHub에서 새 저장소를 만들고, 이 폴더의 파일을 "Add file → Upload files"로 끌어다 놓습니다. (`config.local.json`은 올리지 마세요.)
2. render.com에 GitHub 계정으로 로그인 → New → Blueprint → 방금 만든 저장소 선택
3. `DATA_GO_KR_KEY` 입력칸에 공공데이터포털 인증키를 넣고 Apply
4. 몇 분 뒤 생기는 `https://uv-health-map-xxxx.onrender.com` 주소를 공유
무료 서버는 15분간 접속이 없으면 잠들어서, 첫 접속은 30초~1분 걸릴 수 있습니다.

## 폴더 구조
```
server.py              공공데이터 API 프록시 + 웹서버
anomaly.py             평년 대비 이상 탐지 모형
tools/build_normals.py 평년값 생성 (관측 CSV → data/uv_normals.json)
data/uv_normals.json   평년값 (현재 임시값)
data/uv_history.csv    조회한 예보 일최대값 누적 기록 (자동 생성)
static/                화면 (index.html, style.css, app.js, content.js)
docs/데이터_API_명세.md  데이터·API 입력/목적/분석/출력 정리
config.local.json      인증키 (깃허브 등에 올리지 말 것)
```

## 발표 전 할 일
- `data/uv_normals.json`을 실제 관측자료로 교체: `python tools/build_normals.py --csv 관측자료.csv`
- 콘텐츠 문구와 근거는 `static/content.js`에서 수정
