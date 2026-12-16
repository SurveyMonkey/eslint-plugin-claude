---
type: Reference
description: The ESLint rule claude/sandbox-credentials-recommended, a heuristic that reports a settings file that turns the sandbox on when its source has no denyRead path, credentials entry or Read deny rule for ~/.aws or ~/.ssh, and the sandbox does not hide them by default (a managed preset none, or a minVersion below 2.1.341).
owner: brianespinosa
created: 2026-10-10
related_issues: [15]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/sandbox-credentials-recommended

📝 Deny sandboxed commands ~/.aws and ~/.ssh when Claude Code does not hide them by default.

⚠️ This rule _warns_ in the 🔒 `strict` config.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| security | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json` |

The rule is `off` in `recommended`. It is a heuristic, so `strict` turns it on at `warn`.

## Rule details

From Claude Code v2.1.341, the sandbox hides `~/.ssh`, `~/.aws` and other credential locations from sandboxed commands by
default.[^hidden] The key `sandbox.credentials.preset` controls that list. The value `"none"` leaves the locations readable.
Claude Code honors the key from user and managed settings only.[^preset]

So the rule reports in two cases only:

- A managed source sets `sandbox.credentials.preset` to `"none"`, and no file of the source sets `"standard"`. The message ID
  is `presetNone`.
- The option `minVersion` is below 2.1.341. An older Claude Code hides no credential location. The message ID is `open`.

In each case, the rule reports a file that sets `sandbox.enabled` to `true`. The source must also keep `~/.aws` or `~/.ssh`
readable. The report is on the `enabled` value of the file, and names the directories that are open. The other file of the
pair does not report. These count as protection of a directory:

- a `sandbox.filesystem.denyRead` path[^denyread]
- a `sandbox.credentials.files` entry with `"mode": "deny"`, or with `"mode": "mask"` in a managed file[^credentials]
- a `Read` deny rule that starts with `~` or `//`, because Claude Code adds those rules to `denyRead`[^filesystem]

Claude Code drops a `mask` entry from the two project files, so a `mask` entry there protects nothing.[^credentials]

A path protects a directory when it is the directory or a path in it. A path also protects it when it is the home directory
or the root above it. The docs example `"denyRead": ["~/"]` protects both. A `Read` rule with no specifier protects both.
`~/.aws/credentials` protects `~/.aws`.

A path with no prefix, or with `./`, is relative to the project root in a project file.[^prefixes] So `./.aws` and `.ssh`
protect nothing in the home directory. In a `Read` rule, a single `/path` is relative to the project, so only `~` and `//`
forms count. The rule does not read `allowRead`, which can open a part of a denied path again.[^fs-isolation]

### What the rule does not read

- A `preset` in a project or local file. Claude Code ignores it there, and
  [`settings-key-scope`](settings-key-scope.md) reports it.[^preset]
- The merge order of a managed source. A later file can set `"none"` over a `"standard"`, but the rule is silent when any
  file of the source sets `"standard"`.
- The other cases that leave a hidden location readable: an `allowRead` or `allowWrite` entry for it, and
  `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` on Linux and WSL2.[^hidden]
- The Claude Desktop sessions that leave the locations readable.[^hidden] No settings file shows which session runs.
- A user settings file. It is outside the repository (ADR 001, Decision 14), and a user `denyRead` or `credentials` entry
  applies to every project.[^credentials] The rule is `off` in `recommended` for that reason.
- A source with a file that the rule cannot read. That file can hold the entries, so the rule gives no report.
- A managed source with `filesystem.disabled` on. Claude Code then does not enforce `denyRead` or `credentials.files` `deny`
  entries.[^credentials] Claude Code ignores `disabled` in a project file, so the rule still reports there.
  `sandbox-filesystem-disabled-conflict` and `sandbox-weakening-options` own that value.
- A source with `permissions.blockReadsOutsideWorkingDirectories` on. The docs say sandboxed commands then lose read access to
  the home directory, with the exceptions that the docs list.[^fs-isolation]

### Docs examples

The `sandbox` example of the settings reference denies `~/.pgpass` only. With `minVersion` below 2.1.341, the rule reports it
for both directories. With no `minVersion`, the rule is silent for it.

Fail, in `managed-settings.json`:

```json
{ "sandbox": { "enabled": true, "credentials": { "preset": "none" } } }
```

Pass, in `managed-settings.json`:

```json
{
  "sandbox": {
    "enabled": true,
    "credentials": {
      "preset": "none",
      "files": [
        { "path": "~/.aws/credentials", "mode": "deny" },
        { "path": "~/.ssh", "mode": "deny" }
      ]
    }
  }
}
```

Pass, in `.claude/settings.json`, with no `minVersion`. The sandbox hides both directories by default:

```json
{ "sandbox": { "enabled": true } }
```

## Options

<!-- begin auto-generated rule options list -->

| Name         | Description                                                                  | Type   |
| :----------- | :--------------------------------------------------------------------------- | :----- |
| `minVersion` | The oldest Claude Code version that the team supports, as major.minor.patch. | String |

<!-- end auto-generated rule options list -->

```js
'claude/sandbox-credentials-recommended': ['warn', { minVersion: '2.1.300' }]
```

`minVersion` has no default. With no `minVersion`, the rule reports a managed `preset: "none"` only.

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/sandbox-credentials-recommended': 'warn'
```

## Sources

[^hidden]: [Bash sandboxing reference: Credentials hidden by default](https://code.claude.com/docs/en/sandbox-reference#credentials-hidden-by-default)
[^preset]: [All settings: sandbox.credentials.preset](https://code.claude.com/docs/en/settings-reference#sandbox-credentials-preset)
[^denyread]: [All settings: sandbox.filesystem.denyRead](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-denyread)
[^credentials]: [All settings: sandbox.credentials](https://code.claude.com/docs/en/settings-reference#sandbox-credentials)
[^filesystem]: [All settings: sandbox.filesystem](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem)
[^prefixes]: [All settings: Sandbox path prefixes](https://code.claude.com/docs/en/settings-reference#sandbox-path-prefixes)
[^fs-isolation]: [Bash sandboxing reference: Block reads outside your working directories](https://code.claude.com/docs/en/sandbox-reference#block-reads-outside-your-working-directories)
