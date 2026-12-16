---
type: Reference
description: The ESLint rule claude/sandbox-filesystem-disabled-conflict, which reports sandbox.filesystem.disabled set to true in a managed settings file that also holds denyRead entries, credentials.files deny entries or an explicit credentials.preset of standard, because Claude Code does not enforce those entries while filesystem isolation is off.
owner: brianespinosa
created: 2026-10-10
related_issues: [15]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/sandbox-filesystem-disabled-conflict

📝 Do not set sandbox.filesystem.disabled with entries that it switches off.

💼 This rule is enabled in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                      |
| -------- | ---------------------------------------------------------- |
| no-op    | `**/managed-settings.json`, `**/managed-settings.d/*.json` |

The rule lints the managed settings files only. It reads no hidden drop-in, because Claude Code ignores it.

## Rule details

`sandbox.filesystem.disabled: true` skips filesystem isolation and keeps network isolation.[^disabled] With the layer off,
Claude Code does not enforce these: `filesystem.denyRead`, the `deny` entries of `credentials.files`, and the credential
locations that it hides by default. It still enforces `credentials.envVars` entries and the `mask` entries that it
applies.[^changes] A file can set `disabled` and also list `denyRead` paths, a `deny` credential file, or
`credentials.preset: "standard"`. Such a file states a protection that does not hold.

The rule reports the value of `disabled` once for a file. A quoted `"true"` counts as `true` in a managed file, so the rule
reports it.[^managed] The message names the kinds of entry that the file holds:
`filesystem.denyRead` entries, `credentials.files` entries with `"mode": "deny"`, the `"standard"` preset, or a mix.

The rule is silent in these cases:

- `disabled` is `false`, is not a Boolean, or is a quoted `"false"`.
- The file has no entry that `disabled` switches off. An empty `denyRead` list, a `credentials.files` list with `mask` entries
  only, and `allowWrite` or `denyWrite` entries do not count.
- `credentials.preset` is `"none"` or not set. The rule reads only an explicit `"standard"`. The default is `"standard"`
  too, but a file with no `preset` states no protection. A report for it would fire on every managed `disabled: true`.
- The file sets `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` to an on value in `env`. Claude Code then ignores `disabled`, so the
  entries hold.[^disabled] [`sandbox-env-scrub-voided`](sandbox-env-scrub-voided.md) reports `disabled` there, so one
  fault gets one report.
- The file is a project file or a local file. See the next section.

### A project file

Only user settings, managed settings and the `--settings` flag can set `filesystem.disabled`. A project file and a local
file cannot, so a checked-out project cannot switch off filesystem isolation.[^which] Claude Code ignores the key in those
files, and the `denyRead` entries of the file stay in force. There is no conflict to report.
[`settings-key-scope`](settings-key-scope.md) reports the key itself in a project file.

### Not checked

The rule reads one file. It does not read a sibling file of the same managed source. A `denyRead` entry in `managed-settings.json`
with a `disabled` in a drop-in gets no report. It also does not read the user file of a developer. A `mask` entry that Claude
Code degrades to `deny` at startup does not count. The rule does not read the lock on the key either. Managed
`sandbox.filesystem` entries, a `deny` credential file, and a managed `preset` of `"standard"` put that lock on
it.[^which]

The rule reads the last of two keys of one name, as `JSON.parse` does.

Fail, in `managed-settings.json`:

```json
{
  "sandbox": {
    "filesystem": {
      "disabled": true,
      "denyRead": ["~/.aws/credentials"]
    }
  }
}
```

Pass, in `managed-settings.json`:

```json
{
  "sandbox": {
    "filesystem": {
      "disabled": true
    },
    "network": {
      "allowedDomains": ["github.com", "*.npmjs.org"]
    }
  }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/sandbox-filesystem-disabled-conflict': 'error'
```

## Sources

[^disabled]: [All settings: sandbox.filesystem.disabled](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-disabled)
[^changes]: [All settings: sandbox.filesystem.disabled](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-disabled)
[^which]: [All settings: sandbox.filesystem.disabled](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-disabled)
[^managed]: [Deploy managed settings: Invalid values inside sandbox](https://code.claude.com/docs/en/managed-settings#invalid-values-inside-sandbox)
