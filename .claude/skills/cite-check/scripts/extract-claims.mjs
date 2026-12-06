#!/usr/bin/env node
// 원고에서 인용이 달린 문장을 뽑아 /cite-check --batch 입력 표로 만든다. 외부 패키지 없음.
// 지원 인용 형식: Pandoc/Markdown [@key], LaTeX \cite{key}·\citep·\citet·\parencite·\textcite·\autocite,
//                번호식 [1] [1,3] [2–4], 저자-연도식 (Kim, 2020) (Kim et al., 2020; Lee & Park, 2019) Kim (2020)
// 원문 연결: --bib refs.bib(키·저자·연도), 또는 원고 끝의 참고문헌 목록(References/참고문헌/Bibliography)
//
// 사용: node extract-claims.mjs <원고.md|.txt|.tex|.docx> [--bib refs.bib] [--out runs/claims.md]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseBib, extractDois } from "./check-refs.mjs";
import { readZip } from "./lib/zip.mjs";

const decodeXml = text => text
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&amp;/g, "&");

// Word(.docx) 본문을 Markdown 비슷한 텍스트로 바꾼다. 제목 스타일은 '#'으로, 참고문헌 제목 뒤의
// 자동 번호 목록은 '[n]'으로 살린다. 변경 추적의 삭제 글(w:delText)과 필드 코드(w:instrText)는 버린다.
export function docxToText(buffer) {
  const xml = readZip(buffer).get("word/document.xml")?.toString("utf8");
  if (!xml) throw new Error("Word 문서가 아님(word/document.xml 없음)");
  const body = xml.replace(/<w:(?:del|moveFrom)\b[\s\S]*?<\/w:(?:del|moveFrom)>/g, "");
  const lines = [];
  let inReferences = false;
  const counters = new Map();
  for (const [, inner] of body.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const text = decodeXml([...inner.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)]
      .map(m => m[1] ?? (m[2] === "tab" ? "\t" : "\n")).join("")).trim();
    if (!text) { lines.push(""); continue; }
    const style = inner.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? "";
    const level = style.match(/^(?:heading|제목)\s*(\d)$/i)?.[1] ?? (/^title$/i.test(style) ? "1" : null);
    if (level || REF_HEADING.test(text)) {
      inReferences = REF_HEADING.test(text);
      lines.push("", "#".repeat(Number(level ?? 2)) + " " + text, "");
      continue;
    }
    const numId = inner.match(/<w:numPr>[\s\S]*?<w:numId w:val="(\d+)"/)?.[1];
    if (inReferences && numId && numId !== "0" && !/^\[?\d+[\].)]/.test(text)) {
      counters.set(numId, (counters.get(numId) ?? 0) + 1);
      lines.push(`[${counters.get(numId)}] ${text}`);
    } else lines.push(text);
    lines.push("");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

const REF_HEADING = /^(?:#{1,6}\s*|\\section\*?\{|\\chapter\*?\{)?\s*(references|reference list|bibliography|works cited|참고\s*문헌|참고자료|인용\s*문헌)\s*\}?\s*$/im;
const ABBREVIATIONS = ["et al.", "e.g.", "i.e.", "cf.", "Fig.", "fig.", "Eq.", "eq.", "Tab.", "No.", "no.", "pp.", "p.", "vs.", "approx.", "Dr.", "Prof.", "vol.", "Vol."];

// 원고 본문과 참고문헌 목록을 나눈다.
export function splitReferences(text) {
  const match = REF_HEADING.exec(text);
  if (!match) return { body: text, references: "" };
  return { body: text.slice(0, match.index), references: text.slice(match.index + match[0].length) };
}

// 번호식·저자-연도식 참고문헌 목록을 항목으로 나눈다.
export function parseReferenceList(text) {
  const entries = [];
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  let current = null;
  for (const line of lines) {
    const number = line.match(/^(?:[-*]\s+)?(?:\[(\d+)\]|(\d+)[.)])\s+/);
    const bullet = /^[-*]\s+/.test(line);
    const authorYearStart = /^[\p{Lu}가-힣]/u.test(line) && /\b(?:19|20)\d{2}[a-z]?\b/.test(line);
    if (number || bullet || authorYearStart || !current) {
      current = { number: number ? Number(number[1] ?? number[2]) : null, text: line.replace(/^(?:[-*]\s+)?(?:\[\d+\]|\d+[.)])?\s*/, "") };
      entries.push(current);
    } else current.text += " " + line;
  }
  for (const entry of entries) {
    entry.doi = extractDois(entry.text)[0] ?? "";
    entry.year = entry.text.match(/\b(19|20)\d{2}[a-z]?\b/)?.[0] ?? "";
    entry.author = entry.text.match(/^([\p{L}'’-]+)/u)?.[1] ?? "";
  }
  return entries;
}

// 문장 단위로 자른다. 약어·소수점에서는 자르지 않는다.
export function splitSentences(text) {
  let protectedText = text.replace(/\r/g, "");
  ABBREVIATIONS.forEach((abbr, index) => { protectedText = protectedText.split(abbr).join(`\u0000${index}\u0000`); });
  protectedText = protectedText.replace(/(\d)\.(\d)/g, "$1\u0001$2");
  const parts = protectedText.split(/(?<=[.!?。])\s+(?=[^\s])|\n\s*\n/);
  return parts.map(part => {
    let restored = part.replace(/\u0001/g, ".");
    ABBREVIATIONS.forEach((abbr, index) => { restored = restored.split(`\u0000${index}\u0000`).join(abbr); });
    return restored.replace(/\s+/g, " ").trim();
  }).filter(Boolean);
}

const LATEX_CITE = /\\(?:cite|citep|citet|parencite|textcite|autocite|footcite)\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g;
const PANDOC_CITE = /\[(?:[^\]\[]*?)@[^\]]+\]/g;
const NUMERIC_CITE = /\[(\d+(?:\s*[-–,]\s*\d+)*)\]/g;
const AUTHOR_YEAR = /\(([^()]*?\b(?:19|20)\d{2}[a-z]?[^()]*)\)|([\p{Lu}가-힣][\p{L}'’-]+(?:\s+(?:et al\.|and|&|외)\s*[\p{L}'’-]*)?)\s*\(((?:19|20)\d{2}[a-z]?)\)/gu;

const expandNumbers = spec => spec.split(",").flatMap(part => {
  const [a, b] = part.split(/[-–]/).map(value => Number(value.trim()));
  return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a];
});

// 한 문장에서 인용을 찾아 { keys, numbers, authorYears, clean }을 돌려준다.
export function findCitations(sentence) {
  const keys = [], numbers = [], authorYears = [];
  let clean = sentence;
  for (const match of sentence.matchAll(LATEX_CITE)) keys.push(...match[1].split(",").map(key => key.trim()));
  clean = clean.replace(LATEX_CITE, "");
  for (const match of sentence.matchAll(PANDOC_CITE)) keys.push(...[...match[0].matchAll(/@([\w:.#$%&+?<>~/-]+)/g)].map(m => m[1].replace(/[.,;:]+$/, "")));
  clean = clean.replace(PANDOC_CITE, "");
  for (const match of clean.matchAll(NUMERIC_CITE)) numbers.push(...expandNumbers(match[1]));
  clean = clean.replace(NUMERIC_CITE, "");
  for (const match of clean.matchAll(AUTHOR_YEAR)) {
    if (match[1]) {
      for (const part of match[1].split(";")) {
        const year = part.match(/\b((?:19|20)\d{2})[a-z]?\b/)?.[1];
        const author = part.match(/([\p{Lu}가-힣][\p{L}'’-]+)/u)?.[1];
        if (year && author) authorYears.push({ author, year });
      }
    } else authorYears.push({ author: match[2].split(/\s+/)[0], year: match[3].slice(0, 4) });
  }
  if (authorYears.length) clean = clean.replace(/\s*\([^()]*\b(?:19|20)\d{2}[a-z]?[^()]*\)/g, "");
  clean = clean.replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
  return { keys, numbers, authorYears, clean };
}

const normalizeName = name => String(name).toLowerCase().normalize("NFKD").replace(/[^\p{L}]/gu, "");

// 인용 하나를 원문 표기(DOI 우선)로 바꾼다. 찾지 못하면 null.
function resolveSource(citation, { bib, refs }) {
  if (citation.key) {
    const entry = bib.find(item => item.key === citation.key);
    if (!entry) return null;
    return entry.doi || `bib:${entry.key} — ${entry.title}`;
  }
  if (citation.number) {
    const entry = refs.find(item => item.number === citation.number);
    if (!entry) return null;
    return entry.doi || `[${entry.number}] ${entry.text.slice(0, 120)}`;
  }
  const author = normalizeName(citation.author);
  const byBib = bib.find(item => item.year === citation.year && normalizeName(item.author).startsWith(author.slice(0, 4)));
  if (byBib) return byBib.doi || `bib:${byBib.key} — ${byBib.title}`;
  const byRef = refs.find(item => item.year.startsWith(citation.year) && normalizeName(item.text).startsWith(author.slice(0, 4)));
  if (byRef) return byRef.doi || byRef.text.slice(0, 120);
  return null;
}

export function extractClaims(manuscript, { bibText = "", isTex = false } = {}) {
  let text = manuscript;
  if (isTex) text = text.replace(/(?<!\\)%.*$/gm, "").replace(/\\(?:begin|end)\{[^}]*\}/g, "");
  const split = splitReferences(text);
  // 제목 줄(#, \section{…})은 주장이 아니므로 뺀다.
  const body = split.body.replace(/^\s*#{1,6}\s.*$/gm, "").replace(/\\(?:sub)*section\*?\{[^}]*\}/g, "");
  const { references } = split;
  const bib = bibText ? parseBib(bibText) : [];
  const refs = references ? parseReferenceList(references) : [];
  const rows = [], unresolved = [];
  for (const sentence of splitSentences(body)) {
    const { keys, numbers, authorYears, clean } = findCitations(sentence);
    const citations = [...keys.map(key => ({ key })), ...numbers.map(number => ({ number })), ...authorYears];
    if (!citations.length) continue;
    const sources = [];
    for (const citation of citations) {
      const source = resolveSource(citation, { bib, refs });
      const label = citation.key ?? (citation.number ? `[${citation.number}]` : `${citation.author} ${citation.year}`);
      if (source) { if (!sources.includes(source)) sources.push(source); }
      else unresolved.push(`${label} ← "${clean.slice(0, 60)}…"`);
    }
    rows.push({ id: `C${String(rows.length + 1).padStart(2, "0")}`, claim: clean, sources, labels: citations.length });
  }
  return { rows, unresolved };
}

export function toBatchInput({ rows, unresolved }, title = "원고") {
  const escape = value => String(value).replace(/\|/g, "\\|");
  const lines = [
    `# 일괄 점검 입력 — ${title}`,
    "",
    "`extract-claims.mjs`가 원고에서 자동으로 뽑은 표입니다. 실행 전에 문장이 잘리지 않았는지, 원문 칸이 맞는지 확인하세요.",
    "원문 칸에 DOI가 아닌 서지 문자열이 있으면 PDF 경로나 링크로 바꿔 주세요(`private/`에 두면 Git에서 제외됩니다).",
    "",
    "| ID | 문장 | 원문 |",
    "|---|---|---|",
    ...rows.map(row => `| ${row.id} | ${escape(row.claim)} | ${escape(row.sources.join("; ") || "미확인 — 원문을 채우세요")} |`),
  ];
  if (unresolved.length) lines.push("", "## 원문을 찾지 못한 인용", ...unresolved.map(item => `- ${escape(item)}`));
  return lines.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = name => { const index = args.indexOf(name); return index >= 0 ? args.splice(index, 2)[1] : null; };
  const bibPath = option("--bib"), outPath = option("--out");
  const [manuscriptPath] = args;
  if (!manuscriptPath || !existsSync(manuscriptPath)) {
    console.error("사용: node extract-claims.mjs <원고.md|.txt|.tex|.docx> [--bib refs.bib] [--out 파일]");
    process.exit(2);
  }
  if (/\.(doc|hwp|hwpx|odt|rtf)$/i.test(manuscriptPath)) {
    console.error("이 형식은 직접 읽지 않습니다. Word(.docx), Markdown(.md), 텍스트(.txt), LaTeX(.tex)로 저장한 뒤 실행하세요.");
    process.exit(2);
  }
  let manuscript;
  try {
    manuscript = /\.docx$/i.test(manuscriptPath) ? docxToText(readFileSync(manuscriptPath)) : readFileSync(manuscriptPath, "utf8");
  } catch (error) {
    console.error("원고를 읽지 못함: " + error.message);
    process.exit(2);
  }
  const result = extractClaims(manuscript, {
    bibText: bibPath ? readFileSync(bibPath, "utf8") : "", isTex: /\.tex$/i.test(manuscriptPath),
  });
  const output = toBatchInput(result, manuscriptPath.split(/[\\/]/).pop());
  if (outPath) writeFileSync(outPath, output); else process.stdout.write(output);
  console.error(`인용 문장 ${result.rows.length}개 · 원문 미연결 인용 ${result.unresolved.length}개${outPath ? " → " + outPath : ""}`);
}
