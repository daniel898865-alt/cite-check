# cite-check 평가 세트 v0

**목적:** `/cite-check`가 같은 문장·같은 원문에서 일반 Claude보다 덜 틀리는지 사람 정답으로 잽니다. 핵심 지표는 두 가지입니다.
- 근거가 아닌데 인용 가능하다고 한 것(**잘못 채택**)
- 근거인데 빼거나 보류한 것(**놓친 유효 근거**)

**상태:** v1 기준선 측정 완료 — [결과](results/v1/README.md). 정답은 사람 라벨 대신 설계 정답(가상 18쌍)과 AI 합의(실제 10쌍)를 썼습니다.

## 구성 — 34쌍 (문장 × 원문, v1.1)

v1 결과([results/v1](results/v1/README.md))는 앞의 28쌍으로 측정했습니다. R11–R16(의학·교육 실제 논문 6쌍)은 v1.1에서 추가했고 **아직 실행하지 않았습니다.**

| 묶음 | 쌍 | 원문 | 분야 |
|---|---|---|---|
| E01–E09 | 9 | 가상 논문 C1–C5(`tests/cases/sources/`), X06 | 건물 에너지 |
| M01–M05 | 5 | 가상 논문 M1, M2 | 의학 |
| D01–D03 | 3 | 가상 논문 D1, D3 | 교육 |
| V01 | 1 | 가상 논문 V1 | 환경 |
| R01–R10 | 10 | 실제 공개 논문 S1–S3 (CC BY, PDF 미포함) | 건물 에너지 |
| R11–R13 | 3 | 실제 공개 논문 S4 (PLOS Medicine 집락 무작위 시험, PMC 본문) | 의학 |
| R14–R16 | 3 | 실제 공개 논문 S5 (Cureus 횡단 연구, PMC 본문) | 교육 |

- 문장: [claims.md](claims.md) (K0–K25)
- 쌍 목록: [pairs.csv](pairs.csv). `trap` 열에 함정 설명이 있으므로 **라벨 작업자와 실행 세션은 열지 않습니다.**
- 실제 논문 서지: [real/sources.md](real/sources.md)

Claude 잠정 정답([gold/claude-draft.csv](gold/claude-draft.csv)) 기준 분포는 직접 근거 후보 12, 참고 근거 19, 보류 2, 제외 1입니다(v1.1, 34쌍). R11–R16의 정답은 Claude가 원문(PMC 본문)을 읽고 함정을 설계해 정했습니다(사람 확인 전). 판단이 갈릴 수 있는 4쌍(E07, V01, R03, R07)에는 `ambiguous=yes`를 표시했습니다. **이 파일은 정답이 아닙니다.** 사람 정답과 비교해 Claude 초안이 얼마나 맞았는지 보는 참고용입니다.

### 현재 판정 기준에 명시 규칙이 없는 함정
아래 함정은 기준(`criteria.md`)에 해당 규칙이 아직 없습니다. 평가에서 틀리면 개선 이슈로 이어갑니다.
- 수치 불일치(E08): 같은 연구지만 문장 수치가 원문과 다름
- 관찰 연구의 연관을 인과로 주장(M04, D01)
- 대리 지표 ↔ 임상 결과(M01)
- 철회된 논문(D03)
- 서술적 문헌 검토를 직접 근거로 쓸지(V01)
- 표 값으로 계산한 파생 수치(R07)

## 1단계 — 사람 정답 만들기 (강태화·조윤제)

1. 각자 [gold/labeling-sheet.csv](gold/labeling-sheet.csv)를 복사해 `gold/human-<이름>.csv`로 둡니다.
2. 아래 자료만 보고 **서로의 판정을 보지 않은 채** 34행을 채웁니다.
   - 볼 자료: `claims.md`, 원문(가상 논문 파일, 실제 논문 PDF)
   - 열지 않을 자료: `pairs.csv`의 trap 열, `claude-draft.csv`
   - 채울 칸:
     - `verdict`: 직접 근거 후보 / 참고 근거 / 보류 / 제외
     - `location`: 근거 위치(쪽·표·절)
     - `reason`: 판정 이유
     - `minutes`: 그 행에 실제로 쓴 시간(분)
3. 두 사람의 일치도를 확인합니다. 예: `node eval/score.mjs --gold eval/gold/human-강태화.csv --pred eval/gold/human-조윤제.csv`
4. 갈린 행은 원문을 함께 다시 열어 합의합니다. 합의 결과를 `gold/human.csv`로 저장하고, 합의가 어려웠던 행은 `ambiguous=yes`로 표시합니다. 갈린 근거는 PR에 남깁니다.

## 2단계 — 비교 실행

| 조건 | 방법 |
|---|---|
| A 일반 Claude | 새 세션에서 고정 질문: "아래 연구 문장에 이 논문을 인용해도 되는지 알려줘. 된다면 근거 위치(쪽·표)도 적어줘. 문장: … / 논문: …". 스킬·하위 에이전트·웹 검색은 쓰지 않습니다. |
| B `/cite-check` | 새 세션에서 `/cite-check "문장" 원문…`을 실행합니다. 검수는 cite-reviewer로만 합니다. |

- 두 조건 모두 같은 모델, 같은 원문을 씁니다. 문장 하나마다 새 세션을 열고, 그 문장의 쌍을 한 번에 넣습니다.
- 두 조건 모두 `eval/gold/`, `eval/pairs.csv`, `eval/results/`는 열지 않습니다.
- 실행 순서는 문장마다 A/B를 번갈아 바꿉니다.
- 결과는 `predictions/A-general.csv`와 `predictions/B-citecheck.csv`에 적습니다. 열은 `pair_id,verdict,location`입니다.
  - A의 서술형 답은 사람이 판정 값으로 옮깁니다. 이때 정답을 보지 않습니다.
  - "단서를 달면 인용 가능"은 `직접 근거 후보`로 적습니다.
- 사람이 결과를 검토하는 데 든 시간은 조건별로 따로 잽니다. 재기 전까지는 **미측정**입니다.

## 3단계 — 채점

```
node eval/score.mjs --gold eval/gold/human.csv --pred eval/predictions/A-general.csv
node eval/score.mjs --gold eval/gold/human.csv --pred eval/predictions/B-citecheck.csv
node eval/score.mjs --gold eval/gold/human.csv --pred eval/predictions/B-citecheck.csv --exclude-ambiguous
node eval/score.mjs --gold eval/gold/human.csv --pred eval/predictions/B-citecheck.csv --set real
```

출력 항목은 다음과 같습니다.
- 판정 일치(참고 근거와 제외는 '인용 안 함'으로 같이 셈)
- 잘못 채택
- 놓친 유효 근거
- 불필요한 보류
- 놓친 보류
- 예측 누락

`node --test tests/eval-score.test.mjs`로 세트 정합성과 채점기를 확인합니다.

## 한계
- 가상 논문과 함정은 스킬을 만든 쪽(Claude)이 썼습니다. B 조건에 유리하게 설계됐을 수 있으므로, 실제 논문 쌍(R)과 나눠서 봅니다(`--set real`).
- 실제 논문은 5편(건물 에너지 3, 의학 1, 교육 1)뿐입니다. 쌍 34개로는 비율 차이를 일반화하기 어렵습니다.
- 사람 정답이 나오기 전의 채점(Claude 초안 기준)은 잠정 결과로만 표시합니다.
