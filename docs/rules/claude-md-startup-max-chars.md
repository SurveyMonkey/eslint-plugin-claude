---
type: Reference
description: The ESLint rule claude/claude-md-startup-max-chars, which reports a CLAUDE.md, CLAUDE.local.md or rule file that loads at session start, or a file that such a CLAUDE.md imports, of more than 40,000 characters, the size at which Claude Code warns at startup, with a max option.
owner: brianespinosa
created: 2026-12-14
related_issues: [1407]
stale_after: 2027-06-14
generated:
  by: claude-code
  at: 2026-12-14T00:00:00Z
---

# claude/claude-md-startup-max-chars

📝 Keep an instruction file that loads at session start at or under 40,000 characters.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                            |
| -------- | ---------------------------------------------------------------- |
| limit    | `**/CLAUDE.md`, `**/CLAUDE.local.md`, `**/.claude/rules/**/*.md` |

## Rule details

Claude Code shows a warning at startup and in `/status` for a large file that loads at session
start. This applies to a CLAUDE.md, a rules file and an `@path` import.
With a 200K context window, the warning starts at 40,000 characters per file.[^large]

The rule checks these files, which load at launch:

- The `CLAUDE.md`, `.claude/CLAUDE.md` and `CLAUDE.local.md` of the start folder.[^load] Also
  the files that they import with `@path`, to the depth of four hops.[^import] An import loads
  a file with the file that imports it. So an imported subfolder `CLAUDE.md` file, subfolder
  rule file or rule file with `paths` loads at launch too.[^import] The rule reports it at the
  import, and `claude-md-on-demand-max-chars` does not report it.
- A rule file in the project `.claude/rules/`, at any depth, with no `paths`.[^rules] The rule
  reads an empty `paths` value as no scope. If the YAML does not parse, Claude Code loads the
  rule as if it had no `paths`.[^rule]

The docs tell you to count the characters with `wc -m`.[^end] The rule counts as `wc -m` does in
a UTF-8 locale: one for each code point. So `é` counts one, not two bytes, and an emoji counts
one, not two UTF-16 units. A carriage return counts. The comparison is exact: a file of 40,000
characters passes, and a file of 40,001 reports. The report is at the start of the file. For an
imported file, the report is at the import of the linted file that leads to it. The report names
the imported file.

The start folder is where you start Claude Code. A lint run cannot know it. The home of a file is
the folder that holds the file, or that holds its `.claude/` folder. The rule takes the git top
above the home as the start, as `claude-md-on-demand-max-chars` does. Without a `.git`, the start
is the home. The two rules split the instruction files between them:

- This rule checks the files of the start folder that load at launch, and the files that they
  import.
- `claude-md-on-demand-max-chars` checks a `CLAUDE.md` file or a `.claude/rules/` file in a
  subfolder. It also checks a project rule file with `paths`. These files load on demand. When a
  startup file imports such a file, this rule reports it, and the other rule does not.

A session that starts in a subfolder of the repository loads the files of that subfolder at
launch. This rule does not report them. `claude-md-on-demand-max-chars` reports them at the same
default size, except a file that a startup file imports.

Not checked:

- The files in `~/.claude/`, which are out of the repository (ADR 001, Decision 14).
- The imports of a rule file. The docs name the imports of a `CLAUDE.md` or `CLAUDE.local.md`
  file only.[^import]
- An imported file that loads at launch with no import. These are the `CLAUDE.md` files of the
  start folder, and a project rule file with no `paths`. The rule lints such a file on its own.
- A `CLAUDE.local.md` in a `.claude/` folder, as the linted file. Claude Code does not load it
  from that place, and `claude-md-location` reports it. When an import loads it, the rule
  reports it at the import. The rule tests the path that Claude Code loads. So a root
  `CLAUDE.local.md` that is a link to such a file gets its reports.
- An `AGENTS.md`. Claude Code reads it only when no `CLAUDE.md` file counts, and the docs of the
  warning do not name it.[^large]
- An imported file that the rule cannot read, or that is out of the repository.
- A byte order mark at the start of the linted file. ESLint removes it before the rule runs, so
  the rule counts one character fewer than `wc -m`.
- The combined size of the files. `claude-md-combined-size` checks it.

Fail, for a root `CLAUDE.md` of more than 40,000 characters:

```markdown
# Project

<!-- 40,001 characters of instructions -->
```

Pass: the same file with 40,000 characters or fewer.

No report from this rule: the same text in a rule file with `paths`. That file loads on demand,
and `claude-md-on-demand-max-chars` reports it.

Fail, at the import, for a root `CLAUDE.md` that imports a `pkg/CLAUDE.md` of more than 40,000
characters:

```markdown
# Project

@pkg/CLAUDE.md
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/claude-md-startup-max-chars': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name  | Description                      | Type    | Default |
| :---- | :------------------------------- | :------ | :------ |
| `max` | The most characters in the file. | Integer | `40000` |

<!-- end auto-generated rule options list -->

```js
'claude/claude-md-startup-max-chars': ['warn', { max: 150000 }]
```

The default is 40,000, the size at which the warning starts with a 200K context window.[^large]
The context window moves the number, so the schema sets no maximum. Set `max` to the size that
your team uses. The `recommended` and `strict` configs set no option.

At the default, the message says that Claude Code warns at startup about a file of more than
40,000 characters. At another value, the message gives the configured limit and does not say
that Claude Code warns there.

## Sources

[^large]: [How Claude remembers your project: My CLAUDE.md is too large](https://code.claude.com/docs/en/memory#my-claude-md-is-too-large)
[^end]: [How Claude remembers your project: Claude ignores the end of my subdirectory CLAUDE.md](https://code.claude.com/docs/en/memory#claude-ignores-the-end-of-my-subdirectory-claude-md)
[^load]: [How Claude remembers your project: How CLAUDE.md files load](https://code.claude.com/docs/en/memory#how-claude-md-files-load)
[^import]: [How Claude remembers your project: Import additional files](https://code.claude.com/docs/en/memory#import-additional-files)
[^rules]: [How Claude remembers your project: Set up rules](https://code.claude.com/docs/en/memory#set-up-rules)
[^rule]: [How Claude remembers your project: Rule frontmatter reference](https://code.claude.com/docs/en/memory#rules-frontmatter-reference)
