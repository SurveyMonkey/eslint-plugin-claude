// The hooks reference lists the security practices for hooks: "Validate and sanitize inputs", and "Always quote
// shell variables: use "$VAR" not $VAR" (https://code.claude.com/docs/en/hooks#security-best-practices). It also
// warns that command hooks run with the full permissions of the user
// (https://code.claude.com/docs/en/hooks#disclaimer). The rule is a heuristic. The two patterns are the choice
// of the plugin: an unquoted variable in a shell command, and `rm` with a recursive flag on a variable that is
// unquoted or comes from the hook input. It reads the inline command and the repository scripts that the
// command runs.
import { chmodSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { repo } from '../agent-settings.test-support.ts'
import { command, hooks, settings } from '../hooks.test-support.ts'
import { chmodCannotBlock, lintJson, withoutAccess } from '../rule-tester.test-support.ts'

const name = 'hooks-command-shell-safety'
const P = `\${CLAUDE_PROJECT_DIR}`

/** The message ids for the handler fields `fields`, in a repository that holds `files`. */
function ids(fields: Record<string, unknown>, files: Record<string, string> = {}) {
  const text = settings(hooks('PostToolUse', [command(fields)], 'Write'))
  const root = repo({ ...files, '.claude/settings.json': text })
  return lintJson(name, text, path.join(root, '.claude/settings.json')).map(
    (message) => message.messageId,
  )
}
const line = (text: string) => ids({ command: text })
const script = (text: string, runner = `${P}/hooks/s.sh`) =>
  ids({ command: runner }, { 'hooks/s.sh': text })

describe(`${name}: an unquoted variable in the command`, () => {
  it('reports a variable outside quotes', () => {
    for (const text of [
      'cat $FILE',
      `cat \${FILE}`,
      'echo $1',
      `cat \${FILE:-x}`,
      'cat a$FILE',
      'x && cat $A',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it('reports once for a handler', () => {
    expect(line('cat $A $B; cat $C')).toEqual(['unquoted'])
  })

  it('names the variable in the message', () => {
    const text = settings(hooks('Stop', [command({ command: 'cat $FILE' })]))
    const [message] = lintJson(name, text, '/repo/.claude/settings.json')
    expect(message?.message).toBe(
      'The command uses $FILE with no quotes. The shell splits the value at spaces and expands globs. Write "$FILE" in double quotes.',
    )
  })

  it('is silent for a quoted variable', () => {
    for (const text of [
      'cat "$FILE"',
      `cat "\${FILE}"`,
      'cat "a $FILE b"',
      "cat '$FILE'",
      'cat \\$FILE',
      'cat "a\\"$FILE"',
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('is silent for an assignment, a test, a substitution, a special parameter and a comment', () => {
    for (const text of [
      'A=$B cmd',
      'A+=$B cmd',
      '[[ $X == y ]] && echo ok',
      'echo $(date)',
      'echo $((1 + 2))',
      'echo $? $$ $# $!',
      'echo ok # $FILE',
      'echo $',
      'ls',
      '',
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  // bash 5.3.9 runs each case of the next four tests with X="a b". `p` prints each argument in
  // brackets, and `set -x` shows the words of a command.
  it('reports an assignment-shaped argument, which splits (#1327)', () => {
    // bash prints `[a=a][b]`, `[B=a][b]` and `[/dev/fd/63][a=a][b]`. For `env`, it gives
    // `env: b: No such file or directory`. A declaration command after `command` keeps no
    // assignment: `command export C=$X; p "$C"` prints `[a]`. man bash ("PARAMETERS") gives the
    // assignment form after `command` only in posix mode.
    for (const text of [
      `printf '[%s]' a=$X`,
      'make CC=$CC',
      'env A=$X cmd',
      'A=1 cmd B=$X',
      'command export A=$X',
      'command A=$X',
      // `set -x` shows `echo export A=a b` and `'!' B=a b`. A declaration command in an argument
      // is a plain word. A reserved word after an assignment is a plain word too.
      'echo export A=$X',
      'A=1 ! B=$X',
      'cat <(true) a=$X',
      'for i in a=$X; do :; done',
      // `2` after `>&` is a part of the redirect, so `cmd` is still the command name.
      'cmd >&2 a=$X',
      '>&2 cmd a=$X',
      // A process substitution with `>` is an argument too.
      'cmd >(true) a=$X',
      // An escaped blank is a part of the word, so `\ A=$X` is no assignment. bash prints
      // ` A=a: command not found`.
      '\\ A=$X cmd',
      'A=1 \\ B=$X cmd',
      // After a redirect operator, the next word is its target. bash prints `ambiguous redirect`.
      'A=1 > \\\nB=$X cmd',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it('is silent for an assignment before the command name or after a declaration command (#1327)', () => {
    // bash prints `[a b]` for the value of each assignment. A new command starts after `;`, `|`,
    // `&`, `&&`, `||`, a new line, `(`, a case pattern and a reserved word. A redirect and its
    // target come before the command name, and are not the command name.
    for (const text of [
      'A=$X cmd',
      'A=1 B=$X cmd',
      'A=1  B=$X cmd',
      'cat <(A=$X cmd)',
      'export A=$X',
      'local A=$X',
      'declare A=$X',
      'readonly A=$X',
      'typeset A=$X',
      'alias q=$X',
      'export -n A B=$X',
      'A=1 export B=$X',
      'echo a; A=$X cmd',
      'echo a | A=$X cmd',
      'echo a & A=$X cmd',
      'true && A=$X cmd',
      'false || A=$X cmd',
      'echo a\nA=$X cmd',
      '(A=$X cmd)',
      'f() { A=$X cmd; }',
      'f () { A=$X cmd; }',
      'case a in a) A=$X cmd;; esac',
      'if A=$X cmd; then :; fi',
      '! A=$X cmd',
      '{ A=$X cmd; }',
      'time A=$X cmd',
      '>/dev/null A=$X cmd',
      '> /dev/null A=$X cmd',
      '>  /dev/null A=$X cmd',
      '2>/dev/null A=$X cmd',
      '>&2 A=$X cmd',
      '>|/dev/null A=$X cmd',
      '>> /dev/null A=$X cmd',
      '2> /dev/null A=$X cmd',
      '>& /dev/null A=$X cmd',
      '< in A=$X cmd',
      '<in A=$X cmd',
      '<&3 A=$X cmd',
      '>\t/dev/null A=$X cmd',
      // A reserved word opens command position, also after `;` (bash 5.3.9 prints `[a b]`).
      'if :; then A=$X cmd; fi',
      'if :; then :; else A=$X cmd; fi',
      'if :; then :; elif A=$X cmd; then :; fi',
      'while :; do A=$X cmd; done',
      'until A=$X cmd; do :; done',
      // The shell removes a backslash and new line pair, so the word after it keeps its position.
      'A=1 \\\n  B=$X cmd',
      'A=1 \\\nB=$X cmd',
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual([])
    }
  })

  it('opens a [[ test only at a [[ word in command position (#1328)', () => {
    // `set -x` shows `'x.[[' a b`, `'[[x' a b`, `echo '[[' a b` and `'[[' a b ']]'`. The `]]` of
    // `a]]` or `]]a` is in a word, so it does not end the test.
    for (const text of [
      'echo a[[ $X',
      'x.[[ $X',
      '[[x $X',
      'echo [[ $X',
      'A=1 [[ $X ]]',
      // `set -x` shows `A=' [[ '` and `a b`: a `[[` in an expansion is text.
      `A=\${x:- [[ } $X`,
      '[[ a ]] && echo $X',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
    // bash runs each test, and splits no value in it.
    for (const text of [
      '[[ $X == y ]]',
      'if [[ $X ]]; then :; fi',
      'true && [[ $X ]]',
      'true || [[ $X ]]',
      'true; [[ $X ]]',
      'true | [[ $X ]]',
      'true\n[[ $X ]]',
      '! [[ $X ]]',
      '([[ $X ]])',
      'while [[ $X ]]; do :; done',
      '[[\t$X ]]',
      '[[ a]] == $X ]]',
      '[[ ]]a == $X ]]',
      `[[ \${x:- ]] } == $X ]]`,
      'true && \\\n  [[ -n $X ]]',
      'if :; then [[ $X ]]; fi',
      'until [[ $X ]]; do :; done',
      // `set -x` shows `[[ ]]a == a b ]]`: after the pair, `]]` and `a` make one word.
      '[[ ]]\\\na == $X ]]',
      // `$(echo a)]]` is one word, so it does not end the test (bash prints no error).
      '[[ $(echo a)]] == $X ]]',
      // A case pattern ends at `)`, so `[[` after it opens a test.
      'case a in a)[[ $X ]];; esac',
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual([])
    }
  })

  it('ends a [[ test at a ]] word that an operator or a parenthesis follows (#1328)', () => {
    // bash 5.3.9 accepts each `]]` here. Each `$X` is after the test, so it splits.
    for (const text of [
      '[[ a ]];echo $X',
      '[[ a ]]&&echo $X',
      '[[ a ]]|cat $X',
      '[[ a ]]>f $X',
      '[[ a ]]<f $X',
      '([[ a ]])$X',
      '[[ a ]]\necho $X',
      '[[ (a)]] && echo $X',
      '[[ ( -n a )]] && echo $X',
      // The shell removes each backslash and new line pair, so `]]` and `&&` touch.
      '[[ -n a ]]\\\n&& echo $X',
      '[[ -n a ]]\\\n\\\n&& echo $X',
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
  })

  it('reports a hash inside a word, which starts no comment', () => {
    expect(line('echo a#$FILE')).toEqual(['unquoted'])
    // bash 5.3.9 prints `[/dev/fd/63#y][a][b]` for each, with X="a b".
    expect(line("printf '[%s]' <(true)#y $X")).toEqual(['unquoted'])
    expect(line("printf '[%s]' >(true)#y $X")).toEqual(['unquoted'])
  })

  it('starts a comment after a ) that ends a word', () => {
    // bash 5.3.9 prints only `a`, and runs no `printf`: `#x` starts a comment.
    expect(line("(echo a)#x; printf '[%s]' $X")).toEqual([])
    // A case pattern ends at `)`. bash 5.3.9 runs no `printf`.
    expect(line("case a in a)#c printf '[%s]' $X\n;; esac")).toEqual([])
  })

  // bash 5.3.9 runs each command of the next four tests with X="a b" and Y="c d". `p` prints each
  // argument in brackets, and `set -x` shows the words of a command. With `p` in place of `echo`
  // or `printf`, the output shows the split.
  it('is silent for a variable in the body of a here-document (#1329)', () => {
    // bash splits no word in a body. `p <<EOF` with `$X` in the body prints `[]`, and `cat` prints
    // `a b`. With a quoted delimiter, bash expands nothing: `cat` prints `$(echo $X)`.
    for (const text of [
      'cat <<EOF\n$X\nEOF',
      'cat << EOF\n$X\nEOF',
      'cat <<-EOF\n\t$X\n\tEOF',
      "cat <<'EOF'\n$X\nEOF",
      "cat <<'EOF'\n$(echo $X)\nEOF",
      'cat <<"EOF"\n$(echo $X)\nEOF',
      'cat <<\\EOF\n$(echo $X)\nEOF',
      'cat <<E\\OF\n$(echo $X)\nEOF',
      'cat <<"E"OF\n$(echo $X)\nEOF',
      'cat <<EOF\n"$X" $X\nEOF',
      // Only a line that is the delimiter alone ends the body. bash prints `\tEOF` and `EOF `.
      'cat <<EOF\n\tEOF\n$X\nEOF',
      'cat <<EOF\nEOF \n$X\nEOF',
      // In the body, a backslash and new line pair joins two lines. bash prints `body EOF`.
      'cat <<EOF\nbody \\\nEOF\n$X\nEOF',
      // The pair is also removed in the delimiter, so it is `EOFx`. bash prints the body.
      'cat <<EOF\\\nx\n$X\nEOFx',
      // The bodies of a line follow it in order. `cat` reads the last body, and prints `a b`.
      'cat <<A <<B\n$X\nA\n$X\nB',
      'cat <<EOF; echo a\n$X\nEOF',
      '(cat <<EOF)\n$X\nEOF',
      // The body goes on to the end of the text. bash warns "delimited by end-of-file".
      'cat <<EOF\n$X',
      // An empty delimiter: the first empty line ends the body.
      "cat <<''\n$X\n\necho a",
      // An odd count of backslashes is a pair, so the line joins. bash prints `body \EOF`.
      'cat <<EOF\nbody \\\\\\\nEOF\n$X\nEOF',
      // The scan goes on after the delimiter line, so `$X` there is no word of the command.
      "cat <<'$X'\nbody\n$X\necho a",
      // bash removes the `$` of `$'EOF'` and `E$'O'F`, and the delimiter is quoted. bash prints
      // `$X`, then `a`.
      "cat <<$'EOF'\n$X\nEOF\necho a",
      "cat <<E$'O'F\n$X\nEOF",
      'cat <<\tEOF\n$X\nEOF',
      // Out of an assignment, `<<` in a subscript opens a here-document. bash reads `$X` as the
      // body, and `2]` and `2]=7` end it. `p a[1<<2]` prints `[a[1]`.
      'echo a[1<<2]\n$X\n2]',
      'declare a[1<<2]=7\n$X\n2]=7',
      // `;;` in `for ((;;))` ends no case item, so the `((` level closes. bash prints `a b`.
      'for ((;;)); do break; done\ncat <<EOF\n$X\nEOF',
      // The command after the body starts a word. After the body, `A=$X; p "$A"` prints `[a b]`.
      'cat <<EOF\nx\nEOF\nA=$X cmd',
      // An arithmetic command ends before the `<<`, so it is a here-document.
      '(( n = 1 ))\ncat <<EOF\n$X\nEOF',
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual([])
    }
  })

  it('reports a variable after a here-document, and in a substitution in its body (#1329)', () => {
    for (const text of [
      // bash prints `[a][b]` for each `p $X`.
      'cat <<EOF\nx\nEOF\necho $X',
      'cat << EOF\nx\nEOF\necho $X',
      'cat <<-EOF\n\tx\n\tEOF\necho $X',
      'cat <<A <<B\nA\nB\necho $X',
      // With a quoted delimiter, a pair joins no lines. bash prints `body \`.
      "cat <<'EOF'\nbody \\\nEOF\necho $X",
      // An even count of backslashes is no pair, so `EOF` ends the body. bash prints `body \`.
      'cat <<EOF\nbody \\\\\nEOF\necho $X',
      // With an unquoted delimiter, bash runs each substitution in the body, and splits in it.
      // With `p` in each substitution, `cat` prints `[a][b]`.
      "cat <<EOF\n$(printf '%s' $X)\nEOF",
      'cat <<EOF\n`echo $X`\nEOF',
      `cat <<EOF\n\${ echo $X; }\nEOF`,
      'cat <<-EOF\n\t\t$(echo $X)\n\t\tEOF',
      // A backslash and new line pair quotes no part of the delimiter `EOFx`.
      'cat <<EOF\\\nx\n$(echo $X)\nEOFx',
      'cat <<EOF\\\nx\nbody\nEOFx\necho $X',
      // A backslash and new line pair joins the delimiter line too. bash ends the body at `EO\<nl>F`.
      'cat <<EOF\nEO\\\nF\necho $X',
      // An operator ends the delimiter word.
      'cat <<EOF|cat\nx\nEOF\necho $X',
      'cat <<EOF>out\nx\nEOF\necho $X',
      'cat <<EOF&\nx\nEOF\necho $X',
      'cat <<EOF<in\nx\nEOF\necho $X',
      'cat <<\tEOF\nx\nEOF\necho $X',
      "cat <<$'EOF'\nx\nEOF\necho $X",
      // A here-string is no here-document. bash 5.3 splits no here-string, and `cat <<<$X`
      // prints `a b`. The rule keeps its report (ruling 9 on #1329).
      'cat <<<$X',
      'cat <<<a\necho $X',
      // `<<` in an arithmetic command is a shift, and in an expansion it is text. bash prints
      // `[a][b]` after each, and `set -x` shows `A='a<<b'`.
      '(( n = 1 << 2 ))\necho $X',
      `A=\${x:-a<<b}\necho $X`,
      // In `$[...]` and in the subscript of an assignment, `<<` is a shift. `p $[1<<2]` prints
      // `[4]`, and `B=1 a[1<<2]=7` sets `a[4]`.
      'echo $[1<<2]\necho $X',
      'a[1<<2]=5\necho $X',
      'B=1 a[1<<2]=5\necho $X',
      // A blank, a `(` or a `[` in the brackets ends no subscript. bash prints `4` or `0` for each
      // `$[...]`, and `a[ 1 << 2 ]=5` sets `a[4]`.
      'echo $[ 1 << 2 ]\necho $X',
      'echo $[(1<<2)]\necho $X',
      'echo $[ a[1] << 2 ]\necho $X',
      'a[ 1 << 2 ]=5\necho $X',
      // Each delimiter form below ends its body at `EOF`. bash prints the body, then `[a][b]`.
      'cat <<$"EOF"\n$(echo $X)\nEOF\necho $X',
      'cat <<EOF;\nx\nEOF\necho $X',
      '(cat <<EOF)\nx\nEOF\necho $X',
      'cat <<-EOF\n\t\tx\n\t\tEOF\necho $X',
      // The body goes on to the end of the text. bash warns "delimited by end-of-file", then
      // runs the substitution and prints `[a][b]`.
      'cat <<EOF\n$(echo $X)',
      // `;;` in `for ((;;))` ends no case item. bash prints `a b` for the body, then `[a][b]`.
      'for ((;;)); do break; done\ncat <<EOF\nx\nEOF\necho $X',
      // bash refuses this: "unexpected EOF". This guards the scan of an open quote. The rule
      // still reports `$X` before the `<<`.
      "echo $X; cat <<'EOF",
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
  })

  it('is silent for the word and the patterns of a case command (#1329)', () => {
    // `set -x` shows `case $X in`, and the pattern `$X` matches `"a b"`. bash splits neither.
    for (const text of [
      'case $X in y) ;; esac',
      'case y in $X) ;; esac',
      'case $X\nin y) ;; esac',
      'case $X \\\nin y) ;; esac',
      'case y in\n$X) ;; esac',
      'case y in \\\n$X) ;; esac',
      'case y in ($X) ;; esac',
      'case y in a|$X) ;; esac',
      'case y in a) :;; $X) :;; esac',
      'case y in a) :;& $X) :;;& $Y) :;; esac',
      // An inner `esac` ends the inner case, and `;;` then opens a pattern of the outer case.
      'case a in a) case b in $X) :;; esac;; $Y) :;; esac',
      // After `|`, `esac` is a pattern. `set -x` shows no command, so the case ends at the last `esac`.
      'case y in x|esac) :;; $X) :;; esac',
      `case \${| REPLY=x; } in y) ;; esac`,
      // A `)` in an expansion ends no pattern. The pattern `${x:-a) $Y}` matches `"a) c d"`.
      `case y in \${x:-a) $Y}) :;; esac`,
      // A `)` ends the pattern list. The next word is in command position, so `A=$X` is an
      // assignment.
      'case a in a) A=$X cmd;; esac',
      // After `(`, `esac` is a pattern. `case "a b" in (esac|$X) echo m;; esac` prints `m`.
      'case y in (esac|$X) :;; esac',
      'case y in (esac) :;; $X) :;; esac',
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual([])
    }
  })

  it('reports a variable in a case item body, after the case, and in a substitution (#1329)', () => {
    // With `p` for `echo`, `set -x` shows `p a b` for each, and `++ p a b` in each substitution.
    for (const text of [
      'case a in a) echo $X;; esac',
      'case a in a)\necho $X;; esac',
      'case a in a) :;; esac; echo $X',
      'case a in a) :;; esac\necho $X',
      // A case with no item. `set -x` shows `case y in`, then `printf '[%s]' a b`.
      'case y in esac; echo $X',
      // The shell removes each backslash and new line pair, so `es\<nl>ac` is `esac`.
      'case y in a) :;; es\\\nac\necho $X',
      'case y in a) :;; esac\\\n; echo $X',
      'case a in a) case b in b) :;; esac;; esac; echo $X',
      'case $(echo $X) in *) :;; esac',
      'case y in $(echo $X)) :;; esac',
      'case y in x|esac) echo $X;; esac',
      // After `|`, `case` is a pattern. `set -x` shows `printf '[%s]' a b`.
      'case case in x|case) echo $X;; esac',
      // `case` is a reserved word only in command position. bash prints `[case][a][b][in]`.
      'echo case $X in',
      // A name follows `for` and `select`, and in a test `case` is a plain word. For each, bash
      // prints `[a][b]`.
      'for case in a; do echo $X; done',
      'select case in a; do echo $X; done',
      '[[ case == x ]] || echo $X',
      // bash 5.3 runs the commands of `${ cmd; }` in a case word, and splits `$X` in them.
      `case \${ echo $X; } in a) :;; esac`,
      `case y in \${ echo $X; }) :;; esac`,
      // The `)` of a pattern ends no process substitution. bash prints `[/dev/fd/63#a][b]`.
      "printf '[%s]' <(case a in a) :;; esac)#$X",
      "printf '[%s]' <(case y in x|esac) :;; esac)#$X",
      "printf '[%s]' <(case y in (a) :;; esac)#$X",
      // A `)` out of a case pattern and with no `(`. bash refuses it: "unexpected token `)'". This
      // guards the scan of a `)` with no level.
      'echo a) $X',
      // After an assignment, `case` is a command name. `set -x` shows `case a b in`.
      'A=1 case $X in',
      // In an array value, `case` is a plain word. bash prints `[case][a][b]`, then `[c][d]`.
      'a=(case $X)',
      'a=(case y); echo $Y',
      'a+=(case y); echo $Y',
      'declare a=(case y); echo $Y',
      // A comment is no word of the case command. bash prints `hit`, then `[a][b]`.
      'case q in\n  q) echo hit ;; # done\nesac\necho $X',
      'case q in\n  q) echo hit ;;\n  # none\nesac\necho $X',
      'case q in # none\nesac\necho $X',
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
  })

  it('reports $@ and $*, which split like any variable', () => {
    expect(line('cat $@')).toEqual(['unquoted'])
    expect(line('cat $*')).toEqual(['unquoted'])
  })

  it('reports the brace forms of $@, $* and a positional parameter', () => {
    for (const text of [`cat \${@}`, `cat \${*}`, `cat \${1}`, `cat \${10}`]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it('names the parameter in the report of a brace form', () => {
    const variable = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => message.message.match(/uses (\S+) with/)?.[1])
    expect(variable(`cat \${@}`)).toEqual(variable('cat $@'))
    expect(variable(`cat \${10}`)).toEqual(['$10'])
  })

  it('is silent for a quoted brace form and for a count', () => {
    // A quoted `${@}` or `${1}` does not split a value. `${#}`, `${#@}` and `${#*}` give a count.
    for (const text of [`cat "\${@}"`, `cat "\${1}"`, `cat \${#}`, `cat \${#@}`, `cat \${#*}`]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('reports a brace form of a parameter that has an operator (#1153)', () => {
    // After `set -- 'a b.c' 'd e'`, bash 5.3.9 prints `[a][b.c]`, `[d][e]`, `[a][b]`,
    // `[b][b.c][d][e]` and `[a][b.c]` for the first five forms with no quotes. When the tenth
    // parameter is `a b`, bash 5.3.9 prints `[a][b]` for `${10:-"p q"}`. bash reads `$10` as
    // `$1` and a `0`. After `set -- 'a b'`, it prints `[a][b0]`.
    const variable = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => [message.messageId, message.message.match(/uses (\S+) with/)?.[1]])
    expect(variable(`cat \${1:-x}`)).toEqual([['unquoted', '$1']])
    expect(variable(`cat \${@:2}`)).toEqual([['unquoted', '$@']])
    expect(variable(`cat \${1%.*}`)).toEqual([['unquoted', '$1']])
    expect(variable(`cat \${@/a/b}`)).toEqual([['unquoted', '$@']])
    expect(variable(`cat \${*:1:1}`)).toEqual([['unquoted', '$*']])
    expect(variable(`cat \${10:-"p q"}`)).toEqual([['unquoted', '$10']])
    expect(variable('cat $10')).toEqual([['unquoted', '$1']])
  })

  it('is silent for a quoted brace form that has an operator (#1153)', () => {
    // bash 5.3.9 prints `[a b.c]`, `[d e]`, `[a b]`, `[b b.c][d e]` and `[a a b.c b]`: no value
    // splits.
    for (const text of [
      `cat "\${1:-x}"`,
      `cat "\${@:2}"`,
      `cat "\${1%.*}"`,
      `cat "\${@/a/b}"`,
      `cat "a \${*:1:1} b"`,
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('is silent for the length of a variable or a positional parameter (#1153)', () => {
    // After `NAME='a b'` and `set -- 'a b.c'`, bash 5.3.9 prints `[3]` and `[5]`. After
    // `NAME=('a b' c)`, it prints `[2]`. With the default IFS, a length makes one word.
    for (const text of [`cat \${#NAME}`, `cat \${#1}`, `cat \${#NAME[@]}`]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('reports an indirect expansion outside quotes, and names the form (#1314)', () => {
    // After `X=Y; Y='a b'`, bash 5.3.9 prints `[a][b]` for `${!X}` with no quotes. After
    // `declare -A m; m['a b']=1`, it prints `[a][b]` for `${!m[@]}`. In double quotes, it
    // prints `[a b]`.
    const variable = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => [message.messageId, message.message.match(/uses (\S+) with/)?.[1]])
    expect(variable(`echo \${!X}`)).toEqual([['unquoted', `\${!X}`]])
    expect(variable(`echo \${!X:-x}`)).toEqual([['unquoted', `\${!X}`]])
    expect(variable(`echo \${!m[@]}`)).toEqual([['unquoted', `\${!m}`]])
    // bash 5.3.9 splits `${!X@Q}`: indirection and then a transform.
    expect(variable(`echo \${!X@Q}`)).toEqual([['unquoted', `\${!X}`]])
    const [message] = lintJson(
      name,
      settings(hooks('PostToolUse', [command({ command: `rm -rf \${!X}` })], 'Write')),
      path.join(repo({}), '.claude/settings.json'),
    )
    expect(message?.messageId).toBe('destructive')
    expect(message?.message).toContain(`recursive flag on \${!X}, a path`)
  })

  it('is silent for a quoted indirect expansion and for a list of names (#1314)', () => {
    // After `A1='p q'; AB=1`, bash 5.3.9 prints `[A1][AB]` for `${!A*}` with no quotes. A name
    // holds no blank and no glob, so the list does not split.
    for (const text of [
      `echo "\${!X}"`,
      `echo "\${!m[@]}"`,
      `echo \${!A*}`,
      `echo \${!A@}`,
      `echo \${!AB*}`,
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('matches an indirect expansion in rm by the name (#1314)', () => {
    expect(line(`rm -rf "\${!X}"; echo $X`)).toEqual(['destructive'])
    expect(line(`rm -rf "$X"; echo \${!X}`)).toEqual(['destructive'])
    expect(line(`F=$(jq -r .x); rm -rf '\${F'`)).toEqual([])
    expect(line(`F=$(jq -r .x); rm -rf "\${!F}"`)).toEqual(['destructive'])
    expect(line(`rm -rf "\${!X}"`)).toEqual([])
  })

  it('reads a name in a nested brace expansion for rm (#1315)', () => {
    // After `unset X Z; Y='a b'`, bash 5.3.9 prints `[a b]` for each form in double quotes.
    expect(line(`Y=$(jq -r .a); rm -rf "\${X:-$Y}"`)).toEqual(['destructive'])
    expect(line(`Y=$(jq -r .a); rm -rf "\${X:-\${Y}}"`)).toEqual(['destructive'])
    expect(line(`Y=$(jq -r .a); rm -rf "\${X:-\${Z:-$Y}}"`)).toEqual(['destructive'])
    expect(line(`echo $Y; rm -rf "\${X:-$Y}"`)).toEqual(['destructive'])
    expect(line(`rm -rf "\${X:-$Y}"`)).toEqual([])
    expect(line(`Y=$(jq -r .a); rm -rf "\${X:-a}"`)).toEqual([])
  })

  it('is silent for a quoted variable inside a quoted command substitution', () => {
    for (const text of [
      'cd "$(dirname "$0")"',
      'echo "$(basename "$FILE")"',
      'source "$(dirname "$0")/lib.sh"',
      'X="$(echo "$INPUT" | jq -r .a)"',
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('reads the line after -c with the quotes of a substitution in it', () => {
    // H9 keeps the quotes of a quoted substitution in its word. Before, the `-c` line lost them and reported `$Y`.
    expect(line('bash -c "x=$(echo "$Y")"')).toEqual([])
    expect(line('bash -c "x=$(echo $Y)"')).toEqual(['unquoted'])
    // A `-c` line in a `"$(...)"` counts too (#1268). bash 5.3.9 prints `[<a><b>]` with `X='a b'`
    // in the environment.
    expect(line(`echo "$(bash -c 'printf "<%s>" $X')"`)).toEqual(['unquoted'])
    expect(line(`echo "$(bash -c 'printf "<%s>" "$X"')"`)).toEqual([])
  })

  it('reads the inside of a command substitution on its own', () => {
    for (const text of ['echo $(ls $DIR)', 'echo "$(echo $X)"', 'echo $(cat $F']) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it('finds the end of a command substitution past a quote, a parenthesis and a nested substitution', () => {
    for (const text of [
      'echo $(date) $FILE',
      'echo $(a $(b) c) $X',
      "echo $(echo ')') $Y",
      'echo "$(echo ")")" $x',
      'echo "$(sed \'s/(//\')" $y',
      'echo $(echo \\)) $Z',
      'echo $(echo "a\\"b $(date)") $U',
      'echo "a\\"b$(date)" $W',
      "echo $(echo 'a(' ) $V",
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
    expect(line("echo '$(ls $X)'")).toEqual([])
    expect(line('echo $(echo ")" ')).toEqual([])
    expect(line("echo $(echo '")).toEqual([])
    expect(line("echo \"$(printf ')'); echo '$HOME'\"")).toEqual([])
  })

  it(`reads an ANSI-C quote, where \\' does not end the quote (#1151)`, () => {
    // bash 5.3.9 prints `[a'b }]` or `[a'b]`, then splits `$d`. The rule names `$d`.
    const variable = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => [message.messageId, message.message.match(/(?:uses|on) (\$\w+)/)?.[1]])
    expect(variable(`echo $'a\\'b }'; rm -rf $d`)).toEqual([['destructive', '$d']])
    // bash runs the `rm` in the `"$(...)"`, so the report is `destructive` (#1268).
    expect(variable(`echo "$(echo $'a\\'b'; rm -rf $d)"`)).toEqual([['destructive', '$d']])
    expect(variable(`echo $'a\\'b }'; cat $d`)).toEqual([['unquoted', '$d']])
  })

  it(`reads $' in double quotes as plain text (#1151)`, () => {
    // bash 5.3.9 prints `[$'][a][b][']`: the `$'` does not start a quote, so `$X` splits.
    expect(line(`echo "$'" $X "'"`)).toEqual(['unquoted'])
  })

  it('is silent for an ANSI-C quote that holds no variable', () => {
    // bash 5.3.9 expands no variable in `$'...'`: it prints `[a b]`, `['$X]` and `[$X]`. After
    // `$$`, the `'` starts a plain single quote.
    for (const text of [`echo $'a b'`, `echo $'\\'$X'`, `echo $'$X'`, `echo $$'$X'`]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('starts a new word after each comment line', () => {
    expect(script("#!/bin/bash\n# it's a hook\ncat $TARGET\n")).toEqual(['unquoted'])
    expect(script('#!/bin/bash\n# a hook\nrm -rf $TARGET\n')).toEqual(['destructive'])
    expect(script('#!/bin/bash\n# uses $FILE\ncat x\n')).toEqual([])
    expect(script('# c\nX=$Y\n')).toEqual([])
    expect(script('# c\n# $X\n')).toEqual([])
  })

  it('reads past an absolute path to a wrapper', () => {
    expect(script('#!/bin/bash\n/usr/bin/env rm -rf $TARGET\n')).toEqual(['destructive'])
  })

  it('skips a quote in a comment inside a command substitution', () => {
    // A quote in a comment does not hide the end of the substitution, or the report below it.
    expect(script("x=$(date # it's\n)\ncat $FILE\n")).toEqual(['unquoted'])
    expect(script('x=$(date # a "quote\n)\ncat $FILE\n')).toEqual(['unquoted'])
    // In double quotes, a substitution that does not end hides the report below it.
    for (const text of [
      "date # it's\n",
      "date;# it's\n",
      "date|# it's\n cat",
      "date&# it's\n",
      "date\t# it's\n",
      "# it's\n",
      "echo (# it's\n)",
      // A comment after an expansion that ends, and after a group in braces.
      `echo \${@} # it's\n`,
      "{ date; } # it's\n",
    ]) {
      expect(script(`x="$(${text})"\nrm -rf $TARGET\n`), text).toEqual(['destructive'])
    }
  })

  it('skips a quote in a comment in an array', () => {
    expect(script("x=(a # it's\nb)\ncat $FILE\n")).toEqual(['unquoted'])
  })

  it('ends a comment in a command substitution at the end of its line', () => {
    expect(script('x=$(date # it\'s\n)\ncat "$FILE"\n')).toEqual([])
    expect(script("x=$(date # it's")).toEqual([])
  })

  it('keeps a hash after a closing parenthesis or backtick in the word', () => {
    // The `#` is part of the word, so the quote after it opens a quote that hides the `)`.
    expect(script('x="$(echo $(a)#it\'s\n)"\nrm -rf $TARGET\n')).toEqual([])
    expect(script('x="$(echo `a`#it\'s\n)"\nrm -rf $TARGET\n')).toEqual([])
  })

  it('reads no comment where a # does not start a word', () => {
    // A `#` in a parameter expansion, or after an escaped space, is not a comment. In the
    // command, the rule skips `CLAUDE_PROJECT_DIR`, so the report comes from the variable after
    // the quote.
    for (const text of [
      `echo \${CLAUDE_PROJECT_DIR% #*}`,
      `echo \${CLAUDE_PROJECT_DIR// #/}`,
      `echo \${CLAUDE_PROJECT_DIR:-\${CLAUDE_PROJECT_DIR% #*}}`,
      // The inner expansion ends, and the `#` is still in the outer one.
      `echo \${CLAUDE_PROJECT_DIR:-\${CLAUDE_PROJECT_DIR:-x} #*}`,
      'ls a\\ #b',
      'ls a \\ #b',
      // The shell removes the backslash and the new line, so the `#` is in the word `a#b`.
      'ls a\\\n#b',
    ]) {
      expect(line(`x="$(${text})" && cat $FILE`), text).toEqual(['unquoted'])
    }
  })

  it('reads a comment after a line continuation, or after a backtick that starts a substitution', () => {
    // The shell removes the backslash and the new line, so the `#` starts a word.
    expect(script('x="$(date \\\n# it\'s\n)"\nrm -rf $TARGET\n')).toEqual(['destructive'])
    expect(script('x="$(echo `#it\'s`)"\nrm -rf $TARGET\n')).toEqual(['destructive'])
    expect(script('x="$(echo `\\\n#it\'s`)"\nrm -rf $TARGET\n')).toEqual(['destructive'])
    // A quote at the end of the comment is plain text too.
    expect(script('x="$(date # it\'\n)"\nrm -rf $TARGET\n')).toEqual(['destructive'])
  })

  it('joins a # after line continuations to the word before them', () => {
    // The shell removes each backslash and new line pair first, so the `#` is in the word `a#b`.
    // The quote after it then opens a quote that hides the `)` and the variable.
    expect(line('x="$(echo a\\\n\\\n#b \')\n)" && cat $FILE')).toEqual([])
    expect(line('x="$(echo a\\\n\\\n\\\n#b \')\n)" && cat $FILE')).toEqual([])
    // An escaped space or redirect operator before the pairs stays in the word too.
    expect(line('x="$(echo a\\ \\\n#b \')\n)" && cat $FILE')).toEqual([])
    expect(line('x="$(echo a\\>\\\n#b \')\n)" && cat $FILE')).toEqual([])
  })

  it('reads a comment after line continuations that follow white space or a new line', () => {
    expect(line('x="$(echo a \\\n\\\n#b \')\n)" && cat $FILE')).toEqual(['unquoted'])
    // An escaped backslash before a new line is no continuation, so the `#` starts a word.
    expect(line('x="$(echo a\\\\\n\\\n#b \')\n)" && cat $FILE')).toEqual(['unquoted'])
    // A backslash at the end of a comment joins no lines, so the next `#` follows a new line.
    expect(line('x="$(echo a #c\\\n\\\n#d \')\n)" && cat $FILE')).toEqual(['unquoted'])
  })

  it('opens no expansion at a { after $$', () => {
    // bash reads `$$` as the process id, so the `#` starts a comment.
    expect(line(`x="$(echo $\${a # ')\n)" && cat $FILE`)).toEqual(['unquoted'])
  })

  it('reads a bash 5.3 substitution in braces as commands', () => {
    // A `#` after a blank in it starts a comment, so the `)` on the next line ends the outer one.
    expect(line(`echo "$(echo \${ a # it')\n})" $F`)).toEqual(['unquoted'])
    expect(line(`F=$(jq -r .x); echo \${| rm -rf $F; }`)).toEqual(['destructive'])
    // A `|`, a tab and a new line after `${` also open a substitution of commands. In the first
    // item, the `${|` is the value of an assignment, which does not split, so it gives no report.
    // Only `$F` can give the report.
    for (const blank of ['| ', '\t', '\n']) {
      expect(line(`echo "$(x=\${${blank}a # it')\n})" $F`), JSON.stringify(blank)).toEqual([
        'unquoted',
      ])
    }
  })

  // bash 5.3.9 runs each case of this block with X="a b" and Y="c d". An `echo` function puts each
  // argument in brackets. bash 3.2.57 does not have the `${ cmd; }` form.
  const names = (text: string) =>
    lintJson(
      name,
      settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
      path.join(repo({}), '.claude/settings.json'),
    ).map((message) => message.message.match(/uses (\S+) with/)?.[1])

  it(`reads a \${ cmd; } substitution in double quotes as commands`, () => {
    // bash 5.3.9 prints `[[a][b]]` or `[a][b]`: the inner command splits `$X`.
    for (const text of [
      `echo "\${ echo $X; }"`,
      `echo "\${| echo $X; }"`,
      `echo "\${|echo $X;}"`,
      `echo "\${\techo $X; }"`,
      `echo "\${\necho $X\n}"`,
      // A nested substitution in a quote in the substitution is a new level too.
      `echo "\${ echo "\${ echo $X; }"; }"`,
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
    // bash 5.3.9 prints `[a b]`. A value of an assignment does not split.
    for (const text of [`echo "\${| REPLY=$X; }"`, `echo "\${|REPLY=$X;}"`]) {
      expect(line(text), text).toEqual([])
    }
  })

  it(`reads the quotes in a \${ cmd; } substitution as a new level`, () => {
    // bash 5.3.9 prints `[[a b]]`: the inner quote holds `$X`.
    expect(line(`echo "\${ echo "$X"; }"`)).toEqual([])
    // bash 5.3.9 prints `[[a b][c][d]]`: only `$Y` splits.
    expect(names(`echo "\${ echo "$X" $Y; }"`)).toEqual(['$Y'])
    // bash 5.3.9 prints `[[a b][a][b]]`. The rule makes one report.
    expect(names(`echo "\${ echo "$X" $X; }"`)).toEqual(['$X'])
  })

  it(`reports a destructive command in a \${ cmd; } substitution in double quotes (#1093)`, () => {
    // bash 5.3.9 runs `rm` in the substitution, and splits `$d`.
    expect(line(`echo "\${ rm -rf $d; }"`)).toEqual(['destructive'])
    expect(line(`echo "\${| rm -rf $d; }"`)).toEqual(['destructive'])
    // The inner quote holds `$d`, and the value does not come from hook input.
    expect(line(`echo "\${ rm -rf "$d"; }"`)).toEqual([])
  })

  it('reports a destructive command in a "$(...)" or a backtick pair in double quotes (#1268)', () => {
    // bash 5.3.9 runs `rm` in the substitution, and splits `$d`. The rule makes one report.
    expect(line('echo "$(rm -rf $d)"')).toEqual(['destructive'])
    expect(line('echo "a `rm -rf $d` b"')).toEqual(['destructive'])
    expect(line(`echo "\${x:-$(rm -rf $d)}"`)).toEqual(['destructive'])
    expect(line(`echo "\${ echo "$(rm -rf $d)"; }"`)).toEqual(['destructive'])
    expect(line(`echo "$(echo "\${ rm -rf $d; }")"`)).toEqual(['destructive'])
    // bash 5.3.9 runs each substitution in an arithmetic expansion.
    expect(line('echo "$(( $(rm -rf $d) + 1 ))"')).toEqual(['destructive'])
    // The substitution has no `rm`, so the split `$d` gets the weaker report.
    expect(line('echo "$(echo $d)"')).toEqual(['unquoted'])
    // The inner quote holds `$d`, and the value does not come from hook input.
    expect(line('echo "$(rm -rf "$d")"')).toEqual([])
    // A variable from hook input counts in quotes too.
    expect(line('d=$(jq -r .x); echo "$(rm -rf "$d")"')).toEqual(['destructive'])
  })

  it('reads a variable after a "$(...)", a backtick pair or a $$ in double quotes (#1268)', () => {
    // bash 5.3.9 splits `$X` after each quoted word. It does not split `"$X"`.
    for (const before of ['"$(true)"', '"`true`"', '"a$$"', '"$$(x)"']) {
      expect(line(`echo ${before} $X`), before).toEqual(['unquoted'])
      expect(line(`echo ${before} "$X"`), before).toEqual([])
    }
  })

  it(`does not end a $( early at a ) in a quote in a \${ cmd; } substitution (#1093)`, () => {
    // bash 5.3.9 prints `[)]`, then splits `$X` in the `$(`. If the scan ends the `$(` at the
    // `)` in the inner quote, the outer double quote holds `$X`.
    expect(names(`echo "$(echo "\${ echo ")"; }" $X)"`)).toEqual(['$X'])
    // bash 5.3.9 prints `[)]` and `[a b]`: no variable splits.
    expect(line(`echo "$(echo "\${ echo ")"; }")" "$X"`)).toEqual([])
  })

  it(`fails closed at the depth limit in a mix of "$( and "\${ cmd; }" levels`, () => {
    // bash 5.3.9 prints `<a><b>` at the end of each line: it splits `$Y`. The reader stops at its
    // depth limit in each line, so the rule counts each variable in the rest.
    for (const text of [
      `echo "$(echo ${'"${ echo '.repeat(100)}x${'; }"'.repeat(100)})" ; printf '<%s>' $Y`,
      `echo "\${ echo ${'"$(echo '.repeat(51)}x${')"'.repeat(51)}; }" ; printf '<%s>' $Y`,
      `echo ${'"$(a "${ echo '.repeat(34)}x${' ; }")"'.repeat(34)} ; printf '<%s>' $Y`,
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it(`reads to the depth limit in a "\${ cmd; }", and past a "\${ cmd; }" that closes`, () => {
    // bash 5.3.9 prints `<a b>` at the end of each line: `"$Y"` is in quotes. The reader does not
    // stop at 50 levels of `"$(` in `"${ cmd; }"`. In the second line, the `}` closes the form, so
    // the 51 levels after it are no stop of the form.
    for (const text of [
      `echo "\${ echo ${'"$(echo '.repeat(50)}x${')"'.repeat(50)}; }" ; printf '<%s>' "$Y"`,
      `echo "\${ echo a; }" ${'"$(echo '.repeat(51)}x${')"'.repeat(51)} ; printf '<%s>' "$Y"`,
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it(`keeps the other brace forms in double quotes as they were`, () => {
    // bash 5.3.9 prints `[a b][a b]`. These are expansions, not substitutions of commands.
    expect(line(`echo "\${X}" "\${X:-a b}"`)).toEqual([])
    // Out of quotes, the scan reads the substitution as plain text. bash 5.3.9 prints `[[a][b]]`.
    expect(line(`echo \${ echo $X; }`)).toEqual(['unquoted'])
    // With `printf '[%s]'` for `echo`, bash 5.3.9 prints `[a][b]`. The result splits, so the rule
    // reports it (#1154).
    expect(line(`echo \${| REPLY=$X; }`)).toEqual(['unquoted'])
  })

  it(`reports an unquoted \${| cmd; } result, which splits (#1154)`, () => {
    // bash 5.3.9 runs each case with X="a b". The result of the substitution is the value of
    // REPLY, and bash splits it outside double quotes.
    const messages = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => message.message)
    // bash 5.3.9 prints `[a][b]`, or `[a][bx]` for the fifth line. An inner quote does not stop
    // the split of the result. A value with no variable splits too.
    for (const text of [
      `printf '[%s]' \${| REPLY=$X; }`,
      `printf '[%s]' \${|REPLY=$X;}`,
      `printf '[%s]' \${| REPLY="$X"; }`,
      `printf '[%s]' \${| REPLY='a b'; }`,
      `printf '[%s]' \${| REPLY=$X; }x`,
      `printf '[%s]' \${|\nREPLY=$X\n}`,
      // In an array, bash splits the result into two items.
      `a=(\${| REPLY=$X; }); printf '[%s]' "\${a[@]}"`,
    ]) {
      expect(messages(text), JSON.stringify(text)).toEqual([
        `The command uses \${| cmd; } with no quotes. The shell splits the value at spaces and expands globs. Write "\${| cmd; }" in double quotes.`,
      ])
    }
    // bash 5.3.9 prints `[<a><b>]`: the result splits in the inner command. The scan reads each
    // substitution with a new quote level.
    for (const text of [
      `printf '[%s]' "$(printf '<%s>' \${| REPLY=$X; })"`,
      `printf '[%s]' $(printf '<%s>' \${| REPLY=$X; })`,
      `printf '[%s]' "\${ printf '<%s>' \${| REPLY=$X; }; }"`,
      `printf '[%s]' "\`printf '<%s>' \${| REPLY=$X; }\`"`,
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it(`is silent for a \${| cmd; } result that does not split (#1154)`, () => {
    // bash 5.3.9 prints one word for each line: `[a b]`, `[a b]`, `[a a b b]`, `[a b]`, `[a b]`,
    // `ok` and `[${| REPLY=$X; }]`. A double quote, an assignment value and a `[[ ]]` test do
    // not split the result. A single quote holds no substitution.
    for (const text of [
      `printf '[%s]' "\${| REPLY=$X; }"`,
      `printf '[%s]' "\${|REPLY=$X;}"`,
      `printf '[%s]' "a \${| REPLY=$X; } b"`,
      `A=\${| REPLY=$X; }; printf '[%s]' "$A"`,
      `export A=\${| REPLY=$X; }; printf '[%s]' "$A"`,
      `[[ \${| REPLY=$X; } == 'a b' ]] && echo ok`,
      `printf '[%s]' '\${| REPLY=$X; }'`,
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it(`finds the } that ends a \${ cmd; } substitution in double quotes`, () => {
    // bash 5.3.9 prints the text before `$X`, then `[a][b]`. If the scan ends the substitution
    // at the first `}`, the outer double quote holds `$X`, and the rule is silent.
    for (const text of [
      // An escaped blank, a single quote and a double quote hold the `}`.
      `echo "\${ echo \\ } $X; }"`,
      `echo "\${ echo ' }' $X; }"`,
      `echo "\${ echo " }" $X; }"`,
      // In a double quote, an escaped quote, a substitution, a backtick pair or a nested
      // substitution of commands holds the `}`.
      `echo "\${ echo " \\" }" $X; }"`,
      `echo "\${ echo "$(echo " }")" $X; }"`,
      `echo "\${ echo "\`echo " }"\`" $X; }"`,
      `echo "\${ echo "\${ echo " }"; }" $X; }"`,
      `echo "\${ echo "\${| echo " }"; }" $X; }"`,
      // An expansion, a group in braces, a substitution, a backtick pair and a group in
      // parentheses hold the `}`.
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:- } $X; }"`,
      `echo "\${ echo \`echo }\` $X; }"`,
      `echo "\${ { true; }; echo $X; }"`,
      `echo "\${ echo $(echo }) $X; }"`,
      `echo "\${ (echo }); echo $X; }"`,
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:-<(echo } })} $X; }"`,
      // A `}` in a word is text. A `}` after a word is an argument, so it is text too. For
      // `echo }; echo $X`, bash 5.3.9 prints `[}`, then `a b]`.
      `echo "\${ echo a} $X; }"`,
      `echo "\${ a} $X; }"`,
      `echo "\${ echo }; echo $X; }"`,
      `echo "\${ echo a }; echo $X; }"`,
      `echo "\${ echo $(echo a) }; echo $X; }"`,
      `echo "\${ x=1 }; echo $X; }"`,
      `echo "\${ \\x }; echo $X; }"`,
      // An ANSI-C quote holds the `}`, also after an escaped quote. bash 5.3.9 prints `['}]`.
      `echo "\${ echo $'\\'}'; }" $X`,
      // A quote at the start of a word makes a word that is not reserved, also before a new line.
      `echo "\${ '\n' }; echo $X; }"`,
      // A group in braces opens where a command can start. Examples are the text after `then`,
      // `&&`, `|`, `!`, `time` and `do`. Others are a case pattern, `f()`, `function f` and a group.
      `echo "\${ if true; then { echo a; }; fi; echo $X; }"`,
      `echo "\${ true && { echo a; }; echo $X; }"`,
      `echo "\${ echo a | { cat; }; echo $X; }"`,
      `echo "\${ ! { true; }; echo $X; }"`,
      `echo "\${ time { true; }; echo $X; }"`,
      `echo "\${ for i in 1; do { echo a; }; done; echo $X; }"`,
      `echo "\${ case a in a) { echo a; };; esac; echo $X; }"`,
      `echo "\${ f() { echo a; }; f; echo $X; }"`,
      `echo "\${ function f { echo a; }; f; echo $X; }"`,
      `echo "\${ function  f { true; }; echo $X; }"`,
      `echo "\${ if { true; }; then echo $X; fi; }"`,
      `echo "\${ if false; then :; else { true; }; echo $X; fi; }"`,
      `echo "\${ if false; then :; elif { true; }; then echo $X; fi; }"`,
      `echo "\${ while { false; }; do :; done; echo $X; }"`,
      `echo "\${ until { true; }; do :; done; echo $X; }"`,
      `echo "\${ { { true; } }; echo $X; }"`,
      // In a `[[ ]]` test, a reserved word is text.
      `echo "\${ [[ then ]] && { true; }; echo $X; }"`,
      `echo "\${ [[ a ]]; if { true; }; then echo $X; fi; }"`,
      // A group can start a nested substitution of commands.
      `echo "\${ echo \${ { true; }; }; echo $X; }"`,
      // An expansion holds a `}` in a substitution or a process substitution in it.
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:-$(echo } })} $X; }"`,
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:->(echo } })} $X; }"`,
      // A nested substitution of commands out of quotes ends at its own `}`. bash 5.3.9 prints
      // `[a}`, then `a b]`.
      `echo "\${ echo \${ echo a}; }; echo $X; }"`,
      // After it, the word goes on, so a `}` is an argument. bash 5.3.9 prints `[}`, then `a b]`.
      `echo "\${ echo \${ true; } }; echo $X; }"`,
      // A comment holds the `}`, and ends at the new line.
      `echo "\${ echo a # }\necho $X; }"`,
      `echo "\${ echo a|# }\ncat; echo $X; }"`,
      `echo "\${ x=\${| true # }\n}; echo $X; }"`,
      // bash 5.3.9 also reads a `#` after a redirect as a comment. The redirect has no target, so
      // bash gives a syntax error. The other readers read that `#` as a comment too (ruling 11 on
      // #336).
      `echo "\${ cat <#x }\necho $X; }"`,
      `echo "\${ echo >#x }\necho $X; }"`,
      // A group opens after `coproc`, `coproc NAME`, `time -p` and `time --`.
      `echo "\${ coproc { true; }; echo $X; }"`,
      `echo "\${ coproc N { true; }; echo $X; }"`,
      `echo "\${ time -p { true; }; echo $X; }"`,
      `echo "\${ time -- { true; }; echo $X; }"`,
      // After `function f()`, the name is not `function`. So the `}` after `echo` is text.
      `echo "\${ function f() { echo }; }; f; echo $X; }"`,
      // A quote in an expansion in a quote holds a `}`. bash 5.3.9 prints `[}`, then `a b]`.
      `echo "\${ echo "\${x:-"; }"}"; echo $X; }"`,
      // In a `[[ ]]` test, a brace after `&&` is text, also after a group in parentheses.
      `echo "\${ [[ a && } ]]; echo $X; }"`,
      `echo "\${ [[ ( a ) && } ]]; echo $X; }"`,
      // A command can start in a nested substitution at the start of a command.
      `echo "\${ \${ { true; }; }; echo $X; }"`,
      // After a process substitution, a backtick pair or a `$$`, the word goes on. So the `}` is
      // text.
      `echo "\${ cat <(true) }; echo $X; }"`,
      `echo "\${ tee >(true) }; echo $X; }"`,
      `echo "\${ \`true\` }; echo $X; }"`,
      `echo "\${ $$ }; echo $X; }"`,
      // A tab after a nested `\${` also opens a substitution of commands.
      `echo "\${ echo \${\techo a}; }; echo $X; }"`,
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
    // bash 5.3.9 prints the output of the substitution, then `[a][b]`. If the scan misses the `}`
    // of the substitution, it reads to the end. Then the outer quote holds `$X`.
    for (const text of [
      // `$$` is a parameter, so the `#` after `{a` starts a comment.
      `echo "\${ echo $\${a #'\n}" $X`,
      // In an expansion, a `#` starts no comment, and a `(` and a `{` are text.
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:- #}; }" $X`,
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:-(}; }" $X`,
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:-{ }; }" $X`,
      // A `}` after a `;` or a `&` starts a word.
      `echo "\${ true;}" $X`,
      `echo "\${ true&}" $X`,
      // A backslash and a new line join two lines. So a command can start after them.
      `echo "\${ true;\\\n}" $X`,
      // A `{` in a word or after a word is text. So the first `}` ends the substitution. bash
      // 5.3.9 prints `[a{ b][a][b]`.
      `echo "\${ echo a{ b; }" $X`,
      `echo "\${ echo { b; }" $X`,
      // A quote in a reserved word makes it a plain word, so the `{` after it is text.
      `echo "\${ then"" { b; }" $X`,
      // A `#` in a word starts no comment. bash 5.3.9 prints `[a#b][a][b]` and `[0][a][b]`.
      `echo "\${ echo a#b; }" $X`,
      `echo "\${ echo $#; }" $X`,
      // A `{` with no blank after it, or in an expansion, opens no group.
      `echo "\${ {a,b}; }" $X`,
      `echo "\${ echo \${CLAUDE_PROJECT_DIR:-;{ }; }" $X`,
      // A `}` after `fi`, `esac` or `]]` ends the substitution. bash 5.3.9 prints `[][a][b]`.
      `echo "\${ if true; then :; fi }" $X`,
      `echo "\${ case a in a) :;; esac }" $X`,
      `echo "\${ [[ a ]] }" $X`,
      `echo "\${ [[ a && then ]] }" $X`,
      // A `}` after a new line starts a word.
      `echo "\${ echo a\n}" $X`,
      // A word that starts with a quote, a backslash or an expansion and ends in `]]` does not
      // end the test.
      `echo "\${ [[ ""]] ]] }" $X`,
      `echo "\${ [[ a\\ ]] ]] }" $X`,
      `echo "\${ [[ \${x}]] ]] }" $X`,
      // In a `[[ ]]` test, a `{` after `&&` opens no group.
      `echo "\${ [[ a && { ]] }" $X`,
      // The `}` of an expansion in a quote closes the expansion.
      `echo "\${ echo "\${x}"; }" $X`,
      // After `coproc NAME`, a `}` ends the substitution.
      `echo "\${ coproc echo }" $X`,
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
    // For the first case, bash 5.3.9 prints `[{ a][a b]`. The substitution ends at the first `}`,
    // so `"$X"` is in quotes. A `}` after a group, a group in parentheses or `done` also ends it.
    for (const text of [
      `echo "\${ echo { a; }" "$X"`,
      `echo "\${ { echo a; } }" "$X"`,
      `echo "\${ (true) }" "$X"`,
      `echo "\${ while false; do :; done }" "$X"`,
    ]) {
      expect(line(text), text).toEqual([])
    }
    // bash 5.3.9 prints `[a][a b]`. After the inner quote in the expansion, the expansion goes on
    // to its `}`.
    expect(line(`echo "\${ echo "\${x:-"a"}"; }" "$X"`)).toEqual([])
    // bash 5.3.9 prints `[}`, then `a b]`. After `time echo` and `time -p echo`, the `}` is text,
    // so `"$X"` is in the inner quote.
    for (const text of [
      `echo "\${ time echo }; echo "$X"; }"`,
      `echo "\${ time -p echo }; echo "$X"; }"`,
    ]) {
      expect(line(text), text).toEqual([])
    }
    // A `#` after `;` starts a comment, also after a backslash and a new line. bash 5.3.9 prints
    // `[]`, and `$X` is in quotes.
    for (const text of [`echo "\${ true;# ;} " $X "\n}"`, `echo "\${ true;\\\n# ;} " $X "\n}"`]) {
      expect(line(text), JSON.stringify(text)).toEqual([])
    }
    // No `}` ends these. bash 5.3.9 exits with status 2: "unexpected EOF".
    expect(line(`echo "\${ echo $X`)).toEqual(['unquoted'])
    for (const text of [
      `echo "\${ echo '}"`,
      `echo "\${ echo $'\\'}"`,
      `echo "\${ echo "x`,
      `echo "\${ echo a # }" $X`,
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it(`reads a case pattern } in a \${ cmd; } substitution in double quotes (#1270)`, () => {
    // bash 5.3.9 splits `$X` in the item of the `}` pattern. For the probe, set `X='a b'`, and put
    // `printf '<%s>'` in place of the outer `echo`. Put `set -- $X; echo $#` in that item, and a
    // subject that the `}` pattern matches. Then bash prints `<2>` for most lines. The notes below
    // give the other lines. In a nested `case` command, change the subject of the command that
    // holds the `}` pattern. If the scan ends the substitution at the `}` pattern, the outer
    // double quote holds `$X`, and the rule is silent.
    for (const text of [
      `echo "\${ case a in a) echo x;; }) echo $X;; esac; }"`,
      // A `}` pattern after a new line, or before a backslash and a new line.
      `echo "\${ case a in a) echo x;;\n}) echo $X;; esac; }"`,
      `echo "\${ case a in a) echo x;; }\\\n) echo $X;; esac; }"`,
      // A `}` after `|` or after the optional `(`, also with no blank after `in`.
      `echo "\${ case a in a) :;; a|}) echo $X;; esac; }"`,
      `echo "\${ case a in a) :;; (}) echo $X;; esac; }"`,
      `echo "\${ case a in(a) :;; }) echo $X;; esac; }"`,
      // In `in(a)`, the pattern list starts at the `(`, so each word of the item is a command word.
      `echo "\${ case a in(a) (:);; }) echo $X;; esac; }"`,
      `echo "\${ case a in(a) echo esac;; }) echo $X;; esac; }"`,
      // A substitution in a pattern ends at its own `)`.
      `echo "\${ case a in a) :;; $(echo a)|}) echo $X;; esac; }"`,
      // A lone `;` in an item ends no item, so a `}` after `echo` is text.
      `echo "\${ case a in a) :; echo }; echo $X;; esac; }"`,
      // After the optional `(`, `esac` is a pattern.
      `echo "\${ case a in a) :;; (esac) :;; }) echo $X;; esac; }"`,
      // `;&` and `;;&` also end an item.
      `echo "\${ case a in a) :;& }) echo $X;; esac; }"`,
      `echo "\${ case a in a) :;;& }) echo $X;; esac; }"`,
      // A nested `case` command in an item, with a `}` pattern in it or after it.
      `echo "\${ case a in a) case b in b) :;; }) echo $X;; esac;; esac; }"`,
      `echo "\${ case a in a) case b in }) :;; esac;; }) echo $X;; esac; }"`,
      // A group in an item ends at its own `}`, and the `case` command goes on after it.
      `echo "\${ case a in a) { :; };; }) echo $X;; esac; }"`,
      // A quote, a substitution, an expansion or a new line in the word of the `case` command.
      `echo "\${ case "a" in a) :;; }) echo $X;; esac; }"`,
      `echo "\${ case \${ echo }; } in a) :;; }) echo $X;; esac; }"`,
      `echo "\${ case \${x:-}} in a) :;; }) echo $X;; esac; }"`,
      `echo "\${ case a\nin\na) :;; }) echo $X;; esac; }"`,
      // A `case` word with a backslash and a new line in it, or a `case` word after `then`.
      `echo "\${ ca\\\nse a in a) :;; }) echo $X;; esac; }"`,
      `echo "\${ if :; then case a in a) :;; }) echo $X;; esac; fi; }"`,
      // A pattern word is not the word before a command. bash 5.3.9 prints `<}`, then `2>`.
      `echo "\${ case a in function) echo }; echo $X;; esac; }"`,
      // `function esac` names a function, and does not end the `case` command.
      `echo "\${ case a in a) function esac { :; };; }) echo $X;; esac; }"`,
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
    // With `printf '<%s>'` in place of `echo`, bash 5.3.9 prints `<><a><b>` for each line, with
    // the notes below. A `}` after `esac` ends the substitution, also after a new line, and the
    // last item needs no `;;`. A `case` word after `for` or `function` opens no `case` command. A
    // `case` word in a `[[ ]]` test, in an array value or in an expansion also opens none.
    for (const text of [
      `echo "\${ case a in a) :;; esac; }" $X`,
      `echo "\${ case a in a) :;; esac\n}" $X`,
      `echo "\${ case a in a) :;; es\\\nac }" $X`,
      `echo "\${ case a in esac }" $X`,
      // A quote or a substitution in the word of the `case` command.
      `echo "\${ case "a" in esac }" $X`,
      `echo "\${ case \${ echo }; } in esac }" $X`,
      `echo "\${ case \${x} in esac }" $X`,
      // A process substitution is one word, in the subject or in a pattern.
      `echo "\${ case <(:) in *) :;; esac; }" $X`,
      `echo "\${ case >(:) in *) :;; esac; }" $X`,
      `echo "\${ case a in <(:)) :;; esac; }" $X`,
      // bash also writes an arithmetic syntax error to stderr.
      `echo "\${ case a in a) :; esac; echo $[1;;2]; }" $X`,
      `echo "\${ for case in a; do :; done }" $X`,
      `echo "\${ [[ case ]] }" $X`,
      `echo "\${ a=(case x); }" $X`,
      // bash prints `<a;case><a><b>`.
      `echo "\${ echo \${x:-a;case }; }" $X`,
      // A `<` or a `>` ends the `esac` word.
      `echo "\${ case a in a) :;; esac>/dev/null; }" $X`,
      `echo "\${ case a in a) :;; esac</dev/null; }" $X`,
      // bash prints `<ok><a><b>`.
      `echo "\${ function case { :; }; echo ok; }" $X`,
      // bash reads `$[ 1 ]` as one word, also with a `[` in it. For the second line, it prints
      // `<y><a><b>`.
      `echo "\${ case $[ 1 ] in esac; }" $X`,
      `echo "\${ case $[ a[1] ] in (0) echo y;; esac; }" $X`,
      // A quote or a backslash in `$[ ]` holds a bracket.
      `echo "\${ true || echo $[ "[" ]; }" $X`,
      `echo "\${ true || echo $[ "]" ]; }" $X`,
      `echo "\${ true || echo $[ ']' ]; }" $X`,
      `echo "\${ true || echo $[ \\[ ]; }" $X`,
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual(['unquoted'])
    }
    // With `printf '<%s>'` in place of `echo`, bash 5.3.9 prints `<><a b>` for each line, with the
    // notes below. So `"$X"` is in quotes. If the scan finds no end of the substitution, it reads
    // the rest of the text at the inner level, and `$X` is out of quotes there.
    for (const text of [
      `echo "\${ case a in a) :;; }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) :;;\n}) :;; esac; }" "$X"`,
      `echo "\${ case a in (}) :;; esac; }" "$X"`,
      `echo "\${ case a in (esac) :;; esac; }" "$X"`,
      `echo "\${ case a in $(echo a)|}) :;; esac; }" "$X"`,
      `echo "\${ case a in a) :;& }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) case b in }) :;; esac;; }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) { :; };; }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) :;; a|}) :;; esac; }" "$X"`,
      `echo "\${ case a in(a) :;; }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) :;;& }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) case b in b) :;; }) :;; esac;; esac; }" "$X"`,
      `echo "\${ case "a" in a) :;; }) :;; esac; }" "$X"`,
      `echo "\${ case \${ echo }; } in a) :;; }) :;; esac; }" "$X"`,
      `echo "\${ case \${x:-}} in a) :;; }) :;; esac; }" "$X"`,
      `echo "\${ case a in a) :;; esac>/dev/null; }" "$X"`,
      `echo "\${ case $[ 1 ] in esac; }" "$X"`,
      `echo "\${ case a in a) :;; }\\\n) :;; esac; }" "$X"`,
      `echo "\${ case a\nin\na) :;; }) :;; esac; }" "$X"`,
      `echo "\${ ca\\\nse a in a) :;; }) :;; esac; }" "$X"`,
      `echo "\${ if :; then case a in a) :;; }) :;; esac; fi; }" "$X"`,
      `echo "\${ case a in a) function esac { :; };; }) :;; esac; }" "$X"`,
      `echo "\${ case a in function) echo }; :;; esac; }" "$X"`,
      `echo "\${ case a in(a) (:);; }) :;; esac; }" "$X"`,
      `echo "\${ case a in(a) : x;; esac; }" "$X"`,
      `echo "\${ case <(:) in *) :;; esac; }" "$X"`,
      `echo "\${ true || echo $[ "[" ]; }" "$X"`,
      `echo "\${ true || echo $[ \\[ ]; }" "$X"`,
      // bash 5.3.9 prints `<y><a b>`.
      `echo "\${ case $[ a[1] ] in (0) echo y;; esac; }" "$X"`,
      // bash 5.3.9 prints `<ok><a b>`.
      `echo "\${ function case { :; }; echo ok; }" "$X"`,
      // A `select case` loop reads a name. bash 5.3.9 prints the menu, then `<><a b>`.
      `echo "\${ select case in a; do :; done </dev/null; }" "$X"`,
      // A lone `;` or a `&&` ends no item. bash 5.3.9 prints `<}><a b>`.
      `echo "\${ case a in a) :; echo }; :;; esac; }" "$X"`,
      `echo "\${ case a in a) : && echo }; :;; esac; }" "$X"`,
    ]) {
      expect(line(text), JSON.stringify(text)).toEqual([])
    }
    // bash 5.3.9 refuses a `$[` with no `]` ("unexpected EOF"), so the command does not run. The
    // scan reads the rest of the text in the `$[`. bash also refuses a `'` with no end in a `$[`.
    expect(line(`echo "\${ echo $[ 1 }" $X`)).toEqual([])
    expect(line(`echo "\${ echo $[ ' }" $X`)).toEqual([])
  })

  it(`counts each variable after a \${ cmd; } substitution past the limit`, () => {
    // The scan reads 100 levels. Here the substitution is level 101, so the scan cannot find the
    // quotes, and `"$Y"` counts. bash 5.3.9 keeps `"$Y"` as one word.
    const deep = (inner: string) => `echo ${'$(echo '.repeat(100)}${inner}${')'.repeat(100)}`
    expect(names(deep(`"\${ true; }" "$Y"`))).toEqual(['$Y'])
    expect(names(deep(`"$(true)" "$Y"`))).toEqual(['$Y'])
    // Out of quotes, the scan reads the form as plain text, and gets to no limit. So `"$Y"` stays
    // in quotes.
    expect(names(deep(`\${ true; } "$Y"`))).toEqual([])
    // The reader that finds the `}` reads 101 levels of `"\${ `, and stops at level 102. Then each
    // variable in the rest of the command counts, also `"$Y"` after the substitution.
    const chain = (n: number) => `echo "${'${ echo "'.repeat(n)}x${'"; }'.repeat(n)}" "$Y"`
    expect(names(chain(50))).toEqual([])
    expect(names(chain(101))).toEqual([])
    // Each `"\${ ` is one more level of the scan. At level 101, the `"$Z"` in it counts. bash 5.3.9
    // keeps `"$Z"` as one word.
    expect(names(chain(100).replace('x', '$Z'))).toEqual([])
    expect(names(chain(101).replace('x', '$Z'))).toEqual(['$Z'])
    expect(names(chain(102))).toEqual(['$Y'])
    expect(names(chain(20_000))).toEqual(['$Y'])
    // A known false positive: the count holds a variable in single quotes too, at each level.
    expect(names(chain(101).replace('"$Y"', `'$Y'`))).toEqual([])
    expect(names(chain(102).replace('"$Y"', `'$Y'`))).toEqual(['$Y'])
    // The limit also holds for a chain in a quote in the substitution.
    const inner = `${'${ echo "'.repeat(101)}x${'"; }'.repeat(101)}`
    expect(names(`echo "\${ true; "${inner}"; }" '$Y'`)).toEqual(['$Y'])
  }, 30_000)

  it('reads the commands after a case pattern in a substitution in an expansion', () => {
    expect(line(`D=$(jq -r .x); echo \${y:-$(case $z in a) rm -rf $D;; esac)}`)).toEqual([
      'destructive',
    ])
  })

  it(`keeps the \${...} count of each substitution level apart`, () => {
    // The bash output in this test and the next three is with `CLAUDE_PROJECT_DIR` unset. Claude
    // Code sets it, but the rule reads only the text. bash 5.3 prints `} #`. The `}` in the
    // inner substitution or in backticks does not end the expansion, so the `#` starts no
    // comment, and `$F` is out of the quotes.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-$(echo }) #})" $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-\`echo }\` #})" $F`)).toEqual(['unquoted'])
    // bash 5.3 prints `y`. In the inner substitution, the `#` starts a comment.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-$(true #c ')\n)y})" $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-\`true #c '\`y})" $F`)).toEqual(['unquoted'])
    // bash 5.3 prints `#y`. The expansion goes on after a substitution in it.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-$(true) #y})" $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-\`true\` #y})" $F`)).toEqual(['unquoted'])
  })

  it(`reads a comment after a \${...} expansion that ends in a substitution`, () => {
    // bash 5.3 reads `#y ')` as a comment, so the `)` on the next line ends the substitution.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-$(true)} #y ')\n)" $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-\`true\`} #y ')\n)" $F`)).toEqual(['unquoted'])
  })

  it(`reads a parenthesis in a \${...} expansion in a substitution as plain text`, () => {
    // bash 5.3 prints `( #a)`, then `a` and `b`. The `#` is in the expansion, so `$F` is out
    // of the quotes.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-( #a)})" $F`)).toEqual(['unquoted'])
    // A lone parenthesis in the expansion does not change the level. bash 5.3 prints `(` or `)`,
    // then `a` and `b`.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-(})" $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-)} #c"\n)" $F`)).toEqual(['unquoted'])
  })

  it(`reads a process substitution in a \${...} expansion in a substitution as a new level`, () => {
    // bash 5.3 prints `/dev/fd/63`, then `a` and `b`. `#x ")` is a comment, so `$F` is out of
    // the quotes.
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-<(true #x ")\n)})" $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:->(true #x ")\n)})" $F`)).toEqual(['unquoted'])
  })

  it('reads a comment after a redirect, as after a space', () => {
    // bash reads `#x ')` as a comment, so the `)` on the next line ends the substitution.
    for (const text of [
      'echo "$(echo >#x \')\n)" $F',
      'echo "$(cat <#x \')\n)" $F',
      'echo "$(echo >\\\n#x \')\n)" $F',
      'echo "$(echo > #x \')\n)" $F',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it('reports a variable that no comment holds', () => {
    // Each case is bash 5.3 with F="a b" and `CLAUDE_PROJECT_DIR` unset: `set -x` shows `$F` split
    // in two words. In the command, the rule skips `CLAUDE_PROJECT_DIR` and `CLAUDE_PLUGIN_ROOT`,
    // so only `$F` can give the report.
    for (const text of [
      // The `#` is in the expansion. The expansion continues after a substitution, a nested
      // expansion, a lone parenthesis or a process substitution in it.
      `echo \${CLAUDE_PROJECT_DIR% #*} $F`,
      `echo \${CLAUDE_PROJECT_DIR:-$(true) #y}; echo $F`,
      `echo \${CLAUDE_PROJECT_DIR:-\${CLAUDE_PLUGIN_ROOT:-x} #y} $F`,
      `echo \${CLAUDE_PROJECT_DIR:-(x #y} $F`,
      `echo \${CLAUDE_PROJECT_DIR:-x) #y} $F`,
      `echo \${CLAUDE_PROJECT_DIR:-<(echo }) #y} $F`,
      `echo \${CLAUDE_PROJECT_DIR:->(echo }) #y} $F`,
      // A process substitution in an expansion starts a level, so its `#` starts a comment.
      `echo \${CLAUDE_PROJECT_DIR:-<(true #'\n)} $F`,
      // A quote in an expansion does not end it.
      `echo \${CLAUDE_PROJECT_DIR:-"}" #y} $F`,
      // The scan reads a variable in the expansion too.
      `echo \${CLAUDE_PROJECT_DIR:-$F}`,
      // In a `[[ ]]` test and in an assignment value, the scan also counts the `\${`.
      `[[ \${a:-x #y} ]]; echo $F`,
      `A=\${b:-x #y} true; echo $F`,
      // A blank or a `|` after `\${` starts a substitution of commands, so the `#` starts a
      // comment. The new line ends it. In the first line, the `${|` is the value of an assignment,
      // which does not split, so it gives no report.
      `x=\${| true #'\n}; echo $F`,
      `echo \${ true #'\n}; echo $F`,
      `echo \${\ttrue #'\n}; echo $F`,
      // A comment ends at the new line, and the next line starts a word.
      `echo x #'\necho $F`,
      `(#'\necho $F)`,
      // The `#` is in a quote or in a word.
      'echo "#" $F',
      'echo a#b $F',
      // A backslash and a new line join the lines, so the `#` is in the word `a#b`.
      'echo a\\\n#b $F',
      // A `#` after a special parameter or an escaped blank is in the word.
      'echo $# $F',
      'echo \\ #x $F',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
  })

  it('reads a blank and a [[ in an expansion as text', () => {
    // bash 5.3 with F="a b" and T="c d". In an expansion, a blank ends no word, so an assignment
    // value stays one word: `set -x` shows `x='a_bc d'`, `A='x ya b'` and `A='/dev/fd/63a b'`.
    for (const text of [
      `x=\${F// /_}$T`,
      `A=\${b:-x y}$F true`,
      `A=\${b:-<(true)}$F`,
      // The process substitution closes, and the expansion goes on, so a nested one counts too.
      `A=\${a:-<(true \${b:-<(true)} x)}$F`,
      // After the process substitution and the expansion close, a test reads again.
      `echo \${CLAUDE_PROJECT_DIR:-<(true)}; [[ $F == x ]]`,
      // A group in parentheses ends, so the next assignment value is not a variable.
      `(true); A=$B cmd`,
      // The `]]` of the array index does not end the test.
      `[[ \${a[b[0]]} == $T ]]`,
    ]) {
      expect(line(text), text).toEqual([])
    }
    // With `CLAUDE_PROJECT_DIR` unset, bash 5.3 splits `$F` in each of these. `A=` and `[[` in an
    // expansion are text.
    for (const text of [
      `echo \${CLAUDE_PROJECT_DIR:-x A=}$F`,
      `echo \${CLAUDE_PROJECT_DIR:- X=$F}`,
      `out=\${T//[[:space:]-]/_}; echo $F`,
      `echo \${CLAUDE_PROJECT_DIR//[[:space:]-]/_} $F`,
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
    expect(line(`out=\${F//[[:space:]-]/_}; rm -rf $T`)).toEqual(['destructive'])
  })

  it('closes no level at the parenthesis of a case pattern', () => {
    // bash 5.3 runs `echo a b`, and the `#` after `true` starts a comment.
    expect(line('case a in a) echo $F;; esac')).toEqual(['unquoted'])
    expect(line('case x in x) true # $F\n;; esac')).toEqual([])
  })

  it('reads no variable in a comment, and reports one before it once', () => {
    // bash 5.3 reads each of these `#` as a comment, so bash does not expand `$F`. In `>#x` and
    // `<#c`, the redirect has no target, so bash gives a syntax error. The other two readers also
    // read that `#` as a comment (ruling 11 on #336).
    for (const text of [
      '# $F',
      '{ true; } # $F',
      'echo \\\n#b $F',
      'echo hi >#x $F',
      'echo a <#c $F',
      'echo a;#c $F',
      'echo a|#c $F\ncat',
      'echo a&#c $F\nwait',
      `echo "\${1}" # $F`,
      // A quote in an expansion is a quote, so the `\${` in it opens no expansion.
      `echo \${CLAUDE_PROJECT_DIR:-'\${'} # $F`,
      // bash 5.3 reads `$$` as the process id, so the `#` after `{a ` starts a comment.
      'echo $${a #y} $F',
    ]) {
      expect(line(text), text).toEqual([])
    }
    expect(line('echo $F # x')).toEqual(['unquoted'])
  })

  it('reports rm on a variable after a # that is no comment', () => {
    // bash 5.3 prints `#y`, so the `#` starts no comment, and `rm` runs.
    expect(line(`echo \${a:-$(true) #y}; rm -rf $T`)).toEqual(['destructive'])
    // bash 5.3 prints `} #y`: the quoted `}` does not end the expansion.
    expect(line(`echo \${a:-"}" #y}; rm -rf $T`)).toEqual(['destructive'])
  })

  it('ends a comment in a backtick substitution at the backtick that ends it', () => {
    expect(line('x="$(echo `id -u # uid`)"; rm -rf $TARGET')).toEqual(['destructive'])
    // The second backtick ends the substitution, so a backtick in a later comment is plain text.
    expect(script('x="$(echo `id # u`; date # a ` it\'s\n)"\nrm -rf $TARGET\n')).toEqual([
      'destructive',
    ])
    // Out of a backtick substitution, a backtick in a comment is plain text.
    expect(script('x="$(date # a ` it\'s\n)"\nrm -rf $TARGET\n')).toEqual(['destructive'])
  })

  it('reads the inside of a backtick substitution on its own', () => {
    // bash 5.3.9 runs each case with F="a b". `set -x` shows `$F` split in two words.
    for (const text of [
      // The `#` starts a comment in the substitution, and the comment ends at the backtick.
      'echo `true #x` $F',
      // A quote in a comment in the substitution is plain text.
      "echo `#x '` $F",
      // In double quotes, the substitution reads `$F` out of quotes.
      'echo "`echo $F`"',
      // The `}` in the backticks does not end the expansion, so the `#` starts no comment.
      `echo \${CLAUDE_PROJECT_DIR:-\`echo }\` #y} $F`,
      // The shell removes the backslash before `$`, so the substitution reads `$F`.
      'echo `echo \\$F`',
      // In double quotes too, the shell removes the backslash before `$`.
      'echo "`echo \\$F`"',
      // The shell removes the backslash before each inner backtick, so the `#` starts a comment
      // in the inner pair only.
      'echo `echo \\`true #x\\` $F`',
      // The shell makes each `\\` one `\`, so the inner `echo` gets `\\$F` and prints `\a b`.
      'echo `echo \\\\\\\\$F`',
      // Out of double quotes, the shell keeps the backslash before a double quote.
      'echo `echo \\"$F\\"`',
      // The `#` after the closing backtick is in the word, and starts no comment.
      'echo `true`#x $F',
      // bash 5.3.9 shows `[[ -n 5 a b ]]`: the inner `echo` gets `$F` split, also in a test.
      '[[ -n `echo 5 $F` ]]',
      // In double quotes too, the shell removes the backslash before each inner backtick. bash
      // 5.3.9 shows `echo a b`.
      'echo "`echo \\`true #x\\` $F`"',
      // In double quotes too, the shell makes each `\\` one `\`. bash 5.3.9 shows `echo '\a' b`.
      'echo "`echo \\\\\\\\$F`"',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
    // bash 5.3.9 shows `echo 'a b'`. The substitution has its own quote level, so a quote in it
    // holds `$F`.
    expect(line('echo "`echo "$F"`"')).toEqual([])
    // bash 5.3.9 reads no `$F`, because the comment holds it.
    expect(line('echo `# $F`')).toEqual([])
    // bash 5.3.9 shows `echo`. The shell removes the backslash before each inner backtick, so the
    // comment in the inner pair holds `$F`.
    expect(line('echo `echo \\`# $F\\``')).toEqual([])
    // bash 5.3.9 shows `echo ' a b'`. The double quote after the pair holds `$F`.
    expect(line('echo "`true` $F"')).toEqual([])
  })

  it('reads a nested, escaped or open backtick substitution', () => {
    // bash 5.3.9 with F="a b" splits `$F` in the first four cases of the loop. It gives a syntax
    // error for the fifth.
    for (const text of [
      // The `#` starts a comment only in the substitution, so the comment does not hold `$F`.
      'echo `#x` $F',
      // The escaped backtick in single quotes does not end the substitution.
      "echo `echo '\\`'` $F",
      // A nested pair, with escaped backticks.
      'echo `echo \\`echo $F\\``',
      // The assignment value gets the output, but the substitution reads `$F` out of quotes.
      'A=`echo $F` true',
      // A backtick that does not close: the scan reads to the end. bash gives a syntax error.
      'echo `cat $F',
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
    // bash 5.3.9 shows `echo 'a b'`. In double quotes, the shell also removes the backslash
    // before a double quote.
    for (const text of ['echo `echo "$F"`', 'echo "`echo \\"$F\\"`"']) {
      expect(line(text), text).toEqual([])
    }
  })

  it('finds the end of a command substitution after a backtick pair in it', () => {
    // The bash manual (Command Substitution) says: "The first backquote not preceded by a
    // backslash terminates the command substitution." So a `)` or a quote in the pair does not
    // end the outer `$(`. The probe sets X="a b" and puts `printf '[%s]\n'` in place of `echo`.
    // bash 3.2.57 and 5.3.9 then print `[a]` and `[b]` for `$X`, so `$X` is out of quotes.
    for (const text of [
      // The `)` of a `case` pattern in the pair. bash prints `[x]` first.
      'echo "$(echo `case a in a) echo x;; esac`)" $X',
      // An escaped single quote in the pair. bash prints `[']` first.
      `echo "$(echo \`echo \\\\'\`)" $X`,
      // An escaped double quote in the pair. bash prints `["]` first.
      `echo "$(echo \`echo \\\\"\`)" $X`,
      // A double quote holds the pair, and the pair holds a double quote. bash prints `[a)]` first.
      `echo $(echo "\`echo "a)"\`") $X`,
    ]) {
      expect(line(text), text).toEqual(['unquoted'])
    }
    // The `)` in the pair does not end the `$(`, so `$X` stays in the double quotes. bash 3.2.57
    // and 5.3.9 print one word, `[x a b]`.
    expect(line('echo "$(echo `case a in a) echo x;; esac`) $X"')).toEqual([])
  })

  it('counts each variable after a substitution that the reader cannot close', () => {
    // The probe puts `printf '[%s]\n'` in place of `echo`. bash 3.2.57 and 5.3.9 read each
    // of these levels of `$(echo "`, and print `[x]`, `[a]` and `[b]`. The reader stops at 51
    // levels in a `$(` (`MAX_NESTING` in `src/shell-words.ts`), so at 52 here. Then the rule
    // cannot find the quotes, so it counts `$X` as out of quotes.
    const deep = (n: number) => `echo "${'$(echo "'.repeat(n)}x${'")'.repeat(n)}" $X`
    for (const n of [50, 51, 52, 53, 60]) {
      expect(line(deep(n)), String(n)).toEqual(['unquoted'])
    }
    // With `set -- 'a b'`, bash 3.2.57 and 5.3.9 also print `[x]`, `[a]` and `[b]` for `$@` at 52
    // levels.
    for (const parameter of ['$@', '$*', '$1']) {
      expect(line(deep(52).replace('$X', parameter)), parameter).toEqual(['unquoted'])
    }
    // A `)` closes the first `$(`, so the rule reads the quotes, with 51 more `$(` after it. bash
    // 3.2.57 and 5.3.9 print one word, `[ a b]`.
    expect(line(`echo "$(true) $X"${' $(true)'.repeat(51)}`)).toEqual([])
    // No `)` closes this. bash 3.2.57 and 5.3.9 exit with status 2: "unexpected EOF while
    // looking for matching `)'". So bash gives no value. This pinning test keeps the single quotes
    // of the scan when 50 or fewer `$(` come after the open one.
    expect(line(`echo $(${'$(echo '.repeat(50)}'$X'`)).toEqual([])
  })

  it('counts each variable past 100 levels of substitutions with no quotes, and does not throw', () => {
    // A chain of `$(` with no quotes does not get to the limit of `closingParen`. Before #960, a
    // chain 20,000 deep threw a RangeError in the scan. With X="a b", bash 3.2.57 and 5.3.9 print
    // `[a]`, then `[b]`. This is true for the two chains, at 100 and at 101 levels.
    const chain = (open: string, close: string, n: number, inner: string) =>
      `printf '[%s]\\n' ${open.repeat(n)}${inner}${close.repeat(n)}`
    for (const n of [100, 101, 20_000]) {
      expect(line(chain('$(echo ', ')', n, '$X')), String(n)).toEqual(['unquoted'])
      expect(line(chain('$( (echo ', ') )', n, '$X')), String(n)).toEqual(['unquoted'])
    }
    // For each of 101 levels, `closingParen` reads the rest of a 20,000 chain. Coverage makes
    // this slow on CI.
  }, 30_000)

  it('does not throw for a substitution that holds very many variables', () => {
    // Before #960, the scan gave the names of a substitution to its caller as the arguments of
    // one call. More than about 100,000 names could throw a RangeError.
    // The last two commands put the substitution past the limit of 100 levels.
    const many = '$X '.repeat(150_000)
    const deep = (inner: string) => `echo ${'$(echo '.repeat(100)}${inner}${')'.repeat(100)}`
    expect(line(`echo $(echo ${many})`)).toEqual(['unquoted'])
    expect(line(`echo \`echo ${many}\``)).toEqual(['unquoted'])
    expect(line(deep(`$(echo ${many})`))).toEqual(['unquoted'])
    expect(line(deep(`\`echo ${many}\``))).toEqual(['unquoted'])
  }, 30_000)

  it('scans a long run of parentheses in linear time', () => {
    // The scan once checked every outer level at each character. So the time increased with
    // the square of the number of parentheses. 150,000 took about four seconds then, and
    // takes well under one second now.
    const start = performance.now()
    expect(line(`echo ${'('.repeat(150_000)} $X`)).toEqual(['unquoted'])
    expect(performance.now() - start).toBeLessThan(1500)
  })

  it('reads a parameter only where it starts, and skips a quoted one after a non-parameter', () => {
    // A `$` that is no parameter must not make the scan find the next `"$X"` in quotes.
    expect(line('echo $? "$X"')).toEqual([])
    expect(line('echo $ "$X"')).toEqual([])
  })

  it('names a brace form in the rest of the level past 100 levels', () => {
    const deep = (inner: string) => `echo ${'$(echo '.repeat(100)}${inner}${')'.repeat(100)}`
    const variables = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => message.message.match(/uses (\S+) with/)?.[1])
    expect(variables(deep(`$(true) \${@}`))).toEqual(['$@'])
    expect(variables(deep(`$(true) \${10}`))).toEqual(['$10'])
    expect(variables(deep(`\`true\` \${*}`))).toEqual(['$*'])
    // Past the limit, the rule also counts a quoted brace form that has an operator (#1153).
    expect(variables(deep(`$(true) "\${1:-x}"`))).toEqual(['$1'])
  })

  it('counts each parameter in the rest of the level past 100 levels, and only there', () => {
    // At the limit, the fallback reads the rest of the text of level 100. That text starts at
    // the deep `$(` or backtick, and holds the `"$Y"` after it. bash keeps `"$Y"` as one word.
    // The `"$Z"` before it is in quotes, so the scan does not count it.
    const deep = (inner: string) => `echo ${'$(echo '.repeat(100)}${inner}${')'.repeat(100)}`
    const variables = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => message.message.match(/uses (\S+) with/)?.[1])
    expect(variables(deep('"$Z" $(true) "$Y"'))).toEqual(['$Y'])
    expect(variables(deep('"$Z" `true` "$Y"'))).toEqual(['$Y'])
  })

  it(`counts a \${| cmd; } result in the rest of the text past a limit (#1154)`, () => {
    // bash 5.3.9 prints `<a><b>` at the end of each line: the result splits. Each line stops at a
    // limit, and the rest holds no variable. So only the `${|` can give the report.
    const deep = (inner: string) => `echo ${'$(echo '.repeat(100)}${inner}${')'.repeat(100)}`
    for (const text of [
      deep(`$(printf '<%s>' \${| REPLY='a b'; })`),
      deep(`\`printf '<%s>' \${| REPLY='a b'; }\``),
      `echo "\${ echo ${'"$(echo '.repeat(51)}x${')"'.repeat(51)}; }" ; printf '<%s>' \${| REPLY='a b'; }`,
    ]) {
      expect(line(text)).toEqual(['unquoted'])
    }
  })

  it('counts a variable in quotes past 100 levels of substitutions', () => {
    // A known false positive. bash 3.2.57 and 5.3.9 print one word, `[a b]`, for each command
    // below, with X="a b". The scan reads 100 levels (`MAX_NESTING` in `src/shell-words.ts`).
    // Past that, it cannot find the quotes, so `"$X"` counts.
    const deep = (n: number, inner: string) => `echo ${'$(echo '.repeat(n)}${inner}${')'.repeat(n)}`
    const substitution = `$(printf '[%s]\\n' "$X" >&2)`
    const backticks = `\`printf '[%s]\\n' "$X" >&2\``
    expect(line(deep(99, substitution))).toEqual([])
    expect(line(deep(100, substitution))).toEqual(['unquoted'])
    expect(line(deep(99, backticks))).toEqual([])
    expect(line(deep(100, backticks))).toEqual(['unquoted'])
    // A backtick pair is also a level. Here it is level 100, so the `$(` in it is past the limit.
    // bash 3.2.57 and 5.3.9 also print `[a b]`.
    expect(line(deep(99, `\`echo ${substitution}\``))).toEqual(['unquoted'])
  })

  it(`reads a # after two substitutions in a \${...} expansion as bash does`, () => {
    // bash 5.3.9 prints `#y`, then runs `rm` on the split `$T`.
    expect(line(`echo \${1:-$(true) $(false) #y}; rm -rf $T`)).toEqual(['destructive'])
    // bash 5.3.9 prints `) #y`, then runs `rm`. The quoted `)` does not end the expansion.
    expect(line(`echo \${1:-$(true) ")" #y}; rm -rf $T`)).toEqual(['destructive'])
    // bash 5.3.9 prints `) #y`, then runs `rm`. The `)` in the nested expansion is text.
    expect(line(`echo \${1:-$(true) \${b:-)} #y}; rm -rf $T`)).toEqual(['destructive'])
    // A `${@` or a `${*` opens an expansion too. bash 5.3.9 prints `#y`, then runs `rm`.
    expect(line(`echo \${@:-$(true) #y}; rm -rf $T`)).toEqual(['destructive'])
    expect(line(`echo \${*:-$(true) #y}; rm -rf $T`)).toEqual(['destructive'])
  })

  it(`reads a # after two substitutions in a \${...} expansion in the variable reader`, () => {
    // With `CLAUDE_PROJECT_DIR` unset, bash 5.3.9 prints `#y a b`. The `#` starts no comment, so
    // `$F` is out of quotes.
    expect(line(`echo \${CLAUDE_PROJECT_DIR:-$(true) $(false) #y} $F`)).toEqual(['unquoted'])
    expect(line(`echo "$(echo \${CLAUDE_PROJECT_DIR:-$(true) $(false) #y})" $F`)).toEqual([
      'unquoted',
    ])
  })

  it('reads a test that ends, and the lines after it', () => {
    expect(line('[[ -n "$X" ]]\ncat $FILE')).toEqual(['unquoted'])
  })

  it('is silent for the path placeholders, which hooks-placeholder-quoted reads', () => {
    for (const text of [`${P}/a.sh`, '$CLAUDE_PROJECT_DIR/a.sh', `\${CLAUDE_PLUGIN_ROOT}/a.sh`]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('is silent in exec form, and in shell form for PowerShell, which the scan does not read', () => {
    expect(ids({ command: 'cat', args: ['$FILE'] })).toEqual([])
    expect(ids({ command: 'cat $FILE', args: [] })).toEqual([])
    expect(ids({ command: 'cat $FILE', shell: 'powershell' })).toEqual([])
  })

  it('reads a script of an exec form handler, where shell is ignored', () => {
    expect(
      ids(
        { command: `${P}/hooks/s.sh`, args: [], shell: 'powershell' },
        { 'hooks/s.sh': 'cat $F\n' },
      ),
    ).toEqual(['unquoted'])
  })

  it('reads a shell line after -c again', () => {
    expect(line("bash -c 'cat $FILE'")).toEqual(['unquoted'])
    expect(line('bash -lc \'cat "$FILE"\'')).toEqual([])
    expect(line("bash -lc 'cat $FILE'")).toEqual(['unquoted'])
    expect(line("/bin/bash -c 'cat $FILE'")).toEqual(['unquoted'])
    expect(line('bash -c')).toEqual([])
    expect(line("python -c 'cat $FILE'")).toEqual([])
  })
})

describe(`${name}: a quote in a \${...} expansion in double quotes (#1269)`, () => {
  /** The name in each report for the command `text`. */
  const names = (text: string) =>
    lintJson(
      name,
      settings(hooks('Stop', [command({ command: text })])),
      '/repo/.claude/settings.json',
    ).map(({ message }) => /uses (\S+) with/.exec(message)?.[1])

  // For each probe, set `d='a b'`, and put `printf '<%s>'` in place of `echo`. bash 5.3.9 has
  // `extquote` on. Where bash splits `$d`, it prints `<a><b>` for it. Else it prints `<a b>`.
  it(`reports a variable after a quote that holds a " or a }`, () => {
    for (const text of [
      // bash prints `<''><a><b>`, and `<'}'><a><b>` for the next line.
      `echo "\${x:-'"'}" $d`,
      `echo "\${x:-'}'}" $d`,
      // Another operator, and a nested expansion: bash prints `<>` and `<''>` first.
      `echo "\${x#'"'}" $d`,
      `echo "\${x:-\${y:-'"'}}" $d`,
      // An ANSI-C quote, and a nested double quote: bash prints `<a>` first.
      `echo "\${x:-$'a'}" $d`,
      `echo "\${x:-"a"}" $d`,
      `echo "\${x:-"\${y:-"a"}"}" $d`,
      // bash prints `<'>`, `<a''>` and `<}><''>` first.
      `echo "\${x:-"\${y:-"'"}"}" $d`,
      `echo "\${x:-"a"'"'}" $d`,
      `echo "}" "\${x:-'"'}" $d`,
      // bash accepts these ANSI-C quotes: the quotes pair, or the operator is a pattern. With
      // `x` and `u` unset, bash prints `<>`, `<abc>`, `<''>`, `<>`, `<>` and `<>` first.
      `echo "\${x:-$'""'}" $d`,
      `echo "\${x:-$'a"b"c'}" $d`,
      `echo "\${x:-$'\\'\\''}" $d`,
      `echo "\${x:-$'"'$'"'}" $d`,
      `echo "\${x#$'"'}" $d`,
      `echo "\${x:-\${u#$'"'}}" $d`,
      // A pattern operator, and then a value operator with no ANSI-C quote: bash prints `<a>`.
      `echo "\${x#$'"'}\${y:-a}" $d`,
      // `$$` is the process ID, so `'a"'` is a plain quote: bash prints `<63734'a'>` first.
      `echo "\${x:-$$'a"'}" $d`,
      // In a substitution: bash prints `<<''><a><b>>`.
      `echo $(echo "\${x:-'"'}" $d)`,
      `echo "$(echo "\${x:-'"'}" $d)"`,
      `echo "\${ echo "\${x:-'"'}" $d; }"`,
    ]) {
      expect(names(text), text).toEqual(['$d'])
    }
  })

  it('reports a variable in a substitution in the quote, which bash runs', () => {
    // With `printf '<%s>'` in the substitution, bash prints `<'<a><b>'>` for the first two lines,
    // and `<<a><b>>` for the third.
    for (const text of [
      `echo "\${x:-'$(echo $d)'}"`,
      `echo "\${x:-'\`echo $d\`'}"`,
      `echo "\${x:-$'$(echo $d)'}"`,
    ]) {
      expect(names(text), text).toEqual(['$d'])
    }
  })

  it('is silent for a quoted variable after the quote, or in it', () => {
    for (const text of [
      // bash prints `<a b>` for `$d` on each line.
      `echo "\${x:-a}" "$d"`,
      `echo "\${x:-'"'}" "$d"`,
      `echo "\${x:-'}'}" "$d"`,
      `echo "\${x:-$'a'}" "$d"`,
      `echo "\${x:-"a"}" "$d"`,
      `echo "\${x:-"\${y:-"a"}"}" "$d"`,
      `echo "\${x:-"\${y:-"'"}"}" "$d"`,
      `echo "\${x:-"a"'"'}" "$d"`,
      `echo "}" "\${x:-'"'}" "$d"`,
      `echo "\${x:-$'""'}" "$d"`,
      `echo "\${x#$'"'}" "$d"`,
      `echo "\${x:-$$'a"'}" "$d"`,
      `echo "\${ echo "\${x:-'"'}" "$d"; }"`,
      // bash prints `<a b>`, `<'a b'>` and `<'<a b>'>`.
      `echo "\${x:-"$d"}"`,
      `echo "\${x:-'$d'}"`,
      `echo "\${x:-'$(echo "$d")'}"`,
    ]) {
      expect(names(text), text).toEqual([])
    }
  })

  it('is silent for a command that bash refuses, and for the rest of its line', () => {
    // bash prints "bad substitution: no closing `}' in "${x:-"}"" for the first three lines, and
    // the same with `'` for the fourth. It prints the error for the decoded word of each other
    // line, as in "${x#${u:-"}}". It does not run the command, or a command after it on the
    // line, also not one in the same `{ ...; }` group.
    for (const text of [
      `echo "\${x:-$'"'}" $d`,
      `echo $d "\${x:-$'"'}"`,
      `echo "\${x:-$'"'}"; echo $d`,
      `echo "\${x:-$'\\''}" $d`,
      `echo "\${x:-$'"'}" && echo $d`,
      `echo "\${x:-$'"'}" &>/dev/null; echo $d`,
      `{ echo "\${x:-$'"'}"; echo $d; }`,
      `echo "\${x:-$'"'}"; echo $d; echo "\${x:-$'"'}"`,
      `true | cat\necho "\${x:-$'"'}"; echo $d`,
      `true | cat & echo "\${x:-$'"'}"; echo $d`,
      // bash reads the text of a process substitution again, and runs no command of the line:
      // "unexpected EOF while looking for matching `}'".
      `cat <(echo "\${x:-$'"'}"); echo $d`,
      `echo "\${x+$'"'}" $d`,
      `echo "\${x=$'"'}" $d`,
      `echo "\${x?$'"'}" $d`,
      `echo "\${x#\${u:-$'"'}}" $d`,
      `echo "\${u:-a$'"'}" $d`,
      `echo "\${u:-'a'$'"'}" $d`,
      `echo "\${!y:-$'"'}" $d`,
      `echo "\${y[0]:-$'"'}" $d`,
      `echo "\${1:-$'"'}" $d`,
      `echo "\${@:-$'"'}" $d`,
    ]) {
      expect(names(text), text).toEqual([])
    }
  })

  it('reports a variable on the line after a line that bash refuses', () => {
    // bash prints "bad substitution" for the refused line, and then `<a><b>` for `$d` on the
    // other line.
    expect(names(`echo "\${x:-$'"'}" $a\necho $d`)).toEqual(['$d'])
    expect(names(`echo $d\necho "\${x:-$'"'}" $a`)).toEqual(['$d'])
    expect(names(`echo "\${x:-$'"'}"\necho "$d"`)).toEqual([])
    // The reader stops at its depth limit on the refused line. It fails closed for the rest.
    const deep = `${'"$(echo '.repeat(52)}x${')"'.repeat(52)}`
    expect(names(`echo "\${x:-$'"'}" ${deep}\necho $d`)).toEqual(['$d'])
    // The same at level 100 of `$(`, for a backtick pair and a `${ cmd; }` past the limit.
    const level = (inner: string) => `echo ${'$(echo '.repeat(100)}${inner}${')'.repeat(100)}`
    expect(names(level(`echo "\${x:-$'"'}" \`echo $d\``))).toEqual(['$d'])
    expect(names(level(`echo "\${x:-$'"'}" "\${ echo $d; }"`))).toEqual(['$d'])
  })

  it('reports a variable in a command that bash runs beside a refused command', () => {
    // bash prints "bad substitution", and `<a><b>` for `$d`. It runs a command before the refused
    // command. A subshell stops at the error, and bash goes on after it. A command before `&` or
    // in a pipeline is a subshell. bash runs the command of a here-document before the next line.
    for (const text of [
      `echo $d; echo "\${x:-$'"'}"`,
      `echo $d && echo "\${x:-$'"'}"`,
      `echo $d | echo "\${x:-$'"'}"`,
      `echo "\${x:-$'"'}" | echo $d`,
      `true | echo "\${x:-$'"'}"; echo $d`,
      `true |& echo "\${x:-$'"'}"; echo $d`,
      `echo "\${x:-$'"'}" & echo $d`,
      `(echo "\${x:-$'"'}"); echo $d`,
      `(echo "\${x:-$'"'}"; echo $a); echo $d`,
      `cat <<EOF\n$(echo $d)\nEOF\necho "\${x:-$'"'}"`,
      `cat <<EOF; echo "\${x:-$'"'}" $a\n$(echo $d)\nEOF`,
    ]) {
      expect(names(text), text).toEqual(['$d'])
    }
  })

  it('is silent for a quote with no end, because bash runs no part of the text', () => {
    // bash prints "unexpected EOF while looking for matching `''" for each line. A quote with no
    // end hides a later substitution and a later line too.
    for (const text of [
      `echo "\${x:-'a}" $d`,
      `echo "\${x:-'a}" $(echo $d)`,
      `echo "\${x:-$'a}" $(echo $d)`,
      `echo "\${x:-$'a} $(echo $d)`,
      `echo "\${x:-'a}"\necho $d`,
    ]) {
      expect(names(text), text).toEqual([])
    }
  })
})

describe(`${name}: rm on a variable`, () => {
  it('reports rm with a recursive flag on an unquoted variable', () => {
    for (const text of [
      'rm -rf $FILE',
      `rm -fr \${DIR}/x`,
      'rm -R $A',
      'rm --recursive $A',
      'rm -f -r $A',
      'sudo true; exec rm -r $A',
    ]) {
      expect(line(text), text).toEqual(['destructive'])
    }
  })

  it('reports rm after a shift on an expansion in $[...] (#1329)', () => {
    // With a=(1 2), bash prints `8`, then runs the `rm`. A `]` of the expansion ends no `$[`, so
    // `<<` opens no here-document. Else the rule reports only `$a`.
    expect(line(`echo $[ \${a[1]} << 2 ]\nrm -rf $X`)).toEqual(['destructive'])
  })

  it('reports rm with a recursive flag on an unquoted positional or special parameter (#1153)', () => {
    // After `set -- 'a b'`, bash 5.3.9 gives `rm` the words `[-rf][a][b]` for `$1`, `${1}`,
    // `${1:-x}`, `$@` and `$*`, and `[-rf][a][b0]` for `$10`. When the tenth parameter is
    // `a b`, it gives `[-rf][a][b/x]` for `${10}/x`.
    const variable = (text: string) =>
      lintJson(
        name,
        settings(hooks('PostToolUse', [command({ command: text })], 'Write')),
        path.join(repo({}), '.claude/settings.json'),
      ).map((message) => [message.messageId, message.message.match(/on (\S+), a path/)?.[1]])
    expect(variable('rm -rf $1')).toEqual([['destructive', '$1']])
    expect(variable(`rm -rf \${1}`)).toEqual([['destructive', '$1']])
    expect(variable(`rm -rf \${1:-x}`)).toEqual([['destructive', '$1']])
    expect(variable(`rm -rf \${10}/x`)).toEqual([['destructive', '$10']])
    expect(variable('rm -rf $@')).toEqual([['destructive', '$@']])
    expect(variable('rm -rf $*')).toEqual([['destructive', '$*']])
    expect(variable('rm -rf $10')).toEqual([['destructive', '$1']])
  })

  it('is silent for rm on a quoted positional parameter and on a length (#1153)', () => {
    // bash 5.3.9 gives `rm` the words `[-rf][a b]` for the quoted forms. After `F='a b'`, it
    // gives `[-rf][3]` for the length. `F` holds hook input, so only the `#` keeps it silent.
    for (const text of [
      'rm -rf "$1"',
      `rm -rf "\${1}"`,
      'rm -rf "$@"',
      `F=$(jq -r .p); rm -rf \${#F}`,
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('names the variable in the message', () => {
    const text = settings(hooks('Stop', [command({ command: 'rm -rf $FILE' })]))
    const [message] = lintJson(name, text, '/repo/.claude/settings.json')
    expect(message?.message).toBe(
      'The command runs "rm" with a recursive flag on $FILE, a path that comes from a variable. Check the path before it, and quote the variable.',
    )
  })

  it('reports a quoted variable that holds hook input', () => {
    for (const text of [
      'FILE=$(jq -r .tool_input.file_path); rm -rf "$FILE"',
      'FILE=$(cat); rm -rf "$FILE"',
      'export FILE=$(echo "$INPUT" | jq -r .p)\nrm -rf "$FILE"',
      'read -r FILE; rm -rf "$FILE"',
      'local DIR=$(jq -r .d); rm -rf "$DIR"/x',
    ]) {
      expect(line(text), text).toEqual(['destructive'])
    }
  })

  it('is silent for rm on a quoted variable that holds no hook input', () => {
    for (const text of [
      'rm -rf "$TMP"',
      'FILE=$(date); rm -rf "$FILE"',
      'FILE=$(jq -r .a); rm -rf "$OTHER"',
      'read -r X; rm -rf "$FILE"',
    ]) {
      expect(line(text), text).toEqual([])
    }
  })

  it('is silent for rm with no recursive flag, rm on a literal path and another command', () => {
    for (const text of [
      'rm -f "$A"',
      'rm "$A"',
      'rm -rf build',
      'echo rm -rf "$A"',
      'rmdir "$A"',
      'rm -rf',
    ]) {
      expect(line(text), text).toEqual([])
    }
  })
})

describe(`${name}: a repository script`, () => {
  it('reports an unquoted variable in a script that the command runs', () => {
    expect(script('#!/bin/bash\ncat $FILE\n')).toEqual(['unquoted'])
    expect(script('cat $FILE\n')).toEqual(['unquoted'])
  })

  it('reports rm on a derived variable in a script', () => {
    expect(script('#!/bin/bash\nF=$(jq -r .p)\nrm -rf "$F"\n')).toEqual(['destructive'])
  })

  it('reads a script that bash, sh or zsh runs, and a script in exec form', () => {
    for (const runner of [
      `bash ${P}/hooks/s.sh`,
      `sh -e "${P}/hooks/s.sh"`,
      `zsh -o pipefail ${P}/hooks/s.sh`,
      `bash +x ${P}/hooks/s.sh`,
    ]) {
      expect(script('cat $FILE\n', runner), runner).toEqual(['unquoted'])
    }
    expect(
      ids({ command: `${P}/hooks/s.sh`, args: ['x'] }, { 'hooks/s.sh': 'cat $FILE\n' }),
    ).toEqual(['unquoted'])
    expect(
      ids({ command: 'bash', args: [`${P}/hooks/s.sh`] }, { 'hooks/s.sh': 'cat $FILE\n' }),
    ).toEqual(['unquoted'])
  })

  it('reads the script in the args of a shell, past an item that is no string', () => {
    expect(
      ids({ command: 'bash', args: [5, `${P}/hooks/s.sh`] }, { 'hooks/s.sh': 'cat $FILE\n' }),
    ).toEqual(['unquoted'])
  })

  it('finds no script in a shell with flags only', () => {
    expect(script('cat $FILE\n', 'bash -e')).toEqual([])
    expect(script('cat $FILE\n', 'bash -o')).toEqual([])
  })

  it('reports the command before the script when both have a fault, and once', () => {
    const text = settings(hooks('Stop', [command({ command: `cat $A; ${P}/hooks/s.sh` })]))
    const root = repo({ '.claude/settings.json': text, 'hooks/s.sh': 'cat $FILE\n' })
    const found = lintJson(name, text, path.join(root, '.claude/settings.json'))
    expect(found.map((message) => message.message.slice(0, 22))).toEqual(['The command uses $A wi'])
  })

  it('reads the script of a shell given by path, and any shell shebang', () => {
    expect(script('cat $FILE\n', `/bin/bash ${P}/hooks/s.sh`)).toEqual(['unquoted'])
    expect(script('cat $FILE\n', `bash --rcfile x.rc ${P}/hooks/s.sh`)).toEqual(['unquoted'])
    expect(script('cat $FILE\n', `bash -O extglob ${P}/hooks/s.sh`)).toEqual(['unquoted'])
    for (const shebang of ['#!/usr/bin/env zsh', '#!/bin/dash', '#!/bin/ksh']) {
      expect(script(`${shebang}\ncat $FILE\n`), shebang).toEqual(['unquoted'])
    }
  })

  it('reads a path placeholder in a script as an ordinary variable', () => {
    expect(script('cat $CLAUDE_PROJECT_DIR/x\n')).toEqual(['unquoted'])
  })

  it('skips PowerShell only when shell is exactly powershell', () => {
    expect(ids({ command: 'cat $FILE', shell: 'bash' })).toEqual(['unquoted'])
  })

  it('names the script in the message', () => {
    const text = settings(hooks('Stop', [command({ command: `${P}/hooks/s.sh` })]))
    const root = repo({ '.claude/settings.json': text, 'hooks/s.sh': 'cat $FILE\n' })
    const [message] = lintJson(name, text, path.join(root, '.claude/settings.json'))
    expect(message?.message).toBe(
      'The script "s.sh" uses $FILE with no quotes. The shell splits the value at spaces and expands globs. Write "$FILE" in double quotes.',
    )
  })

  it('is silent for a safe script', () => {
    expect(script('#!/bin/bash\ncat "$FILE"\n')).toEqual([])
  })

  it('is silent for a script of another language', () => {
    for (const text of [
      '#!/usr/bin/env python3\ncat $FILE\n',
      '#!/usr/bin/env node\ncat $FILE\n',
    ]) {
      expect(script(text), text).toEqual([])
    }
    expect(ids({ command: `${P}/hooks/s.py` }, { 'hooks/s.py': 'cat $FILE\n' })).toEqual([])
    expect(ids({ command: `${P}/hooks/s.JS` }, { 'hooks/s.JS': 'cat $FILE\n' })).toEqual([])
    expect(ids({ command: `${P}/hooks/s.ps1` }, { 'hooks/s.ps1': 'cat $FILE\n' })).toEqual([])
  })

  it('is silent for a script that another program runs, and a path that is not resolved', () => {
    expect(script('cat $FILE\n', `node ${P}/hooks/s.sh`)).toEqual([])
    expect(script('cat $FILE\n', './hooks/s.sh')).toEqual([])
    expect(script('cat $FILE\n', `bash -c ${P}/hooks/s.sh`)).toEqual([])
  })

  it('is silent for a missing script, a binary file, a link out of the repository and a dangling link', () => {
    expect(ids({ command: `${P}/hooks/none.sh` })).toEqual([])
    expect(script('cat $FILE\n\0')).toEqual([])
    const outside = repo({ 'x/s.sh': 'cat $FILE\n' })
    const text = settings(hooks('Stop', [command({ command: `${P}/a.sh; ${P}/b.sh` })]))
    const root = repo({ '.claude/settings.json': text })
    symlinkSync(path.join(outside, 'x/s.sh'), path.join(root, 'a.sh'))
    symlinkSync(path.join(root, 'gone.sh'), path.join(root, 'b.sh'))
    expect(lintJson(name, text, path.join(root, '.claude/settings.json'))).toEqual([])
  })

  it.skipIf(chmodCannotBlock)('is silent for a file that it cannot read', () => {
    const text = settings(hooks('Stop', [command({ command: `${P}/hooks/s.sh` })]))
    const root = repo({ '.claude/settings.json': text, 'hooks/s.sh': 'cat $FILE\n' })
    const file = path.join(root, 'hooks/s.sh')
    withoutAccess(file, () => {
      expect(lintJson(name, text, path.join(root, '.claude/settings.json'))).toEqual([])
    })
    chmodSync(file, 0o644)
  })

  it('is silent in a hidden drop-in', () => {
    const text = settings(hooks('Stop', [command({ command: 'cat $FILE' })]))
    expect(lintJson(name, text, '/repo/managed-settings.d/.10.json')).toEqual([])
  })
})
