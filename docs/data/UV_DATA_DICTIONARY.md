# UV 데이터 사전

## 1. 표준 관측 자료 (`data/processed/uv_integrated_daily.csv`)

API 제공자가 달라도 이상 탐지는 이 구조만 받습니다(`public/js/lib/uvObservation.js`). 한 행에는 한 지점, 한 날짜, 한 변수가 들어갑니다.

| 열 | 형식 | 설명 |
|---|---|---|
| date | YYYY-MM-DD | 관측 날짜 (한국 시간 기준 일자) |
| station_id | 문자열 | 관측 지점 코드. 가상 자료는 `TEST-`로 시작합니다. |
| station_name | 문자열 | 관측 지점명 |
| variable | `UV-A` / `UV-B` | 분석 변수 |
| observed_value | 숫자 또는 빈칸 | 실제 관측값. 없는 값은 만들어 내지 않고 빈칸으로 둡니다. |
| unit | 문자열 | 원본 단위 (`J/cm2/10min`, `MED/10min`) |
| source | 문자열 | 자료 출처 API. 가상 자료는 `SYNTHETIC_TEST` |
| collected_at | ISO 시각 | 수집 시각 |
| quality_flag | 아래 표 | 품질 상태 |
| valid_snapshots | 0~5 | 하루 평균에 쓴 유효 시각 수 (실제 자료만) |

### 변수

| variable | 뜻 | 표준 단위 |
|---|---|---|
| UV-A | 자외선A(320~400nm) 10분 관측량의 **한낮(10~14시 정각) 평균** | J/cm2/10min |
| UV-B | 홍반자외선B(280~320nm) 10분 관측량의 **한낮(10~14시 정각) 평균** | MED/10min |

- 원본: 기상청 API허브 `kma_sfctm_uv.php` (10분 관측, 한 번 호출 = 한 시각의 전 지점). 열 정의는 `data/raw/api/kma_uv_obs/help_*.txt`.
- 하루 값: 10·11·12·13·14시 정각 값 5개 중 유효값이 **4개 이상**이면 평균, 아니면 결측(`valid_snapshots` 열에 유효 개수).
- 하루 144번 전부 받으면 호출이 약 43만 회라 현실적이지 않아 한낮 5개 시각으로 정했습니다. 일누적량이 아니라 **한낮 수준**을 나타내는 값입니다.
- UV-A 지수가 -99 이면 UV-A 미측정(2018년 이전)으로 보고 결측 처리합니다. 단위 변환은 하지 않습니다.

두 변수는 단위와 물리적 의미가 달라서 **합치거나 서로 비교하지 않습니다.**

### quality_flag

| 값 | 뜻 | 계산에 사용 |
|---|---|---|
| ok | 정상 | ✔ |
| missing | 빈칸, 결측 코드(-999, -99.9, -9999, -99) | ✘ |
| invalid | 숫자가 아님, 음수, 날짜·지점·변수 오류 | ✘ |
| unit_mismatch | 변수의 표준 단위와 다름 | ✘ |
| duplicate | 같은 지점·변수·날짜에 같은 값이 또 있음 (첫 행만 ok) | ✘ |
| conflict | 같은 지점·변수·날짜에 서로 다른 값이 있음 (모두 제외) | ✘ |

## 2. 이상 탐지 결과 (`uv_anomaly_results.csv`)

| 열 | 설명 |
|---|---|
| date, station_id, station_name, uv_variable, unit | 판정 대상 |
| observed_value | 이 날 관측값 (ok가 아니면 빈칸) |
| historical_mean, historical_std | 과거 기준 평균, 표본 표준편차(n−1) |
| historical_q1, historical_q3 | 과거 기준 1·3사분위수 (선형 보간, type 7) |
| z_score | (관측값 − 평균) ÷ 표준편차 |
| iqr_lower_bound, iqr_upper_bound | Q1 − 1.5×IQR, Q3 + 1.5×IQR |
| z_score_result, iqr_result | `normal` / `high` / `low` / `undetermined` |
| final_result | `normal` / `high` / `low` / `discordant`(방법 간 불일치) / `undetermined`(판정 불가) |
| sample_count | 기준 표본 수 |
| historical_year_count | 표본이 7개 이상인 서로 다른 과거 연도 수 |
| baseline_window_days | 사용한 기준 창 (15, 표본 부족 시 보조 30) |
| baseline_period | 실제로 사용한 날짜 구간과 구간별 표본 수 |
| quality_flag | 대상 관측값의 품질 상태 |
| undetermined_reason | 판정 불가 사유 |
| source | 자료 출처 |

## 3. 그 밖의 결과 파일

| 파일 | 내용 |
|---|---|
| `uv_normal_ranges.csv` | 날짜별 과거 정상 범위(평균, 표준편차, Q1, Q3, IQR 범위, 평균±2σ 범위, 표본 수, 기간) |
| `uv_model_summary.csv` | 지점·변수별 판정 건수, 판정 가능률, 이상 후보 비율, 처음 판정 가능한 날짜 |
| `uv_model_sensitivity.csv` | Z 기준(1.5/2/2.5/3) × IQR 배수(1.5/2/3)별 이상 후보 수 |

## 4. 폴더 규칙

| 폴더 | 내용 |
|---|---|
| `data/raw/api/<출처>/` | API 원본 응답 + 요청 정보(`.meta.json`, 인증키 제거) |
| `data/processed/` | **실제 API 자료로 만든 결과만** |
| `data/test/` | 가상 자료로 만든 알고리즘 검증 결과 (파일명 끝 `_SYNTHETIC_TEST`) |

이전에 내려받은 CSV·ZIP(stash `2b4e71b`, `UV_DATA_RECOVERY/`)는 원본 보존용입니다. 분석에는 쓰지 않습니다.
