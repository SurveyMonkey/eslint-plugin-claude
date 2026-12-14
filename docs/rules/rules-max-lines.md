---
type: Reference
description: The ESLint rule claude/rules-max-lines, which reports a rule file below .claude/rules of more than 200 lines, the docs target for adherence, with a max option.
owner: brianespinosa
created: 2026-10-10
related_issues: [13]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/rules-max-lines

📝 Keep a rule file at or under 200 lines.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                      |
| -------- | -------------------------- |
| limit    | `**/.claude/rules/**/*.md` |

## Rule details

The docs set a target of 200 lines for an instruction file. A longer file uses more context and
can reduce adherence.[^large] Claude Code does not act at 200 lines. Its startup warning counts
characters: with a 200K context window, it starts at 40,000 characters per file.[^large]
`claude-md-startup-max-chars` checks that size for a rule file with no `paths`, and
`claude-md-on-demand-max-chars` checks the size limit of a rule file that loads on demand.

The rule counts the lines of each Markdown file below `.claude/rules/`, at any depth. It reports a
file of more than `max` lines, once, at the start of the file. A file of exactly 200 lines passes.
The count includes the frontmatter and the blank lines. A line end ends a line, so it does not
start a new one.

Fail, with the option `{ max: 5 }`, for a rule file of six lines or more:

```markdown
---
paths:
  - "src/**/*.ts"
---

Validate input at the boundary.
Keep each function short.
```

Pass, in the same configuration:

```markdown
---
paths:
  - "src/**/*.ts"
---

Validate input at the boundary.
```

The rule checks a file below `.claude/rules/` only. A file named `CLAUDE.md` or `AGENTS.md` in that
folder is a rule file, so the rule checks it. `claude-md-max-lines` checks the other instruction
files, and an imported file below `.claude/rules/` is left to this rule.

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/rules-max-lines': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name  | Description                 | Type    | Default |
| :---- | :-------------------------- | :------ | :------ |
| `max` | The most lines in the file. | Integer | `200`   |

<!-- end auto-generated rule options list -->

```js
'claude/rules-max-lines': ['warn', { max: 300 }]
```

The default is the target in the docs.[^large] Claude Code does not act at the target, so the
schema sets no maximum. A config that sets only the severity keeps the
default. At another value, the message gives the configured limit and does not say what the docs
recommend.

## Sources

[^large]: [How Claude remembers your project: My CLAUDE.md is too large](https://code.claude.com/docs/en/memory#my-claude-md-is-too-large)
