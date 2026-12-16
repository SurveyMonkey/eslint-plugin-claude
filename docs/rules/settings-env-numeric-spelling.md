---
type: Reference
description: The ESLint rule claude/settings-env-numeric-spelling, which reports an env value in scientific notation or with underscore digit separators, such as 1e6 or 64_000, which Claude Code before v2.1.211 does not accept.
owner: brianespinosa
created: 2026-10-10
related_issues: [14]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/settings-env-numeric-spelling

📝 Write a number in the env block of a settings file in plain digits.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category    | Files                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| portability | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json` |

## Rule details

A numeric variable, such as a timeout or a token budget, accepts scientific notation and digit
separators. Claude Code reads `2e3` as 2000 and `64_000` as 64000.[^vars] Claude Code v2.1.211 made
the integer variables accept these spellings. Before v2.1.208, some integer variables read only the
mantissa of a scientific-notation value, so `1e6` became `1`. v2.1.208 fixed that.

The live docs page of the changelog is too large to keep as a snapshot in this repository. So the
source map does not cite it. Read the 2.1.208 and 2.1.211 entries in the
[changelog file](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md).[^changelog]

The rule reports a string value that has one of these two shapes:

- Digits, an optional fraction, an exponent mark `e` or `E`, an optional sign, and digits. Examples:
  `1e6`, `2.5E+3`.
- Groups of digits that underscores join. Examples: `64_000`, `1_000_000`.

The report is on the value. When a file has two keys of one name, the rule reads the last, as
`JSON.parse` does.

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/settings-env-numeric-spelling': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name         | Description                                                                  | Type   |
| :----------- | :--------------------------------------------------------------------------- | :----- |
| `minVersion` | The oldest Claude Code version that the team supports, as major.minor.patch. | String |

<!-- end auto-generated rule options list -->

A fault shows only on a client older than v2.1.211, and only for a variable that the client has.
The rule cannot know which clients a team runs. So it reports nothing until the option
`minVersion` names the oldest client of the team. It reports when that version is below 2.1.211.
`recommended` and `strict` set no option, so the rule reports nothing in those configs until a
team sets `minVersion`.

```json
{ "claude/settings-env-numeric-spelling": ["warn", { "minVersion": "2.1.200" }] }
```

### What the rule does not check

- The name of the variable. The docs name no list of numeric variables, so the rule reads the shape
  of the value. A text value that has such a shape gets a report.
- A variable that has a form in `settings-env-value-format` and rejects the value, such as
  `CLAUDE_CODE_WEBFETCH_CACHE_TTL_MS` with `9e5`. That rule reports it, so the fault gets one
  report. The env vars reference says that these variables take plain digits only.
- A credential variable.
- A variable that needs Claude Code v2.1.211 or later, such as `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`
  (v2.1.290). A client older than v2.1.211 ignores it, so the spelling does no harm there. The
  list is in `src/data/settings-env.ts`. It comes from the "Requires Claude Code" lines of the
  env vars reference.[^vars]
- A value that is not a string, and a value with a leading sign, a space, or a comma.
- A hidden drop-in, which Claude Code ignores.

Fail:

```json
{
  "env": {
    "API_TIMEOUT_MS": "1e6",
    "MAX_THINKING_TOKENS": "64_000"
  }
}
```

Pass:

```json
{
  "env": {
    "API_TIMEOUT_MS": "1000000",
    "MAX_THINKING_TOKENS": "64000"
  }
}
```

## Sources

[^vars]: [Environment variables: Variables](https://code.claude.com/docs/en/env-vars#variables)
[^changelog]: [Claude Code changelog: 2.1.208 and 2.1.211](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md)
