---
type: Reference
description: The ESLint rule claude/mcp-always-load-count, which reports more than max MCP servers with alwaysLoad true in the configs of a project or a plugin, because each loads all its tools upfront, and startup waits for it in a non-interactive session, with the max option.
owner: brianespinosa
created: 2026-10-10
related_issues: [16]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/mcp-always-load-count

📝 Limit the MCP servers that load all their tools upfront with alwaysLoad.

⚠️ This rule _warns_ in the 🔒 `strict` config.

<!-- end auto-generated rule header -->

| Category | Files                                           |
| -------- | ----------------------------------------------- |
| limit    | `**/.mcp.json`, `**/.claude-plugin/plugin.json` |

The rule is `off` in `recommended`. It is a heuristic.

## Rule details

A server with `alwaysLoad: true` loads all its tools into context, whatever the `ENABLE_TOOL_SEARCH`
setting is. The docs say to use it "for a small number of tools" and give no number.[^defer]
In a non-interactive session, startup also waits for the server, for up to 5 seconds by
default.[^timeout]

The rule counts the servers with `alwaysLoad: true` and reports when the count is above `max`. Only
the Boolean `true` counts.

Which servers count depends on the file:

- A project `.mcp.json` counts its own servers. Claude Code reads one `.mcp.json` at the project
  root, so the rule reads no other project file.
- A plugin adds up its sources: the `.mcp.json` at the plugin root, each `.json` file that
  `mcpServers` names in `plugin.json`, and each inline map. The rule reads these sources from
  the `.mcp.json` of a plugin and from its `plugin.json`. Of two servers with one name, the last
  one counts, as Claude Code replaces the earlier one.
- When a plugin root is also the repository root, its `.mcp.json` is the project file too. The
  rule gives it the plugin count only. A later source of the plugin can replace a server of that
  file. So the project can load more `alwaysLoad` servers than the rule counts.

The report is on the `alwaysLoad: true` of the first server that the linted file holds. For a
server of a file that `plugin.json` names, the report is on the path in the manifest. A file with
no such server makes no report. The file that holds the servers reports them when ESLint lints it.
The linted `.mcp.json` is read from its text and not from disk.

A later source can replace a server by its name. So the rule makes no report when it cannot read
a source that it would count: a missing or unparsable file, a path that is not a `.json` file in
the plugin, a file with a shape that is not a server map, or a `plugin.json` that does not parse.
The message says "At least N", as the row states.

Fail:

```json
{
  "mcpServers": {
    "a": { "command": "a-server", "alwaysLoad": true },
    "b": { "command": "b-server", "alwaysLoad": true },
    "c": { "command": "c-server", "alwaysLoad": true }
  }
}
```

Pass:

```json
{
  "mcpServers": {
    "a": { "command": "a-server", "alwaysLoad": true },
    "b": { "command": "b-server" }
  }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/mcp-always-load-count': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name  | Description                                   | Type    | Default |
| :---- | :-------------------------------------------- | :------ | :------ |
| `max` | The most servers that set alwaysLoad to true. | Integer | `2`     |

<!-- end auto-generated rule options list -->

```js
'claude/mcp-always-load-count': ['warn', { max: 3 }]
```

The docs give no number, so the default of 2 is a choice of the plugin. No Claude Code limit
backs it, and the schema sets no maximum. The message names the configured limit and does not say
that Claude Code acts at that number. A config that sets only the severity keeps the default. The
`strict` config sets no option.

## Sources

[^defer]: [Connect Claude Code to tools via MCP: Exempt a server from deferral](https://code.claude.com/docs/en/mcp#exempt-a-server-from-deferral)
[^timeout]: [Environment variables: Variables](https://code.claude.com/docs/en/env-vars#variables)
