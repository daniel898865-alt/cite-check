import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { deflateRawSync } from "node:zlib";
import { writeZip, readZip } from "../.claude/skills/cite-check/scripts/lib/zip.mjs";
import { docxToText, extractClaims } from "../.claude/skills/cite-check/scripts/extract-claims.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", ".claude", "skills", "cite-check", "scripts", "extract-claims.mjs");

const p = (text, { style, numId } = {}) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${numId ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>` : ""}</w:pPr>` +
  text.split("|").map(part => `<w:r><w:t xml:space="preserve">${part}</w:t></w:r>`).join("") + "</w:p>";

function sampleDocx() {
  const body = [
    p("교실 차양 연구", { style: "Title" }),
    p("서론", { style: "Heading1" }),
    // 한 문장이 여러 run으로 쪼개진 경우와 XML 이스케이프(&amp;)
    p("남향 교실에 외부 차양을 설치하면 |냉방 에너지가 줄었다 [1]. 실내 온도 &amp; 쾌적성도 개선됐다 [2]."),
    p("인용 없는 문장이다."),
    // 변경 추적으로 지운 글은 원고에 없는 글이다
    `<w:p><w:del w:id="1" w:author="x"><w:r><w:delText>지운 문장이다 [9].</w:delText></w:r></w:del></w:p>`,
    p("References", { style: "Heading1" }),
    p("Calama-González C, et al. Thermal and lighting savings. Energies. 2018. doi:10.3390/en11102790", { numId: "3" }),
    p("Calama-González C, et al. Indoor environmental quality. Sustainability. 2019. https://doi.org/10.3390/su11041078", { numId: "3" }),
  ].join("");
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  return writeZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "word/document.xml", data: documentXml },
  ]);
}

test("docxToText: 제목·문단·자동 번호 참고문헌을 살리고 삭제 글은 버린다", () => {
  const text = docxToText(sampleDocx());
  assert.match(text, /^# 교실 차양 연구/m);
  assert.match(text, /^# 서론/m);
  assert.match(text, /외부 차양을 설치하면 냉방 에너지가 줄었다 \[1\]/);
  assert.match(text, /실내 온도 & 쾌적성/);
  assert.doesNotMatch(text, /지운 문장/);
  assert.match(text, /^\[1\] Calama-González/m);
  assert.match(text, /^\[2\] Calama-González/m);
});

test("docxToText → extractClaims: 번호 인용을 참고문헌 DOI로 잇는다", () => {
  const result = extractClaims(docxToText(sampleDocx()));
  assert.equal(result.rows.length, 2);
  const dois = result.rows.map(row => JSON.stringify(row));
  assert.ok(dois.some(row => row.includes("10.3390/en11102790")));
  assert.ok(dois.some(row => row.includes("10.3390/su11041078")));
  assert.equal(result.unresolved.length, 0);
});

test("docxToText: Zotero 같은 인용 필드는 필드 코드 대신 보이는 인용 글자를 읽는다", () => {
  const field = `<w:p><w:r><w:t xml:space="preserve">차양이 냉방을 줄였다 </w:t></w:r>` +
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {"citationItems":[{"id":7}]} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>(Calama-González et al., 2018)</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>` +
    `<w:r><w:t>.</w:t></w:r></w:p>`;
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${field}</w:body></w:document>`;
  const text = docxToText(writeZip([{ name: "word/document.xml", data: xml }]));
  assert.equal(text.trim(), "차양이 냉방을 줄였다 (Calama-González et al., 2018).");
});

test("readZip은 Word가 쓰는 deflate 압축 항목도 푼다", () => {
  const plain = Buffer.from("<w:document>압축</w:document>");
  const zip = writeZip([{ name: "word/document.xml", data: plain }]);
  // 저장(stored) 항목을 deflate 항목으로 바꿔 Word가 만든 파일과 같은 형태로 만든다
  const packed = deflateRawSync(plain);
  const nameLength = zip.readUInt16LE(26);
  const local = Buffer.from(zip.subarray(0, 30 + nameLength));
  local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18);
  const centralStart = 30 + nameLength + plain.length;
  const central = Buffer.from(zip.subarray(centralStart, zip.length - 22));
  central.writeUInt16LE(8, 10); central.writeUInt32LE(packed.length, 20);
  const end = Buffer.from(zip.subarray(zip.length - 22));
  end.writeUInt32LE(30 + nameLength + packed.length, 16);
  const rebuilt = Buffer.concat([local, packed, central, end]);
  assert.equal(readZip(rebuilt).get("word/document.xml").toString("utf8"), plain.toString("utf8"));
});

test("CLI: .docx 원고를 바로 읽어 일괄 입력 표를 만든다", () => {
  const dir = mkdtempSync(join(tmpdir(), "cite-docx-"));
  const docx = join(dir, "원고.docx"), out = join(dir, "claims.md");
  writeFileSync(docx, sampleDocx());
  execFileSync(process.execPath, [script, docx, "--out", out], { stdio: "pipe" });
  const table = readFileSync(out, "utf8");
  assert.match(table, /외부 차양/);
  assert.match(table, /10\.3390\/en11102790/);
});

test("CLI: Word 문서가 아닌 .docx와 .hwp는 종료 코드 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "cite-docx-"));
  const fake = join(dir, "가짜.docx"), hwp = join(dir, "원고.hwp");
  writeFileSync(fake, "not a zip");
  writeFileSync(hwp, "x");
  for (const file of [fake, hwp]) assert.throws(() => execFileSync(process.execPath, [script, file], { stdio: "pipe" }), err => err.status === 2);
});
