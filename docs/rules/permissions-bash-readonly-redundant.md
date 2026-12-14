---
type: Reference
description: The ESLint rule claude/permissions-bash-readonly-redundant, which reports a Bash allow rule for a built-in read-only command such as ls or cat, because Claude Code runs these commands without a prompt.
owner: brianespinosa
created: 2026-10-10
related_issues: [15]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/permissions-bash-readonly-redundant

📝 Do not write an allow rule for a read-only command that runs without a prompt.

⚠️ This rule _warns_ in the 🔒 `strict` config.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| practice | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json` |

The rule is `off` in `recommended`. It is a heuristic, so `strict` turns it on at `warn`.
The rule also lints the managed settings files: `managed-settings.json` and each `managed-settings.d/*.json` drop-in.
It reads no hidden drop-in, because Claude Code ignores it.

## Rule details

Claude Code has a built-in set of read-only Bash commands. They can run without a prompt on paths in your working directories, with the limits below. The set includes
`ls`, `cat`, `echo`, `pwd`, `head`, `tail`, `grep`, `find`, `wc`, `which`, `diff`, `stat`, `du` and `cd`.[^read-only]
To require a prompt for one of these commands, add an `ask` rule.[^read-only]

The rule reports an `allow` entry for `Bash` or `Monitor`. The entry names one of these commands alone (`Bash(ls)`), or, for `echo` and `pwd`, with a
final `*` (`Bash(echo *)`, `Bash(pwd:*)`). The rule leaves out `git`: the docs say that some forms are read-only and list none.

The docs say that some calls still prompt. So the rule checks less than issue 15 asks for:

- A command that takes a path gets a report for the bare command only. In Manual mode, most of these commands prompt for a path outside
  your working directories.[^read-only] So `Bash(cat *)` and `Bash(ls *)` get no report. The docs do not say how a prefix rule acts on a call that prompts.[^read-only]
  `find` with an unquoted glob prompts. `find` with an action such as `-exec`, `-delete` or `-fprint`, or with `-files0-from`, prompts even under `Bash(find *)`.[^find-actions]
  `which` with a flag such as `-i`, `--read-alias` or `--read-functions` prompts.[^read-only]
- `echo` and `pwd` take no path. They keep the report for a final `*`. The docs say that most of these commands prompt for such a path. They do not say which. The rule treats `echo` and `pwd` as exempt because they take no path.
- A rule with more words than the command, as `Bash(cat /etc/hosts)`, is silent. The rule does not judge the arguments.

The rule is silent for a `deny` or `ask` rule, which asks for a prompt on purpose. It is silent for an allow rule with the same
text as a deny or ask rule, or a deny or ask rule for the bare tool. [`permissions-dead-allow`](permissions-dead-allow.md)
reports that rule. A deny rule with a wider pattern, as `Bash(ls *)` against `Bash(ls)`, gives a report from both rules.

The docs give two more limits on "without a prompt". In auto mode, the classifier can review these commands. In Manual mode,
some cases still prompt, and a redirect adds a check on its target. The rule does not read these cases.[^read-only]

The list is in `src/data/bash-commands.ts`, and `tests/bash-commands.test.ts` pins it to the sentence of the docs. The test pins `READ_ONLY_WITHOUT_PATH` to the two names `echo` and `pwd` only.

Fail:

```json
{ "permissions": { "allow": ["Bash(ls)", "Bash(echo *)"] } }
```

Pass:

```json
{ "permissions": { "allow": ["Bash(npm test)", "Bash(cat *)"] } }
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/permissions-bash-readonly-redundant': 'warn'
```

## Sources

[^read-only]: [Configure permissions: Read-only commands](https://code.claude.com/docs/en/permissions#read-only-commands)
[^find-actions]: [Configure permissions: Exec wrappers and find actions](https://code.claude.com/docs/en/permissions#exec-wrappers-and-find-actions)
