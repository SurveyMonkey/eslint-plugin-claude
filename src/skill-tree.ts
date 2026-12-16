// The files around a skill or command file, for a rule that reads a second
// file. A scope is a `.claude/` directory or a plugin root. A rule reads no
// file out of the repository that holds the scope.
//
// A read has three results: content, absent (`ENOENT` or `ENOTDIR`), and
// unreadable (any other code, such as `EACCES`, or a path that is not a
// regular file). A failed read is not the same as a file that is not there.
// A rule makes no report that rests on a file that it cannot read. It also
// makes no report that rests on a file with a real path out of the
// repository. The `.git` test in `repositoryRoot` uses `existsSync`.
import {
  type BigIntStats,
  type Dirent,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  Stats,
  statSync,
} from 'node:fs'
import path from 'node:path'
import { parseFrontmatter } from './frontmatter.ts'
import type { SkillFile } from './skill-files.ts'

/** The result of a read that failed for a reason other than a file that is
 *  not there in the bound. It is also the result for a file with a real path
 *  out of the repository, for a dangling or out-of-bound manifest link or
 *  manifest directory link, and for a missing path out of the repository (see
 *  `readJson`). */
export const UNREADABLE: unique symbol = Symbol('unreadable')
export type Unreadable = typeof UNREADABLE

/** The result of a failed read: null for a file that is not there, and
 *  `UNREADABLE` for any other error. */
export function failure(error: unknown): null | Unreadable {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR' ? null : UNREADABLE
}

/** The stat of `file`, null when it is not there, or `UNREADABLE`. Test for
 *  absence with `=== null`, never with a truthiness test. */
export function statOf(file: string): Stats | null | Unreadable {
  try {
    return statSync(file)
  } catch (error) {
    return failure(error)
  }
}

/** The text of `file`, null when it is not there, or `UNREADABLE`. A path
 *  that is not a regular file, such as a FIFO, a socket or a device, gives
 *  `UNREADABLE`. A read of a FIFO can wait for a writer, and stop the lint run. */
export function textOf(file: string): string | null | Unreadable {
  const stat = statOf(file)
  if (!(stat instanceof Stats)) {
    return stat
  }
  if (!stat.isFile()) {
    return UNREADABLE
  }
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    return failure(error)
  }
}

/** The `.claude/` directory or the plugin root that holds `file`. */
export function scopeRoot(file: string, info: SkillFile): string {
  // The directory of a command file sits `names.length` levels below its root. A skill sits
  // in `skills/<folder>/`, and a plugin-root skill sits in the root.
  const levels = info.kind === 'command' ? info.names.length : info.names.length * 2
  let dir = path.dirname(path.resolve(file))
  for (let i = 0; i < levels; i++) {
    dir = path.dirname(dir)
  }
  return dir
}

/** The real path of `dir`. When `dir` does not exist, the result is the real
 *  path of its nearest part that exists, plus the rest. A dangling link in the
 *  path gives the absolute path of `dir`. A part that the rule cannot read, or
 *  a root that does not exist (Windows only), gives the same result. */
export function realDirectory(dir: string): string {
  const real = realMissing(dir)
  return typeof real === 'string' ? real : path.resolve(dir)
}

/** The real path of the repository that holds `dir`: the first directory at
 *  or above the absolute path of `dir` that holds `.git`. The walk does not
 *  start at the real path of `dir`. Otherwise a `.claude` link out of the
 *  repository would move the bound out of it. Now the real path of the link
 *  is out of the bound, and a read of it gives `UNREADABLE`. A link whose
 *  target holds its own `.git` is a repository of its own (ADR 001, Decision
 *  14). Without a `.git`, the result is `realDirectory(dir)`. So when `dir`
 *  is a `.claude` link, the bound is its target, and a rule reads files
 *  there. */
export function repositoryRoot(dir: string): string {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (existsSync(path.join(at, '.git'))) {
      return realDirectory(at)
    }
    if (path.dirname(at) === at) {
      return realDirectory(dir)
    }
  }
}

/** True when the real path `real` is `bound` or below it. */
export function isInside(real: string, bound: string): boolean {
  // `path.resolve` drops a trailing separator, except on the root of the file system.
  const base = path.resolve(bound)
  return real === base || real.startsWith(base.endsWith(path.sep) ? base : base + path.sep)
}

/** `start` and each directory above it, up to the real path `top`. The walk goes up the path as
 *  given. A directory counts when its real path is at or below `top`. So a link above the project
 *  does not hide `top`. A directory with a real path out of `top` is not in the chain, and
 *  `skipped` is true: the rule cannot read what it holds. The walk stops at the directory with the
 *  real path `top`. That directory is a parent of the path as given, so a link in the chain does
 *  not carry the walk above the repository, and no call reaches a path above it (ADR 001,
 *  Decision 14). It also stops at the root of the file system. Each step only resolves a path,
 *  and reads no file. */
export function ancestorChain(start: string, top: string): { chain: string[]; skipped: boolean } {
  const chain: string[] = []
  let skipped = false
  // The loop ends at the root of the file system, where `path.dirname` returns its argument.
  for (let at = start, last = ''; at !== last; last = at, at = path.dirname(at)) {
    const real = realDirectory(at)
    if (isInside(real, top)) {
      chain.push(at)
    } else {
      skipped = true
    }
    if (real === top) {
      break
    }
  }
  return { chain, skipped }
}

/** `dir` and each directory above it, up to `top`. The walk goes up the path as given, as
 *  `repositoryRoot` does. `top` is a real path, so the walk compares the real path of each
 *  directory with it. A project directory that is a link then does not hide `top`. */
export function ancestorDirs(dir: string, top: string): string[] {
  const parent = path.dirname(dir)
  return realDirectory(dir) === top || parent === dir ? [dir] : [dir, ...ancestorDirs(parent, top)]
}

/** The real path of `file`, null when it does not exist (a dangling link), or
 *  `UNREADABLE`. */
export function realOf(file: string): string | null | Unreadable {
  try {
    return realpathSync(file)
  } catch (error) {
    return failure(error)
  }
}

/** The entries of the directory `dir`, null when it is not there, or
 *  `UNREADABLE`. */
export function entriesOf(dir: string): Dirent[] | null | Unreadable {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    return failure(error)
  }
}

const BLOCK = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/** The frontmatter fields of the text of a Markdown file. The result is null
 *  when line 1 starts no block, or the YAML does not parse. */
export function frontmatterOf(text: string): Record<string, unknown> | null {
  const block = BLOCK.exec(text.replace(/^\u{FEFF}/u, ''))
  return block === null ? null : parseFrontmatter(block[1] as string)
}

// Directories that hold no agent or command files, and can be very large.
export const SKIPPED = new Set(['.git', 'node_modules'])

/** The `.md` files of a scan. `outside` is true when the scan did not follow
 *  a link because its target is out of the bound. It is also true for a `dir`
 *  that is not there. That occurs when the real path of its nearest part that
 *  exists is out of the bound. The scan cannot see out of the bound, so a
 *  folder can be there. `unreadable` is true when the scan could not read a
 *  directory or a link, or met a dangling link. A dangling link can lead
 *  anywhere, so a file can be behind it. A dangling link in the path of `dir`
 *  sets `unreadable`, not `outside`. */
export interface Scan {
  files: string[]
  outside: boolean
  unreadable: boolean
}

/** The path of each `.md` file below `dir`, at any depth, with a real path at
 *  or below `bound`. A link to a directory is followed once, and the real
 *  directory comes before a link to it. The walk skips `.git` and
 *  `node_modules`. A link to a file counts when the file exists. The result
 *  is empty when `dir` does not exist. When `dir` is a dangling link, or has
 *  one in its path, the scan sets `unreadable`. Otherwise it sets `outside` if
 *  the real path of the nearest part of `dir` that exists is out of `bound`.
 *  When the scan cannot read a directory or a link, or meets a dangling link,
 *  it sets `unreadable` and keeps the files that it found. */
export function markdownFiles(dir: string, bound: string): Scan {
  const scan: Scan = { files: [], outside: false, unreadable: false }
  walk(dir, bound, new Set<string>(), scan)
  return scan
}

function walk(dir: string, bound: string, seen: Set<string>, scan: Scan): void {
  const real = realOf(dir)
  if (real === UNREADABLE) {
    scan.unreadable = true
    return
  }
  if (real === null) {
    // A `dir` that is not there is empty, if its path is in the bound. A dangling link in its
    // path can lead anywhere. The root of the file system as bound tells a dangling link from a
    // path out of the bound.
    if (missingOf(dir, path.parse(path.resolve(dir)).root) === UNREADABLE) {
      scan.unreadable = true
    } else if (missingOf(dir, bound) === UNREADABLE) {
      scan.outside = true
    }
    return
  }
  if (seen.has(real)) {
    return
  }
  if (!isInside(real, bound)) {
    scan.outside = true
    return
  }
  seen.add(real)
  const entries = entriesOf(dir)
  if (entries === UNREADABLE) {
    scan.unreadable = true
  }
  if (!Array.isArray(entries)) {
    return
  }
  const sorted = entries
    .filter((entry) => !SKIPPED.has(entry.name))
    .sort(
      (a, b) =>
        Number(a.isSymbolicLink()) - Number(b.isSymbolicLink()) ||
        a.name.localeCompare(b.name, 'en'),
    )
  for (const entry of sorted) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, bound, seen, scan)
    } else if (entry.isSymbolicLink()) {
      // The entry is a link, so a null real path is a dangling link.
      const target = realOf(full)
      if (typeof target !== 'string') {
        scan.unreadable = true
        continue
      }
      if (!isInside(target, bound)) {
        scan.outside = true
        continue
      }
      // A stat can fail after the real path resolves, as when a process removes the target.
      const stat = statOf(target)
      if (!(stat instanceof Stats)) {
        scan.unreadable = true
      } else if (stat.isDirectory()) {
        walk(full, bound, seen, scan)
      } else if (entry.name.endsWith('.md')) {
        scan.files.push(full)
      }
    } else if (entry.name.endsWith('.md')) {
      scan.files.push(full)
    }
  }
}

/** The `SKILL.md` of each folder directly in `dir`, which is a `skills/`
 *  directory. A link to a folder counts when its real path is at or below
 *  `bound`. The result is empty when `dir` does not exist. The result omits
 *  a folder that the rule cannot read. It is empty for a `dir` that the rule
 *  cannot list. The caller then compares no name that it cannot read. */
export function skillFiles(dir: string, bound: string): string[] {
  return skillScan(dir, bound).files
}

/** The same files as `skillFiles`, and `skipped`. It is true when the scan leaves out a skill
 *  that it cannot see: `dir` is a link to nothing or the rule cannot list it, an entry of `dir` is
 *  a link to nothing, a `SKILL.md` is a link to nothing or a link out of `bound`, or the rule
 *  cannot resolve a `SKILL.md`. A folder with no `SKILL.md`, and a link to a folder or a file
 *  that holds no skill, set nothing. */
export function skillScan(dir: string, bound: string): { files: string[]; skipped: boolean } {
  const entries = entriesOf(dir)
  if (!Array.isArray(entries)) {
    // A link to nothing can lead anywhere, so a skill can be behind it.
    const hidden =
      entries === UNREADABLE || (realOf(dir) === null && danglingOf(dir) === UNREADABLE)
    return { files: [], skipped: hidden }
  }
  let skipped = false
  const files = entries
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .map((entry) => ({ entry, file: path.join(dir, entry.name, 'SKILL.md') }))
    .filter(({ entry, file }) => {
      const real = realOf(file)
      if (typeof real === 'string' && isInside(real, bound)) {
        return true
      }
      // A folder with no `SKILL.md` is not a skill. A dead link, or a link out of the bound, is
      // a skill that the rule cannot see.
      if (real === null) {
        // The entry is a link to nothing, or the `SKILL.md` is.
        skipped ||= realOf(path.join(dir, entry.name)) === null || danglingOf(file) === UNREADABLE
      } else {
        skipped = true
      }
      return false
    })
    .map(({ file }) => file)
  return { files, skipped }
}

// The fields of each file that was read, by path. An entry is current while
// the time of the last write and the size of the file are the same.
const read = new Map<string, { stamp: string; fields: Record<string, unknown> | null }>()

/** The frontmatter fields of the file at `file`. The result is null when the
 *  file is not there, has no block, or has YAML that does not parse. The
 *  result is `UNREADABLE` when the read fails for another reason, and the
 *  cache keeps no entry for it. */
export function frontmatterOfFile(file: string): Record<string, unknown> | null | Unreadable {
  let stat: BigIntStats
  try {
    stat = statSync(file, { bigint: true })
  } catch (error) {
    return failure(error)
  }
  const stamp = `${stat.mtimeNs}:${stat.size}`
  const hit = read.get(file)
  if (hit?.stamp === stamp) {
    return hit.fields
  }
  const text = textOf(file)
  if (typeof text !== 'string') {
    return text
  }
  const fields = frontmatterOf(text)
  read.set(file, { stamp, fields })
  return fields
}

/** The result for a path where `realOf` gives null. The result is
 *  `UNREADABLE` for a dangling link, and null when nothing is there. A failed
 *  `lstatSync` for another reason gives `UNREADABLE`. `lstatSync` does not
 *  follow the last part of the path, so it never reads the link target. */
export function danglingOf(entry: string): null | Unreadable {
  try {
    lstatSync(entry)
  } catch (error) {
    return failure(error)
  }
  return UNREADABLE
}

/** The result for a path where `realOf` gives null. The helper walks up to
 *  the nearest part of the path that exists, and adds the parts that do not.
 *  The result is `UNREADABLE` when it meets a part that is an entry, such as a
 *  dangling link, because a dangling link can lead anywhere. It is also
 *  `UNREADABLE` when a part fails to read for another reason. The same holds
 *  when the walk reaches a root that does not exist (Windows only).
 *  Otherwise the result is null when the real path of that part, plus the
 *  rest, is in `bound`. It is `UNREADABLE` when that path is out of `bound`,
 *  because the rule cannot see out of `bound`. */
export function missingOf(file: string, bound: string): null | Unreadable {
  const real = realMissing(file)
  return typeof real === 'string' && isInside(real, bound) ? null : UNREADABLE
}

/** The real path of the nearest part of `file` that exists, plus the rest. The
 *  result is `UNREADABLE` for a dangling link. It is also `UNREADABLE` for a
 *  part that fails to read, and for a root that does not exist (Windows only). */
function realMissing(file: string): string | Unreadable {
  const rest: string[] = []
  let at = path.resolve(file)
  let real = realOf(at)
  while (real === null) {
    if (danglingOf(at) !== null || path.dirname(at) === at) {
      return UNREADABLE
    }
    rest.unshift(path.basename(at))
    at = path.dirname(at)
    real = realOf(at)
  }
  return typeof real === 'string' ? path.join(real, ...rest) : UNREADABLE
}

/** The parsed JSON of `file`, as `{ data }`. The result is:
 *  - `{ data }` with the parsed value, when `file` parses. A byte order mark
 *    at the start is not part of the text.
 *  - `{ data: undefined }`, when the text does not parse.
 *  - null, when `file` is not there and its path is in `bound`.
 *  - `UNREADABLE`, when `file` is a dangling link.
 *  - `UNREADABLE`, when a part of the path is a dangling link.
 *  - `UNREADABLE`, when `file` is not there and its path is out of `bound`.
 *  - `UNREADABLE`, when its real path is out of `bound`.
 *  - `UNREADABLE`, when a link in the path loses its target during the read.
 *  - `UNREADABLE`, when its real path is not a regular file, such as a FIFO.
 *  - `UNREADABLE`, when a read fails for another reason. */
export function readJson(file: string, bound: string): { data: unknown } | null | Unreadable {
  const real = realOf(file)
  if (typeof real !== 'string') {
    // `realOf` gives null for a dangling link and for a missing file.
    // `missingOf` tells them apart, because a dangling link is an entry.
    return real === null ? missingOf(file, bound) : real
  }
  if (!isInside(real, bound)) {
    return UNREADABLE
  }
  const text = textOf(real)
  if (typeof text !== 'string') {
    // `realOf` found a target, so null means that a process removed the target during the read. A
    // link in the path is still an entry then, and `missingOf` tells it from a file that is gone.
    return text === null ? missingOf(file, bound) : text
  }
  try {
    // Claude Code 2.1.246 and later loads a manifest that starts with a byte order mark. A JSON
    // parser can ignore the mark (RFC 8259, section 8.1), so the step applies to each JSON file.
    return { data: JSON.parse(text.replace(/^\u{FEFF}/u, '')) as unknown }
  } catch {
    return { data: undefined }
  }
}

/** The fields of `.claude-plugin/plugin.json` in the plugin root `root`. The
 *  result is null in two cases. `.claude-plugin` is not there, or it is a
 *  file. The manifest file is not there. The result is `UNREADABLE` in six
 *  cases. `.claude-plugin` is a dangling link. The real path of
 *  `.claude-plugin` is out of `bound`. The file is a dangling link. The real
 *  path of the file is out of `bound`. The file does not parse to an object.
 *  A read fails for another reason. In each case the rule cannot see the
 *  keys, and the file can hold any key. */
export function readManifest(
  root: string,
  bound: string,
): Record<string, unknown> | null | Unreadable {
  const dir = path.join(root, '.claude-plugin')
  const realDir = realOf(dir)
  if (typeof realDir !== 'string') {
    // `realOf` gives null for a dangling link and for a missing directory.
    // `danglingOf` tells them apart, because a dangling link is an entry.
    return realDir === null ? danglingOf(dir) : realDir
  }
  if (!isInside(realDir, bound)) {
    return UNREADABLE
  }
  const parsed = readJson(path.join(realDir, 'plugin.json'), bound)
  if (parsed === null || parsed === UNREADABLE) {
    return parsed
  }
  const data = parsed.data
  return data !== null && typeof data === 'object' && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : UNREADABLE
}
