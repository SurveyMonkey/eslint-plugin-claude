---
type: Reference
description: The ESLint rule claude/sandbox-scope, which reports a mode mask entry in sandbox.credentials.files or envVars, and an allowRead entry for a credential location hidden by default, in a project or local settings file, because Claude Code drops or ignores those entries in the two files.
owner: brianespinosa
created: 2026-10-10
related_issues: [15]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/sandbox-scope

📝 Do not put a mask entry, or an allowRead entry for a hidden credential, in a project or local settings file.

💼 This rule is enabled in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                        |
| -------- | ------------------------------------------------------------ |
| no-op    | `**/.claude/settings.json`, `**/.claude/settings.local.json` |

## Rule details

`sandbox.credentials` has the scope any file. Claude Code honors `mask` entries, `allowPlaintextInject`, `awsPairs` and
`sigv4` from user settings, managed settings and the `--settings` flag only.[^credentials] It drops `mask` entries from
`.claude/settings.json` and `.claude/settings.local.json`.[^files][^envvars] A `deny` entry works in every file.

The rule reports the value `"mask"` of `mode` for each entry of `sandbox.credentials.files` and `sandbox.credentials.envVars` in
the two project files. The message names the list and tells the author to move the entry to user or managed settings. A
managed file keeps the entry, so the rule does not read it.

### Hidden credential locations

From Claude Code v2.1.341, the sandbox hides some credential locations from sandboxed commands by default.[^hidden] An
`allowRead` entry can open one again. In a project or local file, Claude Code ignores an entry for a hidden location or for a
path inside one.[^allowread] The rule reports each such string entry of `sandbox.filesystem.allowRead`, with the message ID
`hiddenRead`.

The hidden locations are `~/.ssh`, `~/.aws`, `~/.config/gcloud`, `~/.azure`, `~/.okta`, `~/.vault-token`,
`~/.terraform.d/credentials.tfrc.json`, `~/.terraformrc` and `~/.gnupg`.[^hidden] The docs give no path for the sign-in
token files of Claude Code. So the rule does not check them.

- The sandbox does not hide `known_hosts`, `allowed_signers` and up to 100 `*.pub` files in `~/.ssh`.[^hidden] An entry for
  one of these, directly in `~/.ssh`, gets no report. The rule does not count the `*.pub` files. `~/.ssh/*.pub` also gets no
  report.
- The rule reads `/Users/<name>`, `/home/<name>` and `/root` as a home directory, also after the `//` prefix.[^prefixes] The
  docs do not give these forms. The rule reads the home directory of any user in this form.
- A path with no prefix, or with `./`, is relative to the project, so it names no hidden location.[^prefixes]
- A path above a location, such as `~` or `~/.config`, gets no report.
- The rule does not match wildcards. An entry such as `~/.a*` gets no report. The docs do not say if Claude Code ignores it.

The rule does not read the version. So it also reports such an entry for a Claude Code before v2.1.341.

### One report for one fault

The scope of a key is for [`settings-key-scope`](settings-key-scope.md). It reports each key that the settings index limits to
managed settings (`sandbox.bwrapPath`, `socatPath`, `filesystem.allowManagedReadPathsOnly`, `network.allowManagedDomainsOnly`)
or to user and managed settings (`allowAppleEvents`, `allowNestedUserNamespaces`, `ripgrep`, `filesystem.disabled`, `network.strictAllowlist`,
`network.tlsTerminate`, `credentials.allowPlaintextInject`, `awsPairs`, `preset` and `sigv4`). This rule reads the value of
`mode` and the entries of `allowRead`, which that rule cannot see. So no line gets two reports.

The rule is silent in these cases:

- The entry has `"mode": "deny"`, or no `mode`. `sandbox-schema` reports a `mode` that is not `deny` or `mask`.
- An entry is not an object, or a list is not an array.

The rule reads the last of two keys of one name, as `JSON.parse` does.

Fail, in `.claude/settings.json`:

```json
{
  "sandbox": {
    "credentials": {
      "envVars": [{ "name": "GITHUB_TOKEN", "mode": "mask", "injectHosts": ["api.github.com"] }]
    }
  }
}
```

Pass, in `.claude/settings.json`:

```json
{
  "sandbox": {
    "credentials": {
      "envVars": [{ "name": "GITHUB_TOKEN", "mode": "deny" }]
    }
  }
}
```

Fail, in `.claude/settings.json`:

```json
{ "sandbox": { "filesystem": { "allowRead": ["~/.aws"] } } }
```

Pass, in `.claude/settings.json`:

```json
{ "sandbox": { "filesystem": { "allowRead": ["./build", "~/.ssh/known_hosts"] } } }
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/sandbox-scope': 'error'
```

## Sources

[^credentials]: [All settings: sandbox.credentials](https://code.claude.com/docs/en/settings-reference#sandbox-credentials)
[^files]: [All settings: sandbox.credentials.files](https://code.claude.com/docs/en/settings-reference#sandbox-credentials-files)
[^envvars]: [All settings: sandbox.credentials.envVars](https://code.claude.com/docs/en/settings-reference#sandbox-credentials-envvars)
[^hidden]: [Bash sandboxing reference: Credentials hidden by default](https://code.claude.com/docs/en/sandbox-reference#credentials-hidden-by-default)
[^allowread]: [All settings: sandbox.filesystem.allowRead](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-allowread)
[^prefixes]: [All settings: Sandbox path prefixes](https://code.claude.com/docs/en/settings-reference#sandbox-path-prefixes)
