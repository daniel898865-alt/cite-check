// 원고 인용 자동 추출 시험. 실행: node --test tests/extract-claims.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { extractClaims, splitSentences, findCitations, parseReferenceList, toBatchInput } from "../.claude/skills/cite-check/scripts/extract-claims.mjs";

const BIB = `@article{calama2018, author = {Calama-Gonz{\\'a}lez, Carmen}, title = {Thermal and Lighting Consumption Savings}, year = {2018}, doi = {10.3390/en11102790}}
@article{song2024, author = {Song, Yiming and Wang, Haisong}, title = {Optimization Potential of Side-Lit Windows}, year = {2024}, doi = {10.3390/buildings14123947}}
@book{nodoi, author = {Lee, Jiyoung}, title = {A Book Without DOI}, year = {2020}}`;

test("문장 분리: et al.·소수점·Fig.에서 자르지 않는다", () => {
  assert.deepEqual(splitSentences("Kim et al. found 12.5% savings (Fig. 2). Next sentence here."), ["Kim et al. found 12.5% savings (Fig. 2).", "Next sentence here."]);
  assert.deepEqual(splitSentences("첫 문장이다. 둘째 문장이다."), ["첫 문장이다.", "둘째 문장이다."]);
});

test("Pandoc [@key] 인용을 BibTeX DOI로 연결하고 문장에서 인용 표시를 지운다", () => {
  const { rows, unresolved } = extractClaims("외부 차양 교실의 에어컨 전력이 낮았다 [@calama2018]. 인용 없는 문장이다. 모델에서 냉방 에너지가 줄었다 [@song2024; @calama2018, p. 15].", { bibText: BIB });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { id: "C01", claim: "외부 차양 교실의 에어컨 전력이 낮았다.", sources: ["10.3390/en11102790"], labels: 1 });
  assert.deepEqual(rows[1].sources, ["10.3390/buildings14123947", "10.3390/en11102790"]);
  assert.deepEqual(unresolved, []);
});

test("LaTeX \cite·\citep와 주석을 처리한다", () => {
  const tex = String.raw`% 주석 \cite{song2024}` + "\n" + String.raw`Shading reduced AC electricity \citep[p.~15]{calama2018}. A model study agrees \cite{song2024,nodoi}.`;
  const { rows } = extractClaims(tex, { bibText: BIB, isTex: true });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].claim, "Shading reduced AC electricity.");
  assert.deepEqual(rows[1].sources, ["10.3390/buildings14123947", "bib:nodoi — A Book Without DOI"]);
});

test("번호식 [1], [2–3]을 원고 끝 참고문헌 목록과 연결한다", () => {
  const md = `Shading lowered cooling electricity [1]. Models agree [2–3].

## References
[1] Calama-González CM, et al. Thermal and lighting consumption savings. Energies 2018;11:2790. https://doi.org/10.3390/en11102790
[2] Song Y, Wang H. Optimization potential of side-lit windows. Buildings 2024. doi:10.3390/buildings14123947
[3] Lee J. A book without DOI. 2020.`;
  const { rows, unresolved } = extractClaims(md);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].sources, ["10.3390/en11102790"]);
  assert.equal(rows[1].sources[0], "10.3390/buildings14123947");
  assert.match(rows[1].sources[1], /^\[3\] Lee J\./);
  assert.deepEqual(unresolved, []);
});

test("저자-연도식 (Kim, 2020)·Song et al. (2024)을 연결하고 못 찾은 인용을 따로 보고한다", () => {
  const md = `외부 차양은 에어컨 전력을 줄였다 (Calama-González et al., 2018). Song et al. (2024) reported lower cooling energy in a model. 근거 없는 주장이다 (Park, 2019).

참고문헌
Calama-González, C. M., Suárez, R. (2018). Thermal and lighting consumption savings. Energies, 11, 2790. https://doi.org/10.3390/en11102790
Song, Y., Wang, H. (2024). Optimization potential. Buildings, 14, 3947. https://doi.org/10.3390/buildings14123947`;
  const { rows, unresolved } = extractClaims(md);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].claim, "외부 차양은 에어컨 전력을 줄였다.");
  assert.deepEqual(rows[0].sources, ["10.3390/en11102790"]);
  assert.deepEqual(rows[1].sources, ["10.3390/buildings14123947"]);
  assert.deepEqual(rows[2].sources, []);
  assert.equal(unresolved.length, 1);
  assert.match(unresolved[0], /^Park 2019/);
});

test("일괄 입력 표로 만들면 /cite-check --batch 형식(ID | 문장 | 원문)이 된다", () => {
  const output = toBatchInput(extractClaims("A claim [@calama2018]. Unknown [@missing].", { bibText: BIB }), "draft.md");
  assert.match(output, /\| ID \| 문장 \| 원문 \|/);
  assert.match(output, /\| C01 \| A claim\. \| 10\.3390\/en11102790 \|/);
  assert.match(output, /\| C02 \| Unknown\. \| 미확인 — 원문을 채우세요 \|/);
  assert.match(output, /## 원문을 찾지 못한 인용\n- missing/);
});

test("참고문헌 목록: 여러 줄에 걸친 항목을 합친다", () => {
  const entries = parseReferenceList("[1] Kim A. A long title\n   continued here. 2021. doi:10.1000/xyz\n[2] Lee B. Other. 2019.");
  assert.equal(entries.length, 2);
  assert.match(entries[0].text, /continued here/);
  assert.equal(entries[0].doi, "10.1000/xyz");
  assert.equal(findCitations("x [12]").numbers[0], 12);
});
