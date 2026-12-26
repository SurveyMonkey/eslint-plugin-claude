// The `@path` imports of an instruction file, for each rule that reads them
// (https://code.claude.com/docs/en/memory#import-additional-files). The module
// has three parts. These are the parser, the lookup of a target in the
// bound, and the walk along the chain of imports. A rule reads no file out of the
// repository. It makes no report that rests on a file that it cannot read
// (ADR 001, Decision 14).
//
// The docs say that the parser skips code spans and fenced code blocks.
// They do not define a token any further. The parser uses these limits:
// - An `@` starts an import at the start of the text, or after white space.
//   An email address is not an import.
// - The path ends at the first white space, backtick or backslash. A backslash
//   before a space keeps the space in the path.
// - A path that starts with a quote is not an import.
// - Only a fence of backticks or tildes counts as a fenced block. An indented
//   block is not skipped, because the docs do not name it.
// - The text of an HTML comment is not an import. Claude Code strips a block
//   comment before it injects the file.
import { existsSync, readlinkSync, Stats } from 'node:fs'
import path from 'node:path'
import { charCount, classifyMemoryFile, isScopedRule, memoryHome } from './memory-files.ts'
import {
  danglingOf,
  frontmatterOf,
  isInside,
  realOf,
  statOf,
  textOf,
  UNREADABLE,
  type Unreadable,
} from './skill-tree.ts'

/** One `@path` import in the text of a file. */
export interface MemoryImport {
  /** The path as the docs read it: each `\ ` is a space. */
  path: string
  /** The offset of the `@`. */
  index: number
  /** The length of the token in the text, with the `@`. */
  length: number
}

// Stands for a character that is not part of an import. It is not white space,
// so a masked span does not make the next `@` start an import.
const MASK = '\uE000'

const blank = (text: string) => text.replace(/[^\r\n]/g, MASK)

// The line that opens or closes a fence. The prefix allows a quote mark and a list marker.
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})([^\n]*)$/

/** `text` with the lines of each fenced code block replaced by `MASK`. A fence
 *  that is never closed runs to the end of the text. */
function maskFences(text: string): string {
  let open: { char: string; size: number } | null = null
  return text
    .split('\n')
    .map((line) => {
      const match = FENCE.exec(line)
      const marks = match?.[1] as string
      const info = match?.[2] as string
      if (open === null) {
        // The info string of a backtick fence holds no backtick. Otherwise the line is a code span.
        if (match === null || (marks.startsWith('`') && info.includes('`'))) {
          return line
        }
        open = { char: marks.charAt(0), size: marks.length }
        return blank(line)
      }
      if (
        match !== null &&
        marks.startsWith(open.char) &&
        marks.length >= open.size &&
        !info.trim()
      ) {
        open = null
      }
      return blank(line)
    })
    .join('\n')
}

/** `text` with each HTML comment replaced by `MASK`. */
function maskComments(text: string): string {
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
}

const BLANK_LINE = /\n[ \t]*\r?\n/g
const RUN = /`+/g

/** The offset of the backtick run of exactly `size` backticks that closes a
 *  code span, from `from`, or -1. A span does not cross a blank line. */
function spanEnd(text: string, from: number, size: number): number {
  BLANK_LINE.lastIndex = from
  const limit = BLANK_LINE.exec(text)?.index ?? text.length
  RUN.lastIndex = from
  for (let run = RUN.exec(text); run !== null && run.index < limit; run = RUN.exec(text)) {
    if (run[0].length === size) {
      return run.index
    }
  }
  return -1
}

const SPECIAL = /[\\`]/g

/** `text` with each code span replaced by `MASK`. A backslash before a
 *  backtick makes the backtick text. */
function maskSpans(text: string): string {
  let result = ''
  let at = 0
  while (at < text.length) {
    SPECIAL.lastIndex = at
    const hit = SPECIAL.exec(text)
    if (hit === null) {
      return result + text.slice(at)
    }
    result += text.slice(at, hit.index)
    at = hit.index
    if (text.charAt(at) === '\\') {
      result += text.slice(at, at + 2)
      at += 2
      continue
    }
    let size = 1
    while (text.charAt(at + size) === '`') {
      size++
    }
    const end = spanEnd(text, at + size, size)
    const stop = end === -1 ? at + size : end + size
    result += end === -1 ? text.slice(at, stop) : blank(text.slice(at, stop))
    at = stop
  }
  return result
}

const TOKEN = /(?<=^|\s)@((?:[^\s\\\uE000`]|\\ )+)/g

/** The tokens of `text` that read as imports, in order. The text is taken as it is. A rule that
 *  looks for a path in code gives it the text of a code span or of a fenced block. */
export function importTokens(text: string): MemoryImport[] {
  const imports: MemoryImport[] = []
  for (const match of text.matchAll(TOKEN)) {
    const written = match[1] as string
    // A path in quotes is not imported at all.
    if (!/^["']/.test(written)) {
      imports.push({
        path: written.replaceAll('\\ ', ' '),
        index: match.index,
        length: match[0].length,
      })
    }
  }
  return imports
}

/** The imports in `text`, in order. */
export function parseImports(text: string): MemoryImport[] {
  // Without an `@` there is no import. The masks are slow on a large text.
  return text.includes('@') ? importTokens(maskSpans(maskComments(maskFences(text)))) : []
}

// A URL, `mailto:` and the like. A drive letter has the same form.
const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/** A path that starts with `~`, or a URL with `//` or a `mailto:` link. */
function opaque(imported: string): boolean {
  return imported.startsWith('~') || /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:)/i.test(imported)
}

/** The paths to try for `imported`, or none when the rule does not check it.
 *  The docs do not say how Claude Code treats an end mark or a `#` part.
 *  So a path is there when any of its forms is there. A path that
 *  starts with `~` is in the home directory, out of the repository. */
export function candidates(imported: MemoryImport): string[] {
  if (imported.path.startsWith('~') || SCHEME.test(imported.path)) {
    return []
  }
  const withoutFragment = imported.path.replace(/#.*$/, '')
  const forms = [imported.path, withoutFragment]
  for (const form of [...forms]) {
    forms.push(form.replace(/[.,;:!?)\]}>*_"'`]+$/, ''))
  }
  return [...new Set(forms.filter((form) => form !== ''))]
}

/** Where a path is: its real path inside `bound`, `'missing'`, or
 *  `UNREADABLE`. */
export type Located = { real: string } | 'missing' | Unreadable

/** The part `stuck` of a path that the rule cannot resolve, and the parts below it. */
interface Stuck {
  stuck: string
  rest: string[]
}

/** Where the path `file` is: `'in'` or `'out'` of `bound`, or the part where the helper stops.
 *  For a path that is not there, the helper walks up to the nearest part that exists. It adds
 *  the parts that do not exist. The helper stops at a dangling link, at a part that it cannot
 *  read, and at a root that does not exist. */
function placeOf(file: string, bound: string): 'in' | 'out' | Stuck {
  const rest: string[] = []
  let at = path.resolve(file)
  let real = realOf(at)
  while (real === null) {
    if (danglingOf(at) !== null || path.dirname(at) === at) {
      return { stuck: at, rest }
    }
    rest.unshift(path.basename(at))
    at = path.dirname(at)
    real = realOf(at)
  }
  if (typeof real !== 'string') {
    return { stuck: at, rest }
  }
  return isInside(path.join(real, ...rest), bound) ? 'in' : 'out'
}

/** The result for a path where `realOf` gives null. The result is `UNREADABLE` in three cases.
 *  The helper meets a dangling link. It meets a part that it cannot read. The real path is out
 *  of `bound`. Otherwise the path is missing. */
function missingOf(file: string, bound: string): 'missing' | Unreadable {
  return placeOf(file, bound) === 'in' ? 'missing' : UNREADABLE
}

/** The target of the link `file`, or null when `file` is not a link that the rule can read. */
function targetOf(file: string): string | null {
  try {
    return readlinkSync(file)
  } catch {
    return null
  }
}

// The most links that `blindAt` follows. A link loop ends there.
const LINK_HOPS = 40

/** True when the rule cannot read the path `file`, and the part that it cannot read is in
 *  `bound`. The helper follows a dangling link to its target, with no read of a file. For a part
 *  that it cannot read, the folder of that part tells where it is. So a dangling link or a locked
 *  folder out of `bound` gives false (ruling 35 on #1453). A link loop gives true. */
function blindAt(file: string, bound: string): boolean {
  let place = placeOf(file, bound)
  if (typeof place === 'string') {
    return false
  }
  for (let hop = 0; typeof place !== 'string'; hop++) {
    if (hop === LINK_HOPS) {
      return true
    }
    const { stuck, rest } = place
    const target = targetOf(stuck)
    const next =
      target === null
        ? path.dirname(stuck)
        : path.join(path.resolve(path.dirname(stuck), target), ...rest)
    place = placeOf(next, bound)
  }
  return place === 'in'
}

/** Find `file`. A real path out of `bound` is `UNREADABLE`. So is a dangling
 *  link, and so is a path that the rule cannot read. */
export function locate(file: string, bound: string): Located {
  const real = realOf(file)
  if (typeof real === 'string') {
    return isInside(real, bound) ? { real } : UNREADABLE
  }
  return real === null ? missingOf(file, bound) : real
}

/** The text of the file at the real path `real`. The result is null for a
 *  directory, and `UNREADABLE` when the read fails. It is also `UNREADABLE`
 *  for a path that is not a regular file, such as a FIFO. A read of a FIFO can
 *  wait for a writer, and stop the lint run. */
export function readImported(real: string): string | null | Unreadable {
  const stat = statOf(real)
  if (stat instanceof Stats && stat.isDirectory()) {
    return null
  }
  // `textOf` gives null for a path that is not there. A caller reads a path that it found, so
  // for it that is a failed read.
  return textOf(real) ?? UNREADABLE
}

/** The first of `forms`, resolved in `dir`, that is a file or directory in
 *  `bound`. The result is `'missing'` when none is there and all could be
 *  read. It is `UNREADABLE` when none is there and some could not be read. */
export function findImport(dir: string, forms: string[], bound: string): Located {
  let result: Located = 'missing'
  for (const form of forms) {
    const found = locate(path.resolve(dir, form), bound)
    if (typeof found === 'object') {
      return found
    }
    if (found === UNREADABLE) {
      result = UNREADABLE
    }
  }
  return result
}

/** The files that a chain of imports loads. */
export interface Chain {
  /** The real path of each file that Claude Code loads, with its hops from the root. The root is at 0. */
  loaded: Map<string, number>
  /** The text of each file in `loaded` except the root, with the index of the import of the root
   *  that loads it. `at` is the path that the import names, before the walk resolves a link. */
  imported: Map<string, { text: string; via: number; at: string }>
  /** The real path of the file past the limit, for each import of the root that leads to one. The key is the index of the import. */
  tooDeep: Map<number, string>
  /** True when the chain holds a path that the rule cannot read: a file or link that fails, or an import out of the repository. */
  unreadable: boolean
  /** True when the chain holds a path in the repository that the rule cannot read. The path must
   *  be at a hop from which an import can still load a file. An import out of the repository
   *  does not count. */
  blind: boolean
}

interface Step {
  file: string
  text: string
  hops: number
  /** The index of the import of the root that this step comes from. */
  top: number
}

/** Follow the imports of the root file `file`, whose text is `text`, down to
 *  `limit` hops. A file is loaded at its fewest hops, and once. So a cycle ends
 *  where it meets a file that the chain has met. A file past the limit is
 *  not loaded, and is not read further. */
export function followImports(file: string, text: string, bound: string, limit: number): Chain {
  const rootReal = realOf(file)
  const rootKey = typeof rootReal === 'string' ? rootReal : path.resolve(file)
  const chain: Chain = {
    loaded: new Map([[rootKey, 0]]),
    imported: new Map(),
    tooDeep: new Map(),
    unreadable: false,
    blind: false,
  }
  const seen = new Set([rootKey])
  const queue: Step[] = [{ file: path.resolve(file), text, hops: 0, top: -1 }]
  for (const step of queue) {
    for (const [index, imported] of parseImports(step.text).entries()) {
      const forms = candidates(imported)
      // A path out of the repository can lead back into it. The rule cannot read it.
      if (forms.length === 0 && !opaque(imported.path)) {
        // A word with a colon, such as `@alice:`, is text and not a path to read.
        continue
      }
      const dir = path.dirname(step.file)
      const found = forms.length === 0 ? UNREADABLE : findImport(dir, forms, bound)
      // A path at the limit can import no file that loads.
      const reach = step.hops + 1 < limit
      if (found === UNREADABLE) {
        chain.unreadable = true
        chain.blind ||= reach && forms.some((form) => blindAt(path.resolve(dir, form), bound))
      }
      if (typeof found !== 'object' || seen.has(found.real)) {
        continue
      }
      seen.add(found.real)
      const loadedText = readImported(found.real)
      const top = step.hops === 0 ? index : step.top
      if (loadedText === null) {
        // A directory loads nothing.
        continue
      }
      if (step.hops + 1 > limit) {
        // A file past the limit does not load, so what it holds does not matter.
        if (!chain.tooDeep.has(top)) {
          chain.tooDeep.set(top, found.real)
        }
        continue
      }
      if (loadedText === UNREADABLE) {
        // A file that fails to read can hold any import.
        chain.unreadable = true
        chain.blind ||= reach
        continue
      }
      // The first form that leads to the file, as `findImport` takes it.
      const at = forms
        .map((form) => path.resolve(dir, form))
        .find((form) => realOf(form) === found.real) as string
      chain.loaded.set(found.real, step.hops + 1)
      chain.imported.set(found.real, { text: loadedText, via: top, at })
      queue.push({ file: found.real, text: loadedText, hops: step.hops + 1, top })
    }
  }
  return chain
}

/** The folder at or above `dir` that holds a `.git`, as a path with no link resolved, or null
 *  when there is none. */
export function gitTop(dir: string): string | null {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (existsSync(path.join(at, '.git'))) {
      return at
    }
    if (path.dirname(at) === at) {
      return null
    }
  }
}

/** True when the folder `home` is the start folder of a session, as a rule sees it. A lint run
 *  cannot know where a session starts, so the start is the git top above `home`. With no `.git`,
 *  the start is `home`. The files of the start folder load at launch, and the files of a subfolder
 *  load on demand. */
export function isStartFolder(home: string): boolean {
  return path.resolve(home) === (gitTop(home) ?? path.resolve(home))
}

/** An import of the linted file that loads a file of more than a number of characters. */
export interface LongImport {
  /** The import of the linted file that starts the chain. */
  token: MemoryImport
  /** The path of the long file, relative to the bound, with `/` between the parts. */
  file: string
  /** The characters of the long file, as `wc -m` counts them. */
  size: number
}

// The depth to which Claude Code loads imports.
const IMPORT_DEPTH = 4

/** True for a `CLAUDE.local.md` in a `.claude/` folder. Claude Code does not load it from that
 *  place, so `claude-md-startup-max-chars` and `claude-md-on-demand-max-chars` skip it. */
function isClaudeFolderLocal(file: string): boolean {
  return (
    classifyMemoryFile(file) === 'claude-local' && path.basename(path.dirname(file)) === '.claude'
  )
}

/** True when a size rule skips the linted file `file`. The rule tests the path that Claude Code
 *  loads, and not the real path. So a root `CLAUDE.local.md` that is a link to a
 *  `.claude/CLAUDE.local.md` keeps its reports. */
export function skipsLinted(file: string): boolean {
  return isClaudeFolderLocal(file)
}

/** True for a CLAUDE.md, CLAUDE.local.md or rule file, which a size rule lints on its own. A
 *  `.claude/CLAUDE.local.md` has no check of its own, because the two size rules skip it. */
function hasOwnSizeCheck(file: string): boolean {
  const kind = classifyMemoryFile(file)
  return (
    (kind === 'claude-md' || kind === 'claude-local' || kind === 'rule') &&
    !isClaudeFolderLocal(file)
  )
}

/** True for a file that loads at launch with no import, as the size rules see it. These are the
 *  CLAUDE.md files of the start folder, and a project rule file with no `paths`. `text` is the
 *  text of the file. */
function loadsAtLaunch(file: string, text: string): boolean {
  if (!hasOwnSizeCheck(file) || !isStartFolder(memoryHome(file))) {
    return false
  }
  return classifyMemoryFile(file) !== 'rule' || !isScopedRule(frontmatterOf(text)?.paths)
}

/** When the linted file loads: at launch, or on demand. */
export type LoadTime = 'launch' | 'demand'

/** The files that the imports of `file`, whose text is `text`, load to four hops, with more than
 *  `max` characters. Each one comes with the import of `file` that leads to it. `when` tells when
 *  `file` loads. The result leaves out a file that has its own report at the same load time:
 *  - At launch, a file that loads at launch with no import. An import loads a subfolder file or a
 *    rule file with `paths` at launch, so the result keeps it.
 *  - On demand, a CLAUDE.md, CLAUDE.local.md or rule file.
 *  The test applies to the real path of the file, and to the path that the import names. A link
 *  such as a root `CLAUDE.local.md` has its own report, so the result leaves out the file that
 *  it loads. The result keeps a `.claude/CLAUDE.local.md` that an import names, which has no
 *  check of its own. It reads no file out of the folder `bound`. */
export function longImports(
  file: string,
  text: string,
  bound: string,
  max: number,
  when: LoadTime,
): LongImport[] {
  const { imported } = followImports(file, text, bound, IMPORT_DEPTH)
  const imports = parseImports(text)
  const result: LongImport[] = []
  for (const [real, loaded] of imported) {
    const size = charCount(loaded.text)
    const own =
      when === 'launch'
        ? loadsAtLaunch(real, loaded.text) || loadsAtLaunch(loaded.at, loaded.text)
        : hasOwnSizeCheck(real) || hasOwnSizeCheck(loaded.at)
    if (size > max && !own) {
      result.push({
        token: imports[loaded.via] as MemoryImport,
        file: path.relative(bound, real).split(path.sep).join('/'),
        size,
      })
    }
  }
  return result
}

// The files of the start folder whose imports load at launch. The docs name the imports of a
// CLAUDE.md or CLAUDE.local.md file, and not those of a rule file.
const START_FILES = ['CLAUDE.md', path.join('.claude', 'CLAUDE.md'), 'CLAUDE.local.md']

/** True when a startup file can load `file` at launch. A startup file is one of `START_FILES` in
 *  the folder `start`. The check follows the imports of each startup file to four hops, as
 *  `longImports` does. The result is also true when the check meets a path in `bound` that it
 *  cannot read. That path can import `file`. The path must be short of hop four, as in
 *  `Chain.blind`. A path out of `bound` does not count (ruling 35 on #1453). An example is an
 *  import from `~/`. It reads no file out of the folder `bound`. */
export function mayLoadAtLaunch(file: string, start: string, bound: string): boolean {
  const real = realOf(file)
  const key = typeof real === 'string' ? real : path.resolve(file)
  for (const name of START_FILES) {
    const at = path.join(start, name)
    const found = locate(at, bound)
    if (found === 'missing') {
      continue
    }
    if (found === UNREADABLE) {
      if (blindAt(at, bound)) {
        return true
      }
      // A startup file that links out of the repository counts as an import out of it.
      continue
    }
    const text = readImported(found.real)
    if (text === UNREADABLE) {
      return true
    }
    if (text !== null) {
      const chain = followImports(at, text, bound, IMPORT_DEPTH)
      if (chain.blind || chain.loaded.has(key)) {
        return true
      }
    }
  }
  return false
}
