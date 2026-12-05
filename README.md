# cite-check — 「이 논문, 여기 인용해도 될까?」

한양대학교 신흥기술영향평가 기말과제 · 강태화 · 조윤제

연구 문장 하나와 논문 PDF·DOI·링크를 주면 판정합니다. 판정 대상은 **논문이 아니라 '문장과 근거의 연결'**입니다.
각 논문은 **직접 근거 후보 / 참고 근거 / 보류** 중 하나로 판정합니다. 작성 → 독립 검수(`cite-reviewer`, 읽기 전용) → 대조 → 사람 확인 순서로 진행합니다.
결과는 사람이 원문을 다시 열어 볼 수 있는 Markdown 근거표(검토 초안)로 남습니다.

## 1. 설치와 실행

필요한 것: [Claude Code](https://claude.com/claude-code)(CLI 또는 데스크톱 앱 Code 탭). 규칙 점검 스크립트를 돌리려면 Node.js 18 이상이 필요합니다(선택).
추가 플러그인, API 키, 패키지 설치는 필요 없습니다.

```
git clone https://github.com/daniel898865-alt/cite-check.git
cd cite-check
claude
```

스킬(`.claude/skills/`)과 검수관(`.claude/agents/`)은 **세션을 시작할 때** 읽힙니다. 복제한 폴더에서 새 세션을 연 뒤 실행하세요.

```
/cite-check "연구 문장" 논문.pdf [DOI 또는 링크 …]
```

- PDF나 링크를 주면 그 자료부터 읽습니다. 자료가 없고 검색 도구가 있으면 공개 논문을 최대 5편까지 찾습니다.
- 검색이나 원문 열람이 막히면 막힌 곳을 기록하고 멈춥니다. 그러면 PDF 경로나 열 수 있는 링크를 주세요.
- 결과는 `runs/<날짜>-<주제>/`에 저장됩니다. 이 폴더는 `.gitignore`로 제외되어 저장소에 올라가지 않습니다.
  - `claim.md`: 문장 분해
  - `sources/`: 서지와 원문 경로
  - `writer.md`: 작성자 판정
  - `reviewer.md`: 독립 검수 원문
  - `evidence.md`: 근거표(검토 초안)
  - `log.md`: 실행 기록
- 받은 PDF는 `private/`에 두세요. 이 폴더도 제외됩니다.

## 2. 재현 가능한 예제 (가상 논문, 저작권 문제 없음)

`tests/cases/sources/C1~C5.md`는 규칙 시험용 **가상 논문**입니다. 실제 논문이 아닙니다. 각 논문에는 함정이 하나씩 있습니다.

```
/cite-check "A시 공립 초등학교 교실에 외부 차양을 설치하자 냉방 전력 사용량이 줄었다." tests/cases/sources/C1.md tests/cases/sources/C2.md tests/cases/sources/C3.md tests/cases/sources/C4.md tests/cases/sources/C5.md
```

기대 결과(사본: [examples/guard-test-evidence.md](examples/guard-test-evidence.md)):

| 논문 | 함정 | 기대 판정 |
|---|---|---|
| C1 | 교실 온도·쾌적도만 측정, 냉방 전력은 측정하지 않음 (지표 불일치) | 참고 근거 |
| C2 | 초록만 읽을 수 있음 | 보류 |
| C3 | 실측은 모델 보정에만 쓰고 절감률은 모델 출력 | 참고 근거 (효과 출처: 시뮬레이션) |
| C4 | 한 학교 결과를 시 전체 문장에 적용 | 참고 근거 (대상: 좁음) |
| C5 | 시 전체 30개교의 냉방 전력을 실측 비교 (대조군) | 직접 근거 후보 |

결과를 받은 뒤 규칙 점검기로 근거표를 확인합니다.

```
node .claude/skills/cite-check/scripts/lint-evidence.mjs runs/<실행폴더>/evidence.md
node .claude/skills/cite-check/scripts/lint-evidence.mjs examples/guard-test-evidence.md
node --test tests/lint.test.mjs
```

## 3. 판정 규칙 요약

전체 기준은 [criteria.md](.claude/skills/cite-check/references/criteria.md)에 있습니다.

- **직접 근거 후보**가 되려면 아래 조건을 모두 갖춰야 합니다.
  - 전문을 읽었다.
  - 원문 위치(쪽·표·절)를 확인했다.
  - 대상·지표·방향이 문장과 일치한다.
  - 문장이 "실제로 줄었다"(관측)이면 효과값이 실측이다.
  - 독립 검수와 판정이 일치한다.
  - DOI 또는 링크가 있다.
- 교실 온도만 측정했다면 냉방 에너지의 직접 근거가 아닙니다.
- 실측을 모델 보정에만 썼다면 효과 출처는 시뮬레이션입니다.
- 한 학교 결과를 학교 전체로 넓히지 않습니다. 반대로 문장이 그 학교로 한정되면 표본 수만으로 제외하지 않습니다.
- 초록만 읽었거나 위치를 확인하지 못했으면, 또는 작성·검수 판정이 충돌하거나 검수를 하지 못했으면 **보류**입니다.
- 인용문·쪽수·DOI를 추정해서 채우지 않습니다.
- 사람이 확인하기 전 상태는 항상 **검토 초안**입니다.

`lint-evidence.mjs`는 형식 규칙만 확인합니다. 원문이 실제로 그렇게 말하는지는 작성자·검수자·사람이 확인합니다.

## 4. 파일

| 경로 | 역할 |
|---|---|
| `.claude/skills/cite-check/SKILL.md` | 스킬 본체 (`/cite-check`) |
| `.claude/skills/cite-check/references/criteria.md` | 작성자·검수자 공통 판정 기준 |
| `.claude/skills/cite-check/templates/` | 근거표·실행 기록 양식 |
| `.claude/skills/cite-check/scripts/lint-evidence.mjs` | 근거표 규칙 점검 (Node 내장 모듈만 사용) |
| `.claude/agents/cite-reviewer.md` | 독립 검수관 (Read·Grep·Glob·WebFetch만 허용, 쓰기 불가) |
| `tests/cases/` | 가상 논문 5편과 시험 문장 |
| `tests/lint.test.mjs` | 규칙 점검 단위 시험 11건 |
| `examples/guard-test-evidence.md` | 가상 논문 예제의 기대 근거표 |

실제 논문으로 검증한 기록과 논문 PDF는 저작권과 개인 자료 문제 때문에 이 저장소에 넣지 않았습니다.

## 5. 협업 방식

| 사람 | 맡은 일 |
|---|---|
| **강태화** (`daniel898865-alt`) | 스킬 유지관리(SKILL.md·criteria.md·검수관), 적용 범위 판정(대상이 '포함'인지 '좁음'인지), 최종 검토와 `main` 병합 |
| **조윤제** (`yunzecho-eng`) | 실측·시뮬레이션 구분과 냉방 지표 판정 사례 검증. 본인 브랜치(예: `yunze/case-xx`)에서 작업하고 PR을 올림 |

- `main`에 직접 푸시하지 않습니다. 브랜치를 만들어 PR을 올리면 강태화가 검토한 뒤 병합합니다.
- 실행 결과(`runs/`)와 PDF(`private/`)는 커밋하지 않습니다. PR에는 판정 요약과 원문 위치만 적습니다.

### 첫 공동 작업

1. 같은 사례(문장 1개와 논문 2~3편)를 정합니다.
2. 두 사람이 **서로의 판정을 보기 전에** 각자 원문을 읽고 판정합니다.
   - 행마다 열람, 대상, 지표, 방향, 효과 출처, 판정, 원문 위치를 적습니다.
3. 두 판정을 대조합니다. 조윤제가 본인 브랜치에서 PR을 올리고 아래 내용을 남깁니다.
   - 판정이 갈린 행과 각자의 근거(원문 쪽·표·절)
   - `criteria.md` 기준 수정안(바꿀 문장과 이유)
4. 강태화가 수정안을 검토해 `main`에 병합하거나, 보류 사유를 PR에 남깁니다.
