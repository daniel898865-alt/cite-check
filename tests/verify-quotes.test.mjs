// 인용문 대조 시험. 실행: node --test tests/verify-quotes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractQuotes, normalize, matchQuote, verifyEvidence, readSourceText } from "../.claude/skills/cite-check/scripts/verify-quotes.mjs";

const C4 = readFileSync(new URL("../tests/cases/sources/C4.md", import.meta.url), "utf8");
const example = readFileSync(new URL("../examples/guard-test-evidence.md", import.meta.url), "utf8");

test("인용문 추출: 곧은·굽은 따옴표와 「」, 짧은 용어는 건너뛴다", () => {
  assert.deepEqual(extractQuotes(`원문 "냉방기 전력은 측정하지 않았다"(p.3), “설치 후 15% 감소”, 「단일 학교 결과로」, "포함"`),
    ["냉방기 전력은 측정하지 않았다", "설치 후 15% 감소", "단일 학교 결과로"]);
});

test("정규화: 대소문자·공백·줄바꿈 하이픈·쪽 표시·대시 모양을 무시한다", () => {
  assert.equal(normalize("Thermal  Com-\nfort [p.3] — “OK”"), normalize("thermal comfort - \"ok\""));
});

test("그대로 옮긴 인용은 일치", () => {
  assert.equal(matchQuote("냉방도일당 냉방 전력은 설치 후 15% 감소", C4).result, "일치");
});

test("수치를 바꾼 인용은 불일치로 잡고 원문에 없는 부분을 알려 준다", () => {
  const r = matchQuote("냉방도일당 냉방 전력은 설치 후 25% 감소", C4);
  assert.equal(r.result, "불일치");
  assert.match(r.missing, /25%/);
  assert.match(r.nearest, /15%/);
});

test("생략 부호(… 또는 ...)로 나눈 조각은 순서대로 모두 있어야 일치", () => {
  assert.equal(matchQuote("단일 학교 결과로 … 일반화하기 어렵다", C4).result, "일치(생략 부호 구간)");
  assert.equal(matchQuote("단일 학교 결과로... 일반화하기 어렵다", C4).result, "일치(생략 부호 구간)");
  assert.equal(matchQuote("일반화하기 어렵다 … 단일 학교 결과로", C4).result, "불일치");
});

test("예제 근거표의 인용문은 원문(가상 논문)과 모두 일치한다", () => {
  const results = verifyEvidence(example);
  assert.ok(results.length >= 2);
  assert.deepEqual(results.filter(r => r.result !== "일치"), []);
});

test("근거표 인용을 원문과 다르게 고치면 불일치로 잡는다", () => {
  const altered = example.replace("냉방기 전력은 측정하지 않았다", "냉방기 전력은 측정하지 않았다고 한다");
  const results = verifyEvidence(altered);
  assert.equal(results.find(r => r.id === "S1").result, "불일치");
});

test("PDF는 텍스트가 없으면 대조 불가, 실행 폴더 sources/<ID>.txt가 있으면 그것으로 대조", () => {
  assert.match(readSourceText("private/none.pdf").error, /PDF는 자동 대조 불가/);
  const run = mkdtempSync(join(tmpdir(), "cite-run-"));
  mkdirSync(join(run, "sources"));
  writeFileSync(join(run, "sources", "S9.md"), "- 원문 파일: `private/missing paper.pdf`\n");
  const row = example.split(/\r?\n/).find(line => line.startsWith("| S1 |"));
  const evidence = example.replace(row, row.replace("| S1 |", "| S9 |").replace("tests/cases/sources/C1.md", "10.1234/demo.doi"))
    .replace(/\| S1 \| 참고 근거 \| 참고 근거 \|/, "| S9 | 참고 근거 | 참고 근거 |");
  assert.equal(verifyEvidence(evidence, { runDir: run }).find(r => r.id === "S9").result, "대조 불가");
  writeFileSync(join(run, "sources", "S9.txt"), "2.2 측정 ... 냉방기 전력은 측정하지 않았다. 교실별 냉방 설정온도는 ...");
  assert.equal(verifyEvidence(evidence, { runDir: run }).find(r => r.id === "S9").result, "일치");
});
