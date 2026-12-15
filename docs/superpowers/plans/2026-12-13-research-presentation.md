# 소논문 연구 발표 (기상요인 분석 + PPT) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기존 자외선 이상 탐지 결과에 ASOS 기상요인 랜덤포레스트 분석을 더하고, 그 숫자와 그림으로 소논문 형식 발표 PPT를 만든다.

**Architecture:** `uv-health-map/analysis/`에 단계별 스크립트 4개(기상 수집 → 데이터셋 결합 → 모형·통계 → 그림)를 두고, 모든 숫자는 `analysis/results.json` 하나로 모은다. 이상 판정은 기존 `uv_obs.ObsStore.detect`를 그대로 불러 쓴다. PPT는 results.json과 그림만 읽어 만든다.

**Tech Stack:** Python 3 (venv: pandas, numpy, scikit-learn, matplotlib, python-pptx), 표준 라이브러리 HTTP(server.py의 `call_api`·`load_key` 재사용), unittest.

**Spec:** `docs/superpowers/specs/2026-12-13-research-presentation-design.md`

## Global Constraints
- 인증키는 `.env`에서만 읽고 CSV·JSON·그림·PPT 어디에도 쓰지 않는다. 끝나면 키 누출 검사(.env 값 대조) 0건.
- 자외선 자료는 `uv-health-map/data/uv_obs_daily.csv`의 `quality_flag == "ok"` 행만. 기존 원본·복구 폴더·stash는 건드리지 않는다.
- ASOS 대체 지점: 13→185(고산), 132→129(서산). 그 외는 같은 번호(server.py `ASOS_FOR_UV`와 동일).
- 시간 분할: 학습 2016-01-01~2023-12-31, 시험 2024-01-01~2026-12-09. 시험 기간 자료는 학습·전처리 통계에 쓰지 않는다.
- 표준화 잔차 기준 |r| ≥ 2. Z-score·IQR 판정은 기존 판정 결과를 그대로 쓴다(재구현 금지).
- 통계적 이상 ≠ 건강 위험, 진료 통계 인과 주장 금지, 확인 안 된 숫자 금지(모든 숫자는 results.json에서).
- 커밋·푸시 하지 않는다(사용자 규칙: 요청 시만). 각 Task 끝의 확인은 테스트 통과로 대신한다.
- venv는 `uv-health-map/analysis/.venv`, `.gitignore`에 추가.

## Review Focus
- ASOS 응답에 빈 문자열("")인 수치 칸(예: 적설 없음, 일조 결측) → NaN으로 읽고, 적설 빈칸은 0cm(적설 없음)로 둔다. → Task 1 테스트 `test_parse_blank_fields`.
- ASOS가 없는 날짜(관측소 이전·결측) → 결합 시 그 행은 기상 결측으로 남고, 모형 학습에서 제외된 행 수를 results.json에 기록. → Task 2 테스트 `test_missing_weather_rows_dropped_and_counted`.
- API 일시 오류·한도 → 지점·연도 단위로 이미 받은 파일은 건너뛰고 이어받기. → Task 1 테스트 `test_skip_existing_chunk`.
- 시험 기간 누수 → 학습 행의 날짜 최댓값 < 2024-01-01 단언. → Task 3 테스트 `test_time_split_no_leak`.
- 판정 보류(undetermined) 행 → 잔차·이상 비교 집계에서 빠지고 분모에 들어가지 않음. → Task 3 테스트 `test_residual_table_excludes_undetermined`.

---

### Task 1: 분석 환경과 ASOS 일자료 수집

**Files:**
- Create: `uv-health-map/analysis/requirements.txt` (pandas, numpy, scikit-learn, matplotlib, python-pptx)
- Create: `uv-health-map/analysis/fetch_asos.py`
- Create: `uv-health-map/tests/test_analysis_asos.py`
- Modify: `.gitignore` (추가: `uv-health-map/analysis/.venv/`, `uv-health-map/analysis/data/asos_chunks/`)

**Interfaces:**
- Produces:
  - `ASOS_FOR_UV: dict[str, str]` = {"13": "185", "132": "129"}
  - `asos_station(uv_station: str) -> str`
  - `parse_items(items: list[dict]) -> list[dict]` — 키: date(YYYY-MM-DD), asos_id, sun_hr(sumSsHr), sun_ratio(ssDur 대비 %: hrMax 없으면 sumSsHr/ssDur*100), cloud(avgTca), solar(sumGsr), rain(sumRn, 빈칸→0), snow_cm(ddMes, 빈칸→0), ta_avg(avgTa), ta_max(maxTa), rh(avgRhm). 수치 빈칸→None.
  - `fetch_chunk(asos_id: str, year: int, out_dir: str, caller=call_api) -> str` — 이미 파일 있으면 다시 받지 않고 경로 반환.
  - CLI: `python analysis/fetch_asos.py` → `analysis/data/asos_daily.csv` (위 키 + uv_station 열).

- [ ] Step 1: 테스트 작성 — `test_station_map` (`asos_station("13")=="185"`, `"132"→"129"`, `"108"→"108"`), `test_parse_blank_fields` (`{"tm":"2024-01-25","stnId":"108","sumSsHr":"9.4","ssDur":"10.1","avgTca":"0.0","sumGsr":"","sumRn":"","ddMes":"","avgTa":"-5.1","maxTa":"-0.5","avgRhm":"40"}` → sun_hr 9.4, solar None, rain 0.0, snow_cm 0.0, sun_ratio≈93.1), `test_skip_existing_chunk` (파일이 있으면 caller가 호출되지 않음).
- [ ] Step 2: `python3 -m unittest tests.test_analysis_asos` → 실패 확인.
- [ ] Step 3: 구현. 요청은 server.py의 `ASOS_DAY_URL`·`call_api`·`load_key` 재사용, `dataCd=ASOS, dateCd=DAY, startDt=YYYY0101, endDt=min(YYYY1231, 20261209), numOfRows=999, dataType=JSON`. 청크는 `analysis/data/asos_chunks/{asos_id}_{year}.json`(키 없음).
- [ ] Step 4: 테스트 통과 확인. venv 만들고 requirements 설치, `python analysis/fetch_asos.py` 실행 → 지점 수(16)·행 수 출력, 키 누출 검사 0건.

### Task 2: 모형용 데이터셋 결합

**Files:**
- Create: `uv-health-map/analysis/build_dataset.py`
- Create: `uv-health-map/tests/test_analysis_dataset.py`

**Interfaces:**
- Consumes: `analysis/data/asos_daily.csv` (Task 1), `uv_obs.ObsStore` (기존: `from_csv(stations=...)`, `detect(sid, var, iso) -> dict` with `final_result`, `z_score`).
- Produces:
  - `add_features(df: pd.DataFrame) -> pd.DataFrame` — doy_sin, doy_cos(365.25 주기), snow_flag(snow_cm>0), year.
  - `build(uv_csv: str, asos_csv: str, judge=True) -> tuple[pd.DataFrame, dict]` — 열: date, station_id, variable(UV-A|UV-B), value, final_result, z_score + 기상·특징 열; dict = {"rows_uv": n, "rows_no_weather": n, "rows_model": n}.
  - CLI → `analysis/data/model_dataset.csv`, 통계 dict는 `analysis/data/dataset_stats.json`.

- [ ] Step 1: 테스트 — `test_only_ok_rows` (missing 행 제외), `test_features` (1월 1일 doy_cos≈1, 7월 2일 doy_cos≈−1, snow_cm 3→snow_flag 1), `test_missing_weather_rows_dropped_and_counted` (기상 없는 날짜 1행 → rows_no_weather==1), 픽스처는 작은 DataFrame/임시 CSV, `judge=False`.
- [ ] Step 2: 실패 확인.
- [ ] Step 3: 구현(판정은 `judge=True`일 때 ObsStore.detect로 행마다 붙임).
- [ ] Step 4: 테스트 통과, CLI 실행 → 행 수 출력.

### Task 3: 랜덤포레스트·통계 분석 → results.json

**Files:**
- Create: `uv-health-map/analysis/model.py`
- Create: `uv-health-map/tests/test_analysis_model.py`

**Interfaces:**
- Consumes: `analysis/data/model_dataset.csv`, `dataset_stats.json`, `data/uv_obs_summary.json`(판정 분포·민감도 인용용).
- Produces:
  - `FEATURES_WX = ["sun_hr","sun_ratio","cloud","solar","rain","snow_cm","snow_flag","ta_avg","ta_max","rh"]`, `FEATURES_BASE = ["doy_sin","doy_cos"] + 지점 원-핫`.
  - `time_split(df) -> (train, test)` (2024-01-01 기준).
  - `cohen_kappa(a: list, b: list) -> float` (sklearn 사용 가능하나 함수로 감쌈).
  - `residual_table(test_df, std_resid) -> dict` — 판정(normal/high/low/discordant)별 {n, unexplained(|r|≥2) 수, 비율}; undetermined 제외.
  - `run(dataset_csv) -> dict` 를 `analysis/results.json`으로 저장. 키: dataset{rows, stations, period, train_rows, test_rows}, per variable("UV-B","UV-A"){base:{r2,mae,rmse}, full:{r2,mae,rmse}, importance:[{feature, mean, std}], residual_table, monthly_anomaly_rate, station_anomaly_rate}, kappa_z_iqr(서버 판정에서 z_score_result·iqr_result가 있으면 계산, 없으면 Task 2에서 두 열 추가), solar_excluded_check(일사량 제외 모형 r2 — 일사량이 UV와 거의 같은 정보라 따로 보고).
- RandomForestRegressor(n_estimators=300, min_samples_leaf=5, random_state=42, n_jobs=-1). 결측 기상 행은 제외. 순열 중요도 n_repeats=5, 시험 자료에서.

- [ ] Step 1: 테스트 — `test_time_split_no_leak` (train date max < "2024-01-01", test min ≥ "2024-01-01"), `test_kappa_known` ([1,1,0,0] vs [1,0,0,0] → 0.5), `test_residual_table_excludes_undetermined` (undetermined 행이 어떤 n에도 안 들어감, high 2행 중 |r|≥2 1행 → ratio 0.5).
- [ ] Step 2: 실패 확인.
- [ ] Step 3: 구현.
- [ ] Step 4: 테스트 통과, `python analysis/model.py` 실행 → UV-B full r2·base r2 출력, results.json 생성.

### Task 4: 발표용 그림

**Files:**
- Create: `uv-health-map/analysis/figures.py` → `uv-health-map/analysis/figures/*.png`

**Interfaces:**
- Consumes: results.json, model_dataset.csv, uv_obs_summary.json.
- Produces (파일명 고정): `fig_data_coverage.png`(지점×연도 유효 일수), `fig_seasonal.png`(월별 UV-A·UV-B 평균), `fig_verdicts.png`(판정 분포 가로 막대), `fig_anomaly_month.png`(월별 이상 비율), `fig_model_compare.png`(기준 vs 기상 포함 R², UV-B·UV-A), `fig_importance.png`(UV-B 순열 중요도), `fig_pred_vs_obs.png`(시험 기간 예측 vs 관측 산점), `fig_residual_by_verdict.png`(판정별 설명 안 되는 비율), `fig_case.png`(2024-01-25 서울 사례: 분포+그날 값).
- 한글 글꼴: macOS `AppleGothic` 우선, 없으면 `Apple SD Gothic Neo`; 축 음수 기호 깨짐 방지. dataviz 스킬 원칙(단일 축, 얇은 막대, 범례).

- [ ] Step 1: 구현 후 실행 → 9개 파일 존재 확인.
- [ ] Step 2: 그림을 직접 열어 겹침·글자 깨짐 확인, 문제 있으면 고침.

### Task 5: 소논문 형식 PPT

**Files:**
- Create: `uv-health-map/analysis/build_ppt.py` → `presentation/UV_Health_Guide_연구발표.pptx`
- Create: `presentation/발표_대본_메모.md` (슬라이드별 말할 내용 요약, 숫자 출처 표시)

**Interfaces:**
- Consumes: results.json, figures/*.png, 사이트 화면 캡처 2~3장(`presentation/screens/*.png`, 로컬 서버에서 캡처).
- 슬라이드 구성(16장): 1 제목 · 2 목차 · 3 배경(자외선 건강영향, 진료 현황 수치) · 4 선행 검토(WHO UVI·SED, 이상 탐지 Z/IQR, 기상요인과 UV) · 5 연구 목적·질문(RQ1, RQ2) · 6 데이터셋 · 7 조작적 정의·변수 표 · 8 통계 분석 기법(Z-score·IQR·통합 규칙·누수 방지) · 9 머신러닝 기법(RF, 분할, 지표, 중요도, 잔차) · 10 결과1 판정 분포·계절 패턴 · 11 결과2 모형 성능·중요도 · 12 결과3 잔차로 본 이상(설명됨/안 됨) + 사례 · 13 결과4 서비스 구현(사이트 화면 2~3장, 목적과 연결) · 14 고찰(RQ별 답, 의의) · 15 한계·향후 · 16 참고문헌.
- pptx 스킬 지침을 따른다(렌더링 후 이미지로 확인).

- [ ] Step 1: pptx 스킬 읽고 구현, 실행.
- [ ] Step 2: PPT를 이미지로 렌더링해 한 장씩 확인(글 넘침·겹침), 고침.
- [ ] Step 3: 키 누출 검사 0건, 전체 테스트(`python3 -m unittest discover -s tests`) 통과.
