---
type: Reference
description: The ESLint rule claude/settings-extra-known-marketplaces-not-allowed, which reports an extraKnownMarketplaces entry in a managed settings file whose source no strictKnownMarketplaces entry of the merged managed source matches, because Claude Code then refuses to register the marketplace.
owner: brianespinosa
created: 2026-12-15
related_issues: [1277]
stale_after: 2027-06-15
generated:
  by: claude-code
  at: 2026-12-15T00:00:00Z
---

# claude/settings-extra-known-marketplaces-not-allowed

📝 Allow each managed extraKnownMarketplaces source in the strictKnownMarketplaces list.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category | Files                                                      |
| -------- | ---------------------------------------------------------- |
| no-op    | `**/managed-settings.json`, `**/managed-settings.d/*.json` |

## Rule details

Managed settings can register a marketplace with `extraKnownMarketplaces`, and restrict the
marketplace sources with `strictKnownMarketplaces`. The docs say: "If you also restrict
marketplaces with `strictKnownMarketplaces`, add the marketplace directory to that list, or Claude
Code refuses to register the marketplace."[^hooks] The allowlist is a policy gate. It registers
nothing, and an empty list blocks every source.[^strict]

The rule reports each `extraKnownMarketplaces` entry of a managed file when the managed source sets
a `strictKnownMarketplaces` list and no entry of the list matches the source of the marketplace.
The report is on the marketplace name.

### How an entry matches

The rule follows the match rules of the settings reference:[^types][^owner][^exact]

- **`github` and `git`.** The `repo` or `url` is the same. The `ref` is the same, or neither sets
  it. The `path` is the same, or neither sets it. A `git` entry does not match a `github` source of
  the same repository.
- **`url`, `file` and `directory`.** The `url` or the `path` is the same.
- **Owner wildcard.** A `github` entry with the `repo` `<owner>/*` matches each repository of that
  owner. The owner is case-sensitive. The `ref` follows the exact rule. An entry with a `path`
  needs that `path`, and an entry with no `path` matches any `path`.
- **`pathPattern`.** The pattern is a regular expression. It matches anywhere in the `path` of a
  `file` or `directory` source.

Claude Code ignores a `repo` such as `*`, `*/plugins` or `acme-corp/tools-*` as invalid.[^owner]
It strips an entry that is not valid, such as an entry with a regular expression that does not
compile.[^closed] These entries match nothing. The rule also gives no match to an entry that is
not an object, or that has a field of the wrong type. The rule does not check that a `path` is
absolute.

### The merged source

Claude Code merges `managed-settings.json` and each `managed-settings.d/*.json` drop-in into one
source. The lists of the files combine.[^split] So an entry in any file of the source can match.
The rule reads the linted file, the sibling `managed-settings.json` and each sibling drop-in that is
not hidden. It reports only the entries of the linted file.

The rule reads the aliases `allowedMarketplaces` and `additionalMarketplaces`. When a file sets both
spellings of a key, Claude Code uses the canonical key, so the rule does the same.[^aliases]

### When the rule makes no report

- **A `hostPattern` entry.** The rule does not match a host. When the list has a `hostPattern`
  entry that compiles, a `github`, `git` or `url` source gets no report. A `file` or `directory`
  source has no host, so it still gets a report.[^types]
- **No list.** No file of the source sets `strictKnownMarketplaces`, or each file sets it to `null`.
- **A list that is not an array.** Claude Code enforces it as an empty allowlist.[^closed] The rule
  `settings-strict-known-marketplaces-skills-dir` can report that value.
- **A source that the rule does not read.** This covers a `settings` or `npm` source, a source with
  no location string, a `ref` or `path` that is not a string, and a `github` `repo` with a `*`. The
  rule `settings-extra-known-marketplaces-schema` checks the source.
- **`managedSourcesBehavior` is `"merge"` in a file of the source.** The rule cannot tell which
  sources "merge" joins to this one.[^merge]
- **A sibling registers the same name.** A later entry with the same name replaces the earlier
  one whole.[^split] The docs give the order of the files, but the rule does not use it. So it
  makes no report for that name, also when the entry of the linted file is the one that applies.
- **A sibling cannot be read.** This covers a failed read, a link out of the repository, a link
  whose target is not there, and a file that does not parse to an object. That file can hold an
  entry that matches.
- **A hidden drop-in.** Claude Code ignores it.

The rule assumes Claude Code v2.1.277 or later. Before that version, an invalid entry drops the
whole key.[^closed] Owner wildcards need v2.1.223 or later, and the aliases need v2.1.232 or
later.[^owner][^aliases]

The rule reads the sibling files, so a run with `--cache` can show a stale result. Run it without
`--cache` in CI.

Fail, in `managed-settings.json`:

```json
{
  "strictKnownMarketplaces": [{ "source": "github", "repo": "acme-corp/*" }],
  "extraKnownMarketplaces": {
    "acme-hooks": {
      "source": { "source": "directory", "path": "/opt/acme/marketplace" }
    }
  }
}
```

Pass, in `managed-settings.json`:

```json
{
  "strictKnownMarketplaces": [
    { "source": "github", "repo": "acme-corp/*" },
    { "source": "directory", "path": "/opt/acme/marketplace" }
  ],
  "extraKnownMarketplaces": {
    "acme-hooks": {
      "source": { "source": "directory", "path": "/opt/acme/marketplace" }
    }
  }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/settings-extra-known-marketplaces-not-allowed': 'warn'
```

## Sources

[^hooks]: [All settings: Make force-enabled plugin hooks harder to edit](https://code.claude.com/docs/en/settings-reference#make-force-enabled-plugin-hooks-harder-to-edit)
[^strict]: [All settings: strictKnownMarketplaces](https://code.claude.com/docs/en/settings-reference#strictknownmarketplaces)
[^types]: [All settings: Allowed source types](https://code.claude.com/docs/en/settings-reference#allowed-source-types)
[^owner]: [All settings: Owner wildcards](https://code.claude.com/docs/en/settings-reference#owner-wildcards)
[^exact]: [All settings: Exact matching](https://code.claude.com/docs/en/settings-reference#exact-matching)
[^closed]: [Deploy managed settings: Keys that fail closed](https://code.claude.com/docs/en/managed-settings#keys-that-fail-closed)
[^split]: [Deploy managed settings: Split a file-based policy across teams](https://code.claude.com/docs/en/managed-settings#split-a-file-based-policy-across-teams)
[^aliases]: [All settings: Marketplace key aliases](https://code.claude.com/docs/en/settings-reference#marketplace-key-aliases)
[^merge]: [All settings: managedSourcesBehavior](https://code.claude.com/docs/en/settings-reference#managedsourcesbehavior)
