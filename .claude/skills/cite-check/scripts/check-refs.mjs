#!/usr/bin/env node
// 서지 자동 확인: DOI가 실제로 있는지, 제목·연도·첫 저자가 맞는지, 철회·정정 공지가 있는지 Crossref 공개 API로 확인한다.
// API 키가 필요 없고 외부 패키지도 쓰지 않는다. 요청에는 DOI만 보내며 사용자 정보는 넣지 않는다.
//
// 사용:
//   node check-refs.mjs 10.3390/en11102790 10.1016/S0140-6736(97)11096-0
//   node check-refs.mjs refs.bib                 # BibTeX: doi·title·author·year를 읽어 대조
//   node check-refs.mjs manuscript.md            # 본문에서 DOI만 뽑아 확인
//   node check-refs.mjs refs.bib --json          # 표 대신 JSON
// 종료 코드: 0 = 모두 확인됨, 1 = 확인이 필요한 항목 있음, 2 = 입력 오류
import { readFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>{}]+[^\s"'<>{}.,;:)\]])/gi;

const STATUS = {
  OK: "확인됨",
  MISSING: "DOI 없음",
  RETRACTED: "철회",
  NOTICE: "정정·우려 공지",
  MISMATCH: "서지 불일치",
  UNREACHABLE: "확인 불가",
};
// 근거표 판정에 주는 권고
const ADVICE = {
  [STATUS.OK]: "원문 대조 진행",
  [STATUS.MISSING]: "보류 — DOI 오타인지, 존재하지 않는 문헌인지 원문으로 확인",
  [STATUS.RETRACTED]: "제외 — 철회 논문",
  [STATUS.NOTICE]: "공지 내용을 읽고 해당 결과가 바뀌었는지 확인",
  [STATUS.MISMATCH]: "보류 — 인용한 제목·저자·연도가 DOI와 다름",
  [STATUS.UNREACHABLE]: "네트워크 문제 — 나중에 다시 확인하거나 원문으로 확인",
};

export function normalizeDoi(raw) {
  return String(raw).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").toLowerCase();
}

const words = text => new Set(String(text ?? "").toLowerCase()
  .replace(/<[^>]+>/g, " ").replace(/[{}\\]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/)
  .filter(word => word.length > 2 || /[^\x00-\x7f]/.test(word)));

export function titleSimilarity(a, b) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return null;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared++;
  return shared / Math.min(x.size, y.size);
}

// Crossref 메타데이터(message)와 인용 정보(expected)를 비교해 상태를 정한다. 네트워크 없이 시험할 수 있는 순수 함수.
export function assess(doi, meta, expected = {}) {
  if (meta === null) return { doi, status: STATUS.MISSING, notes: ["Crossref에 등록되지 않은 DOI"] };
  if (meta === undefined) return { doi, status: STATUS.UNREACHABLE, notes: ["Crossref 응답 없음"] };
  const notes = [];
  const title = (meta.title ?? [])[0] ?? "";
  const year = meta.issued?.["date-parts"]?.[0]?.[0] ?? meta.published?.["date-parts"]?.[0]?.[0] ?? null;
  const family = meta.author?.[0]?.family ?? meta.author?.[0]?.name ?? "";
  const updates = meta["updated-by"] ?? [];
  const retraction = updates.find(update => /retraction|withdrawal|removal/i.test(update.type ?? ""))
    ?? (/^\s*(retracted|withdrawn)\b/i.test(title) ? { type: "retraction", DOI: "(제목에 RETRACTED 표기)" } : null);
  const notices = updates.filter(update => update !== retraction && /correction|erratum|corrigendum|concern/i.test(update.type ?? ""));
  if (retraction) notes.push(`철회 공지 ${retraction.DOI ?? ""} ${retraction.updated?.["date-time"]?.slice(0, 10) ?? ""}`.trim());
  for (const notice of notices) notes.push(`${notice.label ?? notice.type} 공지 ${notice.DOI ?? ""}`.trim());
  const mismatches = [];
  if (expected.title) {
    const similarity = titleSimilarity(expected.title, title);
    if (similarity !== null && similarity < 0.6) mismatches.push(`제목 다름(일치도 ${similarity.toFixed(2)}): Crossref "${title}"`);
  }
  if (expected.year && year && Math.abs(Number(expected.year) - year) > 1) mismatches.push(`연도 다름: 인용 ${expected.year} ↔ Crossref ${year}`);
  if (expected.author && family) {
    const cited = String(expected.author).toLowerCase().normalize("NFKD").replace(/[^\p{L}]/gu, "");
    const actual = String(family).toLowerCase().normalize("NFKD").replace(/[^\p{L}]/gu, "");
    if (cited && actual && !cited.includes(actual) && !actual.includes(cited)) mismatches.push(`첫 저자 다름: 인용 ${expected.author} ↔ Crossref ${family}`);
  }
  notes.push(...mismatches);
  const status = retraction ? STATUS.RETRACTED : mismatches.length ? STATUS.MISMATCH : notices.length ? STATUS.NOTICE : STATUS.OK;
  return { doi, status, title, year, firstAuthor: family, notes };
}

// BibTeX 항목에서 doi·title·첫 저자 성·year를 읽는다(간단한 파서: 중괄호 균형만 맞춘다).
export function parseBib(text) {
  const entries = [];
  const starts = [...text.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,/g)];
  for (let index = 0; index < starts.length; index++) {
    const begin = starts[index].index + starts[index][0].length;
    const end = index + 1 < starts.length ? starts[index + 1].index : text.length;
    const body = text.slice(begin, end);
    const field = name => {
      const match = body.match(new RegExp("\\b" + name + "\\s*=\\s*(\\{((?:[^{}]|\\{[^{}]*\\})*)\\}|\"([^\"]*)\"|(\\d+))", "i"));
      return match ? (match[2] ?? match[3] ?? match[4] ?? "").replace(/[{}]/g, "").replace(/\s+/g, " ").trim() : "";
    };
    const author = field("author").split(/\s+and\s+/i)[0] ?? "";
    const family = author.includes(",") ? author.split(",")[0].trim() : author.split(/\s+/).pop() ?? "";
    entries.push({ key: starts[index][2], doi: field("doi") ? normalizeDoi(field("doi")) : "", title: field("title"), author: family, year: field("year") });
  }
  return entries;
}

export function extractDois(text) {
  return [...new Set([...String(text).matchAll(DOI_RE)].map(match => normalizeDoi(match[1])))];
}

async function fetchMeta(doi, { retries = 1 } = {}) {
  const url = "https://api.crossref.org/works/" + encodeURIComponent(doi);
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": "cite-check-skill/2 (reference checker)" }, signal: AbortSignal.timeout(15000) });
      if (response.status === 404) return null;
      if (response.ok) return (await response.json()).message;
    } catch { /* 다시 시도 */ }
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  return undefined;
}

export async function checkAll(items, { fetcher = fetchMeta, pause = 300 } = {}) {
  const results = [];
  for (const item of items) {
    if (!item.doi) { results.push({ key: item.key, doi: "", status: "DOI 없음(인용에 DOI 미기재)", notes: ["BibTeX에 doi 필드가 없음 — 원문으로 확인"] }); continue; }
    results.push({ key: item.key, ...assess(item.doi, await fetcher(item.doi), item) });
    if (pause) await new Promise(resolve => setTimeout(resolve, pause));
  }
  return results;
}

export function toMarkdown(results) {
  const escape = value => String(value ?? "").replace(/\|/g, "\\|");
  const lines = ["| 인용 | DOI | 상태 | 권고 | 메모 |", "|---|---|---|---|---|"];
  for (const r of results) lines.push(`| ${escape(r.key ?? "—")} | ${escape(r.doi || "—")} | ${escape(r.status)} | ${escape(ADVICE[r.status] ?? "원문으로 확인")} | ${escape((r.notes ?? []).join("; "))} |`);
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const items = [];
  for (const arg of args.filter(a => a !== "--json")) {
    if (existsSync(arg)) {
      const text = readFileSync(arg, "utf8");
      if (/\.bib$/i.test(arg)) items.push(...parseBib(text));
      else items.push(...extractDois(text).map(doi => ({ key: doi, doi })));
    } else if (normalizeDoi(arg).startsWith("10.")) items.push({ key: normalizeDoi(arg), doi: normalizeDoi(arg) });
    else { console.error("DOI도 파일도 아님: " + arg); process.exit(2); }
  }
  if (!items.length) { console.error("사용: node check-refs.mjs <DOI | refs.bib | 원고.md> ... [--json]"); process.exit(2); }
  const results = await checkAll(items);
  console.log(json ? JSON.stringify(results, null, 2) : toMarkdown(results));
  process.exitCode = results.every(r => r.status === STATUS.OK) ? 0 : 1;
}
