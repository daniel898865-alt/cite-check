#!/usr/bin/env node
// 근거표 내보내기: evidence.md(하나 또는 일괄·원고 점검 폴더 전체)를 지도교수·공동저자에게 보낼 보고서로 만든다.
// 형식: 자체 완결 HTML(외부 CDN 없음, 인쇄 가능) 또는 Word(.docx). 외부 패키지 없음.
// 사용: node export-report.mjs <evidence.md | 실행폴더> [...] --out report.html|report.docx [--title "제목"]
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname, relative, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { lint } from "./lint-evidence.mjs";
import { writeZip } from "./lib/zip.mjs";

const VERDICT_ORDER = ["직접 근거 후보", "참고 근거", "보류", "제외"];
const VERDICT_COLOR = { "직접 근거 후보": "#1b7f3b", "참고 근거": "#9a6700", "보류": "#57606a", "제외": "#b42318" };

function findEvidenceFiles(target) {
  if (!existsSync(target)) throw new Error("없는 경로: " + target);
  if (statSync(target).isFile()) return [target];
  const found = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "ko"))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "evidence.md") found.push(path);
    }
  };
  walk(target);
  return found;
}

const section = (text, heading) => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => line.trim().toLowerCase() === "## " + heading.toLowerCase());
  if (start < 0) return [];
  const out = [];
  for (const line of lines.slice(start + 1)) { if (/^#{1,2}\s/.test(line)) break; out.push(line); }
  return out;
};

// evidence.md 하나를 보고서용 구조로 읽는다.
export function readEvidence(path) {
  const text = readFileSync(path, "utf8");
  const { rows, claimType, errors } = lint(text);
  const claimLines = [...section(text, "문장"), ...section(text, "claim")];
  const claim = (claimLines.find(line => line.startsWith(">")) ?? "").replace(/^>\s*/, "").trim();
  const status = (text.match(/^(?:상태|status):\s*(.+)$/im)?.[1] ?? "").replace(/\*\*/g, "").trim();
  const suggestions = [...section(text, "문장 수정 제안 (선택)"), ...section(text, "suggested rewording (optional)")]
    .map(line => line.replace(/^\s*-\s*/, "").trim()).filter(Boolean);
  const refsCheckPath = [join(dirname(path), "sources", "refs-check.md"), join(dirname(path), "refs-check.md")].find(existsSync);
  return { path, claim, claimType, status, rows, suggestions, lintErrors: errors.length, refsCheck: refsCheckPath ? readFileSync(refsCheckPath, "utf8") : "" };
}

export function summarize(items) {
  const tally = Object.fromEntries(VERDICT_ORDER.map(v => [v, 0]));
  for (const item of items) for (const row of item.rows) tally[row.판정] = (tally[row.판정] ?? 0) + 1;
  const noDirect = items.filter(item => !item.rows.some(row => row.판정 === "직접 근거 후보")).length;
  const draft = items.some(item => !/^사람 확인 완료/.test(item.status));
  return { claims: items.length, tally, noDirect, draft };
}

const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function toHtml(items, { title = "인용 근거 점검 보고서", generated = new Date().toISOString().slice(0, 10) } = {}) {
  const sum = summarize(items);
  const badge = verdict => `<span class="badge" style="background:${VERDICT_COLOR[verdict] ?? "#57606a"}">${esc(verdict)}</span>`;
  const tableFromMarkdown = md => {
    const lines = md.split(/\r?\n/).filter(line => line.trim().startsWith("|") && !/^\|\s*-/.test(line.trim()));
    if (!lines.length) return "";
    const cells = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => esc(cell.trim().replace(/\\\|/g, "|")));
    const [head, ...body] = lines;
    return `<table><thead><tr>${cells(head).map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body.map(r => `<tr>${cells(r).map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  };
  const claimSections = items.map((item, index) => `
<section class="claim">
  <h2>${index + 1}. ${esc(item.claim || "(문장 없음)")}</h2>
  <p class="meta">주장 유형: ${esc(item.claimType ?? "?")} · 상태: ${esc(item.status)} · 근거표: <code>${esc(item.relPath ?? item.path)}</code>${item.lintErrors ? ` · <strong>검사 위반 ${item.lintErrors}건</strong>` : ""}</p>
  <table>
    <thead><tr><th>ID</th><th>논문</th><th>판정</th><th>검수</th><th>판정 이유</th><th>원문 위치</th><th>적용 한계</th><th>DOI/링크</th></tr></thead>
    <tbody>${item.rows.map(row => `<tr><td>${esc(row.ID)}</td><td>${esc(row["논문(저자, 연도)"])}</td><td>${badge(row.판정)}</td><td>${esc(row.검수)}</td><td>${esc(row["판정 이유"])}</td><td>${esc(row["원문 위치"])}</td><td>${esc(row["적용 한계"])}</td><td>${esc(row["DOI/링크"])}</td></tr>`).join("")}</tbody>
  </table>
  ${item.suggestions.length ? `<h3>문장 수정 제안</h3><ul>${item.suggestions.map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
  ${item.refsCheck ? `<h3>서지 확인</h3>${tableFromMarkdown(item.refsCheck)}` : ""}
</section>`).join("\n");
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI","Malgun Gothic",sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;color:#1f2328;line-height:1.55}
h1{font-size:1.6rem;margin-bottom:.2rem}h2{font-size:1.15rem;margin-top:2rem;border-top:1px solid #d0d7de;padding-top:1rem}h3{font-size:1rem}
.notice{background:#fff8c5;border:1px solid #d4a72c;padding:.6rem .9rem;border-radius:6px}
.cards{display:flex;gap:.6rem;flex-wrap:wrap;margin:1rem 0}.card{border:1px solid #d0d7de;border-radius:6px;padding:.5rem .9rem;min-width:8rem}.card b{font-size:1.4rem;display:block}
table{border-collapse:collapse;width:100%;font-size:.88rem;margin:.6rem 0}th,td{border:1px solid #d0d7de;padding:.35rem .5rem;vertical-align:top;text-align:left}th{background:#f6f8fa}
.badge{color:#fff;border-radius:999px;padding:.1rem .55rem;font-size:.8rem;white-space:nowrap}.meta{color:#57606a;font-size:.85rem}code{font-size:.8rem}
footer{margin-top:2.5rem;color:#57606a;font-size:.8rem}@media print{body{margin:0}.claim{break-inside:avoid-page}}
</style></head><body>
<h1>${esc(title)}</h1>
<p class="meta">생성 ${esc(generated)} · cite-check</p>
${sum.draft ? `<p class="notice"><strong>검토 초안</strong> — 사람이 원문을 다시 열어 확인하기 전의 결과입니다. 직접 근거 후보도 인용 결정은 사람이 합니다.</p>` : ""}
<div class="cards">
  <div class="card"><b>${sum.claims}</b>문장</div>
  ${VERDICT_ORDER.map(v => `<div class="card"><b style="color:${VERDICT_COLOR[v]}">${sum.tally[v] ?? 0}</b>${esc(v)}</div>`).join("")}
  <div class="card"><b>${sum.noDirect}</b>직접 근거가 없는 문장</div>
</div>
${claimSections}
<footer>판정: 직접 근거 후보(문장 그대로 인용 가능) · 참고 근거(관련 있으나 대상·지표·설계·수치 중 어긋남) · 보류(원문·판단 확인 필요) · 제외(철회·무관). 이 보고서는 근거표의 사본이며, 원문 대조는 각 행의 원문 위치에서 확인하세요.</footer>
</body></html>
`;
}

const xmlEsc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const run = (text, { bold = false, size, color } = {}) =>
  `<w:r><w:rPr>${bold ? "<w:b/>" : ""}${color ? `<w:color w:val="${color}"/>` : ""}${size ? `<w:sz w:val="${size}"/>` : ""}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
const para = (content, { spacingAfter = 120 } = {}) => `<w:p><w:pPr><w:spacing w:after="${spacingAfter}"/></w:pPr>${content}</w:p>`;
const cell = (content, { header = false, width } = {}) =>
  `<w:tc><w:tcPr>${width ? `<w:tcW w:w="${width}" w:type="dxa"/>` : ""}${header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ""}</w:tcPr>${para(content, { spacingAfter: 0 })}</w:tc>`;

export function toDocx(items, { title = "인용 근거 점검 보고서", generated = new Date().toISOString().slice(0, 10) } = {}) {
  const sum = summarize(items);
  const border = '<w:tblBorders>' + ["top", "left", "bottom", "right", "insideH", "insideV"].map(side => `<w:${side} w:val="single" w:sz="4" w:color="BFBFBF"/>`).join("") + "</w:tblBorders>";
  const widths = [500, 1700, 1300, 700, 3300, 1300, 1300];
  const body = [
    para(run(title, { bold: true, size: 36 })),
    para(run(`생성 ${generated} · cite-check`, { size: 18, color: "57606A" })),
    sum.draft ? para(run("검토 초안 — 사람이 원문을 다시 열어 확인하기 전의 결과입니다. 직접 근거 후보도 인용 결정은 사람이 합니다.", { bold: true, color: "9A6700" })) : "",
    para(run(`문장 ${sum.claims}개 · ` + VERDICT_ORDER.map(v => `${v} ${sum.tally[v] ?? 0}`).join(" · ") + ` · 직접 근거가 없는 문장 ${sum.noDirect}개`)),
  ];
  items.forEach((item, index) => {
    body.push(para(run(`${index + 1}. ${item.claim || "(문장 없음)"}`, { bold: true, size: 26 })));
    body.push(para(run(`주장 유형: ${item.claimType ?? "?"} · 상태: ${item.status}`, { size: 18, color: "57606A" })));
    const header = ["ID", "논문", "판정", "검수", "판정 이유", "원문 위치", "적용 한계"];
    const rows = [
      `<w:tr>${header.map((h, i) => cell(run(h, { bold: true, size: 18 }), { header: true, width: widths[i] })).join("")}</w:tr>`,
      ...item.rows.map(row => `<w:tr>${[row.ID, row["논문(저자, 연도)"], row.판정, row.검수, row["판정 이유"], row["원문 위치"], row["적용 한계"]]
        .map((value, i) => cell(run(value, { size: 18, bold: i === 2, color: i === 2 ? (VERDICT_COLOR[value] ?? "#57606a").slice(1) : undefined }), { width: widths[i] })).join("")}</w:tr>`),
    ];
    const grid = `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`; // Word는 tblGrid를 요구한다
    body.push(`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${border}</w:tblPr>${grid}${rows.join("")}</w:tbl>`);
    if (item.suggestions.length) {
      body.push(para(run("문장 수정 제안", { bold: true })));
      for (const s of item.suggestions) body.push(para(run("• " + s)));
    }
  });
  body.push(para(run("판정: 직접 근거 후보(문장 그대로 인용 가능) · 참고 근거(관련 있으나 어긋남) · 보류(확인 필요) · 제외(철회·무관). 원문 대조는 각 행의 원문 위치에서 확인하세요.", { size: 16, color: "57606A" })));
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1000" w:bottom="1134" w:left="1000" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return writeZip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/document.xml", data: documentXml },
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = name => { const index = args.indexOf(name); return index >= 0 ? args.splice(index, 2)[1] : null; };
  const out = option("--out"), title = option("--title") ?? undefined;
  if (!out || !args.length || !/\.(html?|docx)$/i.test(out)) {
    console.error("사용: node export-report.mjs <evidence.md | 실행폴더> [...] --out report.html|report.docx [--title 제목]");
    process.exit(2);
  }
  const files = args.flatMap(findEvidenceFiles);
  if (!files.length) { console.error("evidence.md를 찾지 못함"); process.exit(2); }
  const items = files.map(file => ({ ...readEvidence(file), relPath: relative(process.cwd(), file) }));
  writeFileSync(out, extname(out).toLowerCase() === ".docx" ? toDocx(items, { title }) : toHtml(items, { title }));
  const sum = summarize(items);
  console.error(`문장 ${sum.claims}개 · ` + VERDICT_ORDER.map(v => `${v} ${sum.tally[v] ?? 0}`).join(" · ") + ` → ${out}`);
}
