# Cite Check · 이 논문, 여기 인용해도 될까?

[English README](README.md) · [근거표 예시](examples/guard-test-evidence.md) · [판정 기준](.claude/skills/cite-check/references/criteria.md) · [기말 발표와 오프라인 시연](docs/presentation/README.md)

**연구 문장 한 줄을 주면 논문 원문 어디까지가 그 주장을 뒷받침하는지 확인합니다.** 교실 온도만 낮아진 연구를 ‘냉방 전력이 줄었다’는 문장에 붙이면, 측정 지표가 달라 **참고 근거**로 표시합니다. 읽기 전용 검수관이 작성자의 판단을 보지 않고 같은 원문을 확인합니다. 결과에는 판정·이유·원문 위치가 남습니다.

## 처음 실행

[Claude Code](https://claude.com/claude-code)와 Git이 필요합니다. 근거표 검사에만 Node.js 18 이상을 사용합니다. 추가 플러그인이나 패키지 없이 예제를 실행할 수 있습니다.

```sh
git clone https://github.com/daniel898865-alt/cite-check.git
cd cite-check
claude
```

데스크톱 앱에서는 **Code** 탭에서 복제한 **cite-check** 폴더를 연 뒤 새 세션을 시작하세요. 비공개 상태에서는 저장소 접근 권한이 있는 GitHub 계정으로 복제합니다. 아래 명령은 Claude Code 입력칸에 붙여 넣으세요.

```text
/cite-check --demo
```

가상 논문 5편이 자동으로 선택됩니다. 검수관 실행이 정상이라면 **직접 근거 후보 1건, 참고 근거 3건, 보류 1건**을 기대합니다. 새로 생성된 `runs/`의 근거표와 [기대 결과](examples/guard-test-evidence.md)를 비교해 보세요.

### 플러그인으로 설치(다른 프로젝트에서도 쓰기)

Claude Code 입력칸에서 실행합니다.

```text
/plugin marketplace add daniel898865-alt/cite-check
/plugin install cite-check@cite-check
```

자기 프로젝트에서 새 세션을 열고 `/cite-check:cite-check --demo`로 확인합니다. 스킬과 읽기 전용 검수관(`cite-check:cite-reviewer`)이 함께 설치되고, 근거표는 연 프로젝트의 `runs/`에 저장됩니다. 저장소가 비공개인 동안에는 접근 권한이 있는 계정으로 Git 로그인이 되어 있어야 합니다(HTTPS: `gh auth login` 후 `gh auth setup-git`). 이 저장소를 복제해 그 안에서 쓰면 플러그인은 필요 없습니다.

## 내 논문으로 실행

공백이 있는 파일 경로는 따옴표에 넣습니다. PDF, Markdown, TXT, DOI, URL을 입력할 수 있습니다.

```text
/cite-check "이 학교의 실험 교실 2실 비교에서 외부 차양을 설치한 교실의 냉방 전력 사용량이 낮았다." "private/내 논문.pdf"
```

- **원고 통째로:** `/cite-check --manuscript <원고.docx|.md|.tex> [--bib refs.bib]`
  - Word(.docx) 원고를 그대로 넣을 수 있습니다. 제목 스타일, 참고문헌 자동 번호, Zotero·EndNote 인용 필드의 보이는 글자를 읽습니다.
  - 인용이 달린 문장을 자동으로 뽑습니다. 인용 형식은 `[@key]`·`\cite{}`·`[1]`·`(저자, 연도)`를 지원합니다.
  - 모든 DOI를 Crossref로 확인합니다: 실제로 있는지, 제목·저자·연도가 맞는지, **철회됐는지**.
  - 그다음 빠른 선별로 일괄 점검합니다.
  - 실제 논문 2편, 철회 논문 1편, 존재하지 않는 DOI 1개를 인용한 [예제 원고](examples/manuscript-sample.md)로 해 볼 수 있습니다.
  - 서지 확인만 따로 돌릴 수도 있습니다: `node .claude/skills/cite-check/scripts/check-refs.mjs refs.bib`
- **빠른 선별:** `--quick`을 붙이면 직접 근거 후보와 판단이 어려운 보류만 독립 검수합니다. 어차피 인용하지 않을 행은 검수를 생략해 시간과 사용량을 줄입니다.
- **여러 인용을 한 번에:** [일괄 입력 양식](.claude/skills/cite-check/templates/batch-input.md)에 문장과 원문을 표로 적고 `/cite-check --batch <파일>`로 실행합니다. 문장마다 검수된 근거표가 생기고, `summary.md`에 근거가 없는 문장·보류·철회 논문이 맨 위에 모입니다.
- **분야 무관·한영 지원:** 대상·지표·방향·수치와 연구 설계(실측·관찰·시뮬레이션)를 문장의 주장 유형(관측·연관·추정)과 대조합니다. 인과 주장에는 실측, 연관 주장에는 관찰 연구까지, 추정에는 모델 값까지 허용합니다. 철회 논문은 `제외`합니다. 영어로 요청하면 [영문 근거표](.claude/skills/cite-check/templates/evidence-table.en.md)를 씁니다.
- **인용문 대조:** 근거표의 따옴표 안 글은 원문에 글자 그대로 있어야 합니다. `node .claude/skills/cite-check/scripts/verify-quotes.mjs runs/<폴더>/evidence.md`가 원문과 대조해, 요약을 인용처럼 쓴 곳을 찾아냅니다.
- **보고서 내보내기:** `node .claude/skills/cite-check/scripts/export-report.mjs runs/<폴더> --out report.html`(또는 `report.docx`)로 근거표를 지도교수·공동저자에게 보낼 HTML·Word 파일로 만듭니다. 일괄·원고 점검 폴더를 주면 모든 문장을 한 보고서에 모읍니다.
- 문장만 주고 검색 기능을 쓸 수 있다면 공개된 논문을 최대 5편까지 찾아봅니다. 원문에 접근하지 못한 자료는 보류하고, 진행에 필요한 원문을 요청합니다.
- `runs/<날짜>-<주제>/evidence.md`에 근거표가 남습니다. 같은 폴더에 출처, 작성자 판정, 독립 검수 기록을 저장합니다. 받은 PDF는 `private/`에 넣고 두 폴더 모두 Git 커밋에서 제외합니다.
- **직접 근거 후보**는 사람이 최종 인용을 판단할 자료, **참고 근거**는 대상·지표·범위가 일부 다른 자료, **보류**는 원문 또는 판단 근거를 더 확인할 자료, **제외**는 철회되었거나 문장과 무관한 자료입니다.
- `/cite-check`가 목록에 없거나 검수관을 실행하지 못하면 복제한 저장소 루트를 열고 새 세션을 시작합니다. Node.js가 없으면 [판정 기준의 수작업 점검표](.claude/skills/cite-check/references/criteria.md)를 사용합니다.

아래 명령으로 예제 근거표와 검사기 시험을 실행할 수 있습니다.

```sh
node .claude/skills/cite-check/scripts/lint-evidence.mjs examples/guard-test-evidence.md
node --test tests/*.test.mjs
```

검사기는 표의 판정·대조·사람 확인 기록과 로컬 파일 경로를 점검합니다. 논문 내용과 외부 링크는 원문을 열어 확인하세요.

## 협업과 기여

한양대학교 신흥기술영향평가 기말과제 · 강태화 · 조윤제

| 작업자 | 역할 |
| --- | --- |
| 강태화 (`daniel898865-alt`) | 스킬 유지관리, 적용 범위 판정, PR 검토와 `main` 병합 |
| 조윤제 (`yunzecho-eng`) | 실측·시뮬레이션 및 냉방 지표 판정 사례 검증, 본인 브랜치에서 PR 작성 |

팀 검증에서는 같은 문장과 논문을 각자 먼저 읽고 판정합니다. 결과를 대조한 뒤 판정이 갈린 행, 원문 위치, 판단 이유와 기준 수정안을 PR에 남깁니다. 외부 기여자는 가상 또는 공유 가능한 사례의 입력, 기대 판정과 실제 판정, Claude Code 버전을 함께 알려 주세요. 원본 PDF, `private/`와 `runs/`는 올리지 않습니다.

이슈는 [판정 이견](.github/ISSUE_TEMPLATE/verdict-disagreement.md)과 [새 판정 사례](.github/ISSUE_TEMPLATE/new-case.md) 양식을 씁니다. 이슈가 시험과 기준 변경으로 이어지는 과정은 [개선 절차](docs/improvement-loop.md)에 있습니다.

## 라이선스

[MIT](LICENSE) © 2026 강태화, 조윤제. `eval/real/`에서 참조하는 실제 논문은 저장소에 포함하지 않으며, 각 논문의 라이선스는 DOI에서 확인합니다.
