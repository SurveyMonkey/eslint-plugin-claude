---
type: Reference
description: The ESLint rule claude/hooks-command-shell-safety, a heuristic that reports an unquoted shell variable, or rm with a recursive flag on a variable, in a hook command or in a repository script that the command runs.
owner: brianespinosa
created: 2026-10-10
related_issues: [10]
stale_after: 2027-04-10
generated:
  by: claude-code
  at: 2026-12-09T00:00:00Z
---

# claude/hooks-command-shell-safety

📝 Quote shell variables, and check the path before rm -rf, in a hook command.

⚠️ This rule _warns_ in the 🔒 `strict` config.

<!-- end auto-generated rule header -->

| Category | Files                                                                                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| security | `**/.claude/settings.json`, `**/.claude/settings.local.json`, `**/managed-settings.json`, `**/managed-settings.d/*.json`, `**/hooks/hooks.json`, `**/SKILL.md`, `**/agents/**/*.md` |

## Rule details

The hooks reference lists practices for hook security. Two of them are "Validate and sanitize inputs" and
"Always quote shell variables: use `"$VAR"` not `$VAR`".[^practices] It also warns that command hooks run with
your full user permissions, and can modify or delete any file that your account can reach.[^disclaimer]

The rule is a heuristic. The two patterns below are the choice of the plugin. The docs state the quoting
practice only.

The rule reads each shell-form `command`, and the line after `-c` of `bash`, `sh` or `zsh`. It also reads the
repository scripts that the command runs: the command word, and the script of `bash`, `sh` or `zsh`. A script
path must start with `${CLAUDE_PROJECT_DIR}` or `${CLAUDE_PLUGIN_ROOT}`, with braces or without, as in
[`hooks-script-shebang`](hooks-script-shebang.md). The rule makes one report for each handler, at the `command`
string.

- `unquoted`: a variable (`$NAME`, `${NAME}`, `$1`, `${1}`, `$@`, `${@}`, `$*`, `${*}`) outside quotes. A brace form with an operator counts too, as in `${NAME:-x}`, `${1:-x}`, `${@:2}`, `${1%.*}` and `${@/a/b}`. bash splits each of them when it has no quotes. An indirect expansion (`${!NAME}`, `${!NAME[@]}`) counts too. The message names it as `${!NAME}`, with no subscript and no operator. A list of names (`${!PREFIX*}`, `${!PREFIX@}`) is not a variable: a name holds no blank and no glob. A length (`${#}`, `${#@}`, `${#*}`, `${#NAME}`, `${#1}`) is not a variable. With the default `IFS`, a length is one word. The scan skips a variable in an assignment, in a `[[ ... ]]` test and in a comment. It also skips a special
  parameter, such as `$?`, `$#` or `$$`. It also skips a variable in single or double quotes. An assignment is a word that starts
  with `NAME=`, before the command name (`A=$B cmd`). It is also an argument of a declaration command
  (`alias`, `declare`, `export`, `local`, `readonly`, `typeset`), as in `export A=$B`. bash splits the value in
  an argument of another command. So `make CC=$CC`, `env A=$B cmd` and `command export A=$B` get a report. A test
  starts at a `[[` word in command position. Command position is the first word of a command. A word after a
  reserved word is also in command position. So is a word after `;`, `&`, `&&`, `|`, `||`, `(`, a case
  pattern or a new line. So `echo a[[ $X` and
  `echo [[ $X` get a report, and `A=1 [[ $X ]]` too. The scan also skips an ANSI-C quote (`$'...'`), where
  a backslash escapes the next character. So in `$'a\'b'`, the `\'` does not end the quote. It scans the inside of a command substitution
  (`$(...)` or a backtick pair) on its own. So a quote in it starts a new quote level. A quote or a
  parenthesis inside a substitution does not end it early. In double quotes, the scan also reads a bash 5.3
  substitution (`${ cmd; }` or `${| cmd; }`) on its own. bash splits `$X` in `"${ printf '%s|' $X; }"`.
  The value of an assignment, as in `"${| REPLY=$X; }"`, does not split. In double quotes, a
  `${...}` expansion holds quotes of its own. With `extquote` on, bash 5.3.9 reads a `'...'` or a
  `$'...'` in it as a quote. So `echo "${x:-'"'}" $X` gets a report. bash refuses some of these
  words, as in `"${x:-$'"'}"` ("bad substitution"). Then bash does not run that command, or the
  commands after it on the line. The scan drops the variables of those commands. bash runs the
  commands before it, and the next line, so the scan reads them. In a subshell, such as `( ... )`
  or a command of a pipeline, bash stops only that subshell. Out of quotes, bash splits
  the result of `${| cmd; }`, the value of `REPLY`. So `echo ${| REPLY=$X; }` gets a report, and the
  message names `${| cmd; }`. The skips for an assignment value and a `[[ ]]` test apply to it too.
  The scan also skips the word after `case` and the patterns of each item, as in `case $X in $Y)`.
  bash splits neither. A variable in the commands of an item gets a report. The scan skips the
  body of a here-document (`<<EOF` or `<<-EOF`), where bash splits no word. With an unquoted
  delimiter, bash runs each substitution in the body. So `$(printf '%s' $X)` in the body gets a
  report. With a quoted delimiter (`<<'EOF'`, `<<"EOF"` or `<<\EOF`), bash expands nothing in the
  body. bash 5.3 does not split a here-string (`<<<$X`) either, but the rule keeps its report
  there.
- `destructive`: `rm` with a recursive flag (`-r`, `-R`, `-rf`, `--recursive`) and an operand that holds a variable
  when the text has the variable name outside quotes, or the variable gets its value from hook input. The variable can also be a positional parameter, `$@` or `$*`, as in `rm -rf $1` and `rm -rf ${1}`. The rule matches the variable by its name, and not by where it is in the text. The rule does not follow the indirection. It treats `${!X}` as the name `X`. A name in a nested expansion counts too, as `Y` in `"${X:-$Y}"` and `"${X:-${Y}}"`. A variable holds hook input when the text
  assigns it from `$(...)` with `jq` or `cat`, or reads it with `read`. The rule also reads `rm` in a
  substitution in double quotes, as in `"$(rm -rf $d)"`, ``"`rm -rf $d`"`` and `"${ rm -rf $d; }"`. bash runs
  each of them. A `destructive` report replaces an
  `unquoted` report for the same text. The rule reads the command line first, then each `-c` line, then each script, and reports the first finding.

### Depth limits

The scan reads each level of a command substitution or a backtick pair with one more call. Three limits keep
the call stack small. All come from `MAX_NESTING` (100) in `src/shell-words.ts`:

- The scan reads 100 levels of `$(`, backtick pairs and `"${ cmd; }"`. At level 101, it stops.
- The reader that finds the `)` of a `$(` stops after 50 levels of `"$(`, a substitution in double quotes. A
  level of `"${ cmd; }"` in the `$(` counts toward this limit too, so a mix of the two forms can stop it
  in fewer levels. When this reader gets to the end of the text, and the text after the `(` holds more than 50
  `$(`, `${ ` and `${| ` substitutions, the rule takes it as a stop. The rule does the same check for the
  reader of the `}` of a `"${ cmd; }"`.
- The reader that finds the `}` of a `"${ cmd; }"` reads 101 levels of `"${ `. At level 102, it stops.

At a limit, the scan cannot find the quotes in the rest of the text that holds the deep substitution. For
the second and third limits, this text is usually the rest of the command. So the rule counts each variable,
parameter and `${| cmd; }` result in that rest (`$X`, `$@`, `$*`, `$1`, `${@}`, `${*}`, `${1}`, `${1:-x}`,
`${| cmd; }`) as out of quotes, and reports the first one. bash reads the deeper levels. In probes,
bash 3.2.57 and 5.3.9 read 101 levels of `$(` and 102 levels of `"$(`, and split an unquoted `$X`.

This gives a known false positive. Past a limit, the rule also counts a variable in quotes, such as
`"$X"` or `'$X'`. It also counts one in an assignment, a `[[ ]]` test or a comment. After `rm` with a
recursive flag, the report can be `destructive`.

### What the rule does not read

- A path placeholder in the command line. [`hooks-placeholder-quoted`](hooks-placeholder-quoted.md) reports it.
- The command line of a handler in exec form (no shell reads `args`). The rule still reads a script that an
  exec-form handler runs. A handler with `shell` set to `"powershell"` and no `args` is not read. The docs say
  that `shell` is ignored when `args` is set.
- A script of another language: a file that ends in `.py`, `.js`, `.mjs`, `.cjs`, `.ts`, `.rb`, `.ps1`, `.bat` or
  `.cmd`, a file with a shebang that is not a shell, and a file with a null byte.
- A file that the rule cannot read inside the repository: a missing file, a folder, a FIFO, a link with no target,
  a link that leads out of the repository, a file that is not readable, and a file of more than one megabyte
  (ADR 001, Decision 14).

The rule is `off` in `recommended`, because it is a heuristic. The rule reads the same files as
[`hooks-config-schema`](hooks-config-schema.md). It reads no hidden file in `managed-settings.d/`, and no plugin
agent.

Fail, in `.claude/settings.json`:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write",
        "hooks": [{ "type": "command", "command": "rm -rf $TARGET" }]
      }
    ]
  }
}
```

Pass:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write",
        "hooks": [{ "type": "command", "command": "cat \"$TARGET\"" }]
      }
    ]
  }
}
```

## Usage

Put the rule in `rules`, in the config block that extends `claude/recommended`. See
[Usage](../../README.md#usage) in the README.

```js
'claude/hooks-command-shell-safety': 'warn'
```

## Sources

[^practices]: [Hooks reference: Security best practices](https://code.claude.com/docs/en/hooks#security-best-practices)
[^disclaimer]: [Hooks reference: Disclaimer](https://code.claude.com/docs/en/hooks#disclaimer)
