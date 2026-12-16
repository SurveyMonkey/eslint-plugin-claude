// A small reader of a shell line, for the rules that look at the command of a hook. It gives the
// simple commands of the line and their words. It is not a full shell parser: it finds the words of
// a line that a person wrote by hand. It does not expand a variable or a glob.
import path from 'node:path'

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
/** A word that runs the next word as a command. */
const WRAPPERS = ['exec', 'env', 'command', 'nohup']

/** True when `word` is a `NAME=value` word, which sets a variable for the command. */
export const isAssignment = (word: string) => ASSIGNMENT.test(word)

/** The reserved words of bash 5.3 (`compgen -k`). In a command that starts with one of them, a
 *  `case` word can start a `case` statement, as in `then case`, `! case` or `time -p case`. */
const RESERVED = [
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'case',
  'esac',
  'for',
  'select',
  'while',
  'until',
  'do',
  'done',
  'in',
  'function',
  'time',
  '{',
  '}',
  '!',
  '[[',
  ']]',
  'coproc',
]

/** How deep a quote and a substitution may nest before the reader gives up and takes the rest of the line.
 *  `hooks-command-shell-safety` uses the same limit for the substitutions that its scan reads. */
export const MAX_NESTING = 100

/** True when the `$` at `at` in `line` opens a `${...}` expansion. A blank or a `|` after the `{`
 *  opens a bash 5.3 substitution of commands. */
const opensExpansion = (line: string, at: number) => /^\{[^\s|]/.test(line.slice(at + 1, at + 3))

/** False when a reader cannot stop at `MAX_NESTING` for the `(` or `{` at `open` in `line`. The
 *  readers are `closingParen` and `closingBrace`. Each level of a substitution adds 2 or fewer to
 *  the `nesting` count. A substitution is `$(`, `${ cmd; }` or `${| cmd; }`. So a stop needs more
 *  than `MAX_NESTING / 2` substitutions after `open`. The count holds each substitution after
 *  `open`, also one in single quotes or with no double quotes. So a true result does not prove a
 *  stop. */
export const nestsTooDeep = (line: string, open: number) =>
  line.slice(open).split(/\$\(|\$\{[\s|]/).length - 1 > MAX_NESTING / 2

/** The index of the `)` that closes the `(` at `open` in `line`. When no `)` closes it, the result is
 *  the length of `line`, as in `tickEnd`. When `nesting` is more than `MAX_NESTING`, the reader
 *  stops, and the result is also the length of `line` (see `nestsTooDeep`). A quote, an ANSI-C
 *  quote, a backslash, a backtick pair and a nested substitution inside keep their own level. In a
 *  double quote, a `${ cmd; }` substitution also keeps its own level. A comment inside ends at
 *  the next new line. A `#` in a `${...}` expansion starts no comment. Each parenthesis level has
 *  its own count of open expansions. So a `}` in a nested substitution does not end an outer
 *  expansion.
 *
 *  The reader skips a backtick pair to the backtick that ends it, so a `)` or a quote in the pair
 *  is text. The bash manual (Command Substitution) says: "The first backquote not preceded by a
 *  backslash terminates the command substitution." A comment in the pair also ends at that
 *  backtick. This module, `hooks-command-shell-safety` and `hooks-placeholder-quoted` use this one
 *  reader (#866). */
export function closingParen(line: string, open: number, nesting = 0): number {
  if (nesting > MAX_NESTING) {
    return line.length
  }
  let depth = 0
  // The open `${` expansions at this level, and the counts of the outer levels.
  let braces = 0
  const outer: number[] = []
  // True when the next character starts a word. The shell removes each backslash and new line
  // pair first, so a pair does not change `boundary`. A backslash in a comment joins no lines.
  let boundary = true
  for (let i = open; i < line.length; i++) {
    const char = line.charAt(i)
    const before: boolean = boundary
    boundary = false
    if (char === "'") {
      const end = line.indexOf("'", i + 1)
      if (end === -1) {
        return line.length
      }
      i = end
    } else if (char === '"') {
      i = closingQuote(line, i, nesting + 1)
    } else if (char === '`') {
      i = closingTick(line, i)
    } else if (char === '\\') {
      i++
      boundary = before && line.charAt(i) === '\n'
    } else if (char === '$' && line.charAt(i + 1) === "'") {
      i = ansiQuoteEnd(line, i + 1)
    } else if (char === '$' && (opensExpansion(line, i) || line.charAt(i + 1) === '$')) {
      // `$$` is a parameter, so a `{` after it opens no expansion.
      braces += line.charAt(i + 1) === '{' ? 1 : 0
      i++
    } else if (char === '}' && braces > 0) {
      braces--
    } else if (char === '#' && braces === 0 && before) {
      // A `#` that starts a word, or that follows a redirect operator, starts a comment, to the
      // next new line. A quote or a parenthesis in it is plain text.
      const end = line.indexOf('\n', i)
      i = end === -1 ? line.length : end
      boundary = true
    } else if (char === '(' && (braces === 0 || /[$<>]/.test(line.charAt(i - 1)))) {
      // In an expansion, a parenthesis is plain text, unless it starts a command or process
      // substitution.
      depth++
      outer.push(braces)
      braces = 0
      boundary = true
    } else if (char === ')' && braces === 0) {
      // A `#` after a `)` starts no comment. The reader does not know if that `)` closes a
      // substitution. A word can go on after a substitution.
      if (--depth === 0) {
        return i
      }
      braces = outer.pop() as number
    } else {
      boundary = /[\s;|&<>]/.test(char)
    }
  }
  return line.length
}

/** The index of the double quote that closes the one at `start` in `line`, or the last index. It
 *  reads the quote as `quoteEnd` does. When `quoteEnd` stops at its limit, the result is also the
 *  last index, so the caller takes the rest of the line. */
function closingQuote(line: string, start: number, nesting = 0): number {
  return Math.min(quoteEnd(line, start, nesting) ?? line.length, line.length - 1)
}

/** True when the `$` at `at` in `text` opens a bash 5.3 substitution of commands: `${` and then a
 *  blank or a `|`. */
const opensSubstitution = (text: string, at: number) => /^\{[\s|]/.test(text.slice(at + 1, at + 3))

/** The index of the `'` that ends the ANSI-C quote `$'...'` whose `'` is at `start` in `text`, or
 *  the length of `text`. In this quote, a backslash escapes the next character. So `\'` does not
 *  end the quote. In double quotes, bash reads `$'` as plain text. The exception is a `$'` in a
 *  `${...}` expansion (`expansionQuoteEnd`). */
export function ansiQuoteEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    const char = text.charAt(i)
    if (char === '\\') {
      i++
    } else if (char === "'") {
      return i
    }
  }
  return text.length
}

/** The index of the `]` that ends the `[` at `open` in `text`, or the length of `text`. bash reads
 *  `$[ ... ]` as one word. A blank, a `;;` or a `case` word in it does not change the command. A
 *  quote and a backslash hold a bracket, as in `$[ "]" ]` (bash 5.3.9 probe). */
function bracketEnd(text: string, open: number, nesting: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const char = text.charAt(i)
    if (char === '\\') {
      i++
    } else if (char === "'") {
      const end = text.indexOf("'", i + 1)
      i = end === -1 ? text.length : end
    } else if (char === '"') {
      i = closingQuote(text, i, nesting)
    } else {
      depth += char === '[' ? 1 : 0
      depth -= char === ']' ? 1 : 0
      if (depth === 0) {
        return i
      }
    }
  }
  return text.length
}

/** A reserved word after which bash reads a `{` or a `}` as a reserved word too (bash 5.3.9 probe).
 *  After `function` and `coproc`, a name can come first. After `time`, an option can come first. */
const BEFORE_BRACE = new Set([
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'while',
  'until',
  'do',
  'done',
  'esac',
  '!',
  'time',
  'function',
  'coproc',
])

/** The value of `word` in `closingBrace` for a word that holds a quote, a backslash, a backtick or
 *  a `$`. Such a word is not a reserved word. A blank ends each word, so no word starts with a blank. */
const PLAIN = ' '

/** Where `closingBrace` is in a `case` command (man bash, "Compound Commands"):
 *  - `subject`: the word after `case`.
 *  - `in`: the word `in`.
 *  - `pattern`: the first word of a pattern list. An `esac` word there ends the command.
 *  - `patterns`: the rest of a pattern list, to its `)`.
 *  - `body`: the commands of an item. An `esac` word in command position ends the command. Here a
 *    `<` or a `>` does not end a word. So `esac>f` with no `;;` before it keeps the command open.
 *    The next `}` in command position still ends the level.
 *  In the first four, a brace is text. */
type CasePart = 'subject' | 'in' | 'pattern' | 'patterns' | 'body'

/** The part of a `case` command after the word `word` in the part `part`. The result is undefined
 *  when the word ends the command. */
function casePartAfter(part: CasePart, word: string): CasePart | undefined {
  if (part === 'subject') {
    return 'in'
  }
  if (part === 'in') {
    return 'pattern'
  }
  return part === 'pattern' && word === 'esac' ? undefined : 'patterns'
}

/** The index of the `}` that ends a bash 5.3 substitution of commands in `text`. The form is
 *  `${ cmd; }` or `${| cmd; }`, and its `{` is at `open`. When no `}` ends it, the result is the
 *  length of `text`. When `nesting` is more than `MAX_NESTING`, or a nested `"${ cmd; }"` stops at
 *  that limit, the result is undefined. `quoteEnd`, `scanCommands` and
 *  `hooks-command-shell-safety` use this one reader (#1093). When a `closingParen` in it stops at
 *  its limit, the result is the length of `text` (see `nestsTooDeep`).
 *
 *  A `{` or a `}` is a reserved word only where a command can start. Examples are the start and
 *  the text after `;`, `&`, `|`, a new line or `then`. Another example is the text after the end
 *  of a group. So in `echo }`, in `a{ b` and in a `[[ ]]` test, a brace is text. A quote, an
 *  ANSI-C quote, a backslash, a backtick pair, a parenthesis level and a comment hold a `}`. An
 *  expansion and a group in braces each end at their own `}`. In an expansion, a `#`, a `{` and a
 *  `(` are text. The one exception is a `(` that starts a substitution or a process substitution.
 *
 *  The reader reads a `case` command (`CasePart`). In its word and its patterns, a brace is text.
 *  So a `}` pattern after `;;` or a new line does not end the substitution. After `esac`, a `}`
 *  can end it. A `case` command can be in the commands of an item. A `case` word after `for`,
 *  `select` or `function`, or in a `[[ ]]` test, opens no `case` command.
 *
 *  The reader does not know a here-document, as the other readers of this module do not. So a
 *  `}` at the start of a line in a here-document ends the substitution. A `case` word or a `;;`
 *  there changes the part of a `case` command. Then the reader can miss the `}` that ends the
 *  substitution. The result is a later `}` or the length of `text`. */
export function closingBrace(text: string, open: number, nesting = 0): number | undefined {
  if (nesting > MAX_NESTING) {
    return undefined
  }
  // One item for each open brace.
  const levels: ('expansion' | 'group' | 'substitution')[] = []
  // `boundary` is true at the start of a word, for a comment. `command` is true where a reserved
  // word can start. `word` holds a word that started where `command` was true or in a `[[ ]]`
  // test, else undefined. It also holds the subject, the `in` and each pattern of a `case`
  // command. A quote, a backslash, a backtick or a `$` in a word makes it `PLAIN`.
  // `previous` is the last word that `word` held.
  let boundary = true
  let command = true
  let word: string | undefined
  let previous: string | undefined
  // True in a `[[ ]]` test. There, the reader reads each word, to find the `]]`.
  let test = false
  // The open `case` commands at this level. The model is the `inCase` state of `scanCommands`, but
  // here each command has a part, and `esac` ends the command. The last item is the innermost
  // command. A brace starts a new level, and keeps the commands of the outer level until it ends.
  let cases: CasePart[] = []
  const outerCases: CasePart[][] = []
  const push = (level: 'expansion' | 'group' | 'substitution') => {
    levels.push(level)
    outerCases.push(cases)
    cases = []
  }
  for (let i = open + 1; i < text.length; i++) {
    const char = text.charAt(i)
    const before: boolean = boundary
    boundary = false
    const expansion = levels.at(-1) === 'expansion'
    // True in a word or a pattern of a `case` command. There, the reader reads each word.
    const reading = (cases.at(-1) ?? 'body') !== 'body'
    // A backslash and a new line join two lines, so they keep `command`, `boundary` and `word`.
    const join = char === '\\' && text.charAt(i + 1) === '\n'
    if (/[\\'"`$]/.test(char) && !join) {
      // The character starts a plain word, or makes the word plain.
      word = word !== undefined || command || test || reading ? PLAIN : undefined
      command = false
    }
    if (char === '\\') {
      boundary = before && join
      i++
    } else if (char === "'") {
      const end = text.indexOf("'", i + 1)
      i = end === -1 ? text.length : end
    } else if (char === '"') {
      const end = quoteEnd(text, i, nesting)
      if (end === undefined) {
        return undefined
      }
      i = end
    } else if (char === '`') {
      i = tickEnd(text, i)
    } else if (char === '$' && text.charAt(i + 1) === "'") {
      i = ansiQuoteEnd(text, i + 1)
    } else if (char === '$' && text.charAt(i + 1) === '[') {
      i = bracketEnd(text, i + 1, nesting)
    } else if (char === '$' && opensSubstitution(text, i)) {
      // A nested substitution of commands. A command can start in it.
      push('substitution')
      command = true
      word = undefined
      i++
    } else if (char === '$' && /^(?:\$|\{[^\s|])/.test(text.slice(i + 1, i + 3))) {
      // `$$` is a parameter, so a `{` after it opens no expansion.
      if (text.charAt(i + 1) === '{') {
        push('expansion')
      }
      i++
    } else if (char === '{' && command && !expansion && /\s/.test(text.charAt(i + 1))) {
      push('group')
    } else if (char === '}' && (expansion || command)) {
      if (levels.length === 0) {
        return i
      }
      // After a group, bash reads a `}` as a reserved word. A substitution and an expansion are
      // part of a word.
      command = levels.pop() === 'group'
      cases = outerCases.pop() as CasePart[]
      // In a word or a pattern of a `case` command, the word goes on after a substitution or an
      // expansion.
      word = (cases.at(-1) ?? 'body') === 'body' ? word : PLAIN
    } else if (char === '#' && before && !expansion) {
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end - 1
    } else if (
      char === '(' &&
      (cases.at(-1) === 'pattern' || cases.at(-1) === 'in') &&
      !/[$<>]/.test(text.charAt(i - 1))
    ) {
      // Before a pattern list, a `(` is optional. After it, `esac` is a pattern. In `in(a)`, the
      // pattern list starts at the `(`. The `in` stays in `word`, as a part of the first pattern.
      cases[cases.length - 1] = 'patterns'
    } else if (char === '(' && (!expansion || /[$<>]/.test(text.charAt(i - 1)))) {
      if (!/[$<>]/.test(text.charAt(i - 1))) {
        // After a group in parentheses, as after `f()`, a command or a `}` can come. In a
        // `[[ ]]` test, a parenthesis groups the test.
        command = !test
        previous = word ?? previous
        word = undefined
      }
      // After a substitution, the word goes on. The reader keeps the depth of this level.
      i = closingParen(text, i, nesting)
    } else {
      boundary = /[\s;|&<>]/.test(char)
      // In a word or a pattern of a `case` command, a `<` or a `>` also ends a word, as in
      // `esac>/dev/null`. A `<(` or a `>(` starts a process substitution, which is a word.
      if (/[\s;&|)]/.test(char) || (reading && /[<>]/.test(char) && text.charAt(i + 1) !== '(')) {
        // The end of a word. With no `word`, a blank keeps `command`.
        if (word !== undefined && test) {
          // In a `[[ ]]` test, only the `]]` word matters. A `}` can come after it.
          command = word === ']]'
          test = !command
        } else if (word !== undefined && reading) {
          const next = casePartAfter(cases.pop() as CasePart, word)
          if (next !== undefined) {
            cases.push(next)
          }
          // After `esac`, a `}` can come, as after `fi`. A pattern such as `function)` is not the
          // `previous` word of the next command.
          command = next === undefined
          word = undefined
        } else if (word !== undefined) {
          if (previous === 'function') {
            // `function case` and `function esac` give a function its name.
          } else if (word === 'case') {
            // In an expansion, the `}` of the expansion ends the level, and drops this command.
            cases.push('subject')
          } else if (word === 'esac') {
            // The last item of a `case` command needs no `;;`.
            cases.pop()
          }
          command =
            BEFORE_BRACE.has(word) ||
            previous === 'function' ||
            previous === 'coproc' ||
            (previous === 'time' && word.startsWith('-'))
          test = word === '[['
        }
        previous = word ?? previous
        word = undefined
        // A command can start after `;`, `&`, `|`, a new line and a `)`, but not in a `[[ ]]` test.
        command ||= !test && /[;&|\n)]/.test(char)
        const part = cases.at(-1)
        if (part === 'body' && char === ';' && /[;&]/.test(text.charAt(i + 1))) {
          // `;;`, `;&` or `;;&` ends an item. A pattern list comes next.
          cases[cases.length - 1] = 'pattern'
        } else if (char === ')' && part === 'patterns') {
          // A `)` ends the pattern list. The commands of the item come next.
          cases[cases.length - 1] = 'body'
        }
        // In a word or a pattern of a `case` command, a brace is text.
        command &&= (cases.at(-1) ?? 'body') === 'body'
      } else if (word !== undefined) {
        word += char
      } else if (command || test || reading) {
        word = char
        command = false
      }
    }
  }
  return text.length
}

/** True when a `'` or a `$'` starts a quote at `at` in `text`, in a `${...}` expansion in double
 *  quotes. */
export const opensExpansionQuote = (text: string, at: number) =>
  text.startsWith("'", at) || text.startsWith("$'", at)

/** The index of the `'` that ends the quote at `at` in `text`. The quote is in a `${...}`
 *  expansion in double quotes, and `opensExpansionQuote` is true at `at`. With `extquote` on, bash
 *  5.3.9 reads `'...'` and `$'...'` there as quotes. So `"${x:-'"'}"` is one word. In `'...'`, a
 *  backslash is text. In `$'...'`, a backslash escapes the next character.
 *
 *  The result is undefined when no `'` ends the quote. Then bash refuses the text, and runs no
 *  part of it ("unexpected EOF"). bash also refuses some words with a `$'...'` that ends, as in
 *  `"${x:-$'"'}"` ("bad substitution"). It parses such a word to the same `'`, and refuses it only
 *  when it expands it. So the result is the index of that `'`. */
export function expansionQuoteEnd(text: string, at: number): number | undefined {
  const end = text.charAt(at) === "'" ? text.indexOf("'", at + 1) : ansiQuoteEnd(text, at + 1)
  return end === -1 || end === text.length ? undefined : end
}

/** The index of the double quote that ends the one at `start` in `text`, or the length of `text`.
 *  A substitution, a backtick pair and a `${...}` expansion in the quote hold quotes of their own.
 *  bash 5.3.9 reads `"${x:-"; }"}"` as one word. In an expansion, a `'...'` or a `$'...'` is a
 *  quote too (`expansionQuoteEnd`), but not after `$$`. When no `'` ends such a quote, the result
 *  is the length of `text`. When `closingBrace` stops at its limit, the result is undefined. */
function quoteEnd(text: string, start: number, nesting: number): number | undefined {
  // The open expansions in the current quote, and the counts of the outer quotes.
  let braces = 0
  const outer: number[] = []
  for (let i = start + 1; i < text.length; i++) {
    const char = text.charAt(i)
    if (char === '\\' || (braces > 0 && text.startsWith('$$', i))) {
      // `$$` is a parameter, so a `'` after it is a plain quote.
      i++
    } else if (braces > 0 && opensExpansionQuote(text, i)) {
      const end = expansionQuoteEnd(text, i)
      if (end === undefined) {
        return text.length
      }
      i = end
    } else if (char === '$' && opensExpansion(text, i)) {
      braces++
      i++
    } else if (char === '}' && braces > 0) {
      braces--
    } else if (char === '"' && braces > 0) {
      // A quote in an expansion opens a new quote.
      outer.push(braces)
      braces = 0
    } else if (char === '$' && text.startsWith('(', i + 1)) {
      i = closingParen(text, i + 1, nesting + 1)
    } else if (char === '`') {
      i = tickEnd(text, i)
    } else if (char === '$' && opensSubstitution(text, i)) {
      const end = closingBrace(text, i + 1, nesting + 1)
      if (end === undefined) {
        return undefined
      }
      i = end
    } else if (char === '"') {
      if (outer.length === 0) {
        return i
      }
      braces = outer.pop() as number
    }
  }
  return text.length
}

/** The index of the backtick that closes the one at `start` in `text`. When no backtick closes
 *  the pair, the result is the length of `text`. A backslash escapes the next character. The
 *  length is not an index of `text`. So a caller can tell an open pair from a pair that closes at
 *  the end. */
export function tickEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text.charAt(i) === '\\') {
      i++
    } else if (text.charAt(i) === '`') {
      return i
    }
  }
  return text.length
}

/** The index of the backtick that closes the one at `start` in `line`, or the last index. */
function closingTick(line: string, start: number): number {
  return Math.min(tickEnd(line, start), line.length - 1)
}

/** A reserved word that bash accepts straight after a `)`. A command can come after it. */
const AFTER_PAREN = /(?:then|do|else|elif)(?![^\s;&|()<>])/y

/** True when a text scan of `braceBeforeParen` stops at `at` in `line`. When the reader misreads a
 *  `)`, a command can come after each of these: a `;`, `&`, `|` or new line, a `\` before a new
 *  line, and a word of `AFTER_PAREN` after a blank or a `)`. */
function textStop(line: string, at: number): boolean {
  const char = line.charAt(at)
  if (/[;&|\n]/.test(char)) {
    return true
  }
  if (char === '\\') {
    return line.charAt(at + 1) === '\n'
  }
  AFTER_PAREN.lastIndex = at
  return /[\s)]/.test(line.charAt(at - 1)) && AFTER_PAREN.test(line)
}

/** True when a `}` or a nested `${` comes after `from` in `line`, before a `)` that ends the
 *  level. The scan skips each substitution, backtick pair, quote, ANSI-C quote and escaped character. A `)` that
 *  closes a plain `(` does not end the level. `open` is the count of plain parentheses that are
 *  open at `from`. So a `${...}` expansion with two substitutions in it stays open, as in
 *  `closingParen`.
 *
 *  When `text` is true, no `)` ends the level, and the scan does not count plain parentheses. This
 *  is how bash reads a `${...}` expansion. Only a `}` gives the result true. A nested `${` and each
 *  stop of `textStop` end the scan, with the result false. bash reads each stop as text in an
 *  expansion. But when the reader misreads a `)`, as in the body of a here-document, a command can
 *  come after a stop. Then the caller keeps the result of the scan with `text` false.
 *
 *  `known` holds the result of each index and count of open plain parentheses that an earlier scan
 *  of `line` read. The result of a scan depends only on these two values and on `text`. So the
 *  caller gives one map for each value of `text`. A later scan that reads such a pair gets the
 *  result of the earlier scan. So a scan stops at a known pair, and the text after it is read
 *  once. Many substitutions in one `${...}` then take linear time. */
function braceBeforeParen(
  line: string,
  from: number,
  open: number,
  known: Map<number, boolean>,
  text: boolean,
): boolean {
  // The open plain parentheses. bash reads a plain parenthesis in an expansion as text.
  let depth = open
  // The keys of the pairs that this scan reads. A key holds the index and the depth in one number.
  const passed: number[] = []
  const done = (result: boolean) => {
    for (const at of passed) {
      known.set(at, result)
    }
    return result
  }
  for (let i = from; i < line.length; i++) {
    const char = line.charAt(i)
    const key = i + depth * (line.length + 1)
    const result = known.get(key)
    if (result !== undefined) {
      return done(result)
    }
    passed.push(key)
    if (char === '}') {
      return done(true)
    }
    if (char === '$' && opensExpansion(line, i)) {
      // A nested `${` ends at its own `}`, before the outer one. A `)` in it or after it is text.
      // The reader then keeps the outer expansion open after the `}` of the nested one. So a text
      // scan stops here.
      return done(!text)
    }
    if (text ? textStop(line, i) : char === ')' && depth === 0) {
      return done(false)
    }
    if (char === '\\') {
      i++
    } else if (char === '$' && line.charAt(i + 1) === "'") {
      i = ansiQuoteEnd(line, i + 1)
    } else if (char === "'") {
      const end = line.indexOf("'", i + 1)
      i = end === -1 ? line.length : end
    } else if (char === '"') {
      i = closingQuote(line, i)
    } else if (char === '`') {
      i = closingTick(line, i)
    } else if (char === '(' && /[$<>]/.test(line.charAt(i - 1))) {
      i = closingParen(line, i)
    } else if (!text && (char === '(' || char === ')')) {
      depth += char === '(' ? 1 : -1
    }
  }
  return done(false)
}

/** A simple command: its words, and whether its standard output is the output of the line. It is not when a
 *  pipe takes it, or when a command substitution captures it. */
export interface Command {
  words: string[]
  stdout: boolean
  /** True when a lone `&` ended the command before this one. */
  afterAmp?: true
}

/** The simple commands of a shell line. A command ends at `;`, `&`, `|`, a parenthesis, a backtick or a new line
 *  that no backslash joins. A `#` that starts a word, or that follows a redirect operator, starts a
 *  comment. The reader skips it to the next new line, or, in backticks, to the one that ends them. A
 *  backslash in a comment joins no lines.
 *
 *  A quote or a backslash joins characters into one word. A quote is not part of the word. In an
 *  ANSI-C quote (`$'...'`), a backslash escapes the next character. In double quotes, a
 *  substitution is part of the word, and holds quotes of its own. This is true of `$(...)`, a
 *  backtick pair, `${ cmd; }` and `${| cmd; }`. Each also gives its own commands, before the
 *  command of the word. The text of an arithmetic expansion, `$((...))`, is not a command. Each
 *  substitution in it gives its commands. A substitution with no end gives no commands: bash
 *  refuses the line.
 *  A `$(` that is too deep for `closingParen` also gives no commands. A `${...}` expansion in
 *  double quotes holds quotes of its own too, as in `quoteEnd`. In double quotes, `$$` is a
 *  parameter, so a `(` or a `{` after it starts no substitution and no expansion.
 *  A `${...}` expansion is part of the word, with its spaces, operators and parentheses.
 *  A new line stays in it when the next line has a `}`. A command or process substitution in it
 *  gives its own commands. After the substitution, the rest of the expansion is a new command. */
export function scanCommands(line: string): Command[] {
  const commands: Command[] = []
  let words: string[] = []
  let word = ''
  let open = false
  let quote = ''
  // The open `${` expansions in the current double quote, and the counts of the outer quotes, as
  // in `quoteEnd`.
  let quoteBraces = 0
  const quoteOuter: number[] = []
  // For each open parenthesis, the character before it. After a `$`, it starts a command
  // substitution. After a `$`, a `<` or a `>`, a word can go on after the `)` that ends it.
  const levels: string[] = []
  let substitutions = 0
  let amp = false
  let ticks = false
  // True when the character before is the end of a command or process substitution. The word goes
  // on after it.
  let closed = false
  // True when the character before is a redirect operator, `<` or `>`, out of a `${...}` expansion.
  let redirect = false
  // The open `${` expansions at this level. Each item is the count of the plain parentheses that
  // are open in that expansion. A parenthesis or a backtick starts a new level, and keeps the
  // expansions of the outer level until it ends. The reader cannot tell the `)` of a `case`
  // pattern from the `)` that ends a substitution. So after a `)`, `braceBeforeParen` looks for a
  // `}` or a nested `${` before the `)` that ends the level. When that scan is false, a second scan
  // can read each `)` as text. When a scan gives true, the outer expansions come back.
  //
  // A new line ends each expansion when the next line has no `}`, as in the body of a
  // here-document. bash refuses such a `${` out of a here-document.
  let expansions: number[] = []
  const outer: number[][] = []
  // The results of `braceBeforeParen` on this line. Each later scan uses them again. A scan that
  // reads each `)` as text gives other results, so it has a map of its own.
  const known = new Map<number, boolean>()
  const knownText = new Map<number, boolean>()
  let tickExpansions: number[] = []
  // True when a `case` word came at this level, as the first word of a command, or in a command
  // that starts with a reserved word. Then a `)` can be the `)` of a pattern. So the scan after it
  // starts with no open plain parenthesis, as on `main`. Also, no scan reads each `)` as text.
  //
  // An `esac` word does not clear the value: a pattern or a here-document can hold the word `esac`.
  // A parenthesis starts a new level, and keeps the value of the outer level. At its `)`, the outer
  // level also takes the value of the inner level, because the `)` of a pattern can end a level
  // that bash keeps open.
  let inCase = false
  const outerCase: boolean[] = []
  const endWord = () => {
    if (open) {
      inCase ||= word === 'case' && (words.length === 0 || RESERVED.includes(words[0] as string))
      words.push(word)
      word = ''
      open = false
    }
  }
  // The index in `commands` where the current command starts. The commands of a substitution in
  // double quotes in it go there, so they do not come between the parts of a command that `>&2` or
  // `&>` divides. `shown` holds each of those commands whose output is the output of the line.
  let start = 0
  let shown: Command[] = []
  // `divided` is true when the `&` of a redirect ends the command, as in `>&`, `<&` or `&>`. The
  // command goes on after it. An escaped `>` is text, so `\>&` does not divide the command.
  const endCommand = (piped = false, lone = false, divided = false) => {
    endWord()
    if (words.length > 0) {
      commands.push({
        words,
        stdout: !piped && !ticks && substitutions === 0,
        ...(amp ? { afterAmp: true as const } : {}),
      })
      words = []
    }
    amp = lone
    if (!divided) {
      // bash expands the words of a command in a pipe after the fork, so the pipe takes the output.
      for (const command of piped ? shown : []) {
        command.stdout = false
      }
      start = commands.length
      shown = []
    }
  }
  // The commands of a substitution in double quotes go before the current command. `out` is true
  // when the output of the substitution is the output of the line, as for `${| cmd; }`.
  const spliceInner = (text: string, out = false) => {
    const inner = scanCommands(text).map((command) => ({
      ...command,
      stdout: out && command.stdout,
    }))
    // A spread of a long list into `splice` or `push` overflows the call stack, so these calls add
    // one item at a time.
    const after = commands.splice(start)
    for (const command of [...inner, ...after]) {
      commands.push(command)
    }
    start += inner.length
    for (const command of inner) {
      if (command.stdout) {
        shown.push(command)
      }
    }
  }
  for (let i = 0; i < line.length; i++) {
    const char = line.charAt(i)
    const glued: boolean = closed
    const redirected: boolean = redirect
    closed = false
    redirect = false
    if (quote === "$'" && char === '\\') {
      // In an ANSI-C quote, a backslash escapes the next character. bash decodes each escape. The
      // reader decodes only `\'`, `\"`, `\\` and `\?`, and keeps the backslash of another escape.
      const next = line.charAt(++i)
      word += `'"\\?`.includes(next) ? next : `\\${next}`
    } else if (quote.endsWith("'") && char !== "'") {
      word += char
    } else if (char === '\\' && quote !== "'") {
      if (line.startsWith('\n', i + 1) || line.startsWith('\r\n', i + 1)) {
        // A backslash before a new line joins the two lines, and adds no character to the word.
        // The next character keeps the state of the character before the backslash.
        i += line.charAt(i + 1) === '\r' ? 2 : 1
        closed = glued
        redirect = redirected
      } else {
        // The next character is part of the word. A backslash at the end of the string adds no character.
        const next = line.charAt(++i)
        // In double quotes the shell keeps the backslash before any character but these four.
        word += quote === '"' && !'$`"\\'.includes(next) ? `\\${next}` : next
        open = true
      }
    } else if (quote === '"' && quoteBraces > 0 && line.startsWith('$$', i)) {
      // `$$` is a parameter, so a `'` after it is a plain quote.
      word += '$$'
      i++
    } else if (quote === '"' && quoteBraces > 0 && opensExpansionQuote(line, i)) {
      // This branch reads a quote in an expansion in double quotes. The quote is part of the word.
      // When no `'` ends it, the word goes to the end of the text.
      const end = expansionQuoteEnd(line, i) ?? line.length
      word += line.slice(i, end + 1)
      i = end
    } else if (quote === '"' && char === '$' && opensExpansion(line, i)) {
      quoteBraces++
      word += '${'
      i++
    } else if (quote === '"' && char === '}' && quoteBraces > 0) {
      quoteBraces--
      word += char
    } else if (quote === '"' && char === '"' && quoteBraces + quoteOuter.length > 0) {
      // A `"` in an expansion opens a new quote. The `"` that ends that quote gives back the
      // expansions of the outer quote. The word does not keep these quotes.
      if (quoteBraces > 0) {
        quoteOuter.push(quoteBraces)
        quoteBraces = 0
      } else {
        quoteBraces = quoteOuter.pop() as number
      }
    } else if (quote !== '' && quote.endsWith(char)) {
      quote = ''
    } else if (quote === '"' && line.startsWith('$$', i)) {
      // `$$` is a parameter, so a `(` or a `{` after it starts no substitution and no expansion.
      word += '$$'
      i++
    } else if (quote === '"' && char === '$' && line.startsWith('(', i + 1)) {
      const end = closingParen(line, i + 1)
      // In `$((...))`, the inner parentheses end at the `)` before the last one. bash reads that
      // text as arithmetic. The text is not a command, but bash runs each substitution in it. So
      // the reader goes on in the text, as in double quotes.
      if (line.startsWith('((', i + 1) && closingParen(line, i + 2) === end - 1) {
        word += '$(('
        i += 2
        continue
      }
      if (end < line.length) {
        spliceInner(line.slice(i + 2, end))
      }
      word += line.slice(i, end + 1)
      i = end
    } else if (quote === '"' && char === '$' && opensSubstitution(line, i)) {
      // A bash 5.3 substitution of commands is part of the word. Its commands come before the
      // command of the word. bash takes the output of `${ cmd; }`, and not of `${| cmd; }`.
      const end = closingBrace(line, i + 1)
      if (end === undefined) {
        word += line.slice(i)
        i = line.length
      } else {
        spliceInner(
          line.slice(i + 3, end),
          line.charAt(i + 2) === '|' && !ticks && substitutions === 0,
        )
        word += line.slice(i, end + 1)
        i = end
      }
    } else if (quote === '"' && char === '`') {
      // In a backtick pair in double quotes, bash removes a backslash before `$`, a backtick, a
      // backslash or a double quote. Then it reads the text as commands.
      const end = tickEnd(line, i)
      if (end < line.length) {
        spliceInner(line.slice(i + 1, end).replace(/\\([$`\\"])/g, '$1'))
      }
      word += line.slice(i, end + 1)
      i = end
    } else if (quote !== '') {
      word += char
    } else if (char === "'" || char === '"') {
      quote = char
      open = true
    } else if (char === '$' && line.charAt(i + 1) === "'") {
      quote = "$'"
      open = true
      i++
    } else if (char === '$' && (opensExpansion(line, i) || line.charAt(i + 1) === '$')) {
      // `$$` is a parameter, so a `{` after it opens no expansion.
      if (line.charAt(i + 1) === '{') {
        expansions.push(0)
      }
      word += line.slice(i, i + 2)
      open = true
      i++
    } else if (
      expansions.length > 0 &&
      (char === '}' ||
        /[^\S\n]|[;|&)]/.test(char) ||
        (char === '\n' && /^\n[^\n]*\}/.test(line.slice(i))) ||
        (char === '(' && !/[$<>]/.test(line.charAt(i - 1))))
    ) {
      // A parenthesis in the expansion is plain text, unless it starts a command or process
      // substitution. The expansion keeps the count of its open plain parentheses. A `)` with no
      // open `(` does not change the count.
      const parens = expansions.pop() as number
      if (char !== '}') {
        expansions.push(char === '(' ? parens + 1 : char === ')' ? Math.max(parens - 1, 0) : parens)
      }
      word += char
      open = true
    } else if (char === '#' && (redirected || (!open && !glued))) {
      // A comment ends before the next new line. In a backtick substitution it also ends before
      // the backtick that ends it. Each character in it, such as a quote, is plain text.
      const length = line.slice(i).search(ticks ? /[\n`]/ : /\n/)
      i = length === -1 ? line.length : i + length - 1
    } else if (char === '(') {
      endCommand()
      levels.push(line.charAt(i - 1))
      substitutions += line.charAt(i - 1) === '$' ? 1 : 0
      outer.push(expansions)
      expansions = []
      outerCase.push(inCase)
      inCase = false
    } else if (char === ')') {
      endCommand()
      const pattern: boolean = inCase
      inCase = outerCase.pop() === true || pattern
      const before = levels.pop()
      substitutions -= before === '$' ? 1 : 0
      closed = before === '$' || before === '<' || before === '>'
      const frame = outer.pop() ?? []
      // When `frame` is empty, the result is empty. So only a `)` in an open expansion starts the
      // scan, which can read to the end of the line. The scan starts with the open plain
      // parentheses of the inner expansion. After the `)` of a `case` pattern, a plain parenthesis
      // can hide the `)` of the substitution, so the scan starts with none.
      //
      // When the inner level and this level hold no `case` word, this `)` ends the substitution.
      // bash then reads each `)` in the expansion as text, to its `}` (#842). So when the first
      // scan is false, a second scan reads each `)` as text. It runs only when one expansion is
      // open. A `}` closes only one expansion, so the reader keeps the others open after it.
      expansions =
        frame.length > 0 &&
        (braceBeforeParen(line, i + 1, pattern ? 0 : (frame.at(-1) as number), known, false) ||
          (!inCase && frame.length === 1 && braceBeforeParen(line, i + 1, 0, knownText, true)))
          ? frame
          : []
    } else if (char === '`') {
      endCommand()
      ticks = !ticks
      closed = !ticks
      if (ticks) {
        tickExpansions = expansions
        expansions = []
      } else {
        expansions = tickExpansions
      }
    } else if (char === '|') {
      // `||` is a list operator, and `|` or `|&` is a pipe. The second `|` of `||` ends no command.
      endCommand(line.charAt(i + 1) !== '|')
    } else if (char === '&') {
      endCommand(
        false,
        line.charAt(i - 1) !== '&' && line.charAt(i + 1) !== '&',
        redirected || line.charAt(i + 1) === '>',
      )
    } else if (/[;\n]/.test(char)) {
      endCommand()
      expansions = []
    } else if (/\s/.test(char)) {
      endWord()
    } else {
      word += char
      open = true
      redirect = expansions.length === 0 && (char === '<' || char === '>')
    }
  }
  endCommand()
  return commands
}

/** The simple commands of a shell line, each as its words. */
export const commandsOf = (line: string): string[][] => scanCommands(line).map(({ words }) => words)

/** The part of `word` after its last `/` or `\`. It is empty when `word` ends in a separator. */
const baseName = (word: string) =>
  word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1)

/** The wrappers that are also programs on disk. `exec` is a shell builtin only, so a path to `exec`
 *  names a script. */
const PROGRAM_WRAPPERS = ['env', 'command', 'nohup']

/** True when `word` is a wrapper: its name, or an absolute path to a program wrapper, as in
 *  `/usr/bin/env`, `C:\Program Files\Git\usr\bin\env.exe` or `\\server\tools\env.exe`. A relative
 *  path, or a path that starts with `~` or a variable, names a script of the hook, so it is not a
 *  wrapper. */
const isWrapper = (word: string) =>
  WRAPPERS.includes(word) ||
  (/^(?:\/|\\\\|[A-Za-z]:[\\/])/.test(word) &&
    PROGRAM_WRAPPERS.includes(baseName(word).replace(/\.exe$/i, '')))

/** The index of the command word in the words of a simple command. A variable assignment and a
 *  wrapper (`isWrapper`) come before it. The index is the length of `words` when no word is left. */
export function commandWordAt(words: string[]): number {
  let at = 0
  while (
    at < words.length &&
    (isAssignment(words[at] as string) || isWrapper(words[at] as string))
  ) {
    at++
  }
  return at
}

/** True when `word` runs Claude Code: `claude`, or a path that ends in it, with an optional `.exe`. A `/`
 *  or a `\` separates the directories of the path, as in `C:\Tools\claude.exe`. The name must be lower case. The
 *  `.exe` can be in upper or lower case. */
export function isClaude(word: string): boolean {
  return baseName(word).replace(/\.exe$/i, '') === 'claude'
}

/** The arguments of each simple command of `line` that runs `claude`, as lists of words. */
export function claudeArguments(line: string): string[][] {
  return commandsOf(line).flatMap((words) => {
    const at = commandWordAt(words)
    return at < words.length && isClaude(words[at] as string) ? [words.slice(at + 1)] : []
  })
}

/** Where a simple command sends its standard output. */
export type Sink = 'stdout' | 'stderr' | 'other'

/** A word that holds a redirect of an output: an optional file descriptor, `>` or `>>`, and a target. */
const REDIRECT = /^(\d*)>>?(.*)$/

/** Where the simple command `commands[index]` sends its standard output. A pipe or a command substitution
 *  takes it, which gives `other`. A redirect of file descriptor 1
 *  moves it: to stderr for `>&2` and `>/dev/stderr`, and to a file for any other target. The scanner ends a
 *  command at `&`, so the `2` of `>&2` is the first word of the next command. A redirect of another descriptor,
 *  such as `2>/dev/null`, leaves standard output where it is. */
export function sinkOf(commands: Command[], index: number): Sink {
  const { words, stdout } = commands[index] as Command
  for (const [at, word] of words.entries()) {
    const match = REDIRECT.exec(word)
    if (match === null || (match[1] !== '' && match[1] !== '1')) {
      continue
    }
    const target = match[2] === '' ? words[at + 1] : match[2]
    if (target !== undefined) {
      return target === '/dev/stderr' ? 'stderr' : 'other'
    }
    const next = commands[index + 1]?.words[0]
    if (next !== '1') {
      return next === '2' ? 'stderr' : 'other'
    }
  }
  // The scanner ends the command of `&>file` at the `&`. The next command then starts with the redirect.
  const following = commands[index + 1]
  if (following?.afterAmp && following.words[0]?.startsWith('>')) {
    return 'other'
  }
  return stdout ? 'stdout' : 'other'
}

/** What an `echo` or `printf` command prints to standard output. `json` is the object of an argument that is a
 *  JSON object. `text` is the arguments, joined by a space. */
export interface Printed {
  json: Record<string, unknown> | undefined
  text: string
}

const PRINTERS = ['echo', 'printf']

/** The words that start a branch of a shell block. They come before the command word. */
const BLOCK_WORDS = ['then', 'else', 'do', '{', '!']

/** The index of the command word in the words of a simple command, like `commandWordAt`, but a word that
 *  starts a branch of a shell block (`then`, `else`, `do`, `{`, `!`) comes before it too. */
export function statementAt(words: string[]): number {
  let at = 0
  for (;;) {
    at += commandWordAt(words.slice(at))
    if (!BLOCK_WORDS.includes(words[at] as string)) {
      return at
    }
    at++
  }
}

/** The name of the command of the simple command `words`, without its path. */
const nameOf = (words: string[]) => path.posix.basename(words[statementAt(words)] ?? '')

/** True when the command word of the simple command `words` is `echo` or `printf`. */
export const isPrinter = (words: string[]) => PRINTERS.includes(nameOf(words))

/** The arguments of a printer that it prints: no option such as `-n`, and no redirect with its target. */
function printedArguments(words: string[]): string[] {
  const kept: string[] = []
  for (let at = 0; at < words.length; at++) {
    const word = words[at] as string
    const redirect = REDIRECT.exec(word)
    if (redirect === null) {
      if (!/^-[neE]+$/.test(word)) {
        kept.push(word)
      }
    } else if (redirect[2] === '') {
      at++
    }
  }
  return kept
}

/** The JSON object that `word` holds, or undefined when the word is not one. */
function objectIn(word: string): Record<string, unknown> | undefined {
  if (!word.trim().startsWith('{')) {
    return undefined
  }
  try {
    return JSON.parse(word)
  } catch {
    return undefined
  }
}

/** `text` without the `\n` pairs at its end, which a `printf` format prints as new lines. */
function withoutTrailingNewlines(text: string): string {
  let end = text.length
  while (text.startsWith('\\n', end - 2) && end >= 2) {
    end -= 2
  }
  return text.slice(0, end)
}

/** What the `echo` and `printf` commands of `commands` print to standard output. A command that prints a JSON
 *  object gives one item for each object. Any other gives one item with `json` undefined. A command that
 *  sends its output to stderr or a file prints nothing here. */
export function printedBy(commands: Command[]): Printed[] {
  return commands.flatMap(({ words }, index): Printed[] => {
    if (!isPrinter(words) || sinkOf(commands, index) !== 'stdout') {
      return []
    }
    const args = printedArguments(words.slice(statementAt(words) + 1))
    // `printf` turns a `\n` of its format into a new line. `echo` prints the two characters.
    const printf = nameOf(words) === 'printf'
    const objects = args.flatMap((arg) => {
      const json = objectIn(printf ? withoutTrailingNewlines(arg) : arg)
      return json === undefined ? [] : [{ json, text: arg }]
    })
    return objects.length > 0 ? objects : [{ json: undefined, text: args.join(' ') }]
  })
}
