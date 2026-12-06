import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lint } from "../.claude/skills/cite-check/scripts/lint-evidence.mjs";

const example = readFileSync(new URL("../examples/guard-test-evidence.md", import.meta.url), "utf8");
const C5 = "| S5 | 가상 C5 (30개교 비교) | tests/cases/sources/C5.md | 전문 | 포함 | 일치 | 일치 | 실측 | 직접 근거 후보 |";
const C5_REVIEW = "| S5 | 직접 근거 후보 | 직접 근거 후보 | 일치 | p.6 표 2 |";
const changeC5 = (before, after) => {
  assert.ok(C5.includes(before));
  return example.replace(C5, C5.replace(before, after));
};
const errs = text => lint(text).errors.join("\n");

test("공유 예제는 기대한 다섯 판정을 통과한다", () => {
  const { errors, rows } = lint(example);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map(row => row.판정), ["참고 근거", "보류", "참고 근거", "참고 근거", "직접 근거 후보"]);
});

const invalid = [
  ["직접 근거에서 지표가 다름", changeC5("| 포함 | 일치 |", "| 포함 | 불일치 |"), /지표/],
  ["직접 근거에서 대상이 좁음", changeC5("| 포함 |", "| 좁음 |"), /대상/],
  ["직접 근거에서 초록만 읽음", changeC5("| 전문 |", "| 초록만 |"), /열람.*보류/],
  ["관측 주장의 효과가 시뮬레이션", changeC5("| 실측 |", "| 시뮬레이션 |"), /관측.*실측/],
  ["직접 근거에서 방향 값이 잘못됨", changeC5("| 일치 | 실측 |", "| 대체로 일치 | 실측 |"), /방향.*허용 값/],
  ["직접 근거에서 DOI 공란·추정", changeC5("tests/cases/sources/C5.md", "추정"), /DOI\/링크/],
  ["직접 근거에서 DOI 자리에 설명만 적음", changeC5("tests/cases/sources/C5.md", "출처 있음"), /DOI\/링크/],
  ["직접 근거에서 로컬 파일이 없음", changeC5("tests/cases/sources/C5.md", "tests/cases/sources/missing.md"), /로컬/],
  ["참고 근거에서 원문 위치가 미확인", example.replace("| p.3, p.5 표 3, p.6 |", "| 미확인 |"), /S4.*원문 위치/],
  ["직접 근거에서 원문 위치 자리가 설명뿐임", example.replace("| p.3 2.1–2.3, p.6 표 2 |", "| 위치 있음 |"), /S5.*원문 위치/],
  ["판정 충돌을 참고 근거로 남김", example.replace("| 남향 48실 | 일치 |", "| 남향 48실 | 충돌 |").replace("| S1 | 참고 근거 | 참고 근거 | 일치 | — |", "| S1 | 참고 근거 | 보류 | 충돌 | p.3 |"), /S1.*최종 보류/],
  ["검수 대조에서 직접 근거 행을 누락", example.replace(C5_REVIEW, ""), /S5.*대조 행이 없음/],
  ["검수 결과와 근거표가 다름", example.replace(C5_REVIEW, "| S5 | 직접 근거 후보 | — | 미검수 | p.6 |"), /S5.*결과가 일치/],
  ["검수 대조에서 동일 ID가 두 번 나옴", example.replace(C5_REVIEW, C5_REVIEW + "\n" + C5_REVIEW), /중복된 ID S5/],
  ["사람 결정 없이 확인자와 일시만 입력", example.replace("**검토 초안** (사람 확인 전)", "**사람 확인 완료(2026-12-05)**").replace("- 확인자:", "- 확인자: 검토자").replace("- 일시:", "- 일시: 2026-12-05"), /확인 행·결정/],
  ["임의로 최종 확정 표시", example.replace("**검토 초안** (사람 확인 전)", "**확정**"), /상태는 .*검토 초안/],
];
for (const [name, text, pattern] of invalid) {
  test(name, () => assert.match(errs(text), pattern));
}

test("시뮬레이션은 추정 주장의 직접 근거 후보가 될 수 있다", () => {
  assert.deepEqual(lint(changeC5("| 실측 |", "| 시뮬레이션 |").replace("| 감소 | 관측 |", "| 감소 | 추정 |")).errors, []);
});

test("보류된 열람 실패는 원문 링크를 지어내지 않아도 된다", () => {
  const report = example.replace("| tests/cases/sources/C2.md | 초록만 |", "| 미확인 | 열람 실패 |");
  assert.deepEqual(lint(report).errors, []);
});

test("충돌한 행은 최종 보류와 확인할 위치를 기록할 수 있다", () => {
  const report = example.replace("| 남향 48실 | 일치 |", "| 남향 48실 | 충돌 |")
    .replace("| 미확인 | 실측 | 참고 근거 |", "| 미확인 | 실측 | 보류 |")
    .replace("| S1 | 참고 근거 | 참고 근거 | 일치 | — |", "| S1 | 참고 근거 | 보류 | 충돌 | p.3 |");
  assert.deepEqual(lint(report).errors, []);
});

test("사람 확인은 확인 행과 결정을 포함할 수 있다", () => {
  const report = example.replace("**검토 초안** (사람 확인 전)", "**사람 확인 완료(2026-12-05)**")
    .replace("- 확인자:", "- 확인자: 검토자").replace("- 일시:", "- 일시: 2026-12-05")
    .replace("- 원문을 다시 열어 본 행:", "- 원문을 다시 열어 본 행: S5")
    .replace("- 결정(행별 채택/보류/제외와 이유):", "- 결정(행별 채택/보류/제외와 이유): S5 채택, 대조군과 실측 확인");
  assert.deepEqual(lint(report).errors, []);
});

test("Markdown 링크, 절 제목, 이스케이프된 구분자를 읽는다", () => {
  const report = changeC5("tests/cases/sources/C5.md", "[원문](tests/cases/sources/C5.md)")
    .replace("| p.3 2.1–2.3, p.6 표 2 |", "| § Methods |")
    .replace("| A시 외·중고교 미확인", "| A시 외 \\| 중고교 미확인");
  assert.deepEqual(lint(report).errors, []);
});

// 실제 실행 근거표에서 찾은 오탐을 막는 회귀 시험 (runs/261205-demo S1, classroom-shading-2 S2, compare B1 S3)
const C1_EFFECT = "| 전문 | 포함 | 불일치 | 미확인 | 실측 | 참고 근거 |";
const C4_EFFECT = "| 전문 | 좁음 | 일치 | 일치 | 실측 | 참고 근거 |";
const S1_REVIEW = "| S1 | 참고 근거 | 참고 근거 | 일치 | — |";

test("지표 불일치로 문장 지표의 효과값이 없으면 효과 출처 미확인이어도 참고 근거로 남는다", () => {
  assert.ok(example.includes(C1_EFFECT));
  assert.deepEqual(lint(example.replace(C1_EFFECT, "| 전문 | 포함 | 불일치 | 미확인 | 미확인 | 참고 근거 |")).errors, []);
});

test("지표가 일치하는데 효과 출처가 미확인이면 참고 근거로 남길 수 없다", () => {
  assert.ok(example.includes(C4_EFFECT));
  assert.match(errs(example.replace(C4_EFFECT, "| 전문 | 좁음 | 일치 | 일치 | 미확인 | 참고 근거 |")), /S4.*미확인이면 보류/);
});

test("대조표 판정 칸 뒤의 괄호 메모는 허용한다", () => {
  assert.ok(example.includes(S1_REVIEW));
  assert.deepEqual(lint(example.replace(S1_REVIEW, "| S1 | 참고 근거 (지표 불일치) | 참고 근거（검수） | 일치 | — |")).errors, []);
});

test("대조표 판정 칸이 허용 판정으로 시작하지 않으면 오류다", () => {
  assert.match(errs(example.replace(S1_REVIEW, "| S1 | 대체로 참고 근거 | 참고 근거 | 일치 | — |")), /S1.*결과가 일치/);
});

// v2: 관찰(연관)·제외·영문 표
const CLAIM_ROW = /\| A시 공립 초등학교 교실\(시 전체\) \| 외부 차양 설치 \| 냉방 전력 사용량 \| 감소 \| 관측 \|/;
const asClaimType = (text, type) => text.replace(CLAIM_ROW, m => m.replace("| 관측 |", "| " + type + " |"));

test("v2: 연관 주장에는 관찰 연구가 직접 근거 후보가 될 수 있다", () => {
  assert.match(example, CLAIM_ROW);
  assert.deepEqual(lint(asClaimType(changeC5("| 실측 |", "| 관찰 |"), "연관")).errors, []);
});

test("v2: 관측(인과) 주장에 관찰 연구를 직접 근거로 두면 오류", () => {
  assert.match(errs(changeC5("| 실측 |", "| 관찰 |")), /S5.*관측.*관찰/);
});

test("v2: 철회·무관 논문은 '제외'로 남길 수 있고 열람·위치를 묻지 않는다", () => {
  const S2_ROW = example.split(/\r?\n/).find(line => line.startsWith("| S2 |"));
  const S2_REVIEW = example.split(/\r?\n/).find(line => line.startsWith("| S2 |") && !line.includes("tests/cases"));
  const excluded = S2_ROW.replace(/\| 보류 \|/, "| 제외 |").replace("초록의", "철회 고지 확인. 초록의");
  const text = example.replace(S2_ROW, excluded).replace(S2_REVIEW, "| S2 | 제외 | 제외 | 일치 | — |");
  assert.deepEqual(lint(text).errors, []);
});

test("v2: '제외'도 판정 이유는 비울 수 없다", () => {
  const S2_ROW = example.split(/\r?\n/).find(line => line.startsWith("| S2 |"));
  const S2_REVIEW = example.split(/\r?\n/).find(line => line.startsWith("| S2 |") && !line.includes("tests/cases"));
  const cellsOf = S2_ROW.split("|");
  cellsOf[9] = " 제외 "; cellsOf[10] = " ";
  const text = example.replace(S2_ROW, cellsOf.join("|")).replace(S2_REVIEW, "| S2 | 제외 | 제외 | 일치 | — |");
  assert.match(errs(text), /S2.*판정 이유가 비어/);
});

const EN = `# Evidence report

Status: **Review draft**

## Claim

| Target | Intervention | Outcome measure | Direction of effect | Claim type |
|---|---|---|---|---|
| Classrooms in City A | External shading | Cooling electricity | Decrease | Observed |

## Evidence table

| ID | Source (authors, year) | DOI/Link | Access | Scope | Outcome | Direction | Effect source | Verdict | Reason | Source location | Limits | Review |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| S1 | Fictional C5 | tests/cases/sources/C5.md | Full text | Covered | Match | Match | Measured | Direct evidence candidate | Metered cooling electricity, 12% lower | p.6 Table 2 | City A only | Agree |
| S2 | Fictional C1 | tests/cases/sources/C1.md | Full text | Covered | Mismatch | Unverified | Unverified | Background evidence | Only indoor temperature was measured | p.3 §2.2 | — | Agree |

## Writer-reviewer reconciliation

| ID | Writer verdict | Reviewer verdict | Result | Where to look |
|---|---|---|---|---|
| S1 | Direct evidence candidate | Direct evidence candidate | Agree | p.6 Table 2 |
| S2 | Background evidence | Background evidence | Agree | p.3 |

## Human check
- Checker:
- Date:
- Rows re-opened:
- Decision:
`;

test("v2: 영문 근거표도 같은 규칙으로 통과한다", () => {
  assert.deepEqual(lint(EN).errors, []);
});

test("v2: 영문 근거표에서도 관측 주장의 시뮬레이션 직접 근거를 막는다", () => {
  assert.match(lint(EN.replace("| Match | Measured | Direct", "| Match | Simulation | Direct")).errors.join("\n"), /S1.*관측/);
});

test("빠른 선별: 참고 근거·보류 행을 미검수로 두고 직접 근거만 검수한 근거표는 통과한다", () => {
  const lines = example.split(/\r?\n/);
  let text = example;
  for (const id of ["S1", "S3", "S4", "S2"]) {
    const review = lines.find(line => line.startsWith(`| ${id} |`) && !line.includes("tests/cases"));
    const evidence = lines.find(line => line.startsWith(`| ${id} |`) && line.includes("tests/cases"));
    const writer = review.split("|")[2].trim();
    text = text.replace(review, `| ${id} | ${writer} | — | 미검수 | 미확인 |`).replace(evidence, evidence.replace(/\| 일치 \|\s*$/, "| 미검수 |"));
  }
  assert.deepEqual(lint(text).errors, []);
});

test("빠른 선별이라도 직접 근거 후보를 미검수로 두면 보류로 내려야 한다", () => {
  const review = example.split(/\r?\n/).find(line => line.startsWith("| S5 |") && !line.includes("tests/cases"));
  const text = example.replace(review, "| S5 | 직접 근거 후보 | — | 미검수 | 미확인 |").replace(/(\| p\.3 2\.1–2\.3, p\.6 표 2 \| [^|]*\|) 일치 \|/, "$1 미검수 |");
  assert.match(lint(text).errors.join("\n"), /S5/);
});
