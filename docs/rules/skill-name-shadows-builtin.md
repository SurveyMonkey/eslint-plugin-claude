---
type: Reference
description: The ESLint rule claude/skill-name-shadows-builtin, which reports a skill or command outside a plugin whose name is the name of a Claude Code built-in command or bundled skill, with its option allow, examples and sources.
owner: brianespinosa
created: 2026-10-10
related_issues: [50]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-10-11T00:00:00Z
---

# claude/skill-name-shadows-builtin

📝 Do not give a skill the name of a built-in command or a bundled skill.

⚠️ This rule _warns_ in the following configs: ✅ `recommended`, 🔒 `strict`.

<!-- end auto-generated rule header -->

| Category    | Files                                |
| ----------- | ------------------------------------ |
| consistency | `**/SKILL.md`, `**/commands/**/*.md` |

## Rule details

A skill with the name of a bundled skill replaces it. The names `ship`, `ship-local` and `steward` are
the exception, as a later paragraph of this section shows. In a local terminal session, a skill with the
name of a built-in command replaces the command. In both cases, the aliases still run the original. A
project `doctor` skill replaces `/doctor`, and the alias `/checkup` still runs the bundled
skill.[^resolve] The rule reports a skill or command with such a name. The effect
can surprise the team, because a command that people know then runs other steps.

The rule checks the name that the location of the file gives:[^name]

- For a skill, the name of the skill folder.
- For a command file, the path below `commands/`, with `:` between the parts. Only a file directly
  in `commands/` can match a name.

The lists of names are in `src/data/command-names.ts`. They come from the All commands table.[^commands]
The table marks a bundled skill as a Skill. The rule compares the exact name, with the same letter
case. The lists leave out these names:

- The aliases `review`, `cost`, `stats`, `update` and `release-notes`. The skill keeps its name and the alias keeps the command.
  `/release-notes` is an alias of `/changelog` from v2.1.345. A client before v2.1.345 has `/release-notes` as a command, and the rule does not cover it.
- The workflow `deep-research`. It is not a skill, and the docs do not say what a skill of that
  name does.
- `verify`. The skills page describes a project skill with this name as a
  supported setup. `/verify` records its recipe in `.claude/skills/verify/SKILL.md`. From v2.1.286,
  Claude Code runs a skill with this name before a commit, except for changes to docs or tests.

A skill folder or a command file with the name `ship`, `ship-local` or `steward` gets the message
`notLoaded`. The skill folder `steward` is the exception, as the next paragraph shows. Where `/ship` is available, Claude Code does not load the skill or command. The bundled `/ship` or
`/steward` runs instead.[^resolve] The table of that section is about a folder or a file name.
A `name` field with one of these names gets the message `notTaken`, as a later paragraph shows.
The set `NOT_LOADED_SKILLS` in `src/data/command-names.ts` holds these names. The option `allow`
only silences the report. It does not make Claude Code load the skill.

The rule makes no report for the skill file `.claude/skills/steward/SKILL.md`. The docs say: "Leave a
repository's `.claude/skills/steward/SKILL.md` as it is, because PR Steward and the watch read it as
instructions."[^troubleshoot] A `steward` command file, and a skill folder `ship` or `ship-local`, still get
`notLoaded`. The rule cannot tell the PR Steward file from another skill in the same folder, so it
makes no report for any skill in that folder.

The rule checks skills and commands outside a plugin. A plugin skill has the namespace
`/plugin-name:skill-name`, so it cannot replace a built-in command.[^resolve] The rule skips plugin
files.

A `name` field does not take a name that another command already uses.[^name] The folder name
still invokes the skill. So a `name` field of a skill that holds the name of a built-in command or a bundled skill gets its
own report. That report says that the field does not take the name. A command file has no
`name` field that the rule reads. A skill in the folder `shadow` with `name: clear` stays
`/shadow`, and `/clear` stays the built-in command. A skill in the folder `ship` or `ship-local`
does not load, so its folder does not invoke it. Its `name` field gets no report. A skill in the
folder `steward` gets no report at all.

In a non-interactive session, `help` and `feedback` are not reserved. The rule still reports them,
because a local terminal session reserves them.[^name]

Names change between Claude Code versions. The data module records the version or the docs
snapshot that each list came from.
Add a name that the repository means to replace to the option `allow`.

Fail (the file is `.claude/skills/clear/SKILL.md`):

```markdown
---
description: Clear the working tree.
---
```

Pass (the file is `.claude/skills/clean-tree/SKILL.md`):

```markdown
---
description: Clear the working tree.
---
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/skill-name-shadows-builtin': 'warn'
```

## Options

<!-- begin auto-generated rule options list -->

| Name    | Description                                                                       | Type     | Default |
| :------ | :-------------------------------------------------------------------------------- | :------- | :------ |
| `allow` | Names that the repository replaces on purpose. The rule makes no report for them. | String[] | `[]`    |

<!-- end auto-generated rule options list -->

```js
'claude/skill-name-shadows-builtin': ['warn', { allow: ['batch'] }]
```

The `recommended` and `strict` configs set no option.

## Sources

[^resolve]: [Extend Claude with skills: Resolve skills that share a name](https://code.claude.com/docs/en/skills#resolve-skills-that-share-a-name)
[^name]: [Extend Claude with skills: How a skill gets its command name](https://code.claude.com/docs/en/skills#how-a-skill-gets-its-command-name)
[^commands]: [Commands: All commands](https://code.claude.com/docs/en/commands#all-commands)
[^troubleshoot]: [Troubleshoot /ship and /steward: A custom /ship or /steward command stopped loading](https://code.claude.com/docs/en/ship-command-troubleshooting#a-custom-%2Fship-or-%2Fsteward-command-stopped-loading)
