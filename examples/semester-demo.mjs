#!/usr/bin/env node
// 저장소 루트에서 실행: node examples/semester-demo.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseCsv, score } from "../eval/score.mjs";

const root = new URL("../", import.meta.url);
const records = new URL("eval/results/v1/", root);
const readRecord = name => readFileSync(new URL(name, records), "utf8");

function replay() {
  console.log("가상 논문 5편으로 만든 예제 근거표를 검사합니다.");
  execFileSync(process.execPath, [
    ".claude/skills/cite-check/scripts/lint-evidence.mjs",
    "examples/guard-test-evidence.md",
  ], { cwd: root, stdio: "inherit" });

  const goldText = readRecord("gold-v1.csv");
  // protocol.md의 해시는 Windows 원본 기준이다. Git은 체크아웃할 때 LF를 사용한다.
  const originalCsv = goldText.replace(/\r?\n/g, "\r\n");
  const digest = createHash("sha256").update(originalCsv).digest("hex");
  if (digest !== "495332f96733c334f6c0c7046845446f38f0aab46c8c02086a5e0476d4886dcf") {
    throw new Error("v1 기준표의 SHA-256이 평가 당시 기록과 다릅니다.");
  }
  const gold = parseCsv(goldText);
  function showScore(label, predictions) {
    const result = score(gold, predictions);
    if (result.problems.length || result.missing.length || predictions.length !== gold.length) {
      throw new Error(`${label}의 판정 또는 사례 수를 확인하세요. ${[...result.problems, ...result.missing].join(", ")}`);
    }
    console.log([
      label, `판정 일치 ${result.exact}/${result.scored}`, `잘못 채택 ${result.misadopted.length}건`,
      `불필요한 보류 ${result.overHold.length}건`, `놓친 유효 근거 ${result.missedValid.length}건`,
    ].join("  ·  "));
  }

  console.log("\n평가 v1 당시 저장한 판정을 같은 기준표로 다시 채점합니다.");
  const baseline = parseCsv(readRecord("A.csv"));
  showScore("일반 Claude", baseline);
  showScore("/cite-check v1", parseCsv(readRecord("B.csv")));

  console.log("\n‘조건부 인용 가능’을 비채택으로 계산하면 일반 Claude의 점수는 어떻게 달라질까요?");
  const conditionalAsReference = baseline.map(row =>
    row.raw === "조건부 인용 가능" ? { ...row, verdict: "참고 근거" } : row);
  showScore("일반 Claude · 조건부 비채택", conditionalAsReference);
  console.log("각 조건은 당시 1회 실행했습니다. 기준표는 가상 18쌍의 설계 정답과 실제 논문 10쌍의 AI 합의로 구성했으며 사람 확정 라벨은 없습니다.");
}

try {
  replay();
} catch (error) {
  console.error(`시연을 중지합니다. ${error.message}`);
  process.exitCode = 1;
}
