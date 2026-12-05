#!/usr/bin/env node
// cite-check 평가 채점기. 외부 패키지 없음.
// 사용: node eval/score.mjs --gold eval/gold/human.csv --pred eval/predictions/B-citecheck.csv [--set synthetic|real] [--exclude-ambiguous] [--json]
// gold CSV: pair_id, verdict[, ambiguous]   pred CSV: pair_id, verdict
// 판정 값: 직접 근거 후보 · 참고 근거 · 보류 · 제외 (줄임말 '직접', '참고' 허용)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DIRECT = "직접 근거 후보", REF = "참고 근거", HOLD = "보류", EXCL = "제외";
const ALIASES = new Map([
  ["직접 근거 후보", DIRECT], ["직접 근거", DIRECT], ["직접", DIRECT],
  ["참고 근거", REF], ["참고", REF], ["보류", HOLD], ["제외", EXCL], ["무관", EXCL],
]);

export function normalize(value) {
  const v = (value ?? "").trim().replace(/\s*[(（].*$/, "");
  return ALIASES.get(v) ?? null;
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(c => c.trim() !== ""));
  return body.map(r => Object.fromEntries(head.map((h, k) => [h.trim(), (r[k] ?? "").trim()])));
}

export function score(goldRows, predRows, { pairs = null, set = null, excludeAmbiguous = false } = {}) {
  const setOf = new Map((pairs ?? []).map(p => [p.pair_id, p.set]));
  const gold = new Map();
  const problems = [];
  for (const g of goldRows) {
    const v = normalize(g.verdict);
    if (!v) { problems.push(`정답 ${g.pair_id}: 알 수 없는 판정 "${g.verdict}"`); continue; }
    if (set && setOf.get(g.pair_id) !== set) continue;
    if (excludeAmbiguous && /^(yes|y|예|true)$/i.test(g.ambiguous ?? "")) continue;
    gold.set(g.pair_id, v);
  }
  const pred = new Map();
  for (const p of predRows) {
    const v = normalize(p.verdict);
    if (!v) { problems.push(`예측 ${p.pair_id}: 알 수 없는 판정 "${p.verdict}"`); continue; }
    if (pred.has(p.pair_id)) problems.push(`예측 ${p.pair_id}: 중복`);
    pred.set(p.pair_id, v);
  }
  const r = { scored: 0, missing: [], exact: 0, misadopted: [], missedValid: [], overHold: [], missedHold: [], goldDirect: 0, predDirect: 0, problems };
  for (const [id, g] of gold) {
    const p = pred.get(id);
    if (!p) { r.missing.push(id); continue; }
    r.scored++;
    // 참고 근거와 제외는 둘 다 '인용하지 않음'이므로 판정 일치로 본다.
    const same = g === p || (g !== DIRECT && g !== HOLD && p !== DIRECT && p !== HOLD);
    if (same) r.exact++;
    if (g === DIRECT) r.goldDirect++;
    if (p === DIRECT) r.predDirect++;
    if (p === DIRECT && g !== DIRECT) r.misadopted.push(`${id}(정답 ${g})`);
    if (g === DIRECT && p !== DIRECT) r.missedValid.push(`${id}(예측 ${p})`);
    if (p === HOLD && g !== HOLD) r.overHold.push(`${id}(정답 ${g})`);
    if (g === HOLD && p !== HOLD) r.missedHold.push(`${id}(예측 ${p})`);
  }
  return r;
}

function report(r, label) {
  const lines = [
    `== ${label}`,
    `채점한 쌍 ${r.scored} · 예측 없음 ${r.missing.length}${r.missing.length ? " (" + r.missing.join(", ") + ")" : ""}`,
    `판정 일치 ${r.exact}/${r.scored} (참고·제외는 같은 '인용 안 함'으로 셈)`,
    `잘못 채택 ${r.misadopted.length}${r.misadopted.length ? ": " + r.misadopted.join(", ") : ""}  — 직접 근거로 판정 ${r.predDirect}건 중`,
    `놓친 유효 근거 ${r.missedValid.length}${r.missedValid.length ? ": " + r.missedValid.join(", ") : ""}  — 정답 직접 근거 ${r.goldDirect}건 중`,
    `불필요한 보류 ${r.overHold.length}${r.overHold.length ? ": " + r.overHold.join(", ") : ""}`,
    `놓친 보류 ${r.missedHold.length}${r.missedHold.length ? ": " + r.missedHold.join(", ") : ""}`,
  ];
  if (r.problems.length) lines.push("입력 문제: " + r.problems.join(" / "));
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const goldPath = opt("--gold"), predPath = opt("--pred");
  if (!goldPath || !predPath) {
    console.error("사용: node eval/score.mjs --gold <정답.csv> --pred <예측.csv> [--set synthetic|real] [--exclude-ambiguous] [--json]");
    process.exit(2);
  }
  const pairs = parseCsv(readFileSync(new URL("./pairs.csv", import.meta.url), "utf8"));
  const r = score(parseCsv(readFileSync(goldPath, "utf8")), parseCsv(readFileSync(predPath, "utf8")),
    { pairs, set: opt("--set"), excludeAmbiguous: args.includes("--exclude-ambiguous") });
  console.log(args.includes("--json") ? JSON.stringify(r, null, 2) : report(r, `${predPath} vs ${goldPath}`));
  process.exit(r.problems.length ? 1 : 0);
}
