import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { crc32, writeZip, readZip } from "../.claude/skills/cite-check/scripts/lib/zip.mjs";
import { readEvidence, summarize, toHtml, toDocx } from "../.claude/skills/cite-check/scripts/export-report.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const example = join(root, "examples", "guard-test-evidence.md");
const script = join(root, ".claude", "skills", "cite-check", "scripts", "export-report.mjs");

test("crc32는 표준 검사값과 같다", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});

test("writeZip → readZip 왕복(한글 이름·내용 보존)", () => {
  const zip = writeZip([{ name: "a.txt", data: "hello" }, { name: "폴더/나.xml", data: "<x>한글</x>" }]);
  const entries = readZip(zip);
  assert.equal(entries.get("a.txt").toString(), "hello");
  assert.equal(entries.get("폴더/나.xml").toString("utf8"), "<x>한글</x>");
});

test("readZip은 ZIP이 아니면 오류를 낸다", () => {
  assert.throws(() => readZip(Buffer.from("not a zip file at all, definitely not")), /ZIP/);
});

test("readEvidence는 문장·행·수정 제안을 읽는다", () => {
  const item = readEvidence(example);
  assert.match(item.claim, /외부 차양/);
  assert.equal(item.claimType, "관측");
  assert.equal(item.rows.length, 5);
  assert.equal(item.suggestions.length, 2);
  assert.match(item.status, /검토 초안/);
  const sum = summarize([item]);
  assert.equal(sum.tally["직접 근거 후보"], 1);
  assert.equal(sum.tally["참고 근거"], 3);
  assert.equal(sum.tally["보류"], 1);
  assert.equal(sum.noDirect, 0);
  assert.equal(sum.draft, true);
});

test("HTML은 외부 자원 없이 자체 완결이고 값을 이스케이프한다", () => {
  const item = readEvidence(example);
  item.rows[0]["판정 이유"] = "<script>alert(1)</script>";
  const html = toHtml([item], { title: "시험 <보고서>", generated: "2026-12-06" });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(!/<script/i.test(html), "스크립트 태그가 없어야 함");
  assert.ok(!/https?:\/\/(?!doi\.org)[^"'\s<]*\.(css|js)/.test(html), "외부 CSS·JS 없음");
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /시험 &lt;보고서&gt;/);
  assert.match(html, /검토 초안/);
  assert.match(html, /직접 근거 후보/);
});

test("DOCX는 Word 필수 부품을 갖고 본문에 문장과 판정이 들어간다", () => {
  const item = readEvidence(example);
  const entries = readZip(toDocx([item], { generated: "2026-12-06" }));
  for (const part of ["[Content_Types].xml", "_rels/.rels", "word/document.xml"]) assert.ok(entries.has(part), part);
  const xml = entries.get("word/document.xml").toString("utf8");
  assert.match(xml, /외부 차양/);
  assert.match(xml, /직접 근거 후보/);
  assert.match(xml, /<w:tbl>/);
  assert.ok(!/&(?!amp;|lt;|gt;|quot;)/.test(xml.replace(/<\?xml[^>]*\?>/, "")), "XML 이스케이프 누락 없음");
});

test("CLI: 폴더 안의 evidence.md를 모두 모아 HTML과 DOCX를 만든다", () => {
  const dir = mkdtempSync(join(tmpdir(), "cite-export-"));
  for (const name of ["c01", "c02"]) {
    mkdirSync(join(dir, "batch", name), { recursive: true });
    copyFileSync(example, join(dir, "batch", name, "evidence.md"));
  }
  const html = join(dir, "report.html"), docx = join(dir, "report.docx");
  execFileSync(process.execPath, [script, join(dir, "batch"), "--out", html], { stdio: "pipe" });
  execFileSync(process.execPath, [script, join(dir, "batch"), "--out", docx, "--title", "묶음 보고서"], { stdio: "pipe" });
  const text = readFileSync(html, "utf8");
  assert.equal((text.match(/<section class="claim">/g) ?? []).length, 2);
  assert.match(readZip(readFileSync(docx)).get("word/document.xml").toString("utf8"), /묶음 보고서/);
});

test("CLI: --out 없으면 사용법과 함께 종료 코드 2", () => {
  assert.throws(() => execFileSync(process.execPath, [script, example], { stdio: "pipe" }), err => err.status === 2);
});
