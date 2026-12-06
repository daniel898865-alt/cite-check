# Cite Check

**Does this paper actually support the sentence you want to cite?**

Cite Check is a Claude Code skill for **citation verification and claim-to-evidence checking**. Give it one research claim and sources. It checks what those sources studied, measured, and found, then asks a separate read-only reviewer to check the same evidence. It saves a Markdown report with source locations, reasons, and disagreements for your review.

[한국어 사용 안내](README.ko.md) · [Example report](examples/guard-test-evidence.md) · [Semester presentation and offline demo (Korean)](docs/presentation/README.md)

| Your claim | What the paper measured | Verdict |
| --- | --- | --- |
| Exterior shading reduced classroom cooling electricity. | Indoor temperature fell. | **Background evidence.** The measured outcome differs. |
| Exterior shading reduced classroom cooling electricity in the two classrooms studied. | Cooling electricity fell in those classrooms during the named study period. | **Direct evidence candidate.** Check the table and study conditions before citing. |
| Exterior shading reduced classroom cooling electricity. | The abstract reports savings, but the methods and results are unavailable. | **Hold.** The evidence needs further checking. |

## Quick start

Use [Claude Code](https://claude.com/claude-code) (CLI or the desktop app's **Code** tab) and Git. Node.js **18+** is optional for the report checker. The bundled demo requires no extra packages or plugins.

```sh
git clone https://github.com/daniel898865-alt/cite-check.git
cd cite-check
claude
```

In the desktop app, open the cloned **cite-check** folder in **Code** and start a new session. While the repository is private, clone with a GitHub account that has access.

Paste into Claude Code:

```text
/cite-check --demo en
```

The demo uses five bundled fictional papers and needs no paper downloads or external search. With the reviewer available, expect **one direct evidence candidate, three background sources, and one hold**. Compare your run with the [sample report](examples/guard-test-evidence.md). The `en` option gives an English summary. The report uses fixed Korean field names, listed below, so the same checker can validate each run.

To check the sample without running Claude, use this from the repository root:

```sh
node .claude/skills/cite-check/scripts/lint-evidence.mjs examples/guard-test-evidence.md
```

### Or install as a plugin (use it in any project)

Inside Claude Code:

```text
/plugin marketplace add daniel898865-alt/cite-check
/plugin install cite-check@cite-check
```

Then start a new session in your own project and run `/cite-check:cite-check --demo en`. The plugin brings the skill and the read-only reviewer (`cite-check:cite-reviewer`); reports still go to `runs/` in the project you opened. While the repository is private, your Git must already be signed in to an account with access (for HTTPS: `gh auth login` then `gh auth setup-git`). If you work inside a clone of this repository, you don't need the plugin.

## Check your own claim

Put a paper you can access in `private/`. Pass a DOI, URL, or local PDF, Markdown, or TXT file to the skill. Quote paths with spaces.

```text
/cite-check "Exterior shading lowered cooling electricity in the two classrooms studied." "private/my paper.pdf"
```

**A whole manuscript.** Point it at a Word (`.docx`), Markdown, TXT, or LaTeX draft (citations as `[@key]`, `\cite{}`, `[1]`, or `(Author, Year)`, with a `.bib` or a reference list):

```text
/cite-check --manuscript private/draft.docx
```

It extracts each cited sentence, checks every DOI against Crossref (does it exist, do title/author/year match, has it been **retracted**?), then runs a fast batch review. Try it on [examples/manuscript-sample.md](examples/manuscript-sample.md), which cites two real papers, one retracted paper, and one DOI that does not exist. The reference check alone runs without Claude:

```sh
node .claude/skills/cite-check/scripts/check-refs.mjs refs.bib        # or DOIs, or a manuscript
```

**Faster review.** Add `--quick` to send only direct-evidence candidates and unclear holds to the independent reviewer. Rows that will not be cited anyway (background, excluded) skip the second review.

**Many citations at once.** List claims and their sources in a table (see [batch input](.claude/skills/cite-check/templates/batch-input.md)) and run:

```text
/cite-check --batch private/my-manuscript-claims.md
```

Each claim gets its own reviewed evidence table, and `summary.md` puts unsupported claims, holds, and retracted sources first.

**Quotes are checked against the source.** Anything inside quotation marks in a report must appear word for word in the source text. A script confirms this and flags paraphrases presented as quotes:

```sh
node .claude/skills/cite-check/scripts/verify-quotes.mjs runs/<run>/evidence.md
```

**Share the result.** Turn one run, or a whole batch or manuscript folder, into a self-contained HTML page or a Word file for a supervisor or co-author:

```sh
node .claude/skills/cite-check/scripts/export-report.mjs runs/<run> --out report.html   # or report.docx
```

**Any field, Korean or English.** The rules compare the claim with what the source actually studied: scope, outcome, direction, numbers, and study design — *measured* (experiment or installed intervention), *observational* (association only), or *simulation*. A causal claim needs measured effects; an association claim may use observational data; an estimate may use a model. Retracted papers are excluded. Ask in English to get an English report ([template](.claude/skills/cite-check/templates/evidence-table.en.md)).

If your session has search access, a claim alone can start a search for up to five public papers. Cite Check records unavailable sources and asks for a local file or accessible link when it needs one. Reports and drafts are saved under `runs/<date>-<topic>/`. Git ignores `runs/` and `private/`.

| In the report | Meaning |
| --- | --- |
| `직접 근거 후보` | Direct evidence candidate. A human decides whether to cite. |
| `참고 근거` | Background evidence. Check which aspect of the claim differs. |
| `보류` | Hold. Source access, evidence, or review needs attention. |
| `제외` | Exclude. Retracted, or unrelated to the claim. |
| `원문 위치` / `검수` | Source location / reviewer status. |
| `상태: 검토 초안` | Draft pending human review. |

The main output is `evidence.md`. The same run keeps the source list, the writer's initial decision, the independent review, and the run log. The checker validates table consistency and local file references. Verify source meaning and external links by opening the original.

## Troubleshooting

- **Slash command missing:** Open Claude Code at the cloned repository root and start a new session. In the desktop app, use the **Code** tab. With the plugin, the command is `/cite-check:cite-check`.
- **Reviewer unavailable:** Open a new project session to load the bundled reviewer. Unreviewed direct evidence candidates go on hold, and the report records the review status.
- **PDF unreadable or source behind a paywall:** Supply an accessible original or a verified text copy. The report records what could be opened.
- **No Node.js:** Run the skill and use the manual checklist in the [decision rules](.claude/skills/cite-check/references/criteria.md).

## Test and contribute

Run `node --test tests/*.test.mjs` for repeatable checker and evaluation-set tests. The [evaluation set](eval/README.md) compares plain Claude with Cite Check on claim–source pairs (28 measured; 34 in v1.1, adding real medical and education papers). When reporting an issue or proposing a rule change, include a fictional or shareable claim, the expected and actual verdicts, and your Claude Code version. Keep private drafts and papers off GitHub. See the [team workflow](README.ko.md#협업과-기여), the issue templates, and the [improvement loop](docs/improvement-loop.md).

## License

[MIT](LICENSE) © 2026 Kang Taehwa, Cho Yunze. Papers referenced in `eval/real/` are not included; see each DOI for its own license.
