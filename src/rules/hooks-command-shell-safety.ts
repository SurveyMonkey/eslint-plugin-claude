// The hooks reference says to quote shell variables, and warns that a command hook runs with the full
// permissions of the user (docs/rules/hooks-command-shell-safety.md). The rule is a heuristic. The two
// patterns are the choice of the plugin:
// - a shell variable outside quotes;
// - `rm` with a recursive flag on a variable that is unquoted or that holds hook input.
// It reads a shell-form command, and the repository scripts that the command runs. A script of another language
// and a file that the rule cannot read inside the repository give no report (ADR 001, Decision 14).
import path from 'node:path'
import type { Rule } from 'eslint'
import { docsUrl } from '../docs-url.ts'
import {
  argsOf,
  HOOKS_TARGET,
  handlersOf,
  hooksListener,
  memberOf,
  PATH_VARIABLES,
  stringOf,
} from '../hooks-config.ts'
import { placeholderFolders, scriptsRun, scriptText } from '../hooks-files.ts'
import {
  ansiQuoteEnd,
  closingBrace,
  closingParen,
  commandsOf,
  commandWordAt,
  expansionQuoteEnd,
  MAX_NESTING,
  nestsTooDeep,
  opensExpansionQuote,
  tickEnd,
} from '../shell-words.ts'

const name = 'hooks-command-shell-safety' as const

/** A script that is not a shell script, by its extension. */
const OTHER_LANGUAGE = /\.(?:py|js|mjs|cjs|ts|rb|ps1|bat|cmd)$/i
const SHELL_SHEBANG = /^#!.*\b(?:ba|z|da|k)?sh\b/
/** The name after `${`: a variable (with an optional `!`), a positional parameter, `@` or `*`. An operator can follow it.
 *  A `#` after `${` gives a length, as in `${#NAME}`, so the pattern does not match it.
 *  A `!` before a variable name gives an indirect expansion, as in `${!NAME}`. The name keeps the `!`.
 *  The list of names, `${!PREFIX*}` or `${!PREFIX@}`, does not match: a name holds no blank and no glob. */
const BRACE_NAME = String.raw`\{(?!![A-Za-z_]\w*[*@]\})(!?[A-Za-z_]\w*|\d+|[@*])`
/** The name after a `$` with no brace. bash reads one digit only, so `$10` is `$1` and a `0`. */
const BARE_NAME = String.raw`([A-Za-z_]\w*|\d|[@*])`
/** A variable or a positional or special parameter, as the scan of `unquotedVariables` reads one. */
const PARAMETER = new RegExp(String.raw`\$(?:${BRACE_NAME}|${BARE_NAME})`, 'g')
/** A copy of `PARAMETER` with the `y` flag. It matches only at `lastIndex`, so the match needs no slice. */
const PARAMETER_AT = new RegExp(PARAMETER.source, 'y')
/** A variable or a positional or special parameter in an operand of `rm`. At the same `$`, it gives
 *  the same name as `PARAMETER`. A brace form must have a `}` after it. The match does not take the
 *  text of the form, so it also finds a name in the operand, as in `${X:-$Y}` and `${X:-${Y}}`. */
const VARIABLE = new RegExp(String.raw`\$(?:${BRACE_NAME}(?=[^}]*\})|${BARE_NAME})`, 'g')
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/
/** The reserved words of bash 5.3 (`compgen -k`), a copy of `RESERVED` in `src/shell-words.ts`.
 *  After most of them, the next word is in command position. `function` and `time -p` are not
 *  read as bash reads them. */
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
/** The declaration commands of bash 5.3 (man bash, "PARAMETERS"). bash reads a
 *  `NAME=value` argument of one of them as an assignment. */
const DECLARATIONS = ['alias', 'declare', 'typeset', 'export', 'readonly', 'local']
/** A word that starts with a redirect, as in `>out`, `2>/dev/null` and `>&2`. */
const REDIRECT = /^\d*[<>]/
/** A redirect with no target in it, as in `>` or `2>`. The target is the next word. */
const REDIRECT_OPERATOR = /^\d*[<>][<>&|]*[ \t]*$/

/** Where a word is in a simple command, for the scan of `unquotedVariables`:
 *  - `start`: the first word of a command, or a word after a reserved word other than `for` and
 *    `select`. A reserved word and `[[` count here.
 *  - `command`: a word after an assignment. It can be one more assignment, or the command name.
 *  - `declaration`: an argument of a declaration command. `NAME=value` is an assignment.
 *  - `argument`: an argument of another command. bash splits the value of `NAME=value`. */
type Position = 'start' | 'command' | 'declaration' | 'argument'

/** The position of the next word, after the word `word` at `position`. A redirect does not
 *  change the position. */
function positionAfter(position: Position, word: string): Position {
  if (position === 'declaration' || position === 'argument' || REDIRECT.test(word)) {
    return position
  }
  if (ASSIGNMENT.test(word)) {
    return 'command'
  }
  if (position === 'start' && (word === 'for' || word === 'select')) {
    // A name follows `for` and `select`. A reserved word there is a plain word.
    return 'argument'
  }
  if (position === 'start' && RESERVED.includes(word)) {
    return 'start'
  }
  return DECLARATIONS.includes(word) ? 'declaration' : 'argument'
}

/** Where the scan of `unquotedVariables` is in a `case` command (man bash, "Compound Commands"):
 *  - `subject`: the word after `case`.
 *  - `in`: the word `in`.
 *  - `pattern`: the first word of a pattern list. An `esac` word there ends the command.
 *  - `patterns`: the rest of a pattern list, to its `)`.
 *  - `''`: out of a `case` command, or in the commands of an item.
 *  bash splits no word in the first four. A `;;`, `;&` or `;;&` opens the next pattern list. As
 *  for `inCase` in `src/shell-words.ts`, the state reads the words only. Unlike `inCase`, it keeps
 *  no stack of nested `case` commands. */
type CasePart = 'subject' | 'in' | 'pattern' | 'patterns' | ''

/** The part of a `case` command after the word `word` at `position`, in the part `part`. The
 *  shell removes each backslash and new line pair first, so `es\<nl>ac` is `esac`. */
function casePartAfter(part: CasePart, position: Position, word: string): CasePart {
  const plainWord = word.replaceAll('\\\n', '')
  if (part === 'pattern') {
    return plainWord === 'esac' ? '' : 'patterns'
  }
  if (part === 'subject') {
    return 'in'
  }
  if (part === 'in') {
    return 'pattern'
  }
  return part === '' && position === 'start' && plainWord === 'case' ? 'subject' : part
}

/** A here-document that a `<<` or `<<-` operator opens. bash reads its body after the next new line. */
interface HereDocument {
  delimiter: string
  /** True when a part of the delimiter word is quoted. Then bash expands nothing in the body. */
  quoted: boolean
  /** True for `<<-`. bash removes the tabs at the start of each line, after it joins a backslash
   *  and new line pair. */
  strip: boolean
}

/** The here-document of the `<<` operator at `i` in `text`. The delimiter is the next word, after
 *  quote removal (man bash, "Here Documents"). */
function hereDocumentAt(text: string, i: number): HereDocument {
  const strip = text.charAt(i + 2) === '-'
  let j = i + (strip ? 3 : 2)
  while (/[ \t]/.test(text.charAt(j))) {
    j++
  }
  let delimiter = ''
  let quoted = false
  while (j < text.length && !/[\s;&|()<>]/.test(text.charAt(j))) {
    const char = text.charAt(j)
    if (char === '$' && /['"]/.test(text.charAt(j + 1))) {
      // bash removes the `$` of `$'...'` and `$"..."`. The quote that follows it is a quote.
      j++
    } else if (char === '\\') {
      // The shell removes a backslash and new line pair. Another backslash quotes the next character.
      const next = text.charAt(j + 1)
      quoted ||= next !== '\n'
      delimiter += next === '\n' ? '' : next
      j += 2
    } else if (char === "'" || char === '"') {
      const end = text.indexOf(char, j + 1)
      const stop = end === -1 ? text.length : end
      quoted = true
      delimiter += text.slice(j + 1, stop)
      j = stop + 1
    } else {
      delimiter += char
      j++
    }
  }
  return { delimiter, quoted, strip }
}

/** The body of the here-document `here` that starts at `start` in `text`: the index of its
 *  delimiter line, and the index after that line. A line that is the delimiter alone ends the
 *  body. With no such line, the body goes on to the end of the text. With an unquoted delimiter,
 *  a backslash and new line pair joins two lines first. */
function hereDocumentBody(
  text: string,
  start: number,
  here: HereDocument,
): { end: number; next: number } {
  let lineStart = start
  let logical = ''
  for (let at = start; at <= text.length; ) {
    const stop = text.indexOf('\n', at)
    const end = stop === -1 ? text.length : stop
    const part = text.slice(at, end)
    at = end + 1
    if (!here.quoted && /(?<!\\)(?:\\\\)*\\$/.test(part)) {
      logical += part.slice(0, -1)
      continue
    }
    logical += part
    if ((here.strip ? logical.replace(/^\t+/, '') : logical) === here.delimiter) {
      return { end: lineStart, next: at }
    }
    logical = ''
    lineStart = at
  }
  return { end: text.length, next: text.length }
}

/** The end of a word: a blank, an operator or the end of the text. The shell removes each
 *  backslash and new line pair first, so a pair can come before it. */
const WORD_END = /(?:\\\n)*(?:$|[\s;&|()<>])/y
/** True when `word` is at `i` in `text` as a whole word. */
function wordAt(text: string, i: number, word: string): boolean {
  WORD_END.lastIndex = i + word.length
  return text.startsWith(word, i) && WORD_END.test(text)
}
/** A variable that gets a value from `jq` or `cat`, which read the hook input, or from `read`. */
const DERIVED =
  /(?:^|[\s;])([A-Za-z_]\w*)=\$\([^)\n]*\b(?:cat|jq)\b|\bread\s+(?:-\w+\s+)*([A-Za-z_]\w*)/g

/** The name that the scan gives to the result of a bash 5.3 `${| cmd; }` substitution. The message
 *  shows the form, and no `rm` operand has that name. */
const RESULT = '{| cmd; }'
/** `PARAMETER`, and also the start of a `${| cmd; }` substitution. */
const PARAMETER_OR_RESULT = new RegExp(String.raw`${PARAMETER.source}|\$\{\|`, 'g')

/** The name of each variable, parameter and `${| cmd; }` result in `text`, also one in quotes. */
const parametersIn = (text: string) =>
  [...text.matchAll(PARAMETER_OR_RESULT)].map((match) => match[1] ?? match[2] ?? RESULT)

/** Adds each name of `from` to the end of `into`. A spread puts each name in one argument of one
 *  call, and more than about 100,000 arguments can throw a RangeError. */
function append(into: string[], from: readonly string[]): void {
  for (const item of from) {
    into.push(item)
  }
}

/** An open `${...}` expansion in double quotes: the index of its `$`, and each `'` and `"` in the
 *  ANSI-C quotes of its word. */
interface Expansion {
  at: number
  quotes: string
}

/** The start of an expansion with a value operator: `-`, `=`, `+` or `?`, with or without `:`. */
const VALUE_OPERATOR = /^\$\{!?(?:[A-Za-z_]\w*|\d+|[-@*#?$!])(?:\[[^\]]*\])?:?[-=+?]/

/** True when bash 5.3.9 refuses the `expansion` in double quotes in `text` ("bad substitution").
 *  bash decodes each `$'...'` in the word of a value operator, and then reads the word again. So
 *  `"${x:-$'"'}"` gives `${x:-"}`, which has no `}`. The check is that the decoded quotes do not
 *  pair. Then bash does not run the command. bash does not read the word of a pattern
 *  operator again, as in `"${x#$'"'}"`. The reader does not decode an escape, as in `$'\x22'`. */
function refuses(text: string, expansion: Expansion): boolean {
  const odd = (quote: string) => expansion.quotes.split(quote).length % 2 === 0
  return VALUE_OPERATOR.test(text.slice(expansion.at)) && (odd("'") || odd('"'))
}

/** The names of the variables outside quotes in the shell text `text`. The scan skips an assignment value, a
 *  `[[ ]]` test, a comment, an ANSI-C quote and a special parameter. An assignment is a `NAME=value` word
 *  before the command name or after a declaration command. A test starts at a `[[` word in command
 *  position (`positionAfter`). It scans the inside of a substitution or a backtick pair on its
 *  own, with a new quote level. This is also true for a bash 5.3 substitution
 *  of commands (`${ cmd; }` or `${| cmd; }`) in double quotes. Out of quotes, the scan reads that
 *  form as plain text at the same level. There, bash splits the result of `${| cmd; }`, so the
 *  scan adds the name `{| cmd; }` for it. In a backtick pair, a comment ends at the
 *  closing backtick. A `#` starts a comment only at the start of a word, and not in a
 *  `${...}` expansion. As in `closingParen`, each parenthesis level has its own count of open `${`
 *  expansions. `nesting` is the number of substitutions and backtick pairs that hold `text`.
 *
 *  The scan also skips the word and the patterns of a `case` command (`CasePart`), and the body
 *  of a here-document. bash splits no word in them. It scans each `${ cmd; }` in a `case` word.
 *  With an unquoted delimiter, the scan reads a body as text in double quotes, but a `"` in it is
 *  plain text. So it scans each substitution in the body. `body` is true for that scan. A quoted
 *  delimiter stops each expansion, so the scan skips the body.
 *
 *  In double quotes, a `${...}` expansion holds quotes of its own, as in `quoteEnd` of
 *  `src/shell-words.ts`. A `"` in it opens a new quote. A `'...'` or a `$'...'` in it is a quote
 *  too, so `"${x:-'"'}"` is one word. The scan reads the text of such a quote as a body. When no
 *  `'` ends such a quote, bash runs no part of the text, and the scan stops with no more names.
 *  When bash refuses the expansion (`refuses`), it does not run that command, or the commands
 *  after it on the line. So the scan drops the names of those commands, and goes on at the next
 *  line. In a subshell, bash stops only the subshell: a `( ... )` level, or a command before `&`
 *  or in a pipeline. So the scan goes on after it.
 *
 *  The scan stops and fails closed in three cases. Then each variable, parameter and `${| cmd; }`
 *  result in the rest of the text counts, also one in quotes:
 *  - `closingParen` can stop at its depth limit, also in a `${ cmd; }` (`nestsTooDeep`). That
 *    limit counts only the levels in double quotes, `"$(` and `"${ cmd; }"`. So a chain of `$(`
 *    with no quotes does not get to it.
 *  - A substitution or a backtick pair is deeper than `MAX_NESTING`. The scan reads each level
 *    with one more call, so this limit keeps the call stack small (#960).
 *  - `closingBrace` reads 101 levels of `"${ cmd; }"`, and stops at level 102. */
function unquotedVariables(text: string, nesting = 0, body = false): string[] {
  const names: string[] = []
  // In the body of a here-document, the quote `<<` holds the whole text. No character ends it.
  let quote = body ? '<<' : ''
  let test = false
  let wordStart = 0
  // The position of the word at `wordStart`, and the positions of the outer parenthesis levels.
  let position: Position = 'start'
  const positions: Position[] = []
  let casePart: CasePart = ''
  // The here-documents of the line, in order. Their bodies start after the next new line.
  const pending: HereDocument[] = []
  // For each outer parenthesis level, `<` or `>` for a process substitution, `((` for an
  // arithmetic command, `(=` for an array value, or `(` for another level. `arithmetic` counts
  // the `((` levels.
  const substitutions: string[] = []
  let arithmetic = 0
  // The open brackets of `$[...]` and of an assignment subscript. bash reads arithmetic in them,
  // and a blank in them ends no word.
  let subscript = 0
  // The open `${` expansions at this level, and the counts of the outer levels.
  let braces = 0
  const outer: number[] = []
  // The number of outer levels with an open expansion. `bare` reads it in constant time.
  let open = 0
  // The open `${` expansions in the current double quote, and those of the outer quotes, as in
  // `quoteEnd` of `src/shell-words.ts`.
  let quoteOpen: Expansion[] = []
  const quoteOuter: Expansion[][] = []
  // The number of names before the current command. When bash refuses an expansion in the
  // command, `refused` is that number, and `refusedLevel` is the parenthesis level. The scan drops
  // the names after `refused` at the end of the line, or at the end of a subshell (`keep`).
  // `piped` is true in a pipeline of two or more commands, where each command is a subshell.
  let commandStart = 0
  let refused: number | undefined
  let refusedLevel = 0
  let piped = false
  /** Drops the names of the refused commands, and goes on with the next command. */
  const keep = () => {
    names.length = refused ?? names.length
    refused = undefined
  }
  /** Each variable, parameter and `${| cmd; }` result in `rest` counts, also one in quotes. */
  const failClosed = (rest: string) => {
    refused = undefined
    append(names, parametersIn(rest))
  }
  // True when the next character starts a word. The shell removes each backslash and new line
  // pair first, so a pair does not change `boundary`.
  let boundary = true
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i)
    const before: boolean = boundary
    boundary = false
    // True when no `${...}` expansion or subscript holds the scan, also through a process
    // substitution in an expansion. There, a blank ends no word, and `[[` starts no test.
    const bare = braces === 0 && open === 0 && subscript === 0
    if (quote === "'") {
      quote = char === "'" ? '' : quote
    } else if (quote === '' && char === '$' && text.charAt(i + 1) === "'") {
      // An ANSI-C quote expands no variable. A backslash in it escapes the next character, so
      // `\'` does not end it. In double quotes, `$'` is plain text, but not in an expansion.
      i = ansiQuoteEnd(text, i + 1)
    } else if (char === '$' && text.startsWith('(', i + 1)) {
      const end = closingParen(text, i + 1)
      if (nesting >= MAX_NESTING || (end === text.length && nestsTooDeep(text, i + 1))) {
        // The scan cannot find the quotes past a limit. bash reads the deeper levels. So each
        // variable, parameter and `${| cmd; }` result in the rest counts as out of quotes, also
        // one in quotes.
        failClosed(text.slice(i + 2))
        break
      }
      append(names, unquotedVariables(text.slice(i + 2, end), nesting + 1))
      i = end
    } else if (char === '`') {
      if (nesting >= MAX_NESTING) {
        failClosed(text.slice(i + 1))
        break
      }
      const end = tickEnd(text, i)
      // In backticks, the shell removes a backslash before `$`, a backtick or a backslash. When
      // the pair is in double quotes, it also removes one before a double quote.
      const escaped = quote === '"' ? /\\([$`\\"])/g : /\\([$`\\])/g
      const inner = text.slice(i + 1, end).replace(escaped, '$1')
      append(names, unquotedVariables(inner, nesting + 1))
      i = end
    } else if (char === '\\') {
      i++
      boundary = before && text.charAt(i) === '\n'
      if (boundary && wordStart === i - 1) {
        // The shell removes the pair, so the next word starts after the new line.
        wordStart = i + 1
      }
    } else if (
      (quote !== '' || casePart !== '') &&
      char === '$' &&
      /^\{[\s|]/.test(text.slice(i + 1, i + 3))
    ) {
      // bash 5.3 runs the commands of `${ cmd; }` in double quotes, in the body of a
      // here-document and in a word of a `case` command. It splits a variable in them.
      const end = nesting >= MAX_NESTING ? undefined : closingBrace(text, i + 1)
      // A `closingParen` in the substitution can stop at its limit. Then `closingBrace` gives the
      // length of the text, as for a `}` that is not there.
      if (end === undefined || (end === text.length && nestsTooDeep(text, i + 1))) {
        failClosed(text.slice(i + 2))
        break
      }
      append(names, unquotedVariables(text.slice(i + 2, end), nesting + 1))
      i = end
    } else if (quote === '"' && quoteOpen.length > 0 && text.startsWith('$$', i)) {
      // `$$` is a parameter, so a `'` after it is a plain quote.
      i++
    } else if (quote === '"' && quoteOpen.length > 0 && opensExpansionQuote(text, i)) {
      // This branch reads a quote in an expansion in double quotes. bash splits no variable in it,
      // but it runs a substitution in it. So the scan reads the quote as the body of a
      // here-document. There, the `'` of `$'` is text.
      const end = expansionQuoteEnd(text, i)
      if (end === undefined) {
        // No `'` ends the quote, so bash runs no part of the text.
        break
      }
      if (char === '$') {
        // bash decodes the quote, and then reads the word again (`refuses`).
        const expansion = quoteOpen.at(-1) as Expansion
        expansion.quotes += text.slice(i + 2, end).replace(/[^'"]/g, '')
      }
      append(names, unquotedVariables(text.slice(i + 1, end), nesting, true))
      i = end
    } else if (quote === '"' && char === '$' && /^\{[^\s|]/.test(text.slice(i + 1, i + 3))) {
      quoteOpen.push({ at: i, quotes: '' })
      i++
    } else if (quote === '"' && char === '}' && quoteOpen.length > 0) {
      if (refuses(text, quoteOpen.pop() as Expansion) && refused === undefined) {
        refused = commandStart
        refusedLevel = substitutions.length
      }
    } else if (quote === '"' && char === '"' && quoteOpen.length + quoteOuter.length > 0) {
      // A `"` in an expansion opens a new quote. The `"` that ends that quote gives back the
      // expansions of the outer quote.
      if (quoteOpen.length > 0) {
        quoteOuter.push(quoteOpen)
        quoteOpen = []
      } else {
        quoteOpen = quoteOuter.pop() as Expansion[]
      }
    } else if (quote !== '') {
      quote = char === quote ? '' : quote
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '#' && before && braces === 0) {
      // The comment ends before the next new line, which the next pass reads. A comment is no
      // word, so it does not change the part of a `case` command.
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end - 1
      wordStart = i + 1
    } else if (char === '}' && braces > 0) {
      braces--
    } else if (
      char === '[' &&
      (subscript > 0 ||
        (position !== 'argument' &&
          position !== 'declaration' &&
          /^[A-Za-z_]\w*$/.test(text.slice(wordStart, i))))
    ) {
      // A subscript is an assignment at each position but `argument` and `declaration`. There, as
      // in `declare a[1<<2]=1`, bash opens a here-document at `<<`. A `[` in a subscript nests,
      // also in an expansion, as in `$[ ${a[1]} << 2 ]`.
      subscript++
    } else if (char === ']' && subscript > 0) {
      subscript--
    } else if (bare && before && position === 'start' && wordAt(text, i, '[[')) {
      // bash reads `[[` as a test only as a whole word in command position.
      test = true
      i++
    } else if (bare && before && wordAt(text, i, ']]')) {
      test = false
      i++
    } else if (char === '$' && text.charAt(i + 1) === '$') {
      // `$$` is a parameter, so a `{` after it opens no expansion.
      i++
    } else if (char === '$') {
      PARAMETER_AT.lastIndex = i
      // Out of quotes, bash splits the result of `${| cmd; }`, the value of REPLY.
      const result = text.startsWith('{|', i + 1) ? RESULT : undefined
      const match = test ? null : PARAMETER_AT.exec(text)
      const found = match === null ? result : ((match[1] ?? match[2]) as string)
      // A `NAME=` word is an assignment at each position but `argument`. There, bash splits it.
      const assignment = position !== 'argument' && ASSIGNMENT.test(text.slice(wordStart, i))
      // bash splits no word of a `case` command but the commands of its items.
      if (!test && found !== undefined && !assignment && casePart === '') {
        names.push(found)
      }
      if (/^\{[^\s|]/.test(text.slice(i + 1, i + 3))) {
        // The scan reads the expansion one character at a time, so a quote in it is a quote. A
        // blank or a `|` after `${` opens a bash 5.3 substitution of commands, not an expansion.
        braces++
        i++
      } else if (text.charAt(i + 1) === '[') {
        subscript++
        i++
      }
    } else {
      if (char === '\n') {
        // bash runs the next line after a refused expansion.
        keep()
        commandStart = names.length
        piped = false
      }
      boundary = /[\s;|&<>]/.test(char)
      // True when `char` is a `(` after `NAME=` or `NAME+=`. It opens an array value. The scan
      // reads the word before the code below moves `wordStart`.
      const array = char === '(' && /^[A-Za-z_]\w*\+?=$/.test(text.slice(wordStart, i))
      // A `&` or a `|` after `<` or `>` is a part of a redirect, as in `>&2` and `>|out`.
      const redirect = /[&|]/.test(char) && /[<>]/.test(text.charAt(i - 1))
      if (bare && /[\s;&|()]/.test(char) && !redirect) {
        const word = text.slice(wordStart, i)
        if (word !== '' && !test && substitutions.at(-1) !== '(=') {
          // In a `[[ ]]` test and in an array value, `case` is a plain word.
          casePart = casePartAfter(casePart, position, word)
        }
        if (char === ';' && arithmetic === 0 && /[;&]/.test(text.charAt(i + 1))) {
          // `;;`, `;&` or `;;&` ends a case item. In `for ((;;))`, `;;` is two `;` of arithmetic.
          casePart = 'pattern'
        }
        if (/[;&|\n]/.test(char)) {
          position = 'start'
          // A `|` alone, `|&`, or a `&` alone but not `&>`. The command before it is a subshell,
          // as is each command of a pipeline. So bash goes on with the next command after a
          // refusal in it.
          const pipe = char === '|' && !/\|/.test(text.charAt(i + 1) + text.charAt(i - 1))
          const background =
            char === '&' && !/[&|]/.test(text.charAt(i - 1)) && !/[&>]/.test(text.charAt(i + 1))
          if (pipe || background || piped) {
            keep()
          }
          piped = pipe || (piped && char === '&' && text.charAt(i - 1) === '|')
          commandStart = names.length
        } else if (word !== '') {
          position = positionAfter(position, word)
        }
        // The target of a redirect operator is a part of the redirect word.
        wordStart = /[ \t]/.test(char) && REDIRECT_OPERATOR.test(word) ? wordStart : i + 1
      }
      if (casePart.startsWith('pattern') && /[()]/.test(char) && braces === 0) {
        // A `(` before a pattern is optional, and after it `esac` is a pattern. A `)` ends the
        // pattern list, and the commands of the item follow it. Neither changes a parenthesis level.
        casePart = char === ')' ? '' : 'patterns'
        position = 'start'
        boundary = true
      } else if (char === '(' && (braces === 0 || /[<>]/.test(text.charAt(i - 1)))) {
        // In an expansion, a parenthesis is plain text, unless it starts a process substitution.
        outer.push(braces)
        open += braces === 0 ? 0 : 1
        braces = 0
        boundary = true
        // A process substitution keeps the position of the outer command. After a subshell or a
        // function name, the next word is in command position. The scan reads an array value in
        // the same way, so the first element of `a=(b=$X)` gets no report.
        const substitution = /[<>]/.test(text.charAt(i - 1))
        positions.push(substitution ? position : 'start')
        const kind = substitution
          ? text.charAt(i - 1)
          : array
            ? '(='
            : text.charAt(i + 1) === '('
              ? '(('
              : '('
        substitutions.push(kind)
        arithmetic += kind === '((' ? 1 : 0
        position = 'start'
      } else if (char === ')' && braces === 0) {
        braces = outer.pop() ?? 0
        open -= braces === 0 ? 0 : 1
        // After a `)` with no `(`, as in `echo a)`, a command follows.
        position = positions.pop() ?? 'start'
        const kind = substitutions.pop() ?? '('
        arithmetic -= kind === '((' ? 1 : 0
        if (kind === '(' && refusedLevel > substitutions.length) {
          // bash goes on after a subshell with a refused expansion. It does not go on after a
          // process substitution, because it reads that text again.
          keep()
        }
        // `)` ends a word, so `]]` or a comment can follow it, as in `[[ (a)]]`. A process
        // substitution is a part of a word, so `#` after `<(a)` starts no comment.
        boundary = kind.startsWith('(')
      }
      if (
        char === '<' &&
        bare &&
        arithmetic === 0 &&
        text.charAt(i + 1) === '<' &&
        text.charAt(i - 1) !== '<' &&
        text.charAt(i + 2) !== '<'
      ) {
        // `<<` or `<<-` opens a here-document. `<<<` is a here-string, and opens no body. In an
        // `((` command, in `$[...]` and in the subscript of an assignment (`subscript`), `<<` is
        // a shift. `bare` is false in the last two.
        pending.push(hereDocumentAt(text, i))
      }
      if (char === '\n' && pending.length > 0) {
        // bash splits no word in a body. With an unquoted delimiter, it runs each substitution
        // in the body, and splits a variable in the substitution.
        for (const here of pending.splice(0)) {
          const { end, next } = hereDocumentBody(text, i + 1, here)
          if (!here.quoted) {
            append(names, unquotedVariables(text.slice(i + 1, end), nesting, true))
          }
          i = next - 1
        }
        wordStart = i + 1
        // The command of a body ends before the next line.
        commandStart = names.length
      }
    }
  }
  names.length = refused ?? names.length
  return names
}

/** The variable names in `word`. */
const variablesIn = (word: string) =>
  [...word.matchAll(VARIABLE)].map((match) => (match[1] ?? match[2]) as string)

/** The name of a variable, with no `!` of an indirect expansion. */
const plain = (variable: string) => variable.replace(/^!/, '')

/** The variable that `rm` with a recursive flag deletes in `text`, or undefined. A variable counts when it is
 *  outside quotes or holds hook input. The match is by name, and not by value. The rule does not follow the indirection, so `${!X}` and `$X` have the same name. */
function destroyedVariable(text: string, unquoted: string[]): string | undefined {
  const outside = unquoted.map(plain)
  const derived = [...text.matchAll(DERIVED)].map((match) => (match[1] ?? match[2]) as string)
  for (const words of commandsOf(text)) {
    const at = commandWordAt(words)
    const rest = words.slice(at + 1)
    if (
      words[at] === 'rm' &&
      rest.some((word) => /^-[A-Za-z]*[rR]/.test(word) || word === '--recursive')
    ) {
      const found = rest
        .filter((word) => !word.startsWith('-'))
        .flatMap(variablesIn)
        .find((variable) => outside.includes(plain(variable)) || derived.includes(plain(variable)))
      if (found !== undefined) {
        return found
      }
    }
  }
  return undefined
}

/** The shell lines in `command`: the line itself, and the line after `-c` of a shell. */
function linesOf(command: string): string[] {
  return [
    command,
    ...commandsOf(command).flatMap((words) => {
      const at = commandWordAt(words)
      const flag = words.findIndex(
        (word, index) => index > at && /^-[A-Za-z]*c[A-Za-z]*$/.test(word),
      )
      const line = flag === -1 ? undefined : words[flag + 1]
      return line !== undefined &&
        ['bash', 'sh', 'zsh'].includes(path.posix.basename(words[at] as string))
        ? [line]
        : []
    }),
  ]
}

/** The finding for the shell text `text`, or undefined. `skip` names the variables that another rule reports. */
function findingOf(
  text: string,
  skip: readonly string[],
): { messageId: 'unquoted' | 'destructive'; variable: string } | undefined {
  const unquoted = unquotedVariables(text).filter((variable) => !skip.includes(variable))
  const destroyed = destroyedVariable(text, unquoted)
  if (destroyed !== undefined) {
    return { messageId: 'destructive', variable: destroyed }
  }
  const [first] = unquoted
  return first === undefined ? undefined : { messageId: 'unquoted', variable: first }
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Quote shell variables, and check the path before rm -rf, in a hook command',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      unquoted:
        'The {{source}} uses {{variable}} with no quotes. The shell splits the value at spaces and expands globs. Write "{{variable}}" in double quotes.',
      destructive:
        'The {{source}} runs "rm" with a recursive flag on {{variable}}, a path that comes from a variable. Check the path before it, and quote the variable.',
    },
  },
  create(context) {
    return hooksListener(context, (source) => {
      const folders = placeholderFolders(context.filename, source.kind)
      for (const { handler } of handlersOf(source)) {
        const line = memberOf(handler, 'command')?.value
        const argv = argsOf(handler)
        // The docs say `shell` is ignored when `args` is set.
        if (
          stringOf(handler, 'type') !== 'command' ||
          line?.kind !== 'string' ||
          (stringOf(handler, 'shell') === 'powershell' && argv === undefined)
        ) {
          continue
        }
        // The path placeholders are for `hooks-placeholder-quoted`. Exec form has no shell to read.
        const found = [
          ...(argv === undefined
            ? linesOf(line.value).map((text) => ({
                source: 'command',
                found: findingOf(text, PATH_VARIABLES),
              }))
            : []),
          ...scriptsRun(line.value, argv, folders, true).map((script) => {
            const text = OTHER_LANGUAGE.test(script.file) ? undefined : scriptText(script)
            return {
              source: `script "${path.basename(script.file)}"`,
              found:
                text === undefined ||
                (text.startsWith('#!') && !SHELL_SHEBANG.test(text)) ||
                text.includes('\0')
                  ? undefined
                  : findingOf(text, []),
            }
          }),
        ].find((item) => item.found !== undefined)
        if (found?.found !== undefined) {
          context.report({
            loc: line.loc,
            messageId: found.found.messageId,
            data: {
              source: found.source,
              variable: found.found.variable.startsWith('!')
                ? `\${${found.found.variable}}`
                : `$${found.found.variable}`,
            },
          })
        }
      }
    })
  },
}

export const target = { name, ...HOOKS_TARGET }

export default rule
