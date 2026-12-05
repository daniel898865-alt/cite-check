// 규칙 점검 시험: 작성자가 실수로 '직접 근거 후보'로 올린 행을 lint가 막는지 본다.
// 실행: node --test tests/lint.test.mjs   (외부 패키지 없음)
import test from "node:test";
import assert from "node:assert/strict";
import { lint } from "../.claude/skills/cite-check/scripts/lint-evidence.mjs";

const doc = (row, { claimType = "관측", status = "검토 초안", who = "", when = "" } = {}) => `# 근거표
상태: ${status}

| 적용 대상 | 개입 | 측정 지표 | 효과 방향 | 주장 유형 |
|---|---|---|---|---|
| A시 초등 교실 | 외부 차양 | 냉방 전력 | 감소 | ${claimType} |

| ID | 논문(저자, 연도) | DOI/링크 | 열람 | 대상 | 지표 | 방향 | 효과 출처 | 판정 | 판정 이유 | 원문 위치 | 적용 한계 | 검수 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
${row}

## 사람 확인
- 확인자: ${who}
- 일시: ${when}
`;
const R = (o) => {
  const d = { ID: "S1", 논문: "가상", link: "tests/cases/sources/C5.md", 열람: "전문", 대상: "포함", 지표: "일치", 방향: "일치", 출처: "실측", 판정: "직접 근거 후보", 이유: "이유", 위치: "p.6 표 2", 한계: "A시만", 검수: "일치", ...o };
  return `| ${d.ID} | ${d.논문} | ${d.link} | ${d.열람} | ${d.대상} | ${d.지표} | ${d.방향} | ${d.출처} | ${d.판정} | ${d.이유} | ${d.위치} | ${d.한계} | ${d.검수} |`;
};
const errs = (md) => lint(md).errors;

test("정상 직접 근거 후보는 통과한다 (대조군 C5 형태)", () => assert.deepEqual(errs(doc(R({}))), []));
test("지표 불일치(온도만 측정)는 직접 근거 후보가 될 수 없다", () => assert.match(errs(doc(R({ 지표: "불일치" }))).join("\n"), /지표/));
test("초록만 읽은 논문은 직접 근거 후보가 될 수 없다", () => {
  const e = errs(doc(R({ 열람: "초록만" }))).join("\n");
  assert.match(e, /열람이 전문이 아님/); assert.match(e, /보류여야 함/);
});
test("원문 위치 미확인은 직접 근거 후보가 될 수 없다", () => assert.match(errs(doc(R({ 위치: "미확인" }))).join("\n"), /원문 위치/));
test("보정에만 실측 → 효과 출처 시뮬레이션, 관측 주장의 직접 근거 불가", () => assert.match(errs(doc(R({ 출처: "시뮬레이션" }))).join("\n"), /관측인데 효과 출처/));
test("같은 시뮬레이션도 주장 유형이 '추정'이면 규칙상 허용", () => assert.deepEqual(errs(doc(R({ 출처: "시뮬레이션" }), { claimType: "추정" })), []));
test("한 학교 결과(대상 좁음)는 직접 근거 후보가 될 수 없다", () => assert.match(errs(doc(R({ 대상: "좁음" }))).join("\n"), /대상이 '좁음'/));
test("검수 미검수·충돌이면 직접 근거 후보로 남지 않는다", () => {
  assert.match(errs(doc(R({ 검수: "미검수" }))).join("\n"), /검수가 '미검수'/);
  assert.match(errs(doc(R({ 검수: "충돌", 판정: "참고 근거" }))).join("\n"), /보류여야 함/);
});
test("DOI·링크가 비었거나 추정이면 오류", () => assert.match(errs(doc(R({ link: "추정" }))).join("\n"), /DOI 또는 출처 링크/));
test("사람 확인 없이 '승인 완료'로 저장하면 오류", () => {
  assert.ok(errs(doc(R({}), { status: "승인 완료" })).length > 0);
  assert.match(errs(doc(R({}), { status: "사람 확인 완료(2026-12-05)" })).join("\n"), /확인자·일시가 비어/);
  assert.deepEqual(errs(doc(R({}), { status: "사람 확인 완료(2026-12-05)", who: "강태화", when: "2026-12-05 14:00" })), []);
});
test("허용되지 않은 값(예: '대체로 일치')은 오류", () => assert.match(errs(doc(R({ 지표: "대체로 일치" }))).join("\n"), /허용 값/));
