# OLFLOW (올플로우)

**공공데이터 기반 올림픽공원 공연 퇴장 혼잡 분산 안내 시스템**
2026년도 한국체육산업개발(주) 공공데이터 활용 경진대회 출품작 (개인 참가, 2026.11)

**[데모 보기: olflow.vercel.app](https://olflow.vercel.app/demo)** · [기획서 PDF](docs/제출/OLFLOW_기획서.pdf) · [분석 요약](analysis/report.md)

![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white) ![pandas](https://img.shields.io/badge/pandas-150458?style=flat-square&logo=pandas&logoColor=white) ![LightGBM](https://img.shields.io/badge/LightGBM-9ACD32?style=flat-square) ![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Leaflet](https://img.shields.io/badge/Leaflet-199900?style=flat-square&logo=leaflet&logoColor=white) ![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

공연이 끝나면 관객 차량이 같은 출구로 몰립니다. 2025년 입출차 기록을 분석해 보니 공연 차량 출차는 예정 종료 약 65분 뒤에 가장 많았습니다(15분당 약 110대). OLFLOW는 기관 입출차 데이터로 출구별 출차량을 예보하고, 그 결과를 세 화면으로 보여 줍니다.

| 현장 안내 화면(사이니지) | 운영 화면(OLFLOW Ops) | 모바일 화면 |
|---|---|---|
| ![안내 화면](web/public/hub/signage.png) | ![운영 화면](web/public/hub/admin.png) | ![모바일 화면](web/public/hub/mobile.png) |
| 로비·광장 대형 화면. 추천 출구, 시간대별 혼잡 흐름, 기다리는 동안 갈 곳을 한국어·영어로 순환 표출 | 운영자가 화면별 안내 출구를 승인·취소하고, 비상 모드로 모든 화면을 "안내 요원의 지시에 따라 주세요"로 전환 | QR 코드로 여는 지도 중심 화면. 길찾기, 출구별 비교, 도보 시간 |

## 주요 결과

- **데이터**: 입출차 2025년 949,180건(정제 후) 사용. 학습은 3~6월 47개 공연 묶음, 표본 외 검증은 7월 12개 묶음
- **예측**: 최대 15분 출차량 오차(MAPE) 22.1%. LightGBM(27.8%)이 더 낫다는 근거가 없어 단순한 기준선(장소별 평균 곡선 × 관객 규모)을 서비스 모형으로 채택
- **출발 분산 모의실험**: 가장 붐비는 30분 구간 차량의 10·20·30%가 30분 늦게 출발하면 최대 출차량이 평균 4.6·7.6·8.1% 감소
- **원본 품질 진단**: 2025년 8·9·12월 자료가 엑셀 행 한도(65,536행)에서 잘린 것으로 추정되어 분석에서 제외

자세한 방법과 한계는 [기획서](docs/제출/OLFLOW_기획서.pdf)와 [분석 요약](analysis/report.md)에 있습니다.

## 사용한 공공데이터

- **한국체육산업개발(주)**: 올림픽공원 입출차정보(전체구역), 차량입출차·공연·날씨 연계 데이터, 공연정보, 영문 공연정보, 실시간 주차현황, 자주 묻는 질문정보, 잔디시설정보, 올림픽공원장미정보
- **타 기관**: 공연예술통합전산망(KOPIS) 공연목록·공연상세, 기상청 단기예보 조회서비스(초단기실황), 서울시 실시간 도시데이터

출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr) · 지도 윤곽 © OpenStreetMap 기여자(ODbL)

## 폴더 구성

```
pipeline/   공공데이터 수집·정제 (문화공공데이터광장, KOPIS)
analysis/   출차 곡선 학습·검증·모의실험, 웹 예보 파일 생성
data/       정제된 소형 데이터 (원본 기록은 저장소에 포함하지 않음)
web/        Next.js 웹 앱 (안내 화면·운영 화면·모바일 화면·시연)
docs/       기획서 원고와 그림·문서 생성 스크립트, 제출본
```

## 실행

### 웹 앱

```bash
cd web
npm install
npm run dev          # http://localhost:3000
```

| 주소 | 화면 |
|---|---|
| `/demo` | 시연: 시간 조절 막대로 세 화면이 함께 바뀜 |
| `/signage?screen=A` | 안내 화면 (공연 시간대가 아니면 대기 화면) |
| `/signage?screen=A&event=20250711-1930-KSPO_DOME&at=15` | 특정 공연·시점의 안내 화면 |
| `/admin` | 운영 화면 |
| `/m` | 모바일 화면 |
| `/about` | 산출 방법·검증·한계 |

예보 파일(`web/public/data`)이 저장소에 포함되어 있어 인증키 없이도 시연이 동작합니다. 실시간 값(주차·공원 인구·날씨)을 보려면 `web/.env.example`을 `web/.env.local`로 복사하고 인증키를 채웁니다.

### 분석 파이프라인 (재현)

```bash
pip install -r requirements.txt
cp .env.example .env                  # 인증키 입력
python pipeline/collect_kcisa.py      # 입출차·연계·공연정보 수집 (호출 제한으로 수 시간 소요)
python pipeline/parse_pages.py
python pipeline/kopis_events.py
python pipeline/build_events.py
python pipeline/static_data.py
python analysis/exit_model.py --export   # web/public/data 예보 파일 생성
python analysis/gate_rank_check.py
```

### 기획서

```bash
python docs/make_figures.py
python docs/build_docx.py     # docs/제출/OLFLOW_기획서.docx (pandoc 필요)
```

## 안전·개인정보

- OLFLOW는 혼잡 분산 안내 도구이며 대피 안내 시스템이 아닙니다. 비상 모드와 통신 단절 시 수치 숨김을 기본으로 갖습니다.
- 관객 정보와 위치는 수집·저장하지 않습니다. 입출차 원본 기록은 저장소에 포함하지 않습니다.
