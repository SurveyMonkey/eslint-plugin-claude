// The match of a marketplace source against the entries of a `strictKnownMarketplaces`
// allowlist. Source: the settings reference, "Allowed source types", "Owner wildcards" and
// "Exact matching" (https://code.claude.com/docs/en/settings-reference#strictknownmarketplaces).
// The match does not use `hostPattern` entries. Such an entry gives no verdict for a source that
// has a host.
import { MARKETPLACE_SOURCE_TYPES } from './data/marketplace-source-types.ts'

type Fields = Record<string, unknown>

const isObject = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const {
  github: GITHUB,
  git: GIT,
  url: URL_SOURCE,
  file: FILE,
  directory: DIRECTORY,
} = MARKETPLACE_SOURCE_TYPES

/** The field that names the location of each source type that the match reads. */
const LOCATION: Readonly<Record<string, string>> = {
  [GITHUB]: 'repo',
  [GIT]: 'url',
  [URL_SOURCE]: 'url',
  [FILE]: 'path',
  [DIRECTORY]: 'path',
}

/** The source types that a `hostPattern` entry can match. `file` and `directory` sources have no
 *  host. */
const HOSTED: readonly unknown[] = [GITHUB, GIT, URL_SOURCE]

/** The source types that a `pathPattern` entry matches, by their `path`. */
const LOCAL: readonly unknown[] = [FILE, DIRECTORY]

/** The source types whose exact match also compares `ref` and `path`. */
const GIT_BASED: readonly unknown[] = [GITHUB, GIT]

/** An owner wildcard, `<owner>/*`. The group is the prefix that a repository must have. */
const OWNER_WILDCARD = /^([^/*]+\/)\*$/

/** The result of the match of one source: the list admits it, the list refuses it, or the rule
 *  cannot tell. */
export type Verdict = 'allowed' | 'refused' | 'unknown'

/** True when `pattern` is a string that compiles to a regular expression that matches `text`.
 *  A pattern that does not compile matches nothing. */
function patternMatches(pattern: unknown, text: string): boolean {
  if (typeof pattern !== 'string') {
    return false
  }
  try {
    return new RegExp(pattern).test(text)
  } catch {
    return false
  }
}

/** True when `entry` is a `hostPattern` entry with a pattern that compiles. */
function hostEntry(entry: Fields): boolean {
  if (entry.source !== 'hostPattern' || typeof entry.hostPattern !== 'string') {
    return false
  }
  try {
    new RegExp(entry.hostPattern)
    return true
  } catch {
    return false
  }
}

/** True when the allowlist entry `entry` admits `source`, a source of the type `type` with a
 *  string location. An entry with the wrong type, a field of the wrong type, a wildcard that is
 *  not valid, or a regular expression that does not compile matches nothing. The match does not
 *  check that a `path` is absolute. */
function admits(entry: Fields, source: Fields, type: string): boolean {
  if (entry.source === 'pathPattern') {
    return LOCAL.includes(type) && patternMatches(entry.pathPattern, source.path as string)
  }
  if (entry.source !== type) {
    return false
  }
  if (type === GITHUB && typeof entry.repo === 'string' && entry.repo.includes('*')) {
    // Only `<owner>/*` is a valid wildcard. Claude Code ignores another `*` entry as invalid.
    const wildcard = OWNER_WILDCARD.exec(entry.repo)
    return (
      wildcard !== null &&
      (source.repo as string).startsWith(wildcard[1] as string) &&
      entry.ref === source.ref &&
      (entry.path === undefined || entry.path === source.path)
    )
  }
  const field = LOCATION[type] as string
  return (
    entry[field] === source[field] &&
    (!GIT_BASED.includes(type) || (entry.ref === source.ref && entry.path === source.path))
  )
}

/** The verdict of the allowlist `entries` on the marketplace source `source`. The result is
 *  `unknown` for a source that the match does not read: a type other than `github`, `git`, `url`,
 *  `file` and `directory`, a location that is not a string, a `ref` or `path` that is not a
 *  string, or a `github` repository with a `*`. It is also `unknown` when no entry admits a source
 *  with a host and the list has a `hostPattern` entry that compiles. The match does not test the
 *  host. */
export function allowlistVerdict(source: unknown, entries: readonly unknown[]): Verdict {
  if (!isObject(source) || typeof source.source !== 'string') {
    return 'unknown'
  }
  const type = source.source
  const field = Object.hasOwn(LOCATION, type) ? LOCATION[type] : undefined
  const location = field === undefined ? undefined : source[field]
  if (
    typeof location !== 'string' ||
    (type === GITHUB && location.includes('*')) ||
    !(source.ref === undefined || typeof source.ref === 'string') ||
    !(source.path === undefined || typeof source.path === 'string')
  ) {
    return 'unknown'
  }
  const objects = entries.filter(isObject)
  if (objects.some((entry) => admits(entry, source, type))) {
    return 'allowed'
  }
  return HOSTED.includes(type) && objects.some(hostEntry) ? 'unknown' : 'refused'
}
