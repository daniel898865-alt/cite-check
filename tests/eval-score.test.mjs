// 평가 세트 정합성과 채점기 시험. 실행: node --test tests/eval-score.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { parseCsv, score, normalize } from "../eval/score.mjs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const pairs = parseCsv(read("eval/pairs.csv"));
const draft = parseCsv(read("eval/gold/claude-draft.csv"));
const sheet = parseCsv(read("eval/gold/labeling-sheet.csv"));
const claims = read("eval/claims.md");
const ids = rows => rows.map(r => r.pair_id);

test("평가 쌍은 34개(v1.1)이고 정답 초안·라벨 시트와 ID가 같다", () => {
  assert.equal(pairs.length, 34);
  assert.deepEqual(ids(draft), ids(pairs));
  assert.deepEqual(ids(sheet), ids(pairs));
  assert.equal(new Set(ids(pairs)).size, 34);
});

test("모든 문장 ID가 claims.md에 있고, 가상 원문 파일이 존재한다", () => {
  for (const p of pairs) {
    assert.match(claims, new RegExp("\| " + p.claim_id + " \|"), p.pair_id);
    if (p.set === "synthetic") assert.ok(existsSync(new URL("../" + p.source, import.meta.url)), p.source);
    else assert.match(p.source, /^S[1-5]$/, p.pair_id);
  }
});

test("라벨 시트에는 판정·함정 설명이 없어 정답이 새지 않는다", () => {
  for (const r of sheet) assert.equal(r.verdict, "", r.pair_id);
  assert.ok(!("trap" in sheet[0]));
});

test("정답 초안은 허용 판정만 쓰고 직접 근거·보류·비채택이 고루 있다", () => {
  const verdicts = draft.map(r => normalize(r.verdict));
  assert.ok(verdicts.every(Boolean));
  const count = v => verdicts.filter(x => x === v).length;
  assert.equal(count("직접 근거 후보"), 12);
  assert.equal(count("보류"), 2);
  assert.ok(count("참고 근거") + count("제외") >= 14);
});

test("정답과 같은 예측은 오류 0", () => {
  const r = score(draft, draft);
  assert.equal(r.scored, 34);
  assert.equal(r.exact, 34);
  assert.deepEqual([r.misadopted, r.missedValid, r.overHold, r.missedHold, r.missing], [[], [], [], [], []]);
});

test("잘못 채택·놓친 유효 근거·보류 오류와 누락을 각각 센다", () => {
  const pred = draft.filter(r => r.pair_id !== "E02").map(r => ({ ...r }));
  const set = (id, v) => { pred.find(r => r.pair_id === id).verdict = v; };
  set("E01", "직접 근거 후보");   // 잘못 채택
  set("E05", "참고");             // 놓친 유효 근거
  set("D03", "참고 근거");        // 놓친 보류
  set("M04", "보류");             // 불필요한 보류
  set("R06", "참고 근거");        // 제외 ↔ 참고는 일치로 셈
  const r = score(draft, pred);
  assert.deepEqual(r.missing, ["E02"]);
  assert.deepEqual(r.misadopted, ["E01(정답 참고 근거)"]);
  assert.deepEqual(r.missedValid, ["E05(예측 참고 근거)"]);
  assert.deepEqual(r.missedHold, ["D03(예측 참고 근거)"]);
  assert.deepEqual(r.overHold, ["M04(정답 참고 근거)"]);
  assert.equal(r.exact, 33 - 4);
});

test("애매한 쌍 제외와 세트 필터", () => {
  const ambiguous = draft.filter(r => r.ambiguous === "yes").length;
  assert.equal(score(draft, draft, { excludeAmbiguous: true }).scored, 34 - ambiguous);
  assert.equal(score(draft, draft, { pairs, set: "real" }).scored, 16);
  assert.equal(score(draft, draft, { pairs, set: "synthetic" }).scored, 18);
});

test("CSV: BOM, 따옴표 안 쉼표, 판정 괄호 메모를 처리한다", () => {
  const rows = parseCsv('﻿pair_id,verdict,reason\r\nX1,"참고 근거 (지표 불일치)","a, b"\r\n');
  assert.equal(rows[0].pair_id, "X1");
  assert.equal(rows[0].reason, "a, b");
  assert.equal(normalize(rows[0].verdict), "참고 근거");
  assert.equal(normalize("알 수 없음"), null);
});
