---
type: Reference
description: The ESLint rule claude/permissions-protected-path-allow, which reports an Edit allow rule for a protected path such as .claude or .git, an allowWrite entry for a protected path of the sandbox, and a Bash allow rule for rm on a critical path, because Claude Code never honors each of them.
owner: brianespinosa
created: 2026-10-10
related_issues: [15]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/permissions-protected-path-allow

📝 Do not allow a write to a protected path or the removal of a critical path.

💼 This rule is enabled in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| no-op    | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json` |

The rule also lints the managed settings files: `managed-settings.json` and each `managed-settings.d/*.json` drop-in.
It reads no hidden drop-in, because Claude Code ignores it.

## Rule details

The rule reports three forms that Claude Code never honors.

**An `Edit` allow rule for a protected path.** Each permission mode has its own rule for a write to a protected
path.[^protected] `default` and `acceptEdits` mode prompt, and `dontAsk` mode denies the write. `auto` mode routes the write to the
classifier, which decides. `bypassPermissions` mode allows it, and `plan` mode depends on the session.[^protected] The safety check runs before Claude Code
evaluates allow rules from settings. So an entry such as `Edit(.claude/**)` does not pre-approve the write.[^protected]

The protected directories are `.git`, `.config/git`, `.vscode`, `.idea`, `.husky`, `.cargo`, `.devcontainer`, `.yarn`,
`.mvn` and `.claude`. The protected files include `.gitconfig`, `.bashrc`, `.zshrc`, `.envrc`, `.npmrc`, `lefthook.yml`,
`.mcp.json` and `.claude.json`. The rule holds the lists of the docs. It does not list a directory that you load with
`--plugin-dir`. It does not list a file that you pass with `--settings`, `--mcp-config` or `--agents`. The docs protect
these paths for the session that you start with them.[^protected] A repository file does not show them, so the rule cannot see them.

The docs name exceptions under `.claude`, "such as" these. The rule does not report a pattern at or under
`.claude/worktrees`, `.claude/plans`, `.claude/jobs/<id>/tmp`, `.claude/projects/<project>/memory`,
`.claude/agent-memory` or `.claude/agent-memory-local`. The docs limit the memory exceptions to Markdown files. The
rule cannot tell, so it skips the whole directory.

The rule reports an `Edit` entry when the path starts at a protected path. It skips the anchor (`~/`, `/`, `./`) and any
`**` at the start. These are reports: `Edit(.claude/**)`, `Edit(**/.git/**)`, `Edit(~/.zshrc)` and `Edit(.mcp.json)`.

The rule is silent in these cases:

- The pattern does not start at a protected path, as in `Edit(src/.git/**)`.
- The pattern is above a protected path, as in `Edit(**)`. It also covers paths that Claude Code can pre-approve.
- The pattern starts with `//`, and the next segment is not `**`. The rule cannot tell which directory it names.

**An `allowWrite` entry for a protected path of the sandbox.** The sandbox denies writes to the files from which Claude
Code loads configuration and code. The docs say that a sandboxed write to such a file "can fail", and to "edit it
yourself".[^sandbox][^allowwrite]

The rule reads `sandbox.filesystem.allowWrite` in a project or local file. It reports an entry that is at or under one
of these paths. They are the paths that the docs name:

- `.claude/settings.json` and `.claude/settings.local.json`
- `.mcp.json`, `.zshrc`, `.vscode` and `.idea`
- `.git/hooks` and `.git/config`

The docs list these as examples ("such files include"). The rule reads no path that the docs do not name. So an entry
such as `.claude/skills` or `.bashrc` gets no report from this rule. The sandbox list is not the list of the permission
check, so the rule keeps the two lists apart. It stays silent in
these cases:

- The entry is above a protected path, as in `.claude`. It also allows other paths, so it has some effect.
- The entry starts with `/`, `//` or `~`. The rule cannot tell which directory it names.
- The entry has a wildcard, other than a final `/**`. On Linux and WSL2, Claude Code skips it. On macOS it works, and
  the rule cannot tell which paths it covers.[^prefixes]
- The file is a managed file. The docs do not say what a relative path means in managed settings.[^allowwrite]

**A `Bash` allow rule for `rm` or `rmdir` on a critical path.** Claude Code never lets an allow rule approve an `rm` or
`rmdir` command that targets a critical path.[^critical] The rule reads `Bash` rules. It reports a rule with no wildcard whose target is a
literal critical path. The docs name the root, a direct child of the root such as `/usr`, the home directory, and the
working directory with its parents. The rule matches the spellings `/`, `/usr`, `~`, `$HOME`, `${HOME}`, `.` and `..`.
It does not match `../..`.

A rule with a wildcard, such as `Bash(rm -rf /tmp/*)`, also approves other targets, so the rule does not report it. The
rule does not model a target that holds a command substitution or another variable.

The rule reads the last of two keys of one name, as `JSON.parse` does. It reads the `allow` list only. It skips a string
that does not parse. [`permissions-rule-syntax`](permissions-rule-syntax.md) reports it.

### One report for one fault

- `Write(.claude/**)` and `NotebookEdit(...)` rules are for [`permissions-path-rule-tool`](permissions-path-rule-tool.md).
  Claude Code never consults a path rule for those tools. This rule reads `Edit` rules only.
- A path rule in `deny` or `ask` is not an allow rule. This rule does not read it. In `allow`, a `param:value` specifier is a path pattern. It does not start at a protected path.
- [`permissions-bypass-mode-committed`](permissions-bypass-mode-committed.md) reports the mode in which protected-path writes
  are allowed.
- An `allowWrite` entry for a path outside the project, such as `~/.bashrc`, is for the planned heuristic rule
  `sandbox-allow-write-escalation`. This rule does not read it.

Fail:

```json
{
  "permissions": { "allow": ["Edit(.claude/**)", "Bash(rm -rf ~)"] },
  "sandbox": { "filesystem": { "allowWrite": [".git/hooks"] } }
}
```

Pass:

```json
{
  "permissions": { "allow": ["Edit(docs/**)", "Bash(rm -rf build)"] },
  "sandbox": { "filesystem": { "allowWrite": ["build"] } }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/permissions-protected-path-allow': 'error'
```

## Sources

[^protected]: [Choose a permission mode: Protected paths](https://code.claude.com/docs/en/permission-modes#protected-paths)
[^critical]: [Choose a permission mode: Critical paths](https://code.claude.com/docs/en/permission-modes#critical-paths)
[^sandbox]: [Bash sandboxing reference: Configuration files that sandboxed writes can fail on](https://code.claude.com/docs/en/sandbox-reference#protected-paths)
[^prefixes]: [All settings: Sandbox path prefixes](https://code.claude.com/docs/en/settings-reference#sandbox-path-prefixes)
[^allowwrite]: [All settings: sandbox.filesystem.allowWrite](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-allowwrite)
