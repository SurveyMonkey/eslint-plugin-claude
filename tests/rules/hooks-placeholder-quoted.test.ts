// A path placeholder in the `command` of a shell-form hook is a text substitution. A path that holds
// a space splits into words unless the placeholder sits inside quotes. The hooks reference says to wrap
// each placeholder in double quotes (https://code.claude.com/docs/en/hooks#reference-scripts-by-path).
// `claude plugin validate` reports an unquoted placeholder in the `hooks/hooks.json` of a plugin, so
// the rule reads every other file.
import { describe, expect, it } from 'vitest'
import {
  command,
  FILES,
  frontmatter,
  hooks,
  jsonIds,
  markdownIds,
  SETTINGS,
  settings,
} from '../hooks.test-support.ts'
import { lintJson } from '../rule-tester.test-support.ts'

const name = 'hooks-placeholder-quoted'
const ids = (handler: object, file = FILES.project) =>
  jsonIds(name, settings(hooks('PostToolUse', [handler], 'Write')), file)
const run = (text: string, fields: Record<string, unknown> = {}) =>
  ids(command({ command: text, ...fields }))
const dir = (variable: string) => `\${${variable}}`
const P = dir('CLAUDE_PROJECT_DIR')
// In the bash 5.3.9 probes below, `echo` prints each argument as `[%s]`, and `cat` prints each
// argument as `<%s>`.

describe(`${name}: an unquoted placeholder`, () => {
  it('reports a placeholder outside quotes', () => {
    for (const text of [
      `${P}/a.sh`,
      `bash ${P}/a.sh x`,
      `cat ${dir('CLAUDE_PLUGIN_DATA')}/a`,
      `${dir('CLAUDE_PLUGIN_ROOT')}/a.sh`,
      `"a"${P}`,
      `FOO=${P} run`,
      `echo '"' ${P}`,
      `echo "a" ${P}`,
      `node "x" && ${P}/b.sh`,
      `echo "a b" "${P}/c" ${P}/d`,
      // A quoted text that looks like a mark must not hide the reference.
      `./run.sh "0 0" ${P}/x`,
      `./run.sh "1 1" ${P}/x ${P}/y`,
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('tells reference 1 from reference 11 on a line with twelve references', () => {
    // Only reference 1 is unquoted. The quoted reference 11 must not hide it.
    const refs = Array.from({ length: 12 }, (_, n) => (n === 1 ? P : `"${P}"`))
    expect(run(refs.join(' '))).toEqual(['unquoted'])
  })

  it('reports the bare environment variable form, which splits the same way', () => {
    for (const text of [
      '$CLAUDE_PROJECT_DIR/a.sh',
      'bash $CLAUDE_PLUGIN_ROOT/a.sh',
      'cat $CLAUDE_PLUGIN_DATA',
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('reports once for a handler, and once for each handler', () => {
    expect(run(`${P}/a.sh ${P}/b.sh`)).toEqual(['unquoted'])
    expect(
      jsonIds(
        name,
        settings(hooks('Stop', [command({ command: `${P}/a` }), command({ command: `${P}/b` })])),
        FILES.project,
      ),
    ).toEqual(['unquoted', 'unquoted'])
  })

  it(`reports a placeholder in the value of an unquoted \${...} expansion`, () => {
    // bash splits the value at a space: `${X:-$P}/run.sh` gives two words when `X` is unset and
    // `$P` is `/a b`.
    expect(run(`bash \${HOOK_DIR:-${P}}/run.sh`)).toEqual(['unquoted'])
    expect(run(`bash \${A:-x} \${HOOK_DIR:-${P}}/run.sh`)).toEqual(['unquoted'])
    expect(run(`bash \${HOOK_DIR:-$CLAUDE_PROJECT_DIR}/run.sh`)).toEqual(['unquoted'])
    expect(run(`bash "\${HOOK_DIR:-${P}}/run.sh"`)).toEqual([])
  })

  it(`reads a # in a \${...} expansion as bash does`, () => {
    // bash 5.3 prints `a`, `#b`, then `/a` and `b` (or `b/c`) when `$P` is `/a b`.
    expect(run(`echo \${x:-a #b} $CLAUDE_PROJECT_DIR`)).toEqual(['unquoted'])
    expect(run(`echo \${x:-a #b} ${P}/c`)).toEqual(['unquoted'])
    // bash 5.3 prints `a`, `#b`, `/a` and `b`: the placeholder is in the expansion.
    expect(run(`echo \${x:-a #b ${P}}`)).toEqual(['unquoted'])
    // bash 5.3 prints `a`, `#b`, then `/a b`. The `#` starts no comment, so the quoted
    // placeholder is one word.
    expect(run(`echo \${x:-a #b} "$CLAUDE_PROJECT_DIR"`)).toEqual([])
    expect(run(`echo \${x:-a #b} "${P}/c"`)).toEqual([])
    // bash 5.3 prints `a #b /a b`: a quote in the expansion holds the placeholder.
    expect(run(`echo \${x:-"a #b ${P}"}`)).toEqual([])
  })

  it(`finds the end of a $( after a quote in a "\${...}" expansion (#1269)`, () => {
    // With the path `/p/a b`, bash 5.3.9 prints `[[''][</p/a><b/x>]]`. The `'` pair in the
    // expansion holds the `"`, so the `$(cat` is out of quotes in the outer `$(`.
    expect(run(`echo "$(echo "\${x:-'"'}" $(cat $CLAUDE_PROJECT_DIR/x))"`)).toEqual(['unquoted'])
    // bash 5.3.9 prints `[[''][/p/a b/x]]`.
    expect(run(`echo "$(echo "\${x:-'"'}" "$CLAUDE_PROJECT_DIR/x")"`)).toEqual([])
  })

  it('is silent for a placeholder in a comment, which bash does not run', () => {
    // bash 5.3 prints `hi`, and an empty line.
    expect(run(`echo hi # ${P}`)).toEqual([])
    expect(run(`echo \${x} #y ${P}`)).toEqual([])
  })

  it('reports a placeholder after a process substitution and a #', () => {
    // bash 5.3 prints `[/dev/fd/63#/a][b]`: the `#` starts no comment, and bash splits the path.
    expect(run(`printf "[%s]" <(true)#$CLAUDE_PROJECT_DIR`)).toEqual(['unquoted'])
    expect(run(`printf "[%s]" >(true)#${P}`)).toEqual(['unquoted'])
    // bash 5.3 prints `[/dev/fd/63]`: the `#` after a blank starts a comment.
    expect(run(`printf "[%s]" <(true) #${P}`)).toEqual([])
  })

  it('reads a substitution after a process substitution and a #', () => {
    // bash 5.3.9 prints `</dev/fd/63#x><</p/a><b/x>>`: the `#` starts no comment.
    for (const text of [
      'cat <(true)#x "$(cat $CLAUDE_PROJECT_DIR/x)"',
      'cat >(true)#x "$(cat $CLAUDE_PROJECT_DIR/x)"',
      'cat <(echo "(")#x "$(cat $CLAUDE_PROJECT_DIR/x)"',
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
    // bash 5.3.9 prints `</dev/fd/63>`: a `#` after a blank or after a subshell starts a comment.
    for (const text of [
      'cat <(true) #x "$(cat $CLAUDE_PROJECT_DIR/x)"',
      '(cat <(true))# "$(cat $CLAUDE_PROJECT_DIR/x)"',
    ]) {
      expect(run(text), text).toEqual([])
    }
    // bash 5.3.9 prints `[y]`: a `#` after the `)` of a case pattern starts a comment.
    expect(run('case x in a)# $(cat $CLAUDE_PROJECT_DIR/x)\necho y;; esac')).toEqual([])
  })

  it(`reads the quotes of a \${...} expansion in double quotes`, () => {
    // bash 5.3.9 prints `['']`, `['}']`, `[]` or `[a]`, then `[</p/a><b/x>]`. In the expansion, a
    // single quote holds a `"` and a `}`, and a double quote opens a new quote.
    for (const text of [
      `echo "\${x:-'"'}" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      `echo "\${x:-'}'}" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      `echo "\${x#'"'}" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      `echo "\${x:-\${y:-'"'}}" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      `echo "\${x:-'\\'}" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      `echo "\${x:-"a"}" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      // bash 5.3.9 prints `[} </p/a><b/x>]`.
      `echo "\${x:-"}"} $(cat $CLAUDE_PROJECT_DIR/x)"`,
      // bash 5.3.9 prints `['</p/a><b/x>']`: the shell runs a substitution in the single quotes.
      `echo "\${x:-'$(cat $CLAUDE_PROJECT_DIR/x)'}"`,
      // bash 5.3.9 prints `[a '</p/a><b/x>']`: out of the expansion, a single quote is text.
      `echo "\${x:-a} '$(cat $CLAUDE_PROJECT_DIR/x)'"`,
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
    // bash 5.3.9 prints `['\'][$(cat $CLAUDE_PROJECT_DIR/x)]` and `['}'][$(cat $CLAUDE_PROJECT_DIR/x)]`.
    // Then it prints `[''][</p/a b/x>]`, `['</p/a b/x>']` and `[a][$(cat $CLAUDE_PROJECT_DIR/x)]`.
    for (const text of [
      `echo "\${x:-'\\'}" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
      `echo "\${x:-'}'}" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
      `echo "\${x:-'"'}" "$(cat "$CLAUDE_PROJECT_DIR"/x)"`,
      `echo "\${x:-'$(cat "$CLAUDE_PROJECT_DIR"/x)'}"`,
      `echo "\${x:-"a"}" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
    ]) {
      expect(run(text), text).toEqual([])
    }
    // bash 5.3.9 prints `['']`, `[']` or `[a'']`, then `[']` and `[$(cat $CLAUDE_PROJECT_DIR/x)]`.
    // The `"'"` word puts `commandsOf` back in step with bash, so the quote state of
    // `substitutionsIn` decides the result.
    for (const text of [
      `echo "\${x:-'"'}" "'" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
      `echo "\${x:-"'"}" "'" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
      `echo "\${x:-"a"'"'}" "'" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('reports with an explicit bash shell', () => {
    expect(run(`${P}/a.sh`, { shell: 'bash' })).toEqual(['unquoted'])
  })

  it('reports at the command string and names the placeholder', () => {
    const text = `{\n  "hooks": {\n    "Stop": [{"hooks": [{"type": "command", "command": "bash ${P}/a.sh"}]}]\n  }\n}`
    const [message] = lintJson(name, text, FILES.project)
    expect([message?.line, message?.column]).toEqual([3, 56])
    expect(message?.message).toBe(
      `The placeholder "${P}" is not inside quotes. A path with a space splits into words. Wrap it in double quotes, or set "args" for exec form.`,
    )
  })
})

describe(`${name}: a quoted placeholder`, () => {
  it('is silent when the placeholder is inside quotes', () => {
    for (const text of [
      `"${P}/a.sh"`,
      `"${P}"/a.sh`,
      `'${P}'/a.sh`,
      `bash "${P}/a.sh" x`,
      `bash "$CLAUDE_PROJECT_DIR/a.sh"`,
      `echo "x\\"${P}"`,
      `echo "a ${P} b"`,
      `cat "${dir('CLAUDE_PLUGIN_ROOT')}/a" "${dir('CLAUDE_PLUGIN_DATA')}/b"`,
      `a;"${P}"/b`,
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('is silent when there is no path placeholder', () => {
    for (const text of [
      './a.sh',
      '',
      'echo $CLAUDE_PROJECT_DIR_OTHER/a',
      'echo $CLAUDE_PROJECT_DIRX',
      'echo $CLAUDE_PROJECT_DIR1/a',
      'echo $CLAUDE_PROJECT_DIRx/a',
      `echo ${dir('CLAUDE_ENV_FILE')}`,
      `echo ${dir('CLAUDE_MODEL')}`,
      'echo CLAUDE_PROJECT_DIR',
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('is silent for a placeholder that is in quotes at its own level in a substitution', () => {
    for (const text of [
      `echo $(cat "${P}"/a)`,
      `echo $(cat "$CLAUDE_PROJECT_DIR"/a)`,
      `echo "$(cat "${P}"/a)"`,
      `echo \`cat "${P}"/a\``,
      `echo "\`cat "${P}"/a\`"`,
      `echo "\`cat \\"${P}\\"/a\`"`,
      `echo $(a $(b "${P}"))`,
      `echo "$(a "$(b "${P}")")"`,
      `echo $(cat '${P}')`,
      `echo '$(cat ${P}/a)'`,
      `echo '\`cat ${P}/a\`'`,
      `echo hi # $(cat ${P}/a)`,
      `echo 'a $(cat ${P}/a)`,
      `echo $(cat "${P}"/a) "${P}"`,
      `echo "\\$(cat ${P}/a)"`,
      `echo "a" '$(cat ${P}/a)'`,
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('is silent for a placeholder in a comment in a substitution', () => {
    expect(run(`echo $(cat "${P}"/a # ${P}\n)`)).toEqual([])
  })

  it('is silent for a substitution in a comment', () => {
    // bash 5.3.9 runs none of these substitutions.
    for (const text of [
      `# "$(cat ${P}/a)"`,
      `echo hi # x\n# "$(cat ${P}/a)"`,
      `echo a \\\n# "$(cat ${P}/a)"`,
      `(# a "$(cat ${P}/a)"\ntrue)`,
      `(true)# "$(cat ${P}/a)"`,
      `echo a;# "$(cat ${P}/a)"`,
      `echo a|# "$(cat ${P}/a)"`,
      `echo a&# "$(cat ${P}/a)"`,
      `cat <#x "$(cat ${P}/a)"`,
      `echo a >#x "$(cat ${P}/a)"`,
      `echo a\t# "$(cat ${P}/a)"`,
      `echo a\n# "$(cat ${P}/a)"`,
      `echo "a" # $(cat ${P}/a)`,
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('is silent for a line with a case command in a substitution', () => {
    // bash 5.3.9 gives one word for this line. The reader cannot tell the `)` of the pattern from
    // the `)` of the substitution.
    expect(run(`echo "$(case x in a) cat "${P}"/f;; esac)"`)).toEqual([])
    expect(run(`echo "$(cd /; case x in a) cat "${P}"/f;; esac)"`)).toEqual([])
    // The rule makes no report for the line, also when a placeholder has no quotes.
    expect(run(`echo "$(case x in a) cat ${P}/f;; esac)"`)).toEqual([])
    expect(run(`echo $(case x in a) cat ${P}/f;; esac)`)).toEqual([])
    // bash 5.3.9 gives one word for each of these lines too. A case command can come after a
    // separator or a reserved word.
    for (const text of [
      `echo "$(true && case x in a) cat "${P}"/f;; esac)"`,
      `echo "$(true;case x in a) cat "${P}"/f;; esac)"`,
      `echo "$(true | case x in a) cat "${P}"/f;; esac)"`,
      `echo "$( (case x in a) cat "${P}"/f;; esac) )"`,
      `echo "$(true\ncase x in a) cat "${P}"/f;; esac)"`,
      `echo "$(if true; then case x in a) cat "${P}"/f;; esac; fi)"`,
      `echo "$(! case x in a) cat "${P}"/f;; esac)"`,
      `echo "$({ case x in a) cat "${P}"/f;; esac; })"`,
      `echo "$(for i in 1; do case x in a) cat "${P}"/f;; esac; done)"`,
      `echo "$(time case x in a) cat "${P}"/f;; esac)"`,
      `echo "$(case "a b" in a) cat "${P}"/f;; esac)"`,
    ]) {
      expect(run(text), text).toEqual([])
    }
    // A case command out of the substitution, or in a backtick pair, does not stop the rule.
    expect(run(`case x in a) cat ${P}/f;; esac; echo "$(pwd)"`)).toEqual(['unquoted'])
    expect(run(`echo "\`case x in a) cat ${P}/f;; esac\`"`)).toEqual(['unquoted'])
    // bash 5.3.9 prints `[</p/a><b/x>[[y]]]` when the path is `/p/a b`. The next level reads the
    // text of the pair before the `$(`, also when the pair is in double quotes.
    const pair = 'echo `cat $CLAUDE_PROJECT_DIR/x; echo $(case a in a) echo y;; esac)`'
    expect(run(pair)).toEqual(['unquoted'])
    expect(run(`echo "\`cat $CLAUDE_PROJECT_DIR/x; echo $(case a in a) echo y;; esac)\`"`)).toEqual(
      ['unquoted'],
    )
    // bash 5.3.9 prints `</p/a><b/x>[[y]]`: the text before the `$(` splits.
    expect(run('cat $CLAUDE_PROJECT_DIR/x; echo "$(case a in a) echo y;; esac)"')).toEqual([
      'unquoted',
    ])
    // bash 5.3.9 prints `[</p/a><b/x>][[y]]`. The next level reads a substitution before the `$(`.
    expect(run('echo "$(cat $CLAUDE_PROJECT_DIR/x)" "$(case a in a) echo y;; esac)"')).toEqual([
      'unquoted',
    ])
    // bash 5.3.9 prints `[</p/a b/x>[[y]]]`, `</p/a b/x>[[y]]` and `[/p/a b [y]]`.
    for (const text of [
      'echo "`cat \\"$CLAUDE_PROJECT_DIR\\"/x; echo $(case a in a) echo y;; esac)`"',
      'cat "$CLAUDE_PROJECT_DIR"/x; echo "$(case a in a) echo y;; esac)"',
      'echo "$CLAUDE_PROJECT_DIR $(case a in a) echo y;; esac)"',
    ]) {
      expect(run(text), text).toEqual([])
    }
    expect(run(`echo "$(echo case x) $(cat ${P}/f)"`)).toEqual(['unquoted'])
    expect(run(`echo "$(casework a in b ${P}/f)"`)).toEqual(['unquoted'])
    expect(run(`echo "$(showcase a in b ${P}/f)"`)).toEqual(['unquoted'])
    expect(run(`echo "$(echo case login ${P}/f)"`)).toEqual(['unquoted'])
  })

  it('reports a placeholder in a deep chain of substitutions', () => {
    // Past `MAX_NESTING` levels, the rule fails closed.
    for (const n of [20, 100, 101, 150]) {
      expect(run(`${'echo "$('.repeat(n)}cat ${P}${')"'.repeat(n)}`), `${n}`).toEqual(['unquoted'])
    }
    // bash 5.3.9 prints `</p/a><b/x>` in the inner brackets for each chain.
    for (const n of [98, 99, 100, 101]) {
      const chain = `${'echo $('.repeat(n)}echo "$(cat $CLAUDE_PROJECT_DIR/x)"${')'.repeat(n)}`
      expect(run(chain), `${n}`).toEqual(['unquoted'])
    }
    // A deep chain with no placeholder in a substitution past the limit gives no report.
    expect(run(`${'echo "$('.repeat(101)}pwd${')"'.repeat(101)} "${P}"`)).toEqual([])
  })

  it('reports an unquoted chain deeper than MAX_NESTING', () => {
    // bash 5.3.9 prints `[</p/a><b/x>]` in the inner brackets when the path is `/p/a b`.
    const chain = `${'echo $('.repeat(101)}cat $CLAUDE_PROJECT_DIR/x${')'.repeat(101)}`
    expect(run(chain)).toEqual(['unquoted'])
  })

  it('fails closed at level MAX_NESTING and not before it', () => {
    // bash 5.3.9 prints `</p/a b/x>` in the inner brackets for each chain: the path does not split.
    // Level 100 reads its quotes. A substitution at level 100 has no next level, so it reports.
    const chain = (n: number) => `${'echo $('.repeat(n)}cat "$CLAUDE_PROJECT_DIR/x"${')'.repeat(n)}`
    expect(run(chain(100))).toEqual([])
    expect(run(chain(101))).toEqual(['unquoted'])
    // At level 100, a quoted reference out of each substitution gets no report.
    const pwd = `${'echo $('.repeat(100)}echo "$CLAUDE_PROJECT_DIR/x" $(pwd)${')'.repeat(100)}`
    expect(run(pwd)).toEqual([])
  })
})

describe(`${name}: an unquoted placeholder in a substitution`, () => {
  it('reports a placeholder with no quotes at its own level', () => {
    // bash splits the path in a substitution, also when the substitution is in double quotes.
    for (const text of [
      `echo $(cat ${P}/a)`,
      `echo $(cat $CLAUDE_PROJECT_DIR/a)`,
      `echo \`cat ${P}/a\``,
      `echo \`cat $CLAUDE_PROJECT_DIR/a\``,
      `echo "$(cat ${P}/a)"`,
      `echo "$(cat $CLAUDE_PROJECT_DIR/a)"`,
      `echo "\`cat ${P}/a\`"`,
      `echo "\`cat \\"x\\" ${P}/a\`"`,
      `echo "$(cd ${P} && pwd)"`,
      `echo $(a $(b ${P}))`,
      `echo "$(a "$(b ${P})")"`,
      `echo $(a "$(b ${P})")`,
      `echo $(a "x") $(b ${P})`,
      `echo $(cat "${P}"/a ${P}/b)`,
      `echo "$(cat "${P}"/a)" "$(cat ${P}/b)"`,
      `FOO=$(cat ${P}/a) run`,
      `echo "it's $(cat ${P}/a)"`,
      `echo a#"$(cat ${P}/a)"`,
      `echo a\\\n#"$(cat ${P}/a)"`,
      `echo "a # $(cat ${P}/a)"`,
      `echo hi # x\necho "$(cat ${P}/a)"`,
      `echo 'x'"$(cat ${P}/a)"`,
      `echo \\x#"$(cat ${P}/a)"`,
      `echo $(true)#"$(cat ${P}/a)"`,
      // bash removes one backslash of each pair in the backticks. So the quotes are text.
      `echo \`cat \\\\"${P}\\\\"/a\``,
      // Out of double quotes, bash keeps the backslash of `\"` in backticks. So the quotes are text.
      // bash 5.3.9 prints `[<"/p/a><b"/a>]` when the path is `/p/a b`.
      'echo `cat \\"$CLAUDE_PROJECT_DIR\\"/a`',
      // A substitution before or after the placeholder does not hide it.
      'echo "$(pwd)" $CLAUDE_PROJECT_DIR/x',
      'echo `pwd` $CLAUDE_PROJECT_DIR/x',
      'cat $CLAUDE_PROJECT_DIR/x "$(pwd)"',
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('reads an ANSI-C quote before a substitution', () => {
    // For the first case, bash 5.3.9 prints `[a'b][</p/a><b/x>]` when the path is `/p/a b`.
    // `\'` does not end the quote.
    for (const text of [
      `echo $'a\\'b' "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      `echo $'a\\'b' "$(cat ${P}/x)"`,
      `echo $'a\\\\' "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      // In double quotes, bash reads `$'` as plain text.
      `echo "it$'s" "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      // `$$` is a parameter, so the `'` after it starts a plain single quote.
      `echo $$'a\\' "$(cat $CLAUDE_PROJECT_DIR/x)"`,
      // After `$$`, the next `$'` starts an ANSI-C quote.
      `echo $$$'a\\'b' "$(cat $CLAUDE_PROJECT_DIR/x)"`,
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('is silent when a quote holds the substitution or the placeholder', () => {
    // For the first case, bash 5.3.9 prints `[a'b $(cat $CLAUDE_PROJECT_DIR/x)]`.
    for (const text of [
      `echo $'a\\'b $(cat $CLAUDE_PROJECT_DIR/x)'`,
      `echo $'a\\'b' "$(cat "$CLAUDE_PROJECT_DIR"/x)"`,
      `echo $'a b'`,
      `echo "$'" '$(cat $CLAUDE_PROJECT_DIR/x)'`,
      // bash 5.3.9 prints `[<pid>(cat /p/a b/x)]`: `$$` is a parameter, so `(` starts no substitution.
      'echo "$$(cat $CLAUDE_PROJECT_DIR/x)"',
    ]) {
      expect(run(text), text).toEqual([])
    }
  })
})

describe(`${name}: an escaped placeholder`, () => {
  it('is silent when a backslash escapes the $', () => {
    // bash 5.3.9 prints `[$CLAUDE_PROJECT_DIR/x]`: no variable is expanded, and nothing splits.
    for (const text of [
      'echo \\$CLAUDE_PROJECT_DIR/x',
      'echo \\\\\\$CLAUDE_PROJECT_DIR/x',
      'echo \\\\\\\\\\$CLAUDE_PROJECT_DIR/x',
      'echo $(cat \\$CLAUDE_PROJECT_DIR/x)',
      'echo "$(cat \\$CLAUDE_PROJECT_DIR/x)"',
      // The text of the substitution starts with the backslash.
      'echo $(\\$CLAUDE_PROJECT_DIR/x)',
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('reports a placeholder after an escaped backslash', () => {
    // bash 5.3.9 prints `[\a][b/x]` when the path is `a b`: the first backslash escapes the second.
    for (const text of [
      'echo \\\\$CLAUDE_PROJECT_DIR/x',
      'echo \\\\\\\\$CLAUDE_PROJECT_DIR/x',
      'echo \\\\\\\\\\\\$CLAUDE_PROJECT_DIR/x',
      'echo $(cat \\\\$CLAUDE_PROJECT_DIR/x)',
      // The text of the substitution starts with the backslashes.
      'echo $(\\\\$CLAUDE_PROJECT_DIR/x)',
      // An escaped placeholder does not hide an unescaped one.
      'echo \\$CLAUDE_PROJECT_DIR $CLAUDE_PROJECT_DIR',
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('reports an escaped braced placeholder, which Claude Code replaces before the shell', () => {
    // With the path `a b`, the shell reads `echo \a b/x`: the backslash escapes only the `a`.
    for (const text of [`echo \\${P}/x`, `echo "$(cat \\${P}/x)"`, `echo $(cat \\${P}/x)`]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('is silent when a $$ parameter takes the $ of a bare placeholder', () => {
    // bash 5.3.9 prints `[<pid>CLAUDE_PROJECT_DIR/x]`, with a `$` or a `\` before the pid for the
    // third and fourth case. `$$` is the process ID, so the name after it is plain text.
    for (const text of [
      'echo $$CLAUDE_PROJECT_DIR/x',
      'echo $$$$CLAUDE_PROJECT_DIR/x',
      'echo \\$$$CLAUDE_PROJECT_DIR/x',
      'echo \\\\$$CLAUDE_PROJECT_DIR/x',
      'echo $(cat $$CLAUDE_PROJECT_DIR/x)',
      'echo `cat \\$$CLAUDE_PROJECT_DIR/x`',
    ]) {
      expect(run(text), text).toEqual([])
    }
  })

  it('reports a bare placeholder whose $ no $$ takes, and a braced one after $$', () => {
    // bash 5.3.9 prints `[<pid>/p/a][b/x]`, `[<pid>][/p/a][b/x]`, `[$/p/a][b/x]`, `[\$/p/a][b/x]`
    // and `[$/p/a][b/x]`. Claude Code replaces the braced form before the shell runs.
    for (const text of [
      'echo $$$CLAUDE_PROJECT_DIR/x',
      'echo $$ $CLAUDE_PROJECT_DIR/x',
      'echo \\$$CLAUDE_PROJECT_DIR/x',
      'echo \\\\\\$$CLAUDE_PROJECT_DIR/x',
      `echo $${P}/x`,
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })

  it('reports a bare placeholder in backticks after one backslash', () => {
    // bash 5.3.9 removes one backslash in backticks, so the inner `$` expands and splits.
    expect(run('echo `cat \\$CLAUDE_PROJECT_DIR/x`')).toEqual(['unquoted'])
  })

  it('reads the backslashes in backticks as bash does', () => {
    // For the first three cases, bash 5.3.9 prints `[<$CLAUDE_PROJECT_DIR/x>]`. In backticks, `\\`
    // becomes `\`, which escapes the `$`.
    for (const text of [
      'echo `cat \\\\$CLAUDE_PROJECT_DIR/x`',
      'echo "`cat \\\\$CLAUDE_PROJECT_DIR/x`"',
      'echo `cat \\\\\\$CLAUDE_PROJECT_DIR/x`',
      'echo $(echo `cat \\\\$CLAUDE_PROJECT_DIR/x`)',
      'echo "$(echo `cat \\\\$CLAUDE_PROJECT_DIR/x`)"',
    ]) {
      expect(run(text), text).toEqual([])
    }
    // bash 5.3.9 prints `[<\/p/a><b/x>]`, `[</p/a><b/x>]` or `[[</p/a><b/x>]]` when the path is
    // `/p/a b`.
    for (const text of [
      'echo `cat \\\\\\\\$CLAUDE_PROJECT_DIR/x`',
      'echo `cat $CLAUDE_PROJECT_DIR/x`',
      'echo $(echo `cat \\$CLAUDE_PROJECT_DIR/x`)',
      // Claude Code replaces the braced form before the shell runs, so no backslash protects it.
      `echo \`cat \\\\${P}/x\``,
    ]) {
      expect(run(text), text).toEqual(['unquoted'])
    }
  })
})

describe(`${name}: the handlers`, () => {
  it('is silent in exec form, where no shell reads the command', () => {
    expect(run(`${P}/a.sh`, { args: [] })).toEqual([])
    expect(run(`${P}/a.sh`, { args: [`${P}/b`] })).toEqual([])
  })

  it('reads the command as shell form when args is no array', () => {
    expect(run(`${P}/a.sh`, { args: 'x' })).toEqual(['unquoted'])
  })

  it('is silent for a PowerShell hook, which quotes in its own way', () => {
    expect(run(`& ${P}\\a.ps1`, { shell: 'powershell' })).toEqual([])
  })

  it('is silent for a handler that is no command hook, and for a command that is no string', () => {
    expect(ids({ type: 'http', url: `${P}/a`, command: `${P}/a` })).toEqual([])
    expect(ids({ type: 'prompt', prompt: P })).toEqual([])
    expect(ids({ type: 'command', command: 1 })).toEqual([])
    expect(ids({ type: 'command' })).toEqual([])
  })
})

describe(`${name}: the files`, () => {
  it('reads every settings file', () => {
    for (const file of SETTINGS) {
      expect(ids(command({ command: `${P}/a.sh` }), file), file).toEqual(['unquoted'])
      expect(ids(command({ command: `"${P}/a.sh"` }), file), file).toEqual([])
    }
  })

  it('is silent in the hooks.json of a plugin, which claude plugin validate reports', () => {
    expect(ids(command({ command: `${dir('CLAUDE_PLUGIN_ROOT')}/a.sh` }), FILES.plugin)).toEqual([])
  })

  it('reads the frontmatter of a skill and of a project subagent', () => {
    const yaml = (text: string) =>
      frontmatter(
        `PostToolUse:\n  - matcher: Write\n    hooks:\n      - type: command\n        command: ${text}\n`,
      )
    for (const file of [FILES.skill, FILES.agent]) {
      expect(markdownIds(name, yaml(`'bash ${P}/a.sh'`), file), file).toEqual(['unquoted'])
      expect(markdownIds(name, yaml(`'bash "${P}/a.sh"'`), file), file).toEqual([])
    }
  })

  it('is silent in a hidden drop-in, and in a hooks.json of a hidden folder', () => {
    expect(ids(command({ command: `${P}/a.sh` }), FILES.hidden)).toEqual([])
    expect(ids(command({ command: `${P}/a.sh` }), '/repo/.github/hooks/hooks.json')).toEqual([])
  })
})
