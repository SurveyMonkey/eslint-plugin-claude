---
type: Reference
description: The ESLint rule claude/plugin-feature-min-version, which with the option minVersion reports a plugin.json feature that needs a Claude Code newer than minVersion, namely skills ".", userConfig options and engines, with its option, examples and sources.
owner: brianespinosa
created: 2026-10-10
related_issues: [11]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/plugin-feature-min-version

📝 Use no plugin.json feature that is newer than the minVersion option.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category    | Files                           |
| ----------- | ------------------------------- |
| portability | `**/.claude-plugin/plugin.json` |

The rule makes no report until the option `minVersion` is set.

## Rule details

Some `plugin.json` features need a recent Claude Code. An older version can reject or ignore a
feature. `claude plugin validate` checks the manifest against the version that runs it, so it
cannot tell which older version fails. The rule reports each of these features when `minVersion`
is older than the version that added it:

| Feature                           | Added in | What older versions do                                                    | Source                         |
| --------------------------------- | -------- | ------------------------------------------------------------------------- | ------------------------------ |
| `"."` as a `skills` path          | v2.1.221 | Manifest validation fails. Use `"./"`, which means the same.[^path-rules] | Path rules, changelog          |
| `options` on a `userConfig` field | v2.1.271 | The plugin fails to load.[^options]                                       | Limit a field to fixed options |
| `engines`                         | v2.1.323 | v2.0.15 through v2.1.75 reject the manifest.[^fields]                     | Fields                         |

The rule reports these places:

- Each `"."` string in the `skills` key, whether it is the value or an element of an array. The
  report is on the string.
- The `options` member of each field in `userConfig`.
- The `engines` key at the top level. The report is on the key.

The changelog lists the `"."` path under 2.1.221. Its entry says: "Changed plugins to accept `"."`
as a `skills` path". See the [Claude Code changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md).

The `metadata` key is not checked. The manifest reference gives no version for it. The changelog has
no entry for it.

The directory listing fields (`icon`, `documentationUrl` and others) are not checked. Before
v2.1.281, `claude plugin validate` prints an `Unknown field` warning for them, so a `--strict`
run fails. Claude Code ignores these fields at load time.[^listing]

The rule makes no report in these cases:

- The option `minVersion` is not set.
- The option is equal to or newer than the version that added the feature.
- The rule cannot see the plugin. The plugin root can be unseen. The real path of
  the plugin root, of `.claude-plugin/` or of `plugin.json` can be out of the repository. The
  manifest can fail to parse.

When a key appears twice, the rule reads the last one, as `JSON.parse` does.

Fail, with `minVersion` set to `2.1.200`: `"skills": "."`, a `userConfig`
field with `"options": ["a", "b"]`, or an `engines` key.

Pass: `"skills": "./"`.

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/plugin-feature-min-version': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name         | Description                                                                  | Type   |
| :----------- | :--------------------------------------------------------------------------- | :----- |
| `minVersion` | The oldest Claude Code version that the team supports, as major.minor.patch. | String |

<!-- end auto-generated rule options list -->

```js
'claude/plugin-feature-min-version': ['warn', { minVersion: '2.1.200' }]
```

With no `minVersion`, the rule is inactive and makes no report. The `recommended` and `strict`
configs set no option, so a team turns the rule on when it sets its floor. The value has three
numbers, such as `2.1.221`.

## Sources

[^path-rules]: [Plugin manifest reference: Path rules](https://code.claude.com/docs/en/plugins/manifest-reference#path-rules)
[^options]: [Plugin manifest reference: Limit a field to fixed options](https://code.claude.com/docs/en/plugins/manifest-reference#limit-a-field-to-fixed-options)
[^fields]: [Plugin manifest reference: Fields](https://code.claude.com/docs/en/plugins/manifest-reference#fields)
[^listing]: [Plugin manifest reference: Directory listing fields](https://code.claude.com/docs/en/plugins/manifest-reference#directory-listing-fields)
