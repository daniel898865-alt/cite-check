// 플러그인 매니페스트가 Claude Code 문서 규칙을 지키는지 확인한다(공식 검증기 `claude plugin validate .`를 대신하지 않음).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => JSON.parse(readFileSync(join(root, path), "utf8"));
const plugin = read(".claude-plugin/plugin.json");
const market = read(".claude-plugin/marketplace.json");
const asList = value => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

test("plugin.json: kebab-case 이름과 SPDX 라이선스", () => {
  assert.match(plugin.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(plugin.license, "MIT");
  assert.ok(plugin.author?.name);
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

test("plugin.json: skills·agents 경로는 ./로 시작하고 실제로 있다", () => {
  for (const path of [...asList(plugin.skills), ...asList(plugin.agents)]) {
    assert.match(path, /^\.\//, path);
    assert.ok(!path.includes(".."), path);
    assert.ok(existsSync(join(root, path)), path);
  }
  for (const agent of asList(plugin.agents)) assert.ok(statSync(join(root, agent)).isFile() && agent.endsWith(".md"), "에이전트는 .md 파일만: " + agent);
  const skillDirs = asList(plugin.skills).flatMap(dir => readdirSync(join(root, dir)).map(name => join(root, dir, name, "SKILL.md")));
  assert.ok(skillDirs.some(existsSync), "skills 경로 아래에 SKILL.md가 있어야 함");
});

test("marketplace.json: 필수 항목과 플러그인 이름 일치", () => {
  assert.match(market.name, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
  assert.ok(!market.name.includes("..") && !/^anthropic|claude-plugins-official/i.test(market.name));
  assert.ok(market.owner?.name);
  const entry = market.plugins.find(item => item.name === plugin.name);
  assert.ok(entry, "마켓플레이스 항목 이름이 plugin.json 이름과 같아야 설치됨");
  assert.equal(entry.source, "./");
});

test("SKILL.md는 저장소 루트를 가정한 스크립트 경로를 쓰지 않는다", () => {
  const skill = readFileSync(join(root, ".claude/skills/cite-check/SKILL.md"), "utf8");
  assert.doesNotMatch(skill, /node \.claude\/skills\/cite-check\/scripts/);
  assert.match(skill, /\$\{CLAUDE_SKILL_DIR\}\/scripts\//);
  assert.match(skill, /cite-check:cite-reviewer/);
});
