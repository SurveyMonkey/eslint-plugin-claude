---
type: Reference
description: The ESLint rule claude/sandbox-env-scrub-voided, which reports a sandbox key that Claude Code ignores while the same settings file sets CLAUDE_CODE_SUBPROCESS_ENV_SCRUB to an on value in env. The keys are filesystem.disabled, autoAllowBashIfSandboxed, allowNestedUserNamespaces, and excludedCommands on Linux and WSL2 with the option platforms.
owner: brianespinosa
created: 2026-12-15
related_issues: [1387]
stale_after: 2027-06-15
generated:
  by: claude-code
  at: 2026-12-15T00:00:00Z
---

# claude/sandbox-env-scrub-voided

📝 Do not set a sandbox key that Claude Code ignores while CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is on.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| no-op    | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json` |

The rule skips a hidden drop-in in `managed-settings.d`, because Claude Code ignores it.

## Rule details

`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` removes credentials from the environments of the subprocesses that Claude Code
starts.[^vars] A settings file sets the variable with an entry in its `env` block.[^files] An on value is `1`, `true`,
`yes` or `on`, with any letter case.[^vars] While the variable is on, Claude Code does not honor four sandbox keys. The rule
reports each key at its value:

| Key                         | What the docs say                                                                                              | Files                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `filesystem.disabled`       | Claude Code ignores the key. The rule reports a `true`.[^disabled]                                             | managed                    |
| `autoAllowBashIfSandboxed`  | The scrub turns auto-allow off. The rule reports a `true`.[^auto]                                              | project, local and managed |
| `allowNestedUserNamespaces` | Claude Code ignores a `true` from every source.[^userns]                                                       | managed                    |
| `excludedCommands`          | On Linux and WSL2, Claude Code ignores the whole list. The rule reports a list with a string entry.[^excluded] | project, local and managed |

A quoted `"true"` counts as `true` in a managed file.[^managed]

Only user settings, managed settings and `--settings` can set `filesystem.disabled`.[^disabled] A project file or a local
file cannot set a `true` in `allowNestedUserNamespaces` either.[^userns] So the rule reads those two keys in the managed
files only. [`settings-key-scope`](settings-key-scope.md) reports them in a project file.

[`sandbox-filesystem-disabled-conflict`](sandbox-filesystem-disabled-conflict.md) makes no report for a `disabled` that
this rule reports, because Claude Code ignores `disabled` there.

The rule reads the last of two keys of one name, as `JSON.parse` does.

Fail, in `.claude/settings.json`:

```json
{
  "env": { "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1" },
  "sandbox": {
    "autoAllowBashIfSandboxed": true
  }
}
```

Pass, in `.claude/settings.json`:

```json
{
  "env": { "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1" },
  "sandbox": {
    "enabled": true
  }
}
```

### The option `platforms`

No file shows the platform of a team. So the `excludedCommands` part needs the option `platforms`, with `linux` or `wsl`.
With no such value, the part makes no report. The `recommended` and `strict` configs set no option. The value `wsl` means
WSL2, as in [`sandbox-platform-limits`](sandbox-platform-limits.md).

### Not checked

The rule reads the variable and the key in one file. The docs say that the scrub applies to the session.[^userns] But
`env` values of two files follow settings precedence. A file of higher precedence can set the variable to an off
value.[^precedence] The rule does not read the user file of a developer, or the shell. A variable in one file and a key in
another file get no report.

The rule reads `.claude/settings.json` as a project file, also in a repository that holds a user `~/.claude` tree. So a
user file gets no report for `filesystem.disabled` or `allowNestedUserNamespaces`.

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/sandbox-env-scrub-voided': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name        | Description                                    | Type  |
| :---------- | :--------------------------------------------- | :---- |
| `platforms` | The platforms where the team runs Claude Code. | Array |

<!-- end auto-generated rule options list -->

```js
"claude/sandbox-env-scrub-voided": ["warn", { platforms: ["linux"] }]
```

## Sources

[^vars]: [Environment variables: Variables](https://code.claude.com/docs/en/env-vars#variables)
[^files]: [Environment variables: Set variables in settings files](https://code.claude.com/docs/en/env-vars#set-variables-in-settings-files)
[^precedence]: [Environment variables: Precedence](https://code.claude.com/docs/en/env-vars#precedence)
[^disabled]: [All settings: sandbox.filesystem.disabled](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-disabled)
[^auto]: [All settings: sandbox.autoAllowBashIfSandboxed](https://code.claude.com/docs/en/settings-reference#sandbox-autoallowbashifsandboxed)
[^userns]: [All settings: sandbox.allowNestedUserNamespaces](https://code.claude.com/docs/en/settings-reference#sandbox-allownestedusernamespaces)
[^excluded]: [All settings: sandbox.excludedCommands](https://code.claude.com/docs/en/settings-reference#sandbox-excludedcommands)
[^managed]: [Deploy managed settings: Invalid values inside sandbox](https://code.claude.com/docs/en/managed-settings#invalid-values-inside-sandbox)
