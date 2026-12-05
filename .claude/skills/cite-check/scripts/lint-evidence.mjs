#!/usr/bin/env node
// cite-check 근거표 규칙 점검. 외부 패키지 없음. 사용: node lint-evidence.mjs <evidence.md> [...]
// 직접 근거 후보가 기준을 빠짐없이 갖췄는지, 상태가 사람 확인 전 '검토 초안'인지 본다.
// 의미 판단(원문이 실제로 그렇게 말하는가)은 하지 않는다. 그건 작성자·검수자·사람의 몫이다.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const COLS = ["ID", "논문(저자, 연도)", "DOI/링크", "열람", "대상", "지표", "방향", "효과 출처", "판정", "판정 이유", "원문 위치", "적용 한계", "검수"];
const ALLOWED = {
  "열람": ["전문", "초록만", "열람 실패"],
  "대상": ["포함", "좁음", "다름", "미확인"],
  "지표": ["일치", "불일치", "미확인"],
  "방향": ["일치", "반대", "혼합", "미확인"],
  "효과 출처": ["실측", "시뮬레이션", "혼합", "미확인"],
  "판정": ["직접 근거 후보", "참고 근거", "보류"],
  "검수": ["일치", "충돌", "미검수"],
};
const EMPTYISH = /^(|-|—|미확인|추정|\?|n\/a|없음)$/i;

const cells = line => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());

export function lint(text) {
  const errors = [];
  const lines = text.split(/\r?\n/);

  // 주장 유형
  let claimType = null;
  const hi = lines.findIndex(l => /\|\s*적용 대상\s*\|/.test(l) && /주장 유형/.test(l));
  if (hi >= 0 && lines[hi + 2]) {
    const h = cells(lines[hi]), v = cells(lines[hi + 2]);
    claimType = (v[h.indexOf("주장 유형")] || "").replace(/\*/g, "");
  }
  if (claimType !== "관측" && claimType !== "추정") errors.push(`문장 표의 '주장 유형'은 관측 또는 추정 중 하나여야 함 (현재: "${claimType ?? "없음"}")`);

  // 근거표
  const ti = lines.findIndex(l => l.trim().startsWith("|") && cells(l)[0] === "ID" && cells(l).includes("판정 이유"));
  if (ti < 0) return { errors: ["근거표 머리행(ID … 판정 이유 …)을 찾지 못함"], rows: [] };
  const head = cells(lines[ti]);
  for (const c of COLS) if (!head.includes(c)) errors.push(`근거표에 '${c}' 열이 없음`);
  const rows = [];
  for (let i = ti + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) {
    const v = cells(lines[i]); const r = {};
    head.forEach((h, k) => (r[h] = (v[k] ?? "").replace(/\*\*/g, "")));
    r._line = i + 1; rows.push(r);
  }
  if (!rows.length) errors.push("근거표에 행이 없음");

  for (const r of rows) {
    const at = `${r.ID || "?"}(${r._line}행)`;
    for (const [col, ok] of Object.entries(ALLOWED)) if (!ok.includes(r[col])) errors.push(`${at}: '${col}' 값 "${r[col]}"은 허용 값(${ok.join("/")})이 아님`);
    if (!r["판정 이유"]) errors.push(`${at}: 판정 이유가 비어 있음`);
    if (EMPTYISH.test(r["DOI/링크"] || "")) errors.push(`${at}: DOI 또는 출처 링크가 없음`);
    const doi = (r["DOI/링크"] || "").match(/10\.\d{4,9}\/\S+/);
    if (/doi/i.test(r["DOI/링크"] || "") && !doi) errors.push(`${at}: DOI 형식이 아님 → 확인한 링크만 적을 것`);

    if (r["판정"] === "직접 근거 후보") {
      const need = [
        [r["열람"] === "전문", "열람이 전문이 아님(초록만/실패는 보류)"],
        [!EMPTYISH.test(r["원문 위치"] || ""), "원문 위치가 확인되지 않음"],
        [r["대상"] === "포함", `대상이 '${r["대상"]}' (문장 범위를 덮지 못하면 참고 근거)`],
        [r["지표"] === "일치", `지표가 '${r["지표"]}' (예: 온도만 측정 ↔ 냉방 에너지)`],
        [r["방향"] === "일치", `방향이 '${r["방향"]}'`],
        [claimType !== "관측" || r["효과 출처"] === "실측", `주장 유형이 관측인데 효과 출처가 '${r["효과 출처"]}' (보정만 실측이면 시뮬레이션)`],
        [r["효과 출처"] !== "미확인", "효과 출처 미확인"],
        [r["검수"] === "일치", `검수가 '${r["검수"]}' (충돌·미검수는 보류)`],
      ];
      for (const [ok, msg] of need) if (!ok) errors.push(`${at}: 직접 근거 후보 불가 — ${msg}`);
    }
    if (r["검수"] === "충돌" && r["판정"] !== "보류") errors.push(`${at}: 검수 충돌인데 판정이 '${r["판정"]}' (보류여야 함)`);
    if (r["열람"] !== "전문" && r["판정"] !== "보류") errors.push(`${at}: 열람이 '${r["열람"]}'인데 판정이 '${r["판정"]}' (보류여야 함)`);
  }

  // 상태와 사람 확인
  const status = (text.match(/^상태:\s*(.+)$/m) || [])[1] || "";
  const human = text.split(/^## 사람 확인/m)[1] || "";
  const who = (human.match(/확인자:[ \t]*(.*)/) || [])[1]?.trim();
  const when = (human.match(/일시:[ \t]*(.*)/) || [])[1]?.trim();
  if (/검토 초안/.test(status)) {
    if (who || when) errors.push("사람 확인 칸이 채워졌는데 상태가 아직 '검토 초안' — 사람이 직접 확인했는지 보고 상태를 바꿀 것");
  } else if (/사람 확인 완료/.test(status)) {
    if (!who || !when) errors.push("상태가 '사람 확인 완료'인데 확인자·일시가 비어 있음");
  } else errors.push(`상태는 '검토 초안' 또는 '사람 확인 완료(일시)'여야 함 (현재: "${status}")`);
  if (/승인 완료|확정/.test(status)) errors.push("상태에 '승인 완료/확정'을 쓰지 않음");

  return { errors, rows, claimType };
}

const files = process.argv.slice(2);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let bad = 0;
  for (const f of files) {
    const { errors, rows, claimType } = lint(readFileSync(f, "utf8"));
    const by = rows.reduce((a, r) => ((a[r["판정"]] = (a[r["판정"]] || 0) + 1), a), {});
    console.log(`\n${f}\n  주장 유형: ${claimType ?? "?"} · 행 ${rows.length} · ${JSON.stringify(by)}`);
    if (errors.length) { bad++; errors.forEach(e => console.log("  ✗ " + e)); } else console.log("  ✓ 규칙 위반 없음");
  }
  process.exit(bad ? 1 : 0);
}
