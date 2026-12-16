---
type: Reference
description: The ESLint rule claude/settings-env-needs-feature-flags, which reports CCR_FORCE_BUNDLE set on in an env block that also sets CLAUDE_CODE_DISABLE_FEATURE_FLAGS, DISABLE_GROWTHBOOK, DISABLE_TELEMETRY, DO_NOT_TRACK or CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC to a value that turns feature-flag fetching off.
owner: brianespinosa
created: 2026-12-15
related_issues: [1408]
stale_after: 2027-06-15
generated:
  by: claude-code
  at: 2026-12-15T00:00:00Z
---

# claude/settings-env-needs-feature-flags

📝 Do not set a variable that needs feature-flag fetching where the file turns it off.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| no-op    | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json` |

## Rule details

Claude Code fetches feature flags from Anthropic. Some features need the fetch.[^features] The row
of `CCR_FORCE_BUNDLE` says that it requires feature-flag fetching.[^vars] The variable makes
`claude --cloud` upload your local repository. With fetching off, `claude --cloud` cannot upload
it.[^features]

Five variables turn the fetch off. Each row of the env vars reference gives its own values:[^vars]

| Variable                                   | Turns fetching off at                                              |
| ------------------------------------------ | ------------------------------------------------------------------ |
| `CLAUDE_CODE_DISABLE_FEATURE_FLAGS`        | `1`, `true`, `yes` or `on`, with any letter case                   |
| `DISABLE_GROWTHBOOK`                       | `1`, `true`, `yes` or `on`, with any letter case. The older name.  |
| `DO_NOT_TRACK`                             | `1`, `true`, `yes` or `on`, with any letter case. `0` leaves it on |
| `DISABLE_TELEMETRY`                        | Any non-empty value. `0` and `false` turn it off too               |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | Any non-empty value. `0` and `false` turn it off too               |

The rule reports `CCR_FORCE_BUNDLE` when its value is `1`, `true`, `yes` or `on`, and the same
`env` block sets one of the five variables to a value from the table. The report is on
`CCR_FORCE_BUNDLE`. The message names the first variable that turns fetching off. When a file has
two keys of one name, the rule reads the last, as `JSON.parse` does. The names and the values are in
`src/data/settings-env.ts`.

### What the rule does not check

- A variable of another file. Claude Code merges the settings files, and the rule reads one file
  at a time. A variable in `.claude/settings.local.json` or in your shell is out of its view.
- A value that is not a string. `settings-env-value-format` reports it.
- `CCR_FORCE_BUNDLE` with a value that leaves it off, such as `0` or `""`.
- Another way to turn fetching off: a third-party provider, a gateway session, or the VS Code
  telemetry setting.[^features] The rule leaves them out. A host platform can set
  `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`, and the file does not show that.
- A hidden file in `managed-settings.d/`. Claude Code ignores it.
- A user settings file, or a file passed with `--settings`. They are not in a repository.

Fail:

```json
{
  "env": {
    "CCR_FORCE_BUNDLE": "1",
    "CLAUDE_CODE_DISABLE_FEATURE_FLAGS": "1"
  }
}
```

Pass:

```json
{
  "env": {
    "CCR_FORCE_BUNDLE": "1"
  }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/settings-env-needs-feature-flags': 'warn'
```

## Sources

[^vars]: [Environment variables: Variables](https://code.claude.com/docs/en/env-vars#variables)
[^features]: [Environment variables: Features that need feature-flag fetching](https://code.claude.com/docs/en/env-vars#features-that-need-feature-flag-fetching)
