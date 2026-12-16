// The words of a shell line, as the hooks rules read them. The tests of `hooks-command-removed-cli-flag`
// also reach this module.
import { describe, expect, it } from 'vitest'
import {
  closingParen,
  commandsOf,
  commandWordAt,
  isAssignment,
  isClaude,
  isPrinter,
  nestsTooDeep,
  printedBy,
  scanCommands,
  sinkOf,
  statementAt,
} from '../src/shell-words.ts'

describe('commandsOf', () => {
  it('splits a line at the separators of a shell', () => {
    expect(commandsOf('a b; c | d && e & f\ng `h` (i)')).toEqual([
      ['a', 'b'],
      ['c'],
      ['d'],
      ['e'],
      ['f'],
      ['g'],
      ['h'],
      ['i'],
    ])
  })

  it('joins characters in a quote or after a backslash into one word', () => {
    expect(commandsOf(`a "b c" 'd e' f\\ g "h\\"i" 'j\\k' ""`)).toEqual([
      ['a', 'b c', 'd e', 'f g', 'h"i', 'j\\k', ''],
    ])
  })

  it('joins a line that ends in a backslash, and drops a trailing backslash', () => {
    expect(commandsOf('a \\\nb\\\r\nc')).toEqual([['a', 'bc']])
    expect(commandsOf('a b\\')).toEqual([['a', 'b']])
  })

  it('gives no command for an empty line', () => {
    expect(commandsOf('')).toEqual([])
    expect(commandsOf(' ; | ')).toEqual([])
  })
})

describe('commandWordAt', () => {
  it('skips assignments and wrappers', () => {
    expect(commandWordAt(['claude'])).toBe(0)
    expect(commandWordAt(['A=1', 'exec', 'env', 'B=2', 'command', 'nohup', 'claude', 'x'])).toBe(6)
  })

  it('reads past an absolute path to a wrapper, and keeps the plain words', () => {
    expect(commandWordAt(['/usr/bin/env', 'claude'])).toBe(1)
    expect(commandWordAt(['/bin/env', 'FOO=1', 'claude'])).toBe(2)
    expect(commandWordAt(['/usr/bin/nohup', '/usr/bin/command', 'claude'])).toBe(2)
    // Git for Windows installs `env.exe` and `nohup.exe` in `usr\bin`.
    expect(commandWordAt(['C:\\Program Files\\Git\\usr\\bin\\env.exe', 'claude'])).toBe(1)
    expect(commandWordAt(['c:/Program Files/Git/usr/bin/nohup.EXE', 'claude'])).toBe(1)
    // A UNC path starts with two backslashes. One backslash does not start a UNC path.
    expect(commandWordAt(['\\\\server\\tools\\env.exe', 'claude'])).toBe(1)
    expect(commandWordAt(['\\env', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/env'])).toBe(1)
    expect(commandWordAt(['env', 'claude'])).toBe(1)
  })

  it('does not read a path that is not a wrapper', () => {
    expect(commandWordAt(['/usr/bin/envx', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/xenv', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/env/', 'claude'])).toBe(0)
    expect(commandWordAt(['C:\\bin\\env\\', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/env.exe.sh', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/.exeenv', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/envxexe', 'claude'])).toBe(0)
    expect(commandWordAt(['/usr/bin/ENV', 'claude'])).toBe(0)
  })

  it('does not read a script of the hook that has the name of a wrapper, or a path to exec', () => {
    // bash runs the file of the hook, and never the wrapper. No `exec` program exists.
    for (const word of ['./exec', './scripts/env', 'scripts/nohup', '~/bin/env', '/bin/exec']) {
      expect(commandWordAt([word, 'claude']), word).toBe(0)
    }
    expect(commandWordAt(['$CLAUDE_PLUGIN_ROOT/hooks/env', 'claude'])).toBe(0)
    expect(commandWordAt(['$HOME/bin/command', 'claude'])).toBe(0)
    // A drive letter with no separator after it starts a relative path on Windows.
    expect(commandWordAt(['C:tools\\env', 'claude'])).toBe(0)
    // A relative path can hold a drive letter after its start.
    expect(commandWordAt(['./c:/env', 'claude'])).toBe(0)
  })

  it('gives the length when only assignments and wrappers are left', () => {
    expect(commandWordAt(['A=1', 'exec'])).toBe(2)
    expect(commandWordAt([])).toBe(0)
  })

  it('reads an assignment by its name', () => {
    expect(isAssignment('A_1=x')).toBe(true)
    expect(isAssignment('1A=x')).toBe(false)
    expect(isAssignment('--a=b')).toBe(false)
  })
})

describe('isClaude', () => {
  it('reads the last part of a path with slashes or backslashes', () => {
    expect(isClaude('claude')).toBe(true)
    expect(isClaude('/usr/local/bin/claude')).toBe(true)
    expect(isClaude('C:\\Tools\\claude.exe')).toBe(true)
    expect(isClaude('C:\\Tools\\claude')).toBe(true)
  })

  it('is false for a path that ends in a separator, which names a directory', () => {
    expect(isClaude('/usr/bin/claude/')).toBe(false)
    expect(isClaude('C:\\Tools\\claude\\')).toBe(false)
  })

  it('reads the name in lower case only, and the .exe in any case', () => {
    expect(isClaude('C:/Tools/claude.EXE')).toBe(true)
    expect(isClaude('C:/Tools/Claude.EXE')).toBe(false)
  })

  it('needs a literal dot before the exe', () => {
    expect(isClaude('claudeXexe')).toBe(false)
  })

  it('reads the part after the last separator when a path mixes `/` and `\\`', () => {
    expect(isClaude('C:/Tools\\claude.exe')).toBe(true)
    expect(isClaude('C:\\Tools/claude.exe')).toBe(true)
    expect(isClaude('C:/claude\\node.exe')).toBe(false)
    expect(isClaude('C:\\claude/node.exe')).toBe(false)
  })

  it('keeps `C:claude.exe` whole, because it has no separator', () => {
    // bash gives `C:claude.exe` for an unquoted `C:\claude.exe`.
    expect(isClaude('C:claude.exe')).toBe(false)
  })

  it('is false for a directory named claude in a path', () => {
    expect(isClaude('C:\\claude\\node.exe')).toBe(false)
  })
})

describe('sinkOf', () => {
  const sink = (line: string, index = 0) => sinkOf(scanCommands(line), index)

  it('gives stdout for a command with no redirect of standard output', () => {
    expect(sink('echo a')).toBe('stdout')
    expect(sink('echo a 2>/dev/null')).toBe('stdout')
    expect(sink('echo a 2>&1')).toBe('stdout')
    expect(sink('echo a >&1')).toBe('stdout')
  })

  it('gives stderr for a redirect to descriptor 2 or to /dev/stderr', () => {
    for (const line of [
      'echo a >&2',
      'echo a 1>&2',
      'echo a >/dev/stderr',
      'echo a > /dev/stderr',
    ]) {
      expect(sink(line), line).toBe('stderr')
    }
  })

  it('gives other for a redirect to a file or to another descriptor', () => {
    for (const line of ['echo a > f', 'echo a >f', 'echo a >> f', 'echo a 1>f', 'echo a >&3']) {
      expect(sink(line), line).toBe('other')
    }
  })

  it('gives other for a command that a pipe or a command substitution takes', () => {
    expect(sink('echo a | cat')).toBe('other')
    expect(sink('x=$(echo a)', 1)).toBe('other')
    expect(sink('echo a | cat', 1)).toBe('stdout')
  })

  it('gives other for a redirect of both streams with &>, which the scanner splits at the &', () => {
    for (const line of ['echo a &>/dev/null', 'echo a &>> f', 'echo a &> f']) {
      expect(sink(line), line).toBe('other')
    }
  })

  it(`reads a redirect before a "\${ cmd; }" word (#1093)`, () => {
    // bash 5.3.9 sends `echo` to stderr in the first line. In the second, the redirect target is
    // the empty `REPLY`, so bash fails, and `echo` writes nothing to the line. The commands of the
    // substitution come before the command, not between its parts.
    expect(sink(`echo >&2 "a \${ date; }"`, 1)).toBe('stderr')
    expect(sink(`echo x &>"\${| mktemp; }"`, 1)).toBe('other')
  })

  it('reads a redirect before a "$(...)" word or a backtick pair in double quotes (#1268)', () => {
    // bash 5.3.9 sends `echo` to stderr. The commands of the substitution come before the command.
    expect(sink('echo >&2 "a $(date)"', 1)).toBe('stderr')
    expect(sink('echo >&2 "a `date`"', 1)).toBe('stderr')
  })

  it(`reads only a redirect operator before an & as a redirect (#1093)`, () => {
    // bash 5.3.9 prints `x >` and `b` for the first line: `\>` is text, and `&` ends the command.
    // So the pipe takes no output of `printf`. For the second line it prints `Y`: a backslash and
    // a new line join `>` and `&2`, so the pipe after the command takes the output of `printf`.
    expect(sink(`echo "\${| printf x; }" \\>& echo b | cat`, 0)).toBe('stdout')
    expect(sink(`echo "\${| printf x; }" >\\\n&2 | cat`, 0)).toBe('other')
  })

  it('reads the command at the index', () => {
    expect(sink('echo a >&2; echo b', 2)).toBe('stdout')
    expect(sink('echo a; echo b >&2', 1)).toBe('stderr')
  })
})

describe('printedBy', () => {
  const printed = (line: string) => printedBy(scanCommands(line))

  it('gives the JSON object of an argument, and the text of any other print', () => {
    expect(printed(`echo '{"a": 1}'`)).toEqual([{ json: { a: 1 }, text: '{"a": 1}' }])
    expect(printed('echo -n a b')).toEqual([{ json: undefined, text: 'a b' }])
    expect(printed(`printf '%s' '{"a":1}'`)).toEqual([{ json: { a: 1 }, text: '{"a":1}' }])
  })

  it('gives one item for each object, and nothing for a command that is not a printer', () => {
    expect(printed(`echo '{"a":1}' '{"b":2}'; ls`).map(({ json }) => json)).toEqual([
      { a: 1 },
      { b: 2 },
    ])
    expect(printed('ls; cat a')).toEqual([])
  })

  it('gives nothing for a print to stderr or a file, and drops the redirect from the text', () => {
    expect(printed('echo a >&2')).toEqual([])
    expect(printed('echo a > f')).toEqual([])
    expect(printed('echo a 2> f')).toEqual([{ json: undefined, text: 'a' }])
    expect(printed('echo a 2>/dev/null')).toEqual([{ json: undefined, text: 'a' }])
    expect(printed('echo a 2>/dev/null b')).toEqual([{ json: undefined, text: 'a b' }])
  })

  it('does not take text that fails to parse, or that is not an object, for JSON', () => {
    expect(printed(`echo '{x'`)).toEqual([{ json: undefined, text: '{x' }])
    expect(printed(`echo '[1]'`)).toEqual([{ json: undefined, text: '[1]' }])
  })

  it('reads a printer after a word that starts a branch of a block', () => {
    for (const line of [
      `if x; then echo '{"a":1}'; fi`,
      `if x; then :; else echo '{"a":1}'; fi`,
      `for i in 1; do echo '{"a":1}'; done`,
      `x || { echo '{"a":1}'; }`,
      `! echo '{"a":1}'`,
    ]) {
      expect(
        printed(line).map(({ json }) => json),
        line,
      ).toEqual([{ a: 1 }])
    }
  })

  it('drops a \\n at the end of the format of printf, and not of echo', () => {
    expect(printed(`printf '{"a":1}\\n'`).map(({ json }) => json)).toEqual([{ a: 1 }])
    expect(printed(`printf '{"a":1}\\n\\n'`).map(({ json }) => json)).toEqual([{ a: 1 }])
    expect(printed(`echo '{"a":1}\\n'`).map(({ json }) => json)).toEqual([undefined])
  })

  it('reads the JSON of a printf format in double quotes, and a \\n at its end', () => {
    expect(printed('printf "{\\"a\\":1}\\n"').map(({ json }) => json)).toEqual([{ a: 1 }])
  })

  it('keeps a printer that a later redirect-only command does not take', () => {
    for (const line of [`echo '{"a":1}' && >f`, `echo '{"a":1}'; >f`, `echo '{"a":1}'\n>f`]) {
      expect(
        printed(line).map(({ json }) => json),
        line,
      ).toEqual([{ a: 1 }])
    }
    expect(printed(`echo '{"a":1}' &>f`)).toEqual([])
  })

  it('takes the text of a printer after a word that starts a branch', () => {
    expect(printed('if x; then echo a; fi')).toEqual([{ json: undefined, text: 'a' }])
  })

  it('tells a printer by the command word', () => {
    expect(isPrinter(['A=1', 'echo', 'a'])).toBe(true)
    expect(isPrinter(['/bin/echo'])).toBe(true)
    expect(isPrinter(['cat'])).toBe(false)
    expect(isPrinter([])).toBe(false)
  })
})

describe('statementAt', () => {
  it('skips assignments, wrappers and the words that start a branch of a block', () => {
    expect(statementAt(['exit', '2'])).toBe(0)
    expect(statementAt(['then', 'exit', '2'])).toBe(1)
    expect(statementAt(['{', 'A=1', 'exec', 'exit'])).toBe(3)
    expect(statementAt(['else', '!', 'echo'])).toBe(2)
    expect(statementAt([])).toBe(0)
    expect(statementAt(['then'])).toBe(1)
  })
})

describe('scanCommands', () => {
  const streams = (line: string) =>
    scanCommands(line).map(({ words, stdout }) => `${words.join(' ')}:${stdout ? 'out' : 'taken'}`)

  it('marks a command that a lone & ended the command before', () => {
    const ampAfter = (line: string) => scanCommands(line).map(({ afterAmp }) => afterAmp === true)
    expect(ampAfter('a & b')).toEqual([false, true])
    expect(ampAfter('a &b; c')).toEqual([false, true, false])
    expect(ampAfter('a && b')).toEqual([false, false])
    expect(ampAfter('a; >f')).toEqual([false, false])
  })

  it('keeps the backslash in double quotes, but before $, a backtick, a quote and a backslash', () => {
    expect(commandsOf('echo "a\\nb" "c\\$d" "e\\"f" "g\\\\h" i\\nj')).toEqual([
      ['echo', 'a\\nb', 'c$d', 'e"f', 'g\\h', 'inj'],
    ])
  })

  it('skips a comment to the end of its line, whatever quote it holds', () => {
    expect(commandsOf("echo a # it's here\nrm -rf x")).toEqual([
      ['echo', 'a'],
      ['rm', '-rf', 'x'],
    ])
    expect(commandsOf('echo a # say "hi\nrm x')).toEqual([
      ['echo', 'a'],
      ['rm', 'x'],
    ])
    expect(commandsOf('echo a # a `b\nrm x')).toEqual([
      ['echo', 'a'],
      ['rm', 'x'],
    ])
    expect(commandsOf('# only a comment')).toEqual([])
    expect(commandsOf('a;# c ; d\nb\r\nc')).toEqual([['a'], ['b'], ['c']])
    expect(commandsOf('a # b\\\nc')).toEqual([['a'], ['c']])
  })

  it('ends a comment in backticks at the closing backtick', () => {
    // Bash reads the body of a backtick pair first, so a comment in it ends there.
    expect(commandsOf('echo `echo a # b`; rm -rf x')).toEqual([
      ['echo'],
      ['echo', 'a'],
      ['rm', '-rf', 'x'],
    ])
    expect(commandsOf("echo `# it's`; rm y")).toEqual([['echo'], ['rm', 'y']])
  })

  it('skips a comment in a command substitution in double quotes', () => {
    expect(commandsOf(`echo "$(echo a # it's\n)"; rm z`)).toEqual([
      ['echo', 'a'],
      ['echo', `$(echo a # it's\n)`],
      ['rm', 'z'],
    ])
    expect(commandsOf('echo "$(echo a # )\n)"\nrm w')).toEqual([
      ['echo', 'a'],
      ['echo', '$(echo a # )\n)'],
      ['rm', 'w'],
    ])
    // A `$(` with no `)` gives no commands. bash refuses the line.
    expect(commandsOf('echo "$(a$#)" "$(a #b')).toEqual([['a$#'], ['echo', '$(a$#)', '$(a #b']])
    expect(commandsOf(`echo "$(# it's\n)" "$(a;# '\n)" "$(b|# '\n)" "$(c&# '\n)"; rm z`)).toEqual([
      ['a'],
      ['b'],
      ['c'],
      ['echo', `$(# it's\n)`, `$(a;# '\n)`, `$(b|# '\n)`, `$(c&# '\n)`],
      ['rm', 'z'],
    ])
  })

  it('reads a # right after a substitution as part of the word', () => {
    expect(commandsOf('echo $(date)#x; rm -rf y')).toEqual([
      ['echo', '$'],
      ['date'],
      ['#x'],
      ['rm', '-rf', 'y'],
    ])
    expect(commandsOf('echo `date`#x; rm -rf y')).toEqual([
      ['echo'],
      ['date'],
      ['#x'],
      ['rm', '-rf', 'y'],
    ])
    expect(commandsOf('echo "$(echo $(date)#x)"; rm -rf y')).toEqual([
      ['echo', '$'],
      ['date'],
      ['#x'],
      ['echo', '$(echo $(date)#x)'],
      ['rm', '-rf', 'y'],
    ])
    // A `)` that closes a subshell ends a word, so a `#` after it starts a comment.
    expect(commandsOf('(a)#b\nc')).toEqual([['a'], ['c']])
    expect(commandsOf('echo $(date) #x; rm -rf y\nc')).toEqual([['echo', '$'], ['date'], ['c']])
  })

  it('reads a # as a comment only where a word starts, and outside quotes', () => {
    expect(commandsOf('echo a#b "# c" \'# d\' \\# e ""#f')).toEqual([
      ['echo', 'a#b', '# c', '# d', '#', 'e', '#f'],
    ])
    expect(commandsOf(`echo $# \${#x} "\${#y}" $(echo #z\nb)`)).toEqual([
      ['echo', '$#', `\${#x}`, `\${#y}`, '$'],
      ['echo'],
      ['b'],
    ])
  })

  it(`reads no comment in a \${...} expansion`, () => {
    // In a command substitution in double quotes.
    expect(commandsOf(`x="$(echo \${1% #*})" && rm -rf $TARGET`)).toEqual([
      ['echo', `\${1% #*}`],
      [`x=$(echo \${1% #*})`],
      ['rm', '-rf', '$TARGET'],
    ])
    // Out of quotes, the expansion is one word, with its spaces and operators.
    expect(commandsOf(`echo \${1% #*}; rm -rf $T`)).toEqual([
      ['echo', `\${1% #*}`],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf(`echo \${@:-\${@} #*} \${x:-a;b|c&d}; rm -rf $T`)).toEqual([
      ['echo', `\${@:-\${@} #*}`, `\${x:-a;b|c&d}`],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf(`echo \${x/>#/y}; rm -rf $T`)).toEqual([
      ['echo', `\${x/>#/y}`],
      ['rm', '-rf', '$T'],
    ])
    // A tab in the expansion is plain text, as a space is.
    expect(commandsOf(`echo \${x:-a\tb}; rm -rf $T`)).toEqual([
      ['echo', `\${x:-a\tb}`],
      ['rm', '-rf', '$T'],
    ])
  })

  it(`reads the commands of a substitution in a \${...} expansion`, () => {
    expect(commandsOf(`echo \${x:-$(rm -rf $T)} a`)).toEqual([
      ['echo', `\${x:-$`],
      ['rm', '-rf', '$T'],
      ['}', 'a'],
    ])
    expect(commandsOf(`echo \${x:-\`rm -rf $T\`} a`)).toEqual([
      ['echo', `\${x:-`],
      ['rm', '-rf', '$T'],
      ['}', 'a'],
    ])
    // The `)` of a `case` pattern does not end the substitution. bash runs `rm`.
    expect(commandsOf(`echo \${x:-$(case a in a) rm -rf $T;; esac)}`)).toEqual([
      ['echo', `\${x:-$`],
      ['case', 'a', 'in', 'a'],
      ['rm', '-rf', '$T'],
      ['esac'],
      ['}'],
    ])
    expect(commandsOf(`echo \${x:-\`case a in a) rm -rf $T;; esac\`}`)).toEqual([
      ['echo', `\${x:-`],
      ['case', 'a', 'in', 'a'],
      ['rm', '-rf', '$T'],
      ['esac'],
      ['}'],
    ])
    // A `)` with no `(` before it leaves no expansion open.
    expect(commandsOf(`a) \${x} #y; b`)).toEqual([['a'], [`\${x}`]])
  })

  it(`reads a parenthesis in a \${...} expansion as plain text`, () => {
    // bash prints `a(b` and `a)b`, then runs the next command.
    expect(commandsOf(`echo \${x:-a(b} \${x:-a)b}; rm -rf $T`)).toEqual([
      ['echo', `\${x:-a(b}`, `\${x:-a)b}`],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf(`: $(echo \${x//(/_}); rm -rf $T`)).toEqual([
      [':', '$'],
      ['echo', `\${x//(/_}`],
      ['rm', '-rf', '$T'],
    ])
  })

  it('opens no expansion at a { after $$', () => {
    // bash prints the process id and `{a`, then runs the next command.
    expect(commandsOf('echo $${a; rm -rf $T')).toEqual([
      ['echo', '$${a'],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf(`echo "$(echo $\${a # ')\n)"; rm -rf $T`)).toEqual([
      ['echo', '$${a'],
      ['echo', `$(echo $\${a # ')\n)`],
      ['rm', '-rf', '$T'],
    ])
  })

  it('reads the commands of a bash 5.3 substitution in braces', () => {
    // bash 5.3 runs the commands after `${` and a blank or a `|`.
    expect(commandsOf(`echo \${ rm -rf $T; }`)).toEqual([['echo', '${', 'rm', '-rf', '$T'], ['}']])
    expect(commandsOf(`echo \${| rm -rf $T; }`)).toEqual([
      ['echo', '${'],
      ['rm', '-rf', '$T'],
      ['}'],
    ])
    expect(commandsOf(`echo \${\nrm -rf $T\n}`)).toEqual([
      ['echo', '${'],
      ['rm', '-rf', '$T'],
      ['}'],
    ])
    // A `#` after a blank in it starts a comment.
    for (const blank of [' ', '\n', '\t']) {
      expect(commandsOf(`x="$(echo \${${blank}a # it's\n})"; rm -rf $T`)).toEqual([
        ...(blank === '\n' ? [['echo', '${'], ['a']] : [['echo', '${', 'a']]),
        ['}'],
        [`x=$(echo \${${blank}a # it's\n})`],
        ['rm', '-rf', '$T'],
      ])
    }
  })

  it(`reads a bash 5.3 substitution in braces in double quotes as one word, with its commands (#1093)`, () => {
    // bash 5.3.9 prints `[a][b]` for `p "${ echo "a"; }" b`, and `[a b]` for the second line.
    // The quotes in the substitution are a new level. The commands in it come first.
    expect(commandsOf(`echo "\${ echo "a"; }" b`)).toEqual([
      ['echo', 'a'],
      ['echo', `\${ echo "a"; }`, 'b'],
    ])
    expect(commandsOf(`echo "\${ echo "a" "b"; }"`)).toEqual([
      ['echo', 'a', 'b'],
      ['echo', `\${ echo "a" "b"; }`],
    ])
    // bash 5.3.9 takes the output of `${ cmd; }`. The output of `${| cmd; }` goes to the output of
    // the line, unless a substitution around it takes it.
    expect(streams(`echo "\${ rm -rf "$T"; }" "\${| echo a; }" x`)).toEqual([
      'rm -rf $T:taken',
      'echo a:out',
      `echo \${ rm -rf "$T"; } \${| echo a; } x:out`,
    ])
    expect(streams(`echo $(echo "\${| echo a; }")`)).toEqual([
      'echo $:out',
      'echo a:taken',
      `echo \${| echo a; }:taken`,
    ])
    // bash 5.3.9 gives the output of `${| cmd; }` to backticks around it, and to a pipe after the
    // command. A pipe in it takes the output of `echo a`, and `cat` writes to the line.
    expect(streams(`echo \`echo "\${| echo a; }"\``)).toEqual([
      'echo:out',
      'echo a:taken',
      `echo \${| echo a; }:taken`,
    ])
    expect(streams(`echo "\${| echo a; }" | sed s/a/b/`)).toEqual([
      'echo a:taken',
      `echo \${| echo a; }:taken`,
      'sed s/a/b/:out',
    ])
    expect(streams(`echo "\${| echo a | cat; }"`)).toEqual([
      'echo a:taken',
      'cat:out',
      `echo \${| echo a | cat; }:out`,
    ])
    // With no `}`, the word and the commands go to the end of the line. bash refuses the line.
    expect(commandsOf(`echo "\${ rm -rf $T`)).toEqual([
      ['rm', '-rf', '$T'],
      ['echo', `\${ rm -rf $T`],
    ])
  })

  it('reads a command substitution in double quotes as one word, with its commands (#1268)', () => {
    // bash 5.3.9 runs `rm` in each form, and takes its output. The commands in it come first.
    expect(streams('echo "$(rm -rf $T)" b')).toEqual(['rm -rf $T:taken', 'echo $(rm -rf $T) b:out'])
    expect(streams('echo "a `rm -rf $T` c" b')).toEqual([
      'rm -rf $T:taken',
      'echo a `rm -rf $T` c b:out',
    ])
    expect(streams(`x="\${y:-$(rm -rf $T)}" w`)).toEqual([
      'rm -rf $T:taken',
      `x=\${y:-$(rm -rf $T)} w:out`,
    ])
    // The commands of two substitutions keep their order, before the command of the word.
    expect(commandsOf('echo "$(a)" "`b`"; c')).toEqual([
      ['a'],
      ['b'],
      ['echo', '$(a)', '`b`'],
      ['c'],
    ])
    // A pipe after the command takes no output of the substitution.
    expect(streams('echo "$(date)" | cat')).toEqual(['date:taken', 'echo $(date):taken', 'cat:out'])
  })

  it(`reads the commands of a "$(...)" in a "\${ cmd; }", and of a "\${ cmd; }" in a "$(...)" (#1268)`, () => {
    // bash 5.3.9 runs `rm` in each line. The inner commands come first.
    expect(commandsOf(`echo "\${ echo "$(rm -rf $T)"; }" b`)).toEqual([
      ['rm', '-rf', '$T'],
      ['echo', '$(rm -rf $T)'],
      ['echo', `\${ echo "$(rm -rf $T)"; }`, 'b'],
    ])
    expect(commandsOf(`echo "$(echo "\${ rm -rf $T; }")" b`)).toEqual([
      ['rm', '-rf', '$T'],
      ['echo', `\${ rm -rf $T; }`],
      ['echo', `$(echo "\${ rm -rf $T; }")`, 'b'],
    ])
    // The output of `${| cmd; }` in a `$(...)` goes to the substitution, and not to the line.
    expect(streams(`echo "$(echo "\${| echo a; }")"`)).toEqual([
      'echo a:taken',
      `echo \${| echo a; }:taken`,
      `echo $(echo "\${| echo a; }"):out`,
    ])
  })

  it('removes the escape backslashes of a backtick pair in double quotes (#1268)', () => {
    // bash 5.3.9 prints `<[a b]>` for `p \"$X\"` and `<[a][b]>` for `p \$X`, with `X='a b'`. It
    // prints `<[$X]>` for `p \\$X`, and `<[x]>` for `p \x`.
    expect(commandsOf('echo "<`p \\"$X\\"`>"')).toEqual([
      ['p', '$X'],
      ['echo', '<`p \\"$X\\"`>'],
    ])
    expect(commandsOf('echo "<`p \\$X`>"')).toEqual([
      ['p', '$X'],
      ['echo', '<`p \\$X`>'],
    ])
    expect(commandsOf('echo "<`p \\\\$X \\x`>"')).toEqual([
      ['p', '$X', 'x'],
      ['echo', '<`p \\\\$X \\x`>'],
    ])
    // bash 5.3.9 prints `[x]` for `p \\x`, and `[a b]` for `p \$'a b'` and for `p a\ b`. The
    // reader removes only the four escapes, so the inner text keeps `\x`, `$'a b'` and `\ `.
    expect(commandsOf('echo "`p \\\\x`"')).toEqual([
      ['p', 'x'],
      ['echo', '`p \\\\x`'],
    ])
    expect(commandsOf('echo "`p \\$\'a b\'`"')).toEqual([
      ['p', 'a b'],
      ['echo', "`p \\$'a b'`"],
    ])
    expect(commandsOf('echo "`p a\\ b`"')).toEqual([
      ['p', 'a b'],
      ['echo', '`p a\\ b`'],
    ])
  })

  it('opens no substitution at a ( or a { after $$ in double quotes (#1268)', () => {
    // bash 5.3.9 prints `[<pid>(echo a)]` and `[<pid>{ echo b; }]`: `$$` is a parameter.
    expect(commandsOf('echo "$$(echo a)"')).toEqual([['echo', '$$(echo a)']])
    expect(commandsOf('echo "$${ echo b; }"')).toEqual([['echo', '$${ echo b; }']])
    // bash 5.3.9 prints `[<pid>c]`, `[<pid>d]` and `[$e]`. A `$` after `$$` or after `\$` starts
    // a substitution.
    expect(commandsOf('echo "$$$(echo c)"')).toEqual([
      ['echo', 'c'],
      ['echo', '$$$(echo c)'],
    ])
    expect(commandsOf('echo "$$`echo d`"')).toEqual([
      ['echo', 'd'],
      ['echo', '$$`echo d`'],
    ])
    expect(commandsOf('echo "\\$$(echo e)"')).toEqual([
      ['echo', 'e'],
      ['echo', '$$(echo e)'],
    ])
  })

  it('gives no commands for a "$(" or a backtick in double quotes that does not close (#1268)', () => {
    // bash 5.3.9 refuses each line ("unexpected EOF"), and runs no part of it.
    expect(commandsOf('echo "$(rm -rf $T')).toEqual([['echo', '$(rm -rf $T']])
    expect(commandsOf('echo "`rm -rf $T')).toEqual([['echo', '`rm -rf $T']])
  })

  it('gives no commands for the text of an arithmetic expansion in double quotes (#1268)', () => {
    // bash 5.3.9 prints `avg 2` with `total=6 count=3`, and runs no `total/count` command.
    expect(commandsOf('echo "avg $((total/count))"')).toEqual([['echo', 'avg $((total/count))']])
    expect(commandsOf('echo "$((1)) $(date)"')).toEqual([['date'], ['echo', '$((1)) $(date)']])
    // bash 5.3.9 prints `2`: it runs each substitution in the text. It prints `4` for the
    // backtick pair, `3` for `${ cmd; }` and `6` for the nested expansion.
    expect(commandsOf('echo "$(( $(echo 1) + 1 ))"')).toEqual([
      ['echo', '1'],
      ['echo', '$(( $(echo 1) + 1 ))'],
    ])
    expect(commandsOf('echo "$(( `echo 2` * 2 ))"')).toEqual([
      ['echo', '2'],
      ['echo', '$(( `echo 2` * 2 ))'],
    ])
    expect(commandsOf(`echo "$(( \${ echo 3; } ))"`)).toEqual([
      ['echo', '3'],
      ['echo', `$(( \${ echo 3; } ))`],
    ])
    expect(commandsOf('echo "$(( $(echo 1) + $((2 + $(echo 3))) ))"')).toEqual([
      ['echo', '1'],
      ['echo', '3'],
      ['echo', '$(( $(echo 1) + $((2 + $(echo 3))) ))'],
    ])
    // bash 5.3.9 prints `a`. A `(` that is not the second `(` of `$((` starts no arithmetic, also
    // when its `)` is the one before the last one.
    expect(commandsOf('echo "$(echo a; x=(b))"')).toEqual([
      ['echo', 'a'],
      ['x='],
      ['b'],
      ['echo', '$(echo a; x=(b))'],
    ])
    // bash 5.3.9 prints `hi`: the inner `)` is not the one before the last `)`, so the text is a
    // command substitution that holds a subshell.
    expect(commandsOf('echo "$((echo hi) )"')).toEqual([
      ['echo', 'hi'],
      ['echo', '$((echo hi) )'],
    ])
  })

  it('reads a substitution in double quotes with many commands (#1268)', () => {
    // A spread of 200000 commands into `splice` overflows the call stack.
    expect(commandsOf(`echo "$(${':;'.repeat(200_000)})"`)).toHaveLength(200_001)
    expect(commandsOf(`echo "\${| ${':;'.repeat(200_000)} }"`)).toHaveLength(200_001)
  })

  it(`reads a case pattern } in a "\${ cmd; }" substitution (#1270)`, () => {
    // bash 5.3.9 runs `rm` when `}` is the subject of the command that holds the `}` pattern. A
    // `}` pattern after `;;` does not end the substitution, also in a nested `case` command.
    expect(commandsOf(`echo "\${ case a in a) echo x;; }) rm -rf $T;; esac; }" b`)).toEqual([
      ['case', 'a', 'in', 'a'],
      ['echo', 'x'],
      ['}'],
      ['rm', '-rf', '$T'],
      ['esac'],
      ['echo', `\${ case a in a) echo x;; }) rm -rf $T;; esac; }`, 'b'],
    ])
    expect(
      commandsOf(`echo "\${ case a in a) case b in b) :;; }) rm -rf $T;; esac;; esac; }" b`),
    ).toEqual([
      ['case', 'a', 'in', 'a'],
      ['case', 'b', 'in', 'b'],
      [':'],
      ['}'],
      ['rm', '-rf', '$T'],
      ['esac'],
      ['esac'],
      ['echo', `\${ case a in a) case b in b) :;; }) rm -rf $T;; esac;; esac; }`, 'b'],
    ])
  })

  it(`takes the rest of the line as one word past 101 levels of "\${ cmd; }"`, () => {
    // `closingBrace` stops at level 102 (`MAX_NESTING`). The reader then gives no inner command.
    const text = `echo ${'"${ echo '.repeat(102)}x${'; }"'.repeat(102)} b`
    expect(commandsOf(text)).toEqual([['echo', text.slice('echo "'.length)]])
  })

  it(`reads an ANSI-C quote, where a backslash escapes the next character (#1151)`, () => {
    // bash 5.3.9 prints `[a'b }]`, then runs `rm`.
    expect(commandsOf(`echo $'a\\'b }'; rm -rf $d`)).toEqual([
      ['echo', "a'b }"],
      ['rm', '-rf', '$d'],
    ])
    // bash 5.3.9 prints `[q"q][s\\s][x?y]`. The reader keeps the backslash of another escape,
    // such as `\\n`, and does not decode it.
    expect(commandsOf(`echo $'q\\"q' $'s\\\\s' $'x\\?y' $'a\\nb'`)).toEqual([
      ['echo', 'q"q', 's\\s', 'x?y', 'a\\nb'],
    ])
    // In double quotes, `$'` is plain text: bash 5.3.9 prints `[$'a']`. After `$$`, the `'` starts
    // a plain single quote.
    expect(commandsOf(`echo "$'a'" $$'b\\'`)).toEqual([['echo', "$'a'", '$$b\\']])
    // With no `'` to end it, the quote goes to the end of the line.
    expect(commandsOf(`echo $'a\\'; rm x`)).toEqual([['echo', "a'; rm x"]])
  })

  it(`reads a quote in a \${...} expansion in double quotes (#1269)`, () => {
    // With `d='a b'` and `extquote` on, bash 5.3.9 prints `['']`, then `[a][b]`. The `'` pair in
    // the expansion holds the `"`. So the `"` after the `}` ends the double quote.
    expect(commandsOf(`echo "\${x:-'"'}" $d; rm x`)).toEqual([
      ['echo', `\${x:-'"'}`, '$d'],
      ['rm', 'x'],
    ])
    // The pair holds a `}`: bash prints `['}']`. A backslash in it is text: bash prints `['a\']`.
    // In a nested expansion, the pair holds the `"` too: bash prints `['']`.
    expect(commandsOf(`echo "\${x:-'}'}" $d`)).toEqual([['echo', `\${x:-'}'}`, '$d']])
    expect(commandsOf(`echo "\${x:-'a\\'}" $d`)).toEqual([['echo', `\${x:-'a\\'}`, '$d']])
    expect(commandsOf(`echo "\${x:-\${y:-'"'}}" $d`)).toEqual([['echo', `\${x:-\${y:-'"'}}`, '$d']])
    // An ANSI-C quote is a quote too: bash prints `[}]`.
    expect(commandsOf(`echo "\${x:-$'}'}" $d`)).toEqual([['echo', `\${x:-$'}'}`, '$d']])
    // A `"` in the expansion opens a new quote. There, a `'` is text: bash prints `[a b]` and `[']`.
    expect(commandsOf(`echo "\${x:-"a b"}" "\${x:-"'"}" $d`)).toEqual([
      ['echo', `\${x:-a b}`, `\${x:-'}`, '$d'],
    ])
    // Two levels of a new quote: bash prints `[a b]`, then `[a][b]`. In the inner quote, a `'` is
    // text: bash prints `[']`, then `[a][b]`.
    expect(commandsOf(`echo "\${x:-"\${y:-"a b"}"}" "\${x:-"\${y:-"'"}"}" $d`)).toEqual([
      ['echo', `\${x:-\${y:-a b}}`, `\${x:-\${y:-'}}`, '$d'],
    ])
    // After a new quote ends, the expansion holds quotes again: bash prints `[a'']`. A `}` out of an
    // expansion is text: bash prints `[}]`, then `['']`.
    expect(commandsOf(`echo "\${x:-"a"'"'}" $d`)).toEqual([['echo', `\${x:-a'"'}`, '$d']])
    expect(commandsOf(`echo "}" "\${x:-'"'}" $d`)).toEqual([['echo', '}', `\${x:-'"'}`, '$d']])
    // `$$` is the process ID, so `'a\'` is a plain quote: bash prints `[63734'a\']`.
    expect(commandsOf(`echo "\${x:-$$'a\\'}" $d`)).toEqual([['echo', `\${x:-$$'a\\'}`, '$d']])
    // Out of an expansion, a `'` is text: bash prints `[']`.
    expect(commandsOf(`echo "$x'" $d`)).toEqual([['echo', "$x'", '$d']])
    // In a substitution in the quote, the pair holds the `"` too: bash prints `[[''][a][b]]`.
    expect(commandsOf(`echo "\${ echo "\${x:-'"'}" $d; }" b`)).toEqual([
      ['echo', `\${x:-'"'}`, '$d'],
      ['echo', `\${ echo "\${x:-'"'}" $d; }`, 'b'],
    ])
  })

  it(`ends an ANSI-C quote in a "\${...}" at its own quote, also when bash refuses the word (#1269)`, () => {
    // bash 5.3.9 prints "bad substitution: no closing `}' in "${x:-"}"" for the first line, and
    // the same with `'` for the second. It reads the word to the `'` of the quote, and refuses it
    // only when it expands it. On the next line, bash runs `rm`.
    expect(commandsOf(`echo "\${x:-$'"'}" $d; rm x\nrm y`)).toEqual([
      ['echo', `\${x:-$'"'}`, '$d'],
      ['rm', 'x'],
      ['rm', 'y'],
    ])
    expect(commandsOf(`echo "\${x:-$'\\''}" $d; rm x`)).toEqual([
      ['echo', `\${x:-$'\\''}`, '$d'],
      ['rm', 'x'],
    ])
    // After a pattern operator, bash accepts the word: with `x=q`, it prints `[q]`, then `[x]`.
    expect(commandsOf(`echo "\${x#$'"'}"; rm x`)).toEqual([
      ['echo', `\${x#$'"'}`],
      ['rm', 'x'],
    ])
    // `$$` is the process ID, so `'a"'` is a plain quote: bash prints `[63734'a']`, then `[x]`.
    expect(commandsOf(`echo "\${x:-$$'a"'}"; rm x`)).toEqual([
      ['echo', `\${x:-$$'a"'}`],
      ['rm', 'x'],
    ])
  })

  it(`takes the rest of the text as one word for a quote with no end in a "\${...}" (#1269)`, () => {
    // bash 5.3.9 runs no part of the text: "unexpected EOF while looking for matching `''".
    expect(commandsOf(`echo "\${x:-'a}" $d`)).toEqual([['echo', `\${x:-'a}" $d`]])
    expect(commandsOf(`echo "\${x:-$'a}" $d\nrm x`)).toEqual([['echo', `\${x:-$'a}" $d\nrm x`]])
  })

  it(`ends a \${...} expansion at a new line when the next line has no }`, () => {
    // bash reads the body of a quoted here-document as text, then runs `rm`. The reader does not
    // know a here-document. Out of one, bash refuses a `${` with no `}`.
    expect(commandsOf("cat <<'E'\n${x\nE\nrm -rf $T")).toEqual([
      ['cat', '<<E'],
      ['${x'],
      ['E'],
      ['rm', '-rf', '$T'],
    ])
    // bash 5.3 prints `${x`, then runs `rm` and `echo`. A `}` two lines after the `${` does
    // not keep the new line in the expansion.
    expect(commandsOf(`cat <<'E'\n\${x\nE\nrm -rf $T; echo \${y}`)).toEqual([
      ['cat', '<<E'],
      [`\${x`],
      ['E'],
      ['rm', '-rf', '$T'],
      ['echo', `\${y}`],
    ])
    // A `}` before the `${` does not keep it either.
    expect(commandsOf(`echo \${y}; cat <<'E'\n\${x\nE\nrm -rf $T`)).toEqual([
      ['echo', `\${y}`],
      ['cat', '<<E'],
      [`\${x`],
      ['E'],
      ['rm', '-rf', '$T'],
    ])
  })

  it(`reads a parenthesis in a \${...} expansion in a substitution as plain text`, () => {
    // bash 5.3 prints `( #a)`, then `after`. The `#` is in the expansion.
    expect(commandsOf(`echo "$(echo \${x:-( #a)})"; echo after`)).toEqual([
      ['echo', `\${x:-( #a)}`],
      ['echo', `$(echo \${x:-( #a)})`],
      ['echo', 'after'],
    ])
    // A lone parenthesis in the expansion does not change the level. bash 5.3 prints `(` or
    // `)`, then `RAN`.
    expect(commandsOf(`echo "$(echo \${a:-(})"; echo RAN`)).toEqual([
      ['echo', `\${a:-(}`],
      ['echo', `$(echo \${a:-(})`],
      ['echo', 'RAN'],
    ])
    expect(commandsOf(`echo "$(echo \${a:-(} #c"\n)"; echo RAN`)).toEqual([
      ['echo', `\${a:-(}`],
      ['echo', `$(echo \${a:-(} #c"\n)`],
      ['echo', 'RAN'],
    ])
    expect(commandsOf(`echo "$(echo \${a:-)} #c"\n)"; echo RAN`)).toEqual([
      ['echo', `\${a:-)}`],
      ['echo', `$(echo \${a:-)} #c"\n)`],
      ['echo', 'RAN'],
    ])
  })

  it(`reads a process substitution in a \${...} expansion as a new level`, () => {
    // bash 5.3 prints `/dev/fd/63`, then `RAN`. `#x ")` is a comment.
    for (const operator of ['<', '>']) {
      expect(commandsOf(`echo "$(echo \${a:-${operator}(true #x ")\n)})"; echo RAN`)).toEqual([
        ['echo', `\${a:-${operator}`],
        ['true'],
        ['}'],
        ['echo', `$(echo \${a:-${operator}(true #x ")\n)})`],
        ['echo', 'RAN'],
      ])
    }
    // bash 5.3 prints `/dev/fd/63 #y`, then `RAN`. The `}` in the process substitution does not
    // end the expansion.
    expect(commandsOf(`echo \${a:-<(echo }) #y}; echo RAN`)).toEqual([
      ['echo', `\${a:-<`],
      ['echo', '}'],
      [' #y}'],
      ['echo', 'RAN'],
    ])
  })

  it(`reads no comment in a nested \${...} expansion in a substitution`, () => {
    expect(commandsOf(`x="$(echo \${@:-\${@} #*})" && rm -rf $T`)).toEqual([
      ['echo', `\${@:-\${@} #*}`],
      [`x=$(echo \${@:-\${@} #*})`],
      ['rm', '-rf', '$T'],
    ])
  })

  it(`keeps the \${...} count of each substitution level apart`, () => {
    // bash 5.3 prints `} #`, then `SECOND`. The `}` in the inner substitution does not end the
    // expansion, so the `#` stays in it.
    expect(streams(`echo "$(echo \${x:-$(echo }) #})"; echo SECOND`)).toEqual([
      `echo \${x:-$:taken`,
      'echo }:taken',
      ' #}:taken',
      `echo $(echo \${x:-$(echo }) #}):out`,
      'echo SECOND:out',
    ])
    expect(streams(`echo $(echo \${x:-$(echo }) #}); echo SECOND`)).toEqual([
      'echo $:out',
      `echo \${x:-$:taken`,
      'echo }:taken',
      ' #}:taken',
      'echo SECOND:out',
    ])
    // bash 5.3 prints `} #`, then `SECOND`. A `}` in backticks does not end the expansion.
    expect(commandsOf(`echo "$(echo \${@:-\`echo }\` #})"; echo SECOND`)).toEqual([
      ['echo', `\${@:-`],
      ['echo', '}'],
      [' #}'],
      ['echo', `$(echo \${@:-\`echo }\` #})`],
      ['echo', 'SECOND'],
    ])
    // bash 5.3 prints `y`, then `hi`. In the inner substitution, the `#` starts a comment.
    expect(commandsOf(`echo "$(echo \${a:-$(true #c ')\n)y})"; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      ['y}'],
      ['echo', `$(echo \${a:-$(true #c ')\n)y})`],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-$(true #c ')\n)y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      ['y}'],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-\`true #c '\`y}; echo hi`)).toEqual([
      ['echo', `\${a:-`],
      ['true'],
      ['y}'],
      ['echo', 'hi'],
    ])
  })

  it(`goes on with a \${...} expansion after a substitution in it`, () => {
    // bash 5.3 prints `#y`, then `hi`.
    expect(streams(`echo \${a:-$(true) #y}; echo hi`)).toEqual([
      `echo \${a:-$:out`,
      'true:taken',
      ' #y}:out',
      'echo hi:out',
    ])
    expect(streams(`echo \${a:-\`true\` #y}; echo hi`)).toEqual([
      `echo \${a:-:out`,
      'true:taken',
      ' #y}:out',
      'echo hi:out',
    ])
    // In double quotes too. bash 5.3 prints `#y`, then `hi`.
    expect(commandsOf(`echo "$(echo \${a:-$(true) #y})"; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' #y}'],
      ['echo', `$(echo \${a:-$(true) #y})`],
      ['echo', 'hi'],
    ])
    // bash 5.3 prints `;x`, then `hi`. The `;` is in the expansion.
    expect(commandsOf(`echo \${a:-$(true);x}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [';x}'],
      ['echo', 'hi'],
    ])
    // The same after a backtick substitution. bash 5.3 prints `;x`, then `hi`.
    expect(commandsOf(`echo \${a:-\`true\`;x}; echo hi`)).toEqual([
      ['echo', `\${a:-`],
      ['true'],
      [';x}'],
      ['echo', 'hi'],
    ])
  })

  it(`goes on with a \${...} expansion after two or more substitutions in it`, () => {
    // bash 5.3.9 prints `#y z`. The `#` starts no comment.
    expect(commandsOf(`echo \${a:-$(true) $(false) #y} z`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' $'],
      ['false'],
      [' #y}', 'z'],
    ])
    // bash 5.3.9 prints `#y`, then `hi`.
    expect(commandsOf(`echo \${a:-$(true) $(false) $(true) #y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' $'],
      ['false'],
      [' $'],
      ['true'],
      [' #y}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 prints `/dev/fd/63 #y`, then `hi`. A process substitution after the first
    // substitution keeps the expansion open too.
    expect(commandsOf(`echo \${a:-$(true) <(false) #y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' <'],
      ['false'],
      [' #y}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 prints `) #y`, then `hi`. The `)` in the backtick pair does not end the level.
    expect(commandsOf(`echo \${a:-$(true) \`echo ")"\` #y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' '],
      ['echo', ')'],
      [' #y}'],
      ['echo', 'hi'],
    ])
  })

  it(`keeps the \${...} expansion open after a substitution and a backtick pair`, () => {
    // bash 5.3.9 prints `#y`, then `hi`.
    expect(commandsOf(`echo \${a:-$(true) \`false\` #y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' '],
      ['false'],
      [' #y}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 prints `#y`, then `hi`. The `)` in the comment of the backtick pair does not end
    // the level.
    expect(commandsOf(`echo \${a:-$(true) \`: # )\` #y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' '],
      [':'],
      [' #y}'],
      ['echo', 'hi'],
    ])
    // In double quotes, `closingParen` reads the substitution and keeps the expansion open.
    // bash 5.3.9 sets `x='#y z'`, then runs `w`.
    expect(commandsOf(`x="$(echo \${a:-$(true) $(false) #y}) z" w`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' $'],
      ['false'],
      [' #y}'],
      [`x=$(echo \${a:-$(true) $(false) #y}) z`, 'w'],
    ])
  })

  it(`keeps the \${...} expansion open after a substitution and a quote, an escape or a level`, () => {
    // bash 5.3.9 prints the last word, then `hi`, in each case. A quote, a backslash or
    // a plain parenthesis pair in the expansion does not end it.
    for (const [text, rest] of [
      [`'\`'`, ' ` #y}'],
      ['\\`', ' ` #y}'],
      [`'$('`, ' $( #y}'],
      ['")"', ' ) #y}'],
      ['\\)', ' ) #y}'],
      ['"}"', ' } #y}'],
    ]) {
      expect(commandsOf(`echo \${a:-$(true) ${text} #y}; echo hi`), text).toEqual([
        ['echo', `\${a:-$`],
        ['true'],
        [rest],
        ['echo', 'hi'],
      ])
    }
    // bash 5.3.9 prints `a(b) #y`, then `hi`.
    expect(commandsOf(`echo \${a:-$(echo a)(b) #y}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['echo', 'a'],
      ['(b) #y}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 prints `#y`, or `/dev/fd/63 #y`, then `hi`. The `)` in the comment of the
    // command or process substitution does not end it.
    for (const open of ['$', '<', '>']) {
      expect(commandsOf(`echo \${a:-$(true) ${open}(: # )\n) #y}; echo hi`), open).toEqual([
        ['echo', `\${a:-$`],
        ['true'],
        [` ${open}`],
        [':'],
        [' #y}'],
        ['echo', 'hi'],
      ])
    }
    // A single quote that does not close: bash gives a syntax error. The scan reads to the end.
    expect(commandsOf(`echo \${a:-$(true) '#y}`)).toEqual([['echo', `\${a:-$`], ['true'], [`#y}`]])
  })

  it(`keeps the \${...} expansion open after a substitution and a nested expansion`, () => {
    // bash 5.3.9 prints `) #y`, then `hi`, in each case. A `)` in or after a nested expansion is
    // text, so it does not end the outer one.
    for (const text of [`$(true) \${b:-)}`, `$(true)\${b:-)}`, `$(true) \${b} )`]) {
      expect(commandsOf(`echo \${a:-${text} #y}; echo hi`).at(-1), text).toEqual(['echo', 'hi'])
    }
  })

  it(`keeps the \${...} expansion open after a substitution in a plain parenthesis pair`, () => {
    // bash 5.3.9 and 3.2.57 print `( ) #c`, then `hi`. The `#` is in the expansion (#800).
    expect(commandsOf(`echo \${a:-$(x) ( $(y) ) $(z) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['x'],
      [' ( $'],
      ['y'],
      [' ) $'],
      ['z'],
      [' #c}'],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-( $(y) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['y'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
  })

  it(`keeps the \${...} expansion open after a substitution in nested plain parentheses`, () => {
    // bash 5.3.9 and 3.2.57 print `( ( ) ) #c`, then `hi`, in each case.
    expect(commandsOf(`echo \${a:-( ( $(true) ) $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( ( $`],
      ['true'],
      [' ) $'],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-( ( $(true) ) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( ( $`],
      ['true'],
      [' ) ) #c}'],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-( $(true) ( ) $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' ( ) $'],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
  })

  it(`ends the \${...} expansion at its } after a plain parenthesis pair`, () => {
    // bash 5.3.9 and 3.2.57 print `( )`, then `hi`. The `)` before the `}` closes the `(`.
    expect(commandsOf(`echo \${a:-( $(true) )}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' )}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `( )` only. The `#` after the `}` starts a comment.
    expect(commandsOf(`echo \${a:-( $(true) )} #c; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' )}'],
    ])
  })

  it(`reads a \`)\` that closes no plain parenthesis of a \${...} expansion as text (#842)`, () => {
    // bash 5.3.9 and 3.2.57 print `( ) ) #c`, then `hi`. The second `)` closes no plain `(`, and
    // bash reads it as text.
    expect(commandsOf(`echo \${a:-( $(true) ) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' ) ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `( ) ) ) #c`, then `hi`, and `( ) ) ) ) #c`, then `hi`.
    expect(commandsOf(`echo \${a:-( $(true) ) ) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' ) ) ) #c}'],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-( $(true) ) ) ) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' ) ) ) ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `) #c`, `) ) #c` and `) ) ) #c`, then `hi`, in each case. No
    // plain `(` comes before the substitution.
    for (const strays of [' )', ' ) )', ' ) ) )']) {
      expect(commandsOf(`echo \${a:-$(true)${strays} #c}; echo hi`)).toEqual([
        ['echo', `\${a:-$`],
        ['true'],
        [`${strays} #c}`],
        ['echo', 'hi'],
      ])
    }
    // bash 5.3.9 and 3.2.57 print `( ) ) ) #c`, then `hi`. A second substitution comes after
    // the stray `)`.
    expect(commandsOf(`echo \${a:-( $(true) ) ) $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['true'],
      [' ) ) $'],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `( ) ) ) #c`, then `hi`. The quoted `)` is in the
    // substitution.
    expect(commandsOf(`echo \${a:-( $(echo ")") ) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['echo', ')'],
      [' ) ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `case`, then `( ) ) #c`, then `hi`. The `case` word is an
    // argument, so it starts no `case` statement.
    expect(commandsOf(`echo case; echo \${a:-( $(true) ) ) #c}; echo hi`)).toEqual([
      ['echo', 'case'],
      ['echo', `\${a:-( $`],
      ['true'],
      [' ) ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `) #c`, then `hi`. The `)` of the subshell comes after the `}`.
    expect(commandsOf(`(echo \${a:-$(true) ) #c}); echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 refuse the line: no `}` ends the expansion.
    expect(commandsOf(`echo \${a:-$(true) ) #c; echo hi`)).toEqual([['echo', `\${a:-$`], ['true']])
  })

  it(`reads an ANSI-C quote in a \${...} expansion after a substitution (#1151)`, () => {
    // bash 5.3.9 prints `[')][;][echo][RAN]`, then `hi`. The ANSI-C quote holds the `)`, so the
    // expansion goes on to its `}`.
    expect(commandsOf(`p \${x:-$(true) $'\\')' ; echo RAN}; echo hi`)).toEqual([
      ['p', `\${x:-$`],
      ['true'],
      [" ') ; echo RAN}"],
      ['echo', 'hi'],
    ])
  })

  it(`keeps the result of a scan that ends at a \`)\` when a separator comes before the \`}\``, () => {
    // bash 5.3.9 and 3.2.57 run `echo RAN` in each case. Before #1151, the reader ended a single
    // quote at the `\'` of `$'\')'`, so the `)` after it ended the substitution too early. Then a
    // `}` comes after a `;`, `&&`, `|`, `&` or new line. A scan that reads each `)` as text gives
    // the expansion back there, and then the reader loses `echo RAN`. The here-document case below
    // still gives such a stray `)`.
    for (const separator of ['; ', ' && ', ' | ', ' & ', '\n']) {
      const text = `echo \${x:-$(echo $'\\')' \\'${separator}echo RAN)}; echo hi`
      const commands = commandsOf(text)
      expect(commands, text).toContainEqual(['echo', 'RAN'])
      expect(commands.at(-1), text).toEqual(['echo', 'hi'])
    }
    // bash 5.3.9 and 3.2.57 print the body, then `RAN` and `}`. The delimiter `${b}` of the
    // here-document gives a `${` on a later line.
    expect(commandsOf(`cat <<'\${b}'\n\${a:-$(true) )\n\${b}\necho RAN ; echo }`)).toContainEqual([
      'echo',
      'RAN',
    ])
  })

  it(`keeps the result of a scan that ends at a \`)\` when no separator comes before a command`, () => {
    // bash 5.3.9 and 3.2.57 print `RAN }` for each line, after `'${x'` for the first three. Before
    // #1151, the reader read `'\'` of `$'\'${x'` as a quote, so it opened a `${x` expansion that
    // bash does not open. bash reads the next `)` as the end of the subshell. A `then`, `do`,
    // `else` or `elif` after a `)` can start a command with no separator. The here-document
    // cases below still open such an expansion.
    for (const [text, command] of [
      [`if (echo $'\\'\${x'\\' $(true) ) then (echo RAN }) fi`, ['echo', 'RAN', '}']],
      [`if (echo $'\\'\${x'\\' $(true) ) then echo RAN }; fi`, ['then', 'echo', 'RAN', '}']],
      [`while (echo $'\\'\${x'\\' $(true) ) do (echo RAN }); break; done`, ['echo', 'RAN', '}']],
      [`if false; then (echo $'\\'\${x'\\' $(true) ) else (echo RAN }); fi`, ['echo', 'RAN', '}']],
      [
        `if false; then (echo $'\\'\${x'\\' $(true) ) elif (echo RAN }) then :; fi`,
        ['echo', 'RAN', '}'],
      ],
    ] as const) {
      expect(commandsOf(text), text).toContainEqual(command)
    }
    // bash 5.3.9 and 3.2.57 print `') ' RAN`, then `hi`. With a `p` that puts each argument in
    // brackets, bash 5.3.9 prints `[')][']`. The ANSI-C quote holds the `)` of `$'\')'` (#1151).
    expect(commandsOf(`echo \${x:-$(if (echo $'\\')' \\') then (echo RAN) fi )}; echo hi`)).toEqual(
      [
        ['echo', `\${x:-$`],
        ['if'],
        ['echo', "')", "'"],
        ['then'],
        ['echo', 'RAN'],
        ['fi'],
        ['}'],
        ['echo', 'hi'],
      ],
    )
    // bash 5.3.9 and 3.2.57 print `'${x ${y'`, then `RAN` and `}`. Before #1151, the reader opened
    // two expansions here, and a `}` closes only one. Now the ANSI-C quote holds both.
    expect(commandsOf(`{ (echo $'\\'\${x \${y'\\' $(true) ) }; echo RAN; echo }`)).toContainEqual([
      'echo',
      'RAN',
    ])
    // bash 5.3.9 and 3.2.57 print the body, then `RAN` and `}`. In the body, a `${c}` or a `\`
    // before a new line comes after the stray `)`.
    for (const text of [
      `cat <<'\${b}'\n\${a:-$(true) ) \${c}\n\${b}\necho RAN ; echo }`,
      `cat <<'\${b}'\n\${a:-$(true) ) \\\n\${b}\necho RAN ; echo }`,
    ]) {
      expect(commandsOf(text), text).toContainEqual(['echo', 'RAN'])
    }
    // bash 5.3.9 and 3.2.57 print `'${x'`, then `RAN }`. A `\` in a comment joins no lines, so the
    // new line ends the comment.
    expect(commandsOf(`(echo $'\\'\${x'\\' $(true) ) #c \\\necho RAN }`)).toContainEqual([
      'echo',
      'RAN',
      '}',
    ])
    // bash 5.3.9 and 3.2.57 print `) athen #c` and `) thence #c`, then `hi`. These words are not
    // reserved words, so the scan reads them as text.
    for (const word of ['athen', 'thence']) {
      expect(commandsOf(`echo \${a:-$(true) ) ${word} #c}; echo hi`)).toEqual([
        ['echo', `\${a:-$`],
        ['true'],
        [` ) ${word} #c}`],
        ['echo', 'hi'],
      ])
    }
  })

  it(`reads a stray \`)\` of a \${...} expansion in a substitution in an expansion as text (#842)`, () => {
    // bash 5.3.9 prints `( ) ) #c #d`, then `hi`. bash 3.2.57 refuses the inner expansion.
    expect(commandsOf(`echo \${a:-$(echo \${b:-( $(true) ) ) #c}) #d}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['echo', `\${b:-( $`],
      ['true'],
      [' ) ) #c}'],
      [' #d}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 prints `) #c ) #d`, then `hi`. bash 3.2.57 refuses the inner expansion.
    expect(commandsOf(`echo \${a:-$(echo \${b:-$(true) ) #c}) ) #d}; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['echo', `\${b:-$`],
      ['true'],
      [' ) #c}'],
      [' ) #d}'],
      ['echo', 'hi'],
    ])
  })

  it(`reads a stray \`)\` of a \${...} expansion in double quotes as text`, () => {
    // bash 5.3.9 and 3.2.57 print `(  ) ) #c`, then `hi`, for the first two lines. For the third
    // line, bash 5.3.9 prints `(  ) ) #c` and bash 3.2.57 prints `( ) ) #c`, then `hi`.
    for (const text of [
      `echo "\${a:-( $(true) ) ) #c}"; echo hi`,
      `echo \${a:-"( $(true) ) ) #c"}; echo hi`,
      `echo \${a:-( "$(true)" ) ) #c}; echo hi`,
    ]) {
      expect(commandsOf(text), text).toEqual([
        ['true'],
        ['echo', `\${a:-( $(true) ) ) #c}`],
        ['echo', 'hi'],
      ])
    }
    // bash 5.3.9 prints `( ) #c ) #d`, then `hi`. bash 3.2.57 refuses the inner expansion.
    expect(commandsOf(`echo "\${a:-( $(echo \${b:-$(true) ) #c}) ) #d}"; echo hi`)).toEqual([
      ['echo', `\${b:-$`],
      ['true'],
      [' ) #c}'],
      ['echo', `\${a:-( $(echo \${b:-$(true) ) #c}) ) #d}`],
      ['echo', 'hi'],
    ])
  })

  it(`counts the plain parentheses of each \${...} expansion apart`, () => {
    // bash 5.3.9 and 3.2.57 print `( ) ) #c`, then `hi`. The `)` of the nested expansion does
    // not close the `(` of the outer one.
    expect(commandsOf(`echo \${a:-( \${b:-)} $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( \${b:-)} $`],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `( ( ) #c`, then `hi`. The `(` of the nested expansion ends
    // at its `}`.
    expect(commandsOf(`echo \${a:-( \${b:-(} $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( \${b:-(} $`],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `) ( ) #c`, then `hi`. A `)` before the `(` closes nothing.
    expect(commandsOf(`echo \${a:-) ( $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-) ( $`],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
  })

  it(`keeps the plain parentheses of a \${...} expansion out of a backtick pair or a substitution`, () => {
    // bash 5.3.9 and 3.2.57 print `( ( ) #c`, then `hi`. The `(` in the backtick pair is in
    // another expansion.
    expect(commandsOf(`echo \${a:-( \`echo \${b:-(}\` $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( `],
      ['echo', `\${b:-(}`],
      [' $'],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 prints `( ( ) #c`, then `hi`. bash 3.2.57 refuses the inner substitution.
    expect(commandsOf(`echo \${a:-( $(echo \${b:-(}) $(true) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['echo', `\${b:-(}`],
      [' $'],
      ['true'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
  })

  it(`reads the \`)\` of a \`case\` pattern after a plain parenthesis of a \${...} expansion`, () => {
    // bash 5.3.9 runs `echo RAN`, then `echo hi`, in each case. A plain `(` does not hide the
    // `)` of the `case` pattern. The `(` is in an outer expansion, or in one that ended, or a `)`
    // closed it. bash 3.2.57 refuses the `case` pattern in the expansion.
    for (const text of [
      `echo \${x:-( ) $(case a in a) echo RAN;; esac)}; echo hi`,
      `echo \${a:-(} \${x:-$(case a in a) echo RAN;; esac)}; echo hi`,
      `echo \${a:-( $(echo \${x:-$(case a in a) echo RAN;; esac)}) )}; echo hi`,
      `echo \${a:-( \`echo \${x:-$(case a in a) echo RAN;; esac)}\` )}; echo hi`,
      `cat <<'E'\n\${a:-(\nE\necho \${x:-$(case a in a) echo RAN;; esac)}; echo hi`,
      // A subshell in the arm puts a plain `(` in the scan after the `)` of the pattern. The
      // `inCase` value stops the second scan here.
      `echo \${x:-$(case a in a) (echo RAN);; esac)}; echo hi`,
    ]) {
      const commands = commandsOf(text)
      expect(commands, text).toContainEqual(['echo', 'RAN'])
      expect(commands.at(-1), text).toEqual(['echo', 'hi'])
    }
  })

  it(`reads the \`)\` of a \`case\` pattern in a plain parenthesis of a \${...} expansion`, () => {
    // bash 5.3.9 runs `echo RAN`, then `echo hi`, in each case. The `(` is open at the `$(` or
    // `<(`, or in an outer expansion. The here-document line pins the depth in the `known` key.
    // The last line has a `(b)` pattern before the `a)` pattern. bash 3.2.57 refuses the `case`
    // pattern in the expansion.
    for (const text of [
      `echo \${x:-( $(case a in a) echo RAN;; esac)}; echo hi`,
      `echo \${x:-( $(case a in a) echo RAN;; esac) \${y} )}; echo hi`,
      `cat \${x:-( <(case a in a) echo RAN;; esac) \${y} )}; echo hi`,
      `echo \${x:-( ( $(case a in a) echo RAN;; esac) )}; echo hi`,
      `echo \${x:-) ( $(case a in a) echo RAN;; esac) \${y} )}; echo hi`,
      `echo \${a:-( \${b:-$(case a in a) echo RAN;; esac)} )}; echo hi`,
      `echo \${x:-$(cat <<'E'\n\${b:-$(y) ( (\nE\ncase a in a) echo RAN;; esac)}; echo hi`,
      `echo \${x:-( $(case a in (b) ;; a) echo RAN;; esac)}; echo hi`,
    ]) {
      const commands = commandsOf(text)
      expect(commands, text).toContainEqual(['echo', 'RAN'])
      expect(commands.at(-1), text).toEqual(['echo', 'hi'])
    }
    // bash 5.3.9 and 3.2.57 print `( RAN ) #c`, then `hi`. The scan does not read the `esac`, so
    // it reads the `)` after it as the `)` of a pattern. The `#` then starts a comment, as on
    // `main`. This is a limit.
    expect(commandsOf(`echo \${a:-( $(case a in (a) echo RAN;; esac) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['case', 'a', 'in'],
      ['a'],
      ['echo', 'RAN'],
      ['esac'],
    ])
  })

  it(`reads the \`)\` of a \`case\` pattern after a reserved word, a nested \`case\` or an \`esac\` word`, () => {
    // bash 5.3.9 runs `echo RAN`, then `echo hi`, in each case. bash 3.2.57 refuses each line. A
    // `case` after a reserved word starts a `case` statement. An `esac` word in a pattern, a
    // quote, a backtick pair or a here-document does not end it. The `)` of a pattern can end a
    // level of the scan that bash keeps open.
    for (const text of [
      `echo \${a:-( $(echo \${x:-$(case a in b) ;; a) echo RAN;; esac)}) )}; echo hi`,
      `echo \${x:-( $( (case a in b) :;; a) echo RAN;; esac); \${y} ) )}; echo hi`,
      `echo \${x:-( $(! case a in a) echo RAN;; esac)}; echo hi`,
      `echo \${x:-( $(time -p case a in a) echo RAN;; esac)}; echo hi`,
      `echo \${x:-( $(if :; then case a in a) echo RAN;; esac; fi)}; echo hi`,
      `echo \${x:-( $(case a in (b) case c in (c) :;; esac;; a) echo RAN;; esac) \${y} )}; echo hi`,
      `echo \${x:-( $(case a in (b) 'esac';; a) echo RAN;; esac) \${y} )}; echo hi`,
      `echo \${x:-( $(case esac in a|esac) echo RAN;; esac)}; echo hi`,
      `echo \${x:-( $(case \`'esac' 2>/dev/null; echo a\` in a) echo RAN;; esac)}; echo hi`,
      `echo \${x:-( $(cat <<E; case a in\nesac\nE\na) echo RAN;; esac)}; echo hi`,
    ]) {
      const commands = commandsOf(text)
      expect(commands, text).toContainEqual(['echo', 'RAN'])
      expect(commands.at(-1), text).toEqual(['echo', 'hi'])
    }
  })

  it(`keeps a plain parenthesis pair of a \${...} expansion when no \`case\` starts the substitution`, () => {
    // bash 5.3.9 and 3.2.57 print `( ) #c`, then `hi`. The `case` of the outer level is not in
    // the substitution.
    expect(commandsOf(`case a in (a) echo \${x:-( $(true) ) #c};; esac; echo hi`)).toEqual([
      ['case', 'a', 'in'],
      ['a'],
      ['echo', `\${x:-( $`],
      ['true'],
      [' ) #c}'],
      ['esac'],
      ['echo', 'hi'],
    ])
    // bash 5.3.9 and 3.2.57 print `( case ) #c`, then `hi`. A `case` word after `echo` starts no
    // `case` statement.
    expect(commandsOf(`echo \${x:-( $(echo case) ) #c}; echo hi`)).toEqual([
      ['echo', `\${x:-( $`],
      ['echo', 'case'],
      [' ) #c}'],
      ['echo', 'hi'],
    ])
  })

  it(`keeps the \`main\` result after a stray \`)\` of a \${...} expansion when a level holds a \`case\``, () => {
    // bash 5.3.9 runs `echo RAN`, then `echo hi`, in each case. bash 3.2.57 refuses the `case`
    // pattern in the expansion. In the first line, the `)` of the pattern ends the substitution in
    // the scan. So after the `)` of `$(true)`, the scan is in the `${x:-` expansion, but bash is in
    // the arm. In the second line, a `case` comes after the `)` of `$(true)`.
    for (const text of [
      `echo \${x:-$(case a in a) echo \${y} $(true); echo RAN;; esac)}; echo hi`,
      `echo \${x:-$(true) $(case a in a) echo RAN;; esac)}; echo hi`,
    ]) {
      const commands = commandsOf(text)
      expect(commands, text).toContainEqual(['echo', 'RAN'])
      expect(commands.at(-1), text).toEqual(['echo', 'hi'])
    }
    // bash 5.3.9 prints `( RAN ) ) #c`, then `hi`. bash 3.2.57 refuses the `case` pattern. The
    // reader ends the substitution at the `)` of the pattern, as on `main`. The scan after it
    // stops at the `)` after `esac`, so no expansion stays open. This is a limit.
    expect(commandsOf(`echo \${a:-( $(case a in a) echo RAN;; esac) ) ) #c}; echo hi`)).toEqual([
      ['echo', `\${a:-( $`],
      ['case', 'a', 'in', 'a'],
      ['echo', 'RAN'],
      ['esac'],
    ])
    // bash 5.3.9 and 3.2.57 print `( ) ) #c`, then `hi`, in each case. The outer level holds a
    // `case`, so the stray `)` ends the expansion, as on `main`. This is a limit.
    expect(commandsOf(`case a in a) echo \${x:-( $(true) ) ) #c};; esac; echo hi`)).toEqual([
      ['case', 'a', 'in', 'a'],
      ['echo', `\${x:-( $`],
      ['true'],
    ])
    expect(commandsOf(`case a in (a) echo \${x:-( $(true) ) ) #c};; esac; echo hi`)).toEqual([
      ['case', 'a', 'in'],
      ['a'],
      ['echo', `\${x:-( $`],
      ['true'],
    ])
    // bash 5.3.9 and 3.2.57 print `( ) ) #c`, then `hi`. A `case` statement that ended earlier at
    // this level also gives the result of `main`. This is a limit.
    expect(commandsOf(`case a in a) :;; esac; echo \${x:-( $(true) ) ) #c}; echo hi`)).toEqual([
      ['case', 'a', 'in', 'a'],
      [':'],
      ['esac'],
      ['echo', `\${x:-( $`],
      ['true'],
    ])
  })

  it('reads a line of many substitutions out of an expansion in linear time', () => {
    const start = Date.now()
    expect(scanCommands(`echo ${'$(a)'.repeat(50_000)}`)).toHaveLength(100_000)
    expect(Date.now() - start).toBeLessThan(5000)
  })

  it(`reads many substitutions in one \${...} expansion in linear time`, () => {
    // Each `)` in the expansion starts a scan for a `}`. With no `known` map, each scan reads the
    // text after its `)` again. That took about 1.5 s on one machine, and this line about 3 ms.
    const start = Date.now()
    expect(scanCommands(`echo \${a:-${'$(a)'.repeat(8000)}}`)).toHaveLength(16_001)
    expect(Date.now() - start).toBeLessThan(500)
  })

  it(`reads many substitutions in a plain parenthesis pair of a \${...} expansion in linear time`, () => {
    // Each scan starts with one open plain parenthesis. `known` also holds the result of a scan at
    // that depth.
    // The first command, 8000 `a`, 7999 `$`, ` ) #c}` and `echo hi`.
    const start = Date.now()
    expect(scanCommands(`echo \${a:-( ${'$(a)'.repeat(8000)} ) #c}; echo hi`)).toHaveLength(16_002)
    expect(Date.now() - start).toBeLessThan(500)
  })

  it(`reads many substitutions and stray \`)\` in one \${...} expansion in linear time`, () => {
    // After the `)` of each substitution, a second scan reads each `)` as text, to the `}`.
    // `knownText` holds these results, apart from `known`.
    // The result holds the first command, 8000 `a`, 7999 ` )$`, ` ) #c}` and `echo hi`.
    const start = Date.now()
    const commands = scanCommands(`echo \${a:-${'$(a) )'.repeat(8000)} #c}; echo hi`)
    expect(commands).toHaveLength(16_002)
    expect(commands.at(-1)?.words).toEqual(['echo', 'hi'])
    expect(Date.now() - start).toBeLessThan(500)
  })

  it(`goes on with a \${...} expansion after a new line in it`, () => {
    // bash 5.3 prints `x #y`, then `hi`.
    expect(commandsOf(`echo \${a:-x\n #y}; echo hi`)).toEqual([
      ['echo', `\${a:-x\n #y}`],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo "$(echo \${a:-x\n #y})"; echo hi`)).toEqual([
      ['echo', `\${a:-x\n #y}`],
      ['echo', `$(echo \${a:-x\n #y})`],
      ['echo', 'hi'],
    ])
  })

  it(`reads a comment after a \${...} expansion or a substitution that ends`, () => {
    // bash 5.3 prints an empty line, then `hi`.
    expect(commandsOf(`echo \${x} #y\necho hi`)).toEqual([
      ['echo', `\${x}`],
      ['echo', 'hi'],
    ])
    expect(commandsOf('echo $(true) #y\necho hi')).toEqual([
      ['echo', '$'],
      ['true'],
      ['echo', 'hi'],
    ])
    expect(commandsOf(`echo \${a:-$(true)} #y\necho hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      ['}'],
      ['echo', 'hi'],
    ])
    // In double quotes too. bash 5.3 reads `#y ')` as a comment, so the `)` on the next line
    // ends the substitution. It prints an empty line, then `hi`.
    expect(commandsOf(`echo "$(echo \${a:-$(true)} #y ')\n)"; echo hi`)).toEqual([
      ['echo', `\${a:-$`],
      ['true'],
      ['}'],
      ['echo', `$(echo \${a:-$(true)} #y ')\n)`],
      ['echo', 'hi'],
    ])
  })

  it('goes on with a word after a process substitution', () => {
    // bash 5.3 gives `cat` the argument `/dev/fd/63#x`. The `#` starts no comment.
    expect(commandsOf('cat <(true)#x; echo hi')).toEqual([
      ['cat', '<'],
      ['true'],
      ['#x'],
      ['echo', 'hi'],
    ])
    expect(commandsOf('cat >(true)#x; echo hi')).toEqual([
      ['cat', '>'],
      ['true'],
      ['#x'],
      ['echo', 'hi'],
    ])
    // bash 5.3 runs `true`, reads `#x` as a comment, then prints `after`.
    expect(commandsOf('(true)#x\necho after')).toEqual([['true'], ['echo', 'after']])
  })

  it('reads no comment after an escaped character', () => {
    expect(commandsOf('echo "$(echo a\\ #b)"; rm -rf $T')).toEqual([
      ['echo', 'a #b'],
      ['echo', '$(echo a\\ #b)'],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf('echo a\\ #b; rm -rf $T')).toEqual([
      ['echo', 'a #b'],
      ['rm', '-rf', '$T'],
    ])
    // After a blank too. bash opens a quote at the `'`, which takes the rest of the line.
    expect(commandsOf('echo "$(echo a \\ #b \')\n)"; rm -rf $T')).toEqual([
      ['echo', '$(echo a \\ #b \')\n)"; rm -rf $T'],
    ])
  })

  it('joins a # after line continuations to the word before them', () => {
    expect(commandsOf('echo "$(echo a\\\n#b)"; rm -rf $T')).toEqual([
      ['echo', 'a#b'],
      ['echo', '$(echo a\\\n#b)'],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf('echo "$(echo a\\\n\\\n#b)"; rm -rf $T')).toEqual([
      ['echo', 'a#b'],
      ['echo', '$(echo a\\\n\\\n#b)'],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf('echo a\\\n\\\n#b; rm -rf $T')).toEqual([
      ['echo', 'a#b'],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf('echo $(date)\\\n#x; rm -rf y')).toEqual([
      ['echo', '$'],
      ['date'],
      ['#x'],
      ['rm', '-rf', 'y'],
    ])
  })

  it('reads a comment after line continuations that follow white space or a new line', () => {
    expect(commandsOf('echo "$(echo a \\\n\\\n#b \')\n)"; rm -rf $T')).toEqual([
      ['echo', 'a'],
      ['echo', "$(echo a \\\n\\\n#b ')\n)"],
      ['rm', '-rf', '$T'],
    ])
    // An escaped backslash before a new line is no continuation, so the `#` starts a word.
    expect(commandsOf('echo "$(echo a\\\\\n\\\n#b \')\n)"; rm -rf $T')).toEqual([
      ['echo', 'a\\'],
      ['echo', "$(echo a\\\\\n\\\n#b ')\n)"],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf('echo a \\\n\\\n#b; rm -rf $T\nc')).toEqual([['echo', 'a'], ['c']])
    // A backslash at the end of a comment joins no lines, so the next `#` follows a new line.
    expect(commandsOf('echo "$(a #c\\\n\\\n#d \')\n)"; rm -rf $T')).toEqual([
      ['a'],
      ['echo', "$(a #c\\\n\\\n#d ')\n)"],
      ['rm', '-rf', '$T'],
    ])
  })

  it('joins a # after an escaped character and line continuations to the word', () => {
    // bash prints `a #b`, `a;#b` or `a>#b`: the escaped character stays in the word.
    for (const escaped of [' ', ';', '>']) {
      expect(commandsOf(`echo "$(echo a\\${escaped}\\\n#b)"\nrm -rf $T`)).toEqual([
        ['echo', `a${escaped}#b`],
        ['echo', `$(echo a\\${escaped}\\\n#b)`],
        ['rm', '-rf', '$T'],
      ])
    }
  })

  it('reads a comment after an earlier escaped character in the substitution', () => {
    expect(commandsOf('echo "$(echo \\a # \')\n)"; rm -rf $T')).toEqual([
      ['echo', 'a'],
      ['echo', "$(echo \\a # ')\n)"],
      ['rm', '-rf', '$T'],
    ])
  })

  it('reads a comment after a backtick that starts a substitution', () => {
    expect(commandsOf('echo "$(echo `#b \'`)"; rm -rf $T')).toEqual([
      ['echo'],
      ['echo', "$(echo `#b '`)"],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf("echo `#b '`; rm -rf $T")).toEqual([['echo'], ['rm', '-rf', '$T']])
  })

  it('reads a comment after a group in braces in a substitution', () => {
    expect(commandsOf('echo "$({ a; } # \')\n)"; rm -rf $T')).toEqual([
      ['{', 'a'],
      ['}'],
      ['echo', "$({ a; } # ')\n)"],
      ['rm', '-rf', '$T'],
    ])
  })

  it('reads a comment after a redirect operator', () => {
    // bash reads `#x; rm -rf $T` as a comment, and refuses the redirect with no target.
    expect(commandsOf('echo hi >#x; rm -rf $T')).toEqual([['echo', 'hi', '>']])
    expect(commandsOf('cat <#x; rm -rf $T')).toEqual([['cat', '<']])
    expect(commandsOf('echo hi >\\\n#x; rm -rf $T')).toEqual([['echo', 'hi', '>']])
    for (const op of ['>', '<']) {
      expect(commandsOf(`echo "$(echo ${op}#x ')\n)"; rm -rf $T`)).toEqual([
        ['echo', op],
        ['echo', `$(echo ${op}#x ')\n)`],
        ['rm', '-rf', '$T'],
      ])
    }
    expect(commandsOf('echo "$(echo >\\\n#x \')\n)"; rm -rf $T')).toEqual([
      ['echo', '>'],
      ['echo', "$(echo >\\\n#x ')\n)"],
      ['rm', '-rf', '$T'],
    ])
  })

  it('keeps a # after an escaped or a quoted redirect operator in the word', () => {
    expect(commandsOf('echo \\>#x ">"#y; rm -rf $T')).toEqual([
      ['echo', '>#x', '>#y'],
      ['rm', '-rf', '$T'],
    ])
    expect(commandsOf('echo "$(echo \\>#x)"; rm -rf $T')).toEqual([
      ['echo', '>#x'],
      ['echo', '$(echo \\>#x)'],
      ['rm', '-rf', '$T'],
    ])
    // A quote or a backslash after the redirect operator starts its target.
    expect(commandsOf('echo >"a"#b >\\a#c; rm -rf $T')).toEqual([
      ['echo', '>a#b', '>a#c'],
      ['rm', '-rf', '$T'],
    ])
  })

  it('stops at a depth, and does not throw or hang on a line of unclosed groups', () => {
    const start = Date.now()
    expect(scanCommands(`echo ${'"$('.repeat(20_000)}`)).toHaveLength(1)
    expect(scanCommands('a('.repeat(100_000))).toHaveLength(100_000)
    expect(Date.now() - start).toBeLessThan(5000)
  })

  it('marks a command that a pipe takes, and not a list operator', () => {
    expect(streams('a | b')).toEqual(['a:taken', 'b:out'])
    expect(streams('a |& b')).toEqual(['a:taken', 'b:out'])
    expect(streams('a || b && c; d & e')).toEqual(['a:out', 'b:out', 'c:out', 'd:out', 'e:out'])
  })

  it('marks a command in a command substitution or a backtick pair, at any depth', () => {
    expect(streams('x=$(a b) c')).toEqual(['x=$:out', 'a b:taken', 'c:out'])
    expect(streams('echo `a b` c')).toEqual(['echo:out', 'a b:taken', 'c:out'])
    expect(streams('$(a $(b) c) d')).toEqual(['$:out', 'a $:taken', 'b:taken', 'c:taken', 'd:out'])
  })

  it('does not mark a command in a group, and leaves the substitution level at the close', () => {
    expect(streams('(a; b) c')).toEqual(['a:out', 'b:out', 'c:out'])
    expect(streams('$(a) (b)')).toEqual(['$:out', 'a:taken', 'b:out'])
    expect(streams(')a')).toEqual(['a:out'])
  })

  it('keeps a command substitution in double quotes in the word, with the quotes of its own', () => {
    expect(scanCommands('echo "$(echo "it\'s")" x').map(({ words }) => words)).toEqual([
      ['echo', "it's"],
      ['echo', `$(echo "it's")`, 'x'],
    ])
    expect(commandsOf('echo "a $(f "b" \'c)\' d) e" f')).toEqual([
      ['f', 'b', 'c)', 'd'],
      ['echo', 'a $(f "b" \'c)\' d) e', 'f'],
    ])
    expect(commandsOf('echo "a `echo "b"` c" d')).toEqual([
      ['echo', 'b'],
      ['echo', 'a `echo "b"` c', 'd'],
    ])
    expect(commandsOf('echo "$(a $(b ")") c)" d')).toEqual([
      ['a', '$'],
      ['b', ')'],
      ['c'],
      ['echo', '$(a $(b ")") c)', 'd'],
    ])
    expect(commandsOf('echo "$(echo \\) \\" x)" y')).toEqual([
      ['echo', ')', '"', 'x'],
      ['echo', '$(echo \\) \\" x)', 'y'],
    ])
    // bash removes the backslash before the inner backtick, and then refuses the text of the pair
    // ("unexpected EOF"). It runs no command of the pair, but the reader gives `echo` and `b`.
    expect(commandsOf('echo "a `echo \\` b` c" d')).toEqual([
      ['echo'],
      ['b'],
      ['echo', 'a `echo \\` b` c', 'd'],
    ])
  })

  it('reads a backslash, a substitution and a backtick pair inside a quote inside a substitution', () => {
    expect(commandsOf('echo "$(echo "a\\"b" c)" d')).toEqual([
      ['echo', 'a"b', 'c'],
      ['echo', '$(echo "a\\"b" c)', 'd'],
    ])
    expect(commandsOf('echo "$(echo "x $(y ")") z")" d')).toEqual([
      ['y', ')'],
      ['echo', 'x $(y ")") z'],
      ['echo', '$(echo "x $(y ")") z")', 'd'],
    ])
    expect(commandsOf('echo "$(echo "x `y ")` z")" d')).toEqual([
      ['y', ')'],
      ['echo', 'x `y ")` z'],
      ['echo', '$(echo "x `y ")` z")', 'd'],
    ])
  })

  it('reads to the end of the line for a substitution that does not close', () => {
    expect(commandsOf('echo "$(echo "a" b')).toEqual([['echo', '$(echo "a" b']])
    expect(commandsOf('echo "$(echo \'a b')).toEqual([['echo', "$(echo 'a b"]])
    expect(commandsOf('echo "$(echo `a b")')).toEqual([['echo', '$(echo `a b")']])
    expect(commandsOf('echo "$(echo "a b')).toEqual([['echo', '$(echo "a b']])
    expect(commandsOf('echo "a `b')).toEqual([['echo', 'a `b']])
    expect(commandsOf('echo "a $(b \\')).toEqual([['echo', 'a $(b \\']])
  })
})

describe('closingParen', () => {
  /** The index of the `(` of the first `$(` in `text`. */
  const open = (text: string) => text.indexOf('$(') + 1

  it('skips a backtick pair to the backtick that ends it', () => {
    // The bash manual (Command Substitution) says: "The first backquote not preceded by a
    // backslash terminates the command substitution." bash 3.2.57 and 5.3.9 print the first
    // output, then `[b]`, for each of these. So the last `)` ends the `$(`.
    for (const text of [
      // A `)` of a `case` pattern in the pair. bash prints `[x]`.
      "printf '[%s]\\n' $(echo `case a in a) echo x;; esac`) b",
      // An escaped single quote in the pair. bash prints `[']`.
      "printf '[%s]\\n' $(echo `echo \\\\'`) b",
      // An escaped double quote in the pair. bash prints `["]`.
      `printf '[%s]\\n' $(echo \`echo \\\\"\`) b`,
      // A double quote holds the pair, and the pair holds a double quote. bash prints `[a)]`.
      `printf '[%s]\\n' $(echo "\`echo "a)"\`") b`,
      // A comment in the pair ends at the backtick. bash prints `[a]`.
      "printf '[%s]\\n' $(echo `echo a #)`) b",
    ]) {
      expect(closingParen(text, open(text)), text).toBe(text.lastIndexOf(')'))
    }
  })

  it('gives the length of the text when no parenthesis closes the substitution', () => {
    // bash 3.2.57 and 5.3.9 exit with status 2, with "unexpected EOF while looking for matching"
    // and the open backtick or quote.
    for (const text of [
      "printf '[%s]\\n' $(echo `echo a) b",
      "printf '[%s]\\n' $(echo 'a) b",
      "printf '[%s]\\n' $(echo a",
    ]) {
      expect(closingParen(text, open(text)), text).toBe(text.length)
    }
  })

  it(`skips a "\${ cmd; }" substitution with quotes and parentheses in it (#1093)`, () => {
    // bash 5.3.9 prints `[)]`, then `[tail]`, for the first line, and `[a)]`, then `[b]`, for the
    // second. So the last `)` ends the `$(`.
    for (const text of [
      `printf '[%s]\\n' "$(echo "\${ echo ")"; }")" tail`,
      `printf '[%s]\\n' $(echo "\${| REPLY="a)"; }") b`,
    ]) {
      expect(closingParen(text, open(text)), text).toBe(text.lastIndexOf(')'))
    }
  })

  it(`skips an ANSI-C quote with an escaped quote in it (#1151)`, () => {
    // bash 5.3.9 prints `[a')b]`, then `[tail]`. So the last `)` ends the `$(`.
    const text = `printf '[%s]\\n' "$(echo $'a\\')b')" tail`
    expect(closingParen(text, open(text))).toBe(text.lastIndexOf(')'))
    // bash 5.3.9 exits with status 2: "unexpected EOF while looking for matching".
    const open1 = `printf '[%s]\\n' $(echo $'a\\') b`
    expect(closingParen(open1, open(open1))).toBe(open1.length)
  })

  it(`skips a quote in a \${...} expansion in double quotes (#1269)`, () => {
    // bash 5.3.9 prints `['']`, then `[b]`, then `[c]`. The `'` pair holds the `"`, so the last `)`
    // ends the `$(`.
    const text = `printf '[%s]\\n' $(echo "\${x:-'"'}" b) c`
    expect(closingParen(text, open(text))).toBe(text.lastIndexOf(')'))
    // A `'` in a new quote in the expansion is text: bash prints `[']`, then `[b]`, then `[c]`.
    const nested = `printf '[%s]\\n' $(echo "\${x:-"'"}" b) c`
    expect(closingParen(nested, open(nested))).toBe(nested.lastIndexOf(')'))
    // bash 5.3.9 runs no command of this line: "unexpected EOF while looking for matching `}'".
    // It still finds the `)`, and runs the next line. A `'` after `$$` is a plain quote: bash
    // prints `[63734'a']` or `[63734'a\']`, then `[b]`, then `[c]`.
    for (const text of [
      `printf '[%s]\\n' $(echo "\${x:-$'"'}" b) c`,
      `printf '[%s]\\n' $(echo "\${x:-$$'a"'}" b) c`,
      `printf '[%s]\\n' $(echo "\${x:-$$'a\\'}" b) c`,
    ]) {
      expect(closingParen(text, open(text)), text).toBe(text.lastIndexOf(')'))
    }
    // With no `'` to end the quote, bash runs no part of the text. The reader takes the rest.
    const open1 = `printf '[%s]\\n' $(echo "\${x:-'a}" b) c`
    expect(closingParen(open1, open(open1))).toBe(open1.length)
  })

  it('reads 50 levels of a substitution in double quotes in a substitution', () => {
    // This test keeps a result that the reader gave before #866 too. bash 3.2.57 and 5.3.9 print
    // `[x]`, then `[b]`. The reader stops at a depth of more than 50 such levels (`MAX_NESTING`).
    const text = `printf '[%s]\\n' $(echo ${'"$(echo '.repeat(50)}x${')"'.repeat(50)}) b`
    expect(closingParen(text, open(text))).toBe(text.lastIndexOf(')'))
    expect(nestsTooDeep(text, open(text))).toBe(false)
  })

  it('stops at 51 levels, and nestsTooDeep tells the caller', () => {
    // bash 3.2.57 and 5.3.9 read 51 levels too, and print `[x]`, then `[b]`. The length is the
    // limit of the reader, not a bash result. So a caller asks `nestsTooDeep`.
    const text = `printf '[%s]\\n' $(echo ${'"$(echo '.repeat(51)}x${')"'.repeat(51)}) b`
    expect(closingParen(text, open(text))).toBe(text.length)
    expect(nestsTooDeep(text, open(text))).toBe(true)
  })

  it(`stops past 100 levels of "\${ cmd; }", and nestsTooDeep tells the caller`, () => {
    // bash 5.3.9 prints `[x]`, then `[b]`, for each line. The reader adds each level of `"${ ` and
    // of `$(` to one depth, so it stops. The length is the limit of the reader, not a bash result.
    for (const text of [
      `printf '[%s]\\n' $(echo ${'"${ echo '.repeat(101)}x${'; }"'.repeat(101)}) b`,
      `printf '[%s]\\n' $(echo ${'"${| echo '.repeat(101)}x${'; }"'.repeat(101)}) b`,
      `printf '[%s]\\n' $(echo ${'$(echo "${ echo '.repeat(60)}x${'; }")'.repeat(60)}) b`,
    ]) {
      expect(closingParen(text, open(text)), text).toBe(text.length)
      expect(nestsTooDeep(text, open(text)), text).toBe(true)
    }
  })
})
