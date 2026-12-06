#!/usr/bin/env node
// 인용문 대조: 근거표(evidence.md)의 판정 이유에 적힌 원문 인용("…")이 원문 텍스트에 실제로 있는지 기계적으로 확인한다.
// AI가 인용문을 살짝 바꿔 적는 오류(낱말 교체, 수치 변경)를 잡는다. 외부 패키지 없음.
//
// 원문 텍스트: 근거표의 DOI/링크 칸 또는 실행 폴더 sources/Sx.md의 '원문 접근 경로'에 적힌 로컬 .md/.txt/.html 파일.
//   PDF는 같은 이름의 .txt가 옆에 있으면(예: S1.pdf → S1.txt) 그것을 쓰고, 없으면 '자동 대조 불가'로 표시한다.
//   --source S1=path 로 직접 지정할 수 있다.
// 사용: node verify-quotes.mjs runs/<폴더>/evidence.md [--source S1=private/S1.txt ...] [--json]
// 종료 코드: 0 = 대조한 인용이 모두 일치, 1 = 불일치 있음, 2 = 입력 오류
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { lint } from "./lint-evidence.mjs";

const PROJECT_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const MIN_LENGTH = 8; // 이보다 짧은 따옴표 안 글은 인용문이 아니라 용어로 보고 건너뛴다.

// 판정 이유에서 따옴표 안의 인용문을 뽑는다. "…", “…”, 「…」를 인식한다.
export function extractQuotes(text) {
  const quotes = [];
  for (const match of String(text).matchAll(/"([^"]+)"|“([^”]+)”|「([^」]+)」/g)) {
    const quote = (match[1] ?? match[2] ?? match[3]).trim();
    if ([...quote].length >= MIN_LENGTH) quotes.push(quote);
  }
  return quotes;
}

// 비교용 정규화: 대소문자·공백·줄바꿈 하이픈·따옴표·대시 모양·[p.3] 같은 쪽 표시와 Markdown 강조를 무시한다.
export function normalize(text) {
  return String(text).normalize("NFKC")
    .replace(/\[p{1,2}\.\s*\d+[^\]]*\]/gi, " ")
    .replace(/[*_`#>]/g, " ")
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")
    .replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"')
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .toLowerCase().trim();
}

// 인용문이 원문에 있는지 본다. 생략 부호(… 또는 ...)로 나뉜 조각은 같은 순서로 모두 있어야 한다.
export function matchQuote(quote, sourceText) {
  const haystack = normalize(sourceText);
  const pieces = normalize(quote).split(/\s*(?:…|\.\.\.)\s*/).map(piece => piece.trim()).filter(Boolean);
  if (!pieces.length) return { result: "건너뜀" };
  let from = 0;
  for (const piece of pieces) {
    const at = haystack.indexOf(piece, from);
    if (at < 0) {
      return { result: "불일치", missing: piece, nearest: nearest(piece, haystack) };
    }
    from = at + piece.length;
  }
  return { result: pieces.length > 1 ? "일치(생략 부호 구간)" : "일치" };
}

// 불일치일 때 사람이 볼 수 있게 가장 비슷한 원문 구간을 찾는다(앞 낱말 3개로 위치를 잡는다).
function nearest(piece, haystack) {
  const words = piece.split(" ").filter(word => word.length > 1);
  for (let size = Math.min(3, words.length); size >= 1; size--) {
    for (let start = 0; start + size <= words.length; start++) {
      const probe = words.slice(start, start + size).join(" ");
      const at = haystack.indexOf(probe);
      if (at >= 0) return haystack.slice(Math.max(0, at - 20), at + piece.length + 20);
    }
  }
  return "";
}

function stripHtml(text) {
  return text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
}

// 원문 파일을 텍스트로 읽는다. 읽을 수 없으면 이유를 돌려준다.
export function readSourceText(path) {
  if (!path) return { error: "원문 경로 없음" };
  const ext = extname(path).toLowerCase();
  if (ext === ".pdf") {
    const sibling = path.slice(0, -4) + ".txt";
    if (existsSync(sibling)) return { text: readFileSync(sibling, "utf8"), via: sibling };
    return { error: "PDF는 자동 대조 불가(같은 이름의 .txt가 있으면 사용) — 검수관 대조로 갈음" };
  }
  if (!existsSync(path)) return { error: "원문 파일 없음: " + path };
  const raw = readFileSync(path, "utf8");
  return { text: /\.html?$/.test(ext) ? stripHtml(raw) : raw, via: path };
}

// 근거표 행의 원문 경로를 찾는다: --source 지정 > DOI/링크 칸의 로컬 파일 > sources/<ID>.md의 '원문 접근 경로'.
function sourcePathFor(row, runDir, overrides) {
  if (overrides[row.ID]) return resolve(overrides[row.ID]);
  const link = (row["DOI/링크"] ?? "").replace(/^\[[^\]]*\]\(<?([^)>]+)>?\)$/, "$1").trim();
  for (const base of [PROJECT_ROOT, runDir]) {
    const candidate = resolve(base, link);
    if (/\.(md|txt|html?|pdf)$/i.test(link) && existsSync(candidate)) return candidate;
  }
  const sourceNote = resolve(runDir, "sources", row.ID + ".md");
  if (existsSync(sourceNote)) {
    // '원문 접근 경로:', '원문 파일:', '원문 경로:', 'Source path:' 등. 백틱 안 경로는 공백을 포함할 수 있다.
    const line = readFileSync(sourceNote, "utf8").match(/(?:원문\s*(?:접근\s*)?(?:경로|파일)|source\s*(?:path|file))\s*:\s*(?:`([^`]+)`|([^\s(]+))/i);
    const found = line ? (line[1] ?? line[2]).trim() : "";
    if (found) for (const base of [PROJECT_ROOT, runDir]) {
      const candidate = resolve(base, found);
      if (existsSync(candidate)) return candidate;
    }
    if (found && /\.pdf$/i.test(found)) return resolve(PROJECT_ROOT, found);
  }
  return "";
}

export function verifyEvidence(evidenceText, { runDir = ".", overrides = {}, projectRoot = PROJECT_ROOT } = {}) {
  const { rows } = lint(evidenceText, { projectRoot });
  const results = [];
  for (const row of rows) {
    const quotes = extractQuotes(row["판정 이유"]);
    if (!quotes.length) continue;
    let path = sourcePathFor(row, runDir, overrides);
    // PDF는 작성자가 읽으며 저장한 본문 텍스트(sources/<ID>.txt)가 있으면 그것으로 대조한다.
    const snapshot = resolve(runDir, "sources", row.ID + ".txt");
    if ((!path || /\.pdf$/i.test(path)) && existsSync(snapshot)) path = snapshot;
    const source = readSourceText(path);
    for (const quote of quotes) {
      if (source.error) results.push({ id: row.ID, quote, result: "대조 불가", note: source.error });
      else results.push({ id: row.ID, quote, source: source.via, ...matchQuote(quote, source.text) });
    }
  }
  return results;
}

export function toMarkdown(results) {
  const escape = value => String(value ?? "").replace(/\|/g, "\\|");
  const lines = ["| ID | 인용문 | 결과 | 메모 |", "|---|---|---|---|"];
  for (const r of results) {
    const note = r.result === "불일치" ? `원문에 없는 부분: "${r.missing}"${r.nearest ? ` · 가까운 원문: "${r.nearest}"` : ""}` : (r.note ?? "");
    lines.push(`| ${escape(r.id)} | ${escape(r.quote)} | ${escape(r.result)} | ${escape(note)} |`);
  }
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const overrides = {};
  for (let index = args.indexOf("--source"); index >= 0; index = args.indexOf("--source")) {
    const [id, ...path] = (args[index + 1] ?? "").split("=");
    overrides[id] = path.join("=");
    args.splice(index, 2);
  }
  const file = args.find(arg => arg !== "--json");
  if (!file || !existsSync(file)) { console.error("사용: node verify-quotes.mjs <evidence.md> [--source ID=원문경로 ...] [--json]"); process.exit(2); }
  const results = verifyEvidence(readFileSync(file, "utf8"), { runDir: dirname(resolve(file)), overrides });
  console.log(json ? JSON.stringify(results, null, 2) : results.length ? toMarkdown(results) : "판정 이유에 대조할 인용문이 없음");
  const failed = results.filter(r => r.result === "불일치").length;
  const skipped = results.filter(r => r.result === "대조 불가").length;
  console.error(`인용문 ${results.length}개 · 불일치 ${failed} · 대조 불가 ${skipped}`);
  process.exitCode = failed ? 1 : 0;
}
