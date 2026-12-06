// 서지 자동 확인 시험. 네트워크 없이 Crossref 응답 형태의 고정 자료로 판정 규칙을 확인한다.
// 실행: node --test tests/check-refs.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { assess, parseBib, extractDois, normalizeDoi, titleSimilarity, checkAll, toMarkdown } from "../.claude/skills/cite-check/scripts/check-refs.mjs";

const meta = (over = {}) => ({
  title: ["Thermal and Lighting Consumption Savings in Classrooms Retrofitted with Shading Devices in a Hot Climate"],
  issued: { "date-parts": [[2018, 10, 17]] },
  author: [{ family: "Calama-González", given: "Carmen María" }],
  ...over,
});
const cited = { title: "Thermal and lighting consumption savings in classrooms retrofitted with shading devices in a hot climate", year: "2018", author: String.raw`Calama-Gonz\'alez` };

test("서지가 맞으면 확인됨", () => assert.equal(assess("10.3390/en11102790", meta(), cited).status, "확인됨"));
test("Crossref에 없는 DOI(404)는 DOI 없음", () => assert.equal(assess("10.9999/x", null, cited).status, "DOI 없음"));
test("응답이 없으면 확인 불가", () => assert.equal(assess("10.1/x", undefined).status, "확인 불가"));
test("updated-by에 retraction이 있으면 철회", () => {
  const r = assess("10.1/x", meta({ "updated-by": [{ type: "retraction", DOI: "10.1/notice", updated: { "date-time": "2010-02-06T00:00:00Z" } }] }), cited);
  assert.equal(r.status, "철회");
  assert.match(r.notes.join(), /10\.1\/notice 2010-02-06/);
});
test("제목이 RETRACTED로 시작해도 철회", () => assert.equal(assess("10.1/x", meta({ title: ["RETRACTED: Some study"] })).status, "철회"));
test("정정 공지만 있으면 정정·우려 공지", () => assert.equal(assess("10.1/x", meta({ "updated-by": [{ type: "correction", label: "Correction", DOI: "10.1/c" }] }), cited).status, "정정·우려 공지"));
test("제목이 다르면 서지 불일치", () => {
  const r = assess("10.1/x", meta(), { ...cited, title: "Deep learning prediction of hospital readmission" });
  assert.equal(r.status, "서지 불일치");
  assert.match(r.notes.join(), /제목 다름/);
});
test("연도가 2년 이상 다르면 불일치, 1년 차이는 허용(온라인 선공개)", () => {
  assert.equal(assess("10.1/x", meta(), { ...cited, year: "2015" }).status, "서지 불일치");
  assert.equal(assess("10.1/x", meta(), { ...cited, year: "2019" }).status, "확인됨");
});
test("첫 저자가 다르면 불일치, 악센트·하이픈 차이는 같은 이름으로 본다", () => {
  assert.equal(assess("10.1/x", meta(), { ...cited, author: "Kim" }).status, "서지 불일치");
  assert.equal(assess("10.1/x", meta(), { ...cited, author: "Calama Gonzalez" }).status, "확인됨");
});
test("BibTeX: doi·제목·첫 저자 성·연도를 읽는다", () => {
  const [a, b] = parseBib(`@article{k1,\n author = {Calama-Gonz{\\'a}lez, Carmen and Su{\\'a}rez, Rafael},\n title = {Thermal and {Lighting} Savings},\n year = {2018}, doi = {https://doi.org/10.3390/EN11102790}\n}\n@misc{k2, author = "Wang Haisong", title = "X", year = 2024}`);
  assert.equal(a.key, "k1"); assert.equal(a.doi, "10.3390/en11102790"); assert.equal(a.title, "Thermal and Lighting Savings"); assert.equal(a.year, "2018"); assert.match(a.author, /^Calama-Gonz/);
  assert.equal(b.doi, ""); assert.equal(b.author, "Haisong"); assert.equal(b.year, "2024");
});
test("본문에서 DOI를 뽑고 중복과 끝 문장부호를 제거한다", () => {
  assert.deepEqual(extractDois("see https://doi.org/10.3390/en11102790. Also doi:10.1016/S0140-6736(97)11096-0, and 10.3390/en11102790"), ["10.3390/en11102790", "10.1016/s0140-6736(97)11096-0"]);
  assert.equal(normalizeDoi("DOI: 10.1000/ABC"), "10.1000/abc");
});
test("제목 일치도: 대소문자·문장부호 무시", () => assert.equal(titleSimilarity("A Study of X-Rays!", "a study of x rays"), 1));
test("checkAll: DOI 없는 BibTeX 항목은 조회하지 않고 원문 확인으로 표시", async () => {
  const calls = [];
  const results = await checkAll([{ key: "a", doi: "10.3390/en11102790", ...cited }, { key: "b", doi: "" }], { fetcher: async doi => { calls.push(doi); return meta(); }, pause: 0 });
  assert.deepEqual(calls, ["10.3390/en11102790"]);
  assert.equal(results[0].status, "확인됨");
  assert.match(results[1].status, /DOI 미기재/);
  assert.match(toMarkdown(results), /\| a \| 10\.3390\/en11102790 \| 확인됨 \| 원문 대조 진행 \|/);
});
