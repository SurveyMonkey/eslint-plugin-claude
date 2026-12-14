---
type: Reference
description: The ESLint rule claude/hooks-if-condition, which reports a hook handler if field that is on an event that does not read it, that holds more than one permission rule, that is not a valid permission rule, that names a tool the matcher of its group never selects or that PreSkillShellCommand never sends, or that gives a pattern for a tool that takes none in if.
owner: brianespinosa
created: 2026-10-10
related_issues: [10]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/hooks-if-condition

📝 Write the if field of a hook as one permission rule on an event that reads it.

💼 This rule is enabled in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| load     | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json`, `**/hooks/hooks.json`, `**/SKILL.md`, `**/agents/**/*.md` |

## Rule details

The `if` field of a handler filters when the hook runs. It uses the permission rule syntax: `Bash(git *)` or
`Edit(*.ts)`.[^fields] The rule reports at the `if` value. It reads a string value only.
[`hooks-config-schema`](hooks-config-schema.md) reports an `if` that is not a string, such as an array. It makes
no report for an empty string, because the docs do not say what it does. It reports these faults.

### An event that does not read the field

Claude Code evaluates `if` on `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`,
`PermissionDenied` and `PreSkillShellCommand`. On any other event, a hook with `if` set never runs.[^fields] The
rule reports an `if` on an event that Claude Code knows and that is not one of the six. When the event is wrong,
the rule makes no other report on the field.

### More than one rule

The `if` field holds exactly one permission rule. It has no `&&`, `||` or list syntax. To apply more than one
condition, define one handler for each.[^fields] The rule reports `&&`, `||` or a comma that joins rules. Examples are
`Bash(git *) && Edit(*.ts)`, `Bash(git *), Edit(*.ts)` and `Bash && Edit`.

The rule reads the raw text. The parser takes `Bash(git *) && Edit(*.ts)` as one rule for `Bash`. The rule
ends the first rule at the parenthesis that closes the first `(`. It reports an operator after that point, when
a name follows the operator. An operator inside a specifier is part of the pattern, so `Bash(a && b)` is one
rule. A specifier with an unbalanced `)` that is followed by an operator and a name is a limit of this check.

### A rule that does not parse

The rule uses the parser of the permission rule syntax, the same parser as
[`permissions-rule-syntax`](permissions-rule-syntax.md).[^syntax] It reports four faults in the `if` value: no tool name,
unbalanced parentheses, text after the final parenthesis, and a NUL byte. `permissions-rule-syntax` reads
permission lists and skill fields, not hooks. This rule runs the parser only. It runs no other check of
the permission rule group, such as the tool name check or the specifier check.

### A tool the matcher never selects

The matcher of a group selects the tool, and `if` narrows the call further. The hook runs only when both
match.[^resolve] A rule names one tool. So `Bash(rm *)` in a group with the matcher `Edit` never runs. The rule
reports it for a built-in tool or a full MCP tool name. A rule such as `mcp__memory` names a whole MCP server, so
the rule makes no report for it on a tool event.

A file rule covers its own tool only. To cover `Edit` and `Write`, use two handlers, `Edit(*.ts)` and
`Write(*.ts)`.[^guide] So `Edit(*.ts)` in a group with the matcher `Write` never runs. The guide gives `Grep` and
`Glob` their own item, which matches the `pattern` argument and not the file path of `Read`.[^guide] So the rule
reads `Grep(...)`, `Glob(...)` and `Read(...)` each as a rule for its own tool.

`Bash` and `Monitor` follow the Monitor rules of the hooks reference.[^monitor] A `Bash` matcher gives the hook a
Bash call, and the hook does not run if its `if` names `Monitor`. So the rule reports `Monitor(tail *)` in a group
with the matcher `Bash`. A matcher that includes `Monitor`, such as `Bash|Monitor`, gives the hook the Monitor
call. There, an `if` that names `Monitor` or `Bash` runs, so the rule makes no report. The docs state the case
of a matcher that includes `Monitor` for `PreToolUse` and `PermissionRequest` only. On the other tool events,
the rule also reads a `Bash(...)` rule as a rule for `Bash` and `Monitor`. It makes no report there for a
matcher that selects `Monitor`.

On `PreSkillShellCommand`, only `Bash` and `PowerShell` run the commands that reach the hook.[^preskill] A rule
for any other known tool never matches there, with any matcher or with no matcher. The rule reports it. It also
reports an MCP rule of any form there, such as `mcp__memory` or `mcp__memory__*`, because no MCP tool runs the
command. A `Bash(...)` rule covers `Bash` only here, because a `Bash` matcher selects `Monitor` only on
`PreToolUse` and `PermissionRequest`.[^patterns] So a `Monitor(...)` rule gets a report there, and so does a
`Bash(...)` rule in a group whose matcher selects `Monitor` and not `Bash`.

The tools that a rule covers on a tool event:[^guide] [^monitor]

| Rule                | Tools that it covers |
| ------------------- | -------------------- |
| `Bash(...)`         | `Bash`, `Monitor`    |
| `Monitor(...)`      | `Monitor`            |
| `Read(...)`         | `Read`               |
| `Edit(...)`         | `Edit`               |
| `Write(...)`        | `Write`              |
| `NotebookEdit(...)` | `NotebookEdit`       |
| `Grep(...)`         | `Grep`               |
| `Glob(...)`         | `Glob`               |
| Another tool        | That tool            |

The rule makes no report in these cases:

- The matcher selects a tool that the rule covers. On `PreSkillShellCommand`, the tool must be `Bash` or
  `PowerShell`, and the matcher must select that tool.
- The matcher is match-all or omitted. On `PreSkillShellCommand`, the tool must be `Bash` or `PowerShell`.
- The tool name has a `*`, or the tool is not known. On `PreSkillShellCommand`, this applies to a name
  that does not start with `mcp__`.
- The matcher is a case variant of the tool, such as `bash`.
  [`hooks-matcher-never-matches`](hooks-matcher-never-matches.md) reports it. On `PreSkillShellCommand`,
  [`hooks-matcher-enum`](hooks-matcher-enum.md) reports it.
- The matcher does not compile. [`hooks-matcher-syntax`](hooks-matcher-syntax.md) reports it.

### A pattern on a tool that takes none

A pattern in parentheses goes after `Bash`, `PowerShell`, `Monitor`, `Read`, `Edit`, `Write`, `NotebookEdit`,
`Grep` or `Glob`. "For other tools, use the tool's full name alone and check the input in your script."[^guide]
The rule reports a pattern on any other built-in tool or full MCP tool name. Examples are
`WebFetch(domain:x)`, `LSP(x)`, `Agent(Explore)`, `Skill(deploy)`, `WebFetch(*)` and `mcp__github__get_issue(x)`.
A permission rule has the form `Tool(specifier)` for any tool.[^syntax] But the hooks guide lists only these nine
tools for `if`. The docs do not say what Claude Code does with another pattern. So the message does not say that
the hook never runs. The rule makes no report for the full name alone, such as `WebFetch`. It makes none for a
tool that it does not know. When the matcher never selects the tool, the rule reports that fault only.

The rule reads the same files as [`hooks-config-schema`](hooks-config-schema.md). It reads no hidden file in
`managed-settings.d/`, no plugin agent, and no `hooks.json` that Claude Code does not read.

Fail, in `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [{ "type": "command", "if": "Bash(rm *) && Bash(git *)", "command": "./check.sh" }]
      }
    ]
  }
}
```

Pass:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "if": "Bash(rm *)", "command": "./check.sh" },
          { "type": "command", "if": "Bash(git *)", "command": "./check.sh" }
        ]
      }
    ]
  }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/hooks-if-condition': 'error'
```

## Sources

[^fields]: [Hooks reference: Common fields](https://code.claude.com/docs/en/hooks#common-fields)
[^resolve]: [Hooks reference: How a hook resolves](https://code.claude.com/docs/en/hooks#how-a-hook-resolves)
[^syntax]: [Configure permissions: Permission rule syntax](https://code.claude.com/docs/en/permissions#permission-rule-syntax)
[^guide]: [Automate actions with hooks: Filter by tool name and arguments with the if field](https://code.claude.com/docs/en/hooks-guide#filter-by-tool-name-and-arguments-with-the-if-field)
[^monitor]: [Hooks reference: Match Monitor commands](https://code.claude.com/docs/en/hooks#match-monitor-commands)
[^preskill]: [Hooks reference: PreSkillShellCommand](https://code.claude.com/docs/en/hooks#preskillshellcommand)
[^patterns]: [Hooks reference: Matcher patterns](https://code.claude.com/docs/en/hooks#matcher-patterns)
