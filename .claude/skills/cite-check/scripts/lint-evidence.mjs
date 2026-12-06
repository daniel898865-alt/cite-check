#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROJECT_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const EVIDENCE = ["ID", "논문(저자, 연도)", "DOI/링크", "열람", "대상", "지표", "방향", "효과 출처", "판정", "판정 이유", "원문 위치", "적용 한계", "검수"];
const REVIEW = ["ID", "작성자 판정", "검수자 판정", "결과", "사람이 볼 곳"];
const DIRECT = "직접 근거 후보";
const HOLD = "보류";
const EXCLUDE = "제외";
const VERDICTS = [DIRECT, "참고 근거", HOLD, EXCLUDE];
const CLAIM_TYPES = ["관측", "연관", "추정"];
// 주장 유형별로 직접 근거 후보가 될 수 있는 효과 출처.
// 관측(인과·효과 주장)은 개입을 실제로 측정한 결과만, 연관 주장은 관찰 연구도, 추정 주장은 모델 값도 허용한다.
const DIRECT_SOURCES = { 관측: ["실측"], 연관: ["실측", "관찰"], 추정: ["실측", "관찰", "시뮬레이션", "혼합"] };
const ALLOWED = {
  열람: ["전문", "초록만", "열람 실패"],
  대상: ["포함", "좁음", "다름", "미확인"],
  지표: ["일치", "불일치", "미확인"],
  방향: ["일치", "반대", "혼합", "미확인"],
  "효과 출처": ["실측", "관찰", "시뮬레이션", "혼합", "미확인"],
  판정: VERDICTS,
  검수: ["일치", "충돌", "미검수"],
};
const EMPTYISH = /^(?:|-|—|미확인|추정|\?|n\/a|없음|unverified|not verified|none)$/i;

// 영문 표 지원: 열 이름·절 제목·정해진 값을 한국어 표기로 바꿔 같은 규칙으로 검사한다.
const ALIASES = new Map(Object.entries({
  "source (authors, year)": "논문(저자, 연도)", "paper (authors, year)": "논문(저자, 연도)", "doi/link": "DOI/링크",
  access: "열람", scope: "대상", population: "대상", outcome: "지표", metric: "지표", direction: "방향",
  "effect source": "효과 출처", verdict: "판정", reason: "판정 이유", location: "원문 위치", "source location": "원문 위치",
  limits: "적용 한계", limitations: "적용 한계", review: "검수",
  "writer verdict": "작성자 판정", "reviewer verdict": "검수자 판정", result: "결과", "where to look": "사람이 볼 곳",
  target: "적용 대상", intervention: "개입", "outcome measure": "측정 지표", "direction of effect": "효과 방향", "claim type": "주장 유형",
  "full text": "전문", "abstract only": "초록만", "not accessible": "열람 실패",
  covered: "포함", narrower: "좁음", different: "다름", unverified: "미확인",
  match: "일치", mismatch: "불일치", opposite: "반대", mixed: "혼합",
  measured: "실측", observational: "관찰", simulation: "시뮬레이션", modeled: "시뮬레이션",
  "direct evidence candidate": DIRECT, "background evidence": "참고 근거", hold: HOLD, exclude: EXCLUDE,
  agree: "일치", conflict: "충돌", "not reviewed": "미검수",
  observed: "관측", association: "연관", estimated: "추정",
}));
const HEADINGS = {
  문장: ["claim"], 근거표: ["evidence table", "evidence"],
  "작성·검수 대조": ["writer-reviewer reconciliation", "reconciliation"], "사람 확인": ["human check", "human review"],
};
const alias = value => ALIASES.get(value.toLowerCase()) ?? value;
const LOCATOR = /(?:\bp{1,2}\.?\s*\d|\b(?:table|fig(?:ure)?\.?|section)\s+[\dIVX]+|\d+\s*(?:쪽|페이지|절|장)|(?:표|그림)\s*\d|§\s*\S)/iu;

const clean = value => (value ?? "").trim().replace(/^\*\*(.+)\*\*$/, "$1").replace(/^`(.+)`$/, "$1");
const cells = line => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
  .split(/(?<!\\)\|/).map(cell => alias(clean(cell.replace(/\\\|/g, "|"))));

function sectionAfter(lines, heading) {
  const names = [heading, ...(HEADINGS[heading] ?? [])].map(name => "## " + name.toLowerCase());
  const marker = lines.findIndex(line => names.includes(line.trim().toLowerCase()));
  if (marker < 0) return [];
  const section = [];
  for (const line of lines.slice(marker + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    section.push(line);
  }
  return section;
}

function tableAfter(lines, heading, columns, errors) {
  const section = sectionAfter(lines, heading);
  const headerIndex = section.findIndex(line => line.trim().startsWith("|"));
  const headers = headerIndex === -1 ? [] : cells(section[headerIndex]);
  const omitted = columns.filter(column => !headers.includes(column));
  if (omitted.length || new Set(headers).size !== headers.length) {
    errors.push(heading + " 머리행이 잘못됨 (누락: " + omitted.join(", ") + ")");
    return [];
  }
  const divider = cells(section[headerIndex + 1] ?? "");
  if (divider.length !== headers.length || !divider.every(value => /^:?-{3,}:?$/.test(value))) {
    errors.push(heading + " 구분행이 잘못됨");
    return [];
  }
  const rows = [];
  for (let index = headerIndex + 2; section[index]?.trim().startsWith("|"); index++) {
    const values = cells(section[index]);
    if (values.length !== headers.length) {
      errors.push(heading + " " + (values[0] || "?") + ": 열 수가 다름 (셀 안의 |는 \\|로 표기)");
      continue;
    }
    const row = Object.fromEntries(headers.map((name, column) => [name, values[column]]));
    rows.push(row);
  }
  return rows;
}

function indexRows(rows, label, errors) {
  const indexed = new Map();
  for (const row of rows) {
    if (EMPTYISH.test(row.ID) || indexed.has(row.ID)) {
      errors.push(label + ": 비어 있거나 중복된 ID " + (row.ID || "(없음)"));
      continue;
    }
    indexed.set(row.ID, row);
  }
  return indexed;
}

function sourceReference(value, root) {
  const linked = value.match(/^\[[^\]]+\]\((?:<([^>]+)>|([^()]+))\)$/u);
  const source = (linked?.[1] ?? linked?.[2] ?? value).trim().replace(/^<([^>]+)>$/, "$1");
  if (/^(?:doi:\s*)?10\.\d{4,9}\/[^\s]+$/i.test(source)) return true;
  if (/^https?:\/\/[^\s]+$/i.test(source)) {
    try {
      return Boolean(new URL(source).hostname);
    } catch {
      return false;
    }
  }
  if (!/\.(?:pdf|md|txt)$/i.test(source)) return false;
  try {
    return statSync(resolve(root, source), { throwIfNoEntry: false })?.isFile() ?? false;
  } catch {
    return false;
  }
}

// 판정 칸 뒤의 괄호 메모를 떼고(영문 값은 한국어로 바꿔) 허용 판정인지 본다.
const verdictOf = raw => {
  const value = alias((raw ?? "").replace(/\s*[(（].*$/, "").trim());
  return VERDICTS.includes(value) ? value : raw;
};

function checkReview(row, comparison, errors) {
  const id = row.ID;
  if (!comparison) {
    errors.push(id + ": 작성·검수 대조 행이 없음");
    return;
  }
  // 판정 칸 뒤의 괄호 메모는 허용한다. 예: "참고 근거 (지표 일치)". 칸은 반드시 허용 판정으로 시작해야 한다.
  const writer = verdictOf(comparison["작성자 판정"]);
  const reviewer = verdictOf(comparison["검수자 판정"]);
  const result = alias(comparison["결과"].replace(/\s*[(（].*$/, "").trim()).match(/^(일치|충돌|미검수)(?=$|[\s(（])/)?.[1];
  if (!VERDICTS.includes(writer) || result !== row.검수) {
    errors.push(id + ": 근거표와 작성·검수 대조의 결과가 일치해야 함");
    return;
  }
  if (result === "일치" && (writer !== reviewer || writer !== row.판정)) {
    errors.push(id + ": 일치이면 작성자·검수자·최종 판정이 같아야 함");
  }
  if (result === "충돌" && (!VERDICTS.includes(reviewer) || writer === reviewer || row.판정 !== HOLD
      || !(LOCATOR.test(comparison["사람이 볼 곳"]) || comparison["사람이 볼 곳"] === "미확인"))) {
    errors.push(id + ": 충돌이면 양쪽 판정, 최종 보류, 사람이 볼 원문 위치(또는 미확인)가 필요함");
  }
  if (result === "미검수" && (!(EMPTYISH.test(reviewer) || reviewer === "미검수")
      || row.판정 !== (writer === DIRECT ? HOLD : writer))) {
    errors.push(id + ": 미검수이면 검수자 판정을 비우고 작성자의 직접 근거 후보는 보류해야 함");
  }
}

function checkHumanStatus(text, lines, errors) {
  const rawStatus = text.match(/^(?:상태|status):[ \t]*(.+)$/im)?.[1] ?? "";
  const status = rawStatus.replace(/\*\*/g, "").trim()
    .replace(/^review draft/i, "검토 초안").replace(/^human checked/i, "사람 확인 완료");
  const section = sectionAfter(lines, "사람 확인").join("\n");
  const FIELD = { checker: "확인자", date: "일시", "rows re-opened": "원문을 다시 열어 본 행", decision: "결정" };
  const fields = Object.fromEntries([...section.matchAll(/^- (확인자|일시|원문을 다시 열어 본 행|결정(?:\([^)]*\))?|checker|date|rows re-opened|decision(?:\([^)]*\))?):[ \t]*([^\r\n]*)/gim)]
    .map(([, label, value]) => [FIELD[label.toLowerCase().replace(/\(.*$/, "")] ?? label.replace(/^결정\(.+\)$/, "결정"), value.trim()]));
  const labels = ["확인자", "일시", "원문을 다시 열어 본 행", "결정"];
  if (labels.some(label => !Object.hasOwn(fields, label))) {
    errors.push("사람 확인 구역에 확인자·일시·원문을 다시 열어 본 행·결정 네 칸이 필요함");
  }
  if (/^검토 초안(?:\s*\([^)]*\))?$/.test(status)) {
    if (labels.some(label => !EMPTYISH.test(fields[label] ?? ""))) {
      errors.push("검토 초안이면 사람 확인 네 칸을 비워 둘 것");
    }
  } else if (/^사람 확인 완료\s*\([^()]+\)$/.test(status)) {
    if (labels.some(label => EMPTYISH.test(fields[label] ?? ""))) {
      errors.push("사람 확인 완료에는 확인자·일시·확인 행·결정이 모두 필요함");
    }
  } else {
    errors.push("상태는 '검토 초안' 또는 '사람 확인 완료(일시)'여야 함");
  }
}

export function lint(text, { projectRoot = PROJECT_ROOT } = {}) {
  const errors = [];
  const lines = text.split(/\r?\n/);
  const claimRows = tableAfter(lines, "문장", ["적용 대상", "개입", "측정 지표", "효과 방향", "주장 유형"], errors);
  const claimType = claimRows[0]?.["주장 유형"] ?? null;
  if (claimRows.length !== 1 || !CLAIM_TYPES.includes(claimType)) {
    errors.push("문장 표에 주장 유형이 관측·연관·추정 중 하나인 한 행이 필요함");
  }
  const rows = tableAfter(lines, "근거표", EVIDENCE, errors);
  const indexed = indexRows(rows, "근거표", errors);
  if (!indexed.size) errors.push("근거표에 행이 없음");
  const reviews = indexRows(tableAfter(lines, "작성·검수 대조", REVIEW, errors), "작성·검수 대조", errors);
  for (const id of reviews.keys()) {
    if (!indexed.has(id)) errors.push(id + ": 대조 행에 대응하는 근거표 행이 없음");
  }
  for (const row of indexed.values()) {
    const id = row.ID;
    for (const [name, allowed] of Object.entries(ALLOWED)) {
      if (!allowed.includes(row[name])) errors.push(id + ": '" + name + "' 값 \"" + row[name] + "\"은 허용 값이 아님");
    }
    if (EMPTYISH.test(row["판정 이유"])) errors.push(id + ": 판정 이유가 비어 있음");
    // 제외(철회·무관 등)는 인용하지 않는 판정이므로 열람·위치 요건을 묻지 않는다. 이유는 필요하다.
    if (row.판정 !== HOLD && row.판정 !== EXCLUDE) {
      if (!sourceReference(row["DOI/링크"], projectRoot)) {
        errors.push(id + ": DOI/링크에 DOI, HTTP(S) URL, 또는 열 수 있는 로컬 PDF·Markdown·TXT 경로가 필요함");
      }
      if (row.열람 !== "전문") errors.push(id + ": 열람이 전문이 아님 (보류여야 함)");
      if (!LOCATOR.test(row["원문 위치"])) errors.push(id + ": 원문 위치가 확인되지 않음 (p. 6, Table 2, § Methods 등의 형식 사용)");
      // 지표가 '불일치'로 판명되면 문장 지표의 효과값은 원문에 없으므로 효과 출처는 '미확인'이 정상이고
      // 판정은 참고 근거로 남을 수 있다(criteria §3 첫 행: 온도만 측정 → 참고 근거).
      if (row.지표 === "미확인" || (row.지표 !== "불일치" && row["효과 출처"] === "미확인")) {
        errors.push(id + ": 지표나 효과 출처가 미확인이면 보류여야 함");
      }
    }
    if (row.판정 === DIRECT) {
      for (const column of ["대상", "지표", "방향"]) {
        const required = column === "대상" ? "포함" : "일치";
        if (row[column] !== required) errors.push(id + ": 직접 근거 후보는 '" + column + "' 값이 '" + required + "'이어야 함");
      }
      const allowedSources = DIRECT_SOURCES[claimType] ?? [];
      if (!allowedSources.includes(row["효과 출처"])) {
        errors.push(id + ": 주장 유형이 " + claimType + "인데 효과 출처가 '" + row["효과 출처"] + "' (허용: " + allowedSources.join("·") + ")"
          + (claimType === "관측" ? " — 관찰 연구의 연관이나 모델 값으로 관측(인과) 주장을 직접 뒷받침할 수 없음" : ""));
      }
      if (row.검수 !== "일치") errors.push(id + ": 직접 근거 후보는 검수가 '일치'여야 함");
    }
    checkReview(row, reviews.get(id), errors);
  }
  checkHumanStatus(text, lines, errors);
  return { errors, rows, claimType };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("사용법: node lint-evidence.mjs <evidence.md> [evidence.md ...]");
    process.exitCode = 2;
  }
  for (const file of files) {
    try {
      const { errors, rows, claimType } = lint(readFileSync(file, "utf8"));
      const tally = Object.create(null);
      for (const row of rows) tally[row.판정] = (tally[row.판정] ?? 0) + 1;
      console.log(file + ": " + (claimType ?? "?") + " · " + rows.length + "행 · " + JSON.stringify(tally));
      for (const error of errors) console.error("  ✗ " + error);
      console.log(errors.length ? "  규칙 위반 " + errors.length + "건" : "  ✓ 규칙 위반 없음");
      if (errors.length) process.exitCode = 1;
    } catch (error) {
      console.error(file + ": 파일을 점검할 수 없음 (" + (error.code ?? error.message) + ")");
      process.exitCode = 1;
    }
  }
}
