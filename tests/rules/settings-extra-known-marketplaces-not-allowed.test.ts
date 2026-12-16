// A managed `extraKnownMarketplaces` entry needs a match in the `strictKnownMarketplaces` list, or
// Claude Code refuses to register the marketplace (settings reference, "Make force-enabled plugin
// hooks harder to edit"). The match rules are in "Allowed source types", "Owner wildcards" and
// "Exact matching". The rule reads the sibling files of the managed source on disk.
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import jsonPlugin from '@eslint/json'
import { Linter } from 'eslint'
import { describe, expect, it } from 'vitest'
import plugin from '../../src/index.ts'
import { repo } from '../agent-settings.test-support.ts'
import { chmodCannotBlock, lintJson, withoutAccess } from '../rule-tester.test-support.ts'

const name = 'settings-extra-known-marketplaces-not-allowed'
const MAIN = 'managed-settings.json'
const DROP = 'managed-settings.d'
const json = JSON.stringify

/** The message ids of the rule for the text `code` at `file` of a repository that holds `files`. */
function idsAt(files: Record<string, string>, code: unknown, file = MAIN) {
  const root = repo(files)
  const text = typeof code === 'string' ? code : json(code)
  return lintJson(name, text, path.join(root, file)).map((message) => message.messageId)
}

const DIR = { source: 'directory', path: '/opt/acme/marketplace' }
const GH = { source: 'github', repo: 'acme/plugins' }
/** An `extraKnownMarketplaces` block with the marketplace `acme` of the source `source`. */
const extra = (source: unknown) => ({ extraKnownMarketplaces: { acme: { source } } })
/** A `strictKnownMarketplaces` block with the entries `entries`. */
const strict = (...entries: unknown[]) => ({ strictKnownMarketplaces: entries })
/** The message ids for the source `source` and the allowlist `entries` in one managed file. */
const idsFor = (source: unknown, ...entries: unknown[]) =>
  idsAt({}, { ...extra(source), ...strict(...entries) })

describe(`${name} (reports)`, () => {
  it('reports a directory marketplace that no entry matches', () => {
    expect(idsFor(DIR, { source: 'directory', path: '/opt/other' })).toEqual(['notAllowed'])
    expect(idsAt({}, { ...extra(DIR), ...strict() }, `${DROP}/10-a.json`)).toEqual(['notAllowed'])
  })

  it('reports at the marketplace name, with the name in the message', () => {
    const root = repo({})
    const text = `{\n  "strictKnownMarketplaces": [],\n  "extraKnownMarketplaces": {\n    "acme": ${json({ source: DIR })}\n  }\n}`
    const [message, ...rest] = lintJson(name, text, path.join(root, MAIN))
    expect(rest).toEqual([])
    expect([message?.line, message?.column, message?.endColumn]).toEqual([4, 5, 11])
    expect(message?.message).toContain('marketplace "acme"')
  })

  it('reports every marketplace when the list is empty', () => {
    const code = {
      extraKnownMarketplaces: { a: { source: DIR }, b: { source: GH } },
      ...strict(),
    }
    expect(idsAt({}, code)).toEqual(['notAllowed', 'notAllowed'])
  })

  it('reports a source of another type with the same location', () => {
    expect(idsFor(DIR, { source: 'file', path: DIR.path })).toEqual(['notAllowed'])
    expect(
      idsFor(
        { source: 'git', url: 'https://x.example/a.git' },
        { source: 'url', url: 'https://x.example/a.git' },
      ),
    ).toEqual(['notAllowed'])
  })

  it('reports a github source when an entry differs by ref or by path', () => {
    expect(idsFor(GH, { ...GH, ref: 'main' })).toEqual(['notAllowed'])
    expect(idsFor({ ...GH, ref: 'main' }, GH)).toEqual(['notAllowed'])
    expect(idsFor(GH, { ...GH, path: 'm.json' })).toEqual(['notAllowed'])
    expect(idsFor({ ...GH, path: 'm.json' }, GH)).toEqual(['notAllowed'])
    expect(idsFor({ ...GH, ref: 'main' }, { ...GH, ref: 'v2' })).toEqual(['notAllowed'])
  })

  it('reports a git source when an entry differs by ref, by path or by url', () => {
    const git = { source: 'git', url: 'https://git.example.com/a.git' }
    expect(idsFor(git, { ...git, ref: 'production' })).toEqual(['notAllowed'])
    expect(idsFor(git, { ...git, path: 'm.json' })).toEqual(['notAllowed'])
    expect(idsFor(git, { ...git, url: 'https://git.example.com/b.git' })).toEqual(['notAllowed'])
  })

  it('reports a url source when an entry differs by url', () => {
    const url = { source: 'url', url: 'https://a.example/m.json' }
    expect(idsFor(url, { ...url, url: 'https://b.example/m.json' })).toEqual(['notAllowed'])
  })

  it('reports a source with a * in a location other than a github repo', () => {
    expect(idsFor({ source: 'directory', path: '/opt/*' }, DIR)).toEqual(['notAllowed'])
  })

  it('reports a github source that a git entry of the same repository does not match', () => {
    expect(idsFor(GH, { source: 'git', url: 'https://github.com/acme/plugins.git' })).toEqual([
      'notAllowed',
    ])
  })

  it('reports an owner wildcard of another owner, or of another letter case', () => {
    expect(idsFor(GH, { source: 'github', repo: 'other/*' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: 'Acme/*' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: 'acm/*' })).toEqual(['notAllowed'])
    // The owner is a prefix of the repository, and the whole entry is `<owner>/*`.
    const xacme = { source: 'github', repo: 'xacme/plugins' }
    expect(idsFor(xacme, { source: 'github', repo: 'acme/*' })).toEqual(['notAllowed'])
    const sub = { source: 'github', repo: 'sub/plugins' }
    expect(idsFor(sub, { source: 'github', repo: 'acme/sub/*' })).toEqual(['notAllowed'])
    const deep = { source: 'github', repo: 'acme/sub/plugins' }
    expect(idsFor(deep, { source: 'github', repo: 'acme/sub/*' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: 'acme/*x' })).toEqual(['notAllowed'])
  })

  it('reports an owner wildcard that differs by ref or by its path', () => {
    const wild = { source: 'github', repo: 'acme/*' }
    expect(idsFor(GH, { ...wild, ref: 'main' })).toEqual(['notAllowed'])
    expect(idsFor({ ...GH, ref: 'main' }, wild)).toEqual(['notAllowed'])
    expect(idsFor({ ...GH, path: 'a.json' }, { ...wild, path: 'b.json' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { ...wild, path: 'b.json' })).toEqual(['notAllowed'])
  })

  it('reports for an entry that the docs call invalid, which matches nothing', () => {
    // "Claude Code ignores entries such as `*`, `*/plugins`, or `acme-corp/tools-*` as invalid".
    const tools = { source: 'github', repo: 'acme/tools-x' }
    expect(idsFor(tools, { source: 'github', repo: 'acme/tools-*' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: '*' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: '*/plugins' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: '*/*' })).toEqual(['notAllowed'])
  })

  it('reports for an entry that is not an object, or has a field of the wrong type', () => {
    expect(idsFor(DIR, DIR.path, null, [DIR])).toEqual(['notAllowed'])
    expect(idsFor(DIR, { source: 'directory', path: [DIR.path] })).toEqual(['notAllowed'])
    expect(idsFor(GH, { ...GH, ref: null })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: 'acme/*', ref: null })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: 'acme/*', path: 1 })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'skills-dir' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'github', repo: 1 })).toEqual(['notAllowed'])
  })

  it('reports when a pathPattern does not match, does not compile, or is not a string', () => {
    expect(idsFor(DIR, { source: 'pathPattern', pathPattern: '^/srv/' })).toEqual(['notAllowed'])
    expect(idsFor(DIR, { source: 'pathPattern', pathPattern: '(' })).toEqual(['notAllowed'])
    expect(idsFor(DIR, { source: 'pathPattern', pathPattern: 1 })).toEqual(['notAllowed'])
    // A number is not a pattern, also when its text is in the path.
    const one = { source: 'directory', path: '/opt/1' }
    expect(idsFor(one, { source: 'pathPattern', pathPattern: 1 })).toEqual(['notAllowed'])
  })

  it('reports a github source with a path, because a pathPattern reads file and directory only', () => {
    expect(idsFor({ ...GH, path: '/opt/x' }, { source: 'pathPattern', pathPattern: '.*' })).toEqual(
      ['notAllowed'],
    )
  })

  it('reports a directory or file source next to a hostPattern entry, which has no host', () => {
    const host = { source: 'hostPattern', hostPattern: '.*' }
    expect(idsFor(DIR, host)).toEqual(['notAllowed'])
    expect(idsFor({ source: 'file', path: '/opt/m.json' }, host)).toEqual(['notAllowed'])
  })

  it('reports when a hostPattern does not compile, or is not a string', () => {
    expect(idsFor(GH, { source: 'hostPattern', hostPattern: '(' })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'hostPattern', hostPattern: 1 })).toEqual(['notAllowed'])
    expect(idsFor(GH, { source: 'pathPattern', pathPattern: '.*' })).toEqual(['notAllowed'])
    // A `hostPattern` field counts only in an entry of the source `hostPattern`.
    const other = { source: 'github', repo: 'x/y', hostPattern: '.*' }
    expect(idsFor(GH, other)).toEqual(['notAllowed'])
  })

  it('reads the alias allowedMarketplaces, and the alias additionalMarketplaces', () => {
    expect(idsAt({}, { ...extra(DIR), allowedMarketplaces: [] })).toEqual(['notAllowed'])
    const alias = { additionalMarketplaces: extra(DIR).extraKnownMarketplaces, ...strict() }
    expect(idsAt({}, alias)).toEqual(['notAllowed'])
  })

  it('reads the canonical strictKnownMarketplaces and not the alias when a file sets both', () => {
    const both = { ...extra(DIR), ...strict(), allowedMarketplaces: [DIR] }
    expect(idsAt({}, both)).toEqual(['notAllowed'])
  })

  it('reads the canonical extraKnownMarketplaces and not the alias when a file sets both', () => {
    const both = {
      extraKnownMarketplaces: { other: { source: DIR } },
      additionalMarketplaces: { acme: { source: GH } },
      ...strict(DIR),
    }
    expect(idsAt({}, both)).toEqual([])
    const flipped = { ...both, extraKnownMarketplaces: { other: { source: GH } } }
    expect(idsAt({}, flipped)).toEqual(['notAllowed'])
  })

  it('reads a list in a sibling file when the linted file has none', () => {
    expect(idsAt({ [`${DROP}/20-b.json`]: json(strict()) }, extra(DIR))).toEqual(['notAllowed'])
    expect(idsAt({ [MAIN]: json(strict()) }, extra(DIR), `${DROP}/10-a.json`)).toEqual([
      'notAllowed',
    ])
  })

  it('reads the alias of a sibling file that does not set the canonical key', () => {
    const files = { [`${DROP}/20-b.json`]: json({ allowedMarketplaces: [] }) }
    expect(idsAt(files, extra(DIR))).toEqual(['notAllowed'])
  })

  it('does not count a hidden drop-in, or a file that does not end in .json', () => {
    const files = {
      [`${DROP}/.20-b.json`]: json(strict(DIR)),
      [`${DROP}/30-c.txt`]: json(strict(DIR)),
      [`${DROP}/sub/40-d.json`]: json(strict(DIR)),
    }
    expect(idsAt(files, { ...extra(DIR), ...strict() })).toEqual(['notAllowed'])
  })

  it('reports when managedSourcesBehavior is another value', () => {
    const code = { ...extra(DIR), ...strict(), managedSourcesBehavior: 'first-wins' }
    expect(idsAt({}, code)).toEqual(['notAllowed'])
  })

  it('reads the last of two entries of one name', () => {
    const text = `{"strictKnownMarketplaces": [${json(DIR)}], "extraKnownMarketplaces": {"acme": ${json({ source: DIR })}, "acme": ${json({ source: GH })}}}`
    expect(idsAt({}, text)).toEqual(['notAllowed'])
    const [message] = lintJson(name, text, path.join(repo({}), MAIN))
    expect(message?.column).toBe(text.lastIndexOf('"acme"') + 1)
    const flipped = `{"strictKnownMarketplaces": [${json(DIR)}], "extraKnownMarketplaces": {"acme": ${json({ source: GH })}, "acme": ${json({ source: DIR })}}}`
    expect(idsAt({}, flipped)).toEqual([])
  })

  it('reports a name that no other file registers', () => {
    const other = {
      [`${DROP}/20-b.json`]: json({ extraKnownMarketplaces: { other: { source: GH } } }),
    }
    expect(idsAt(other, { ...extra(DIR), ...strict() })).toEqual(['notAllowed'])
    // A block that is not an object registers no name, so its indexes do not count.
    const zero = { extraKnownMarketplaces: { 0: { source: DIR } }, ...strict() }
    for (const block of [null, ['x'], 'ab']) {
      const files = { [`${DROP}/20-b.json`]: json({ extraKnownMarketplaces: block }) }
      expect(idsAt(files, zero)).toEqual(['notAllowed'])
    }
    // With both spellings in a sibling, Claude Code ignores the alias.
    const both = {
      extraKnownMarketplaces: { other: { source: GH } },
      additionalMarketplaces: { acme: { source: GH } },
    }
    expect(idsAt({ [`${DROP}/20-b.json`]: json(both) }, { ...extra(DIR), ...strict() })).toEqual([
      'notAllowed',
    ])
  })

  it('reads the file text and not the copy on the disk', () => {
    const files = { [MAIN]: json({ ...extra(DIR), ...strict(DIR) }) }
    expect(idsAt(files, { ...extra(DIR), ...strict() })).toEqual(['notAllowed'])
  })
})

describe(`${name} (silent)`, () => {
  it('is silent for an exact match of each source type', () => {
    const git = { source: 'git', url: 'https://git.example.com/a.git', ref: 'production' }
    const url = { source: 'url', url: 'https://plugins.example.com/marketplace.json' }
    const file = { source: 'file', path: '/opt/acme/marketplace.json' }
    for (const source of [DIR, GH, { ...GH, ref: 'v2', path: 'm.json' }, git, url, file]) {
      expect(idsFor(source, source)).toEqual([])
    }
  })

  it('is silent when one entry of several matches', () => {
    expect(idsFor(DIR, { source: 'github', repo: 'x/y' }, 'x', DIR)).toEqual([])
  })

  it('is silent for an exact match that ignores fields other than the location of a url source', () => {
    const url = { source: 'url', url: 'https://p.example.com/m.json' }
    expect(idsFor({ ...url, headers: { A: 'b' } }, url)).toEqual([])
    // Only `github` and `git` compare `ref` and `path`, and only `github` has a wildcard `repo`.
    expect(idsFor({ ...url, ref: 'main', path: 'x' }, url)).toEqual([])
    expect(idsFor(url, { ...url, repo: 'acme/*' })).toEqual([])
  })

  it('is silent for an owner wildcard', () => {
    const wild = { source: 'github', repo: 'acme/*' }
    expect(idsFor(GH, wild)).toEqual([])
    expect(idsFor({ ...GH, path: 'm.json' }, wild)).toEqual([])
    expect(idsFor({ ...GH, path: 'm.json' }, { ...wild, path: 'm.json' })).toEqual([])
    expect(idsFor({ ...GH, ref: 'v2' }, { ...wild, ref: 'v2' })).toEqual([])
  })

  it('is silent for a pathPattern that matches anywhere in the path of a file or directory', () => {
    expect(idsFor(DIR, { source: 'pathPattern', pathPattern: '^/opt/' })).toEqual([])
    expect(idsFor(DIR, { source: 'pathPattern', pathPattern: 'acme' })).toEqual([])
    const file = { source: 'file', path: '/opt/acme/marketplace.json' }
    expect(idsFor(file, { source: 'pathPattern', pathPattern: '.*' })).toEqual([])
  })

  it('is silent for a hostPattern entry next to a source with a host', () => {
    const host = { source: 'hostPattern', hostPattern: '^git\\.example\\.com$' }
    expect(idsFor(GH, host)).toEqual([])
    expect(idsFor({ source: 'git', url: 'git@other.example:a.git' }, host)).toEqual([])
    expect(idsFor({ source: 'url', url: 'https://p.example/m.json' }, host)).toEqual([])
  })

  it('is silent when an entry in a sibling file matches', () => {
    const files = { [`${DROP}/20-b.json`]: json(strict(DIR)) }
    expect(idsAt(files, { ...extra(DIR), ...strict() })).toEqual([])
    expect(
      idsAt({ [MAIN]: json(strict(DIR)) }, { ...extra(DIR), ...strict() }, `${DROP}/10-a.json`),
    ).toEqual([])
  })

  it('is silent when only the lists of two files together match each marketplace', () => {
    const files = { [`${DROP}/20-b.json`]: json(strict(GH)) }
    const code = {
      extraKnownMarketplaces: { a: { source: DIR }, b: { source: GH } },
      ...strict(DIR),
    }
    expect(idsAt(files, code)).toEqual([])
  })

  it('is silent when the canonical key of one file and the alias of another combine', () => {
    const files = { [`${DROP}/20-b.json`]: json({ allowedMarketplaces: [DIR] }) }
    expect(idsAt(files, { ...extra(DIR), ...strict(GH) })).toEqual([])
  })

  it('is silent with no strictKnownMarketplaces in the source', () => {
    expect(idsAt({}, extra(DIR))).toEqual([])
    expect(idsAt({ [`${DROP}/20-b.json`]: json({ model: 'x' }) }, extra(DIR))).toEqual([])
  })

  it('is silent when every list is null, because null removes the key', () => {
    expect(idsAt({}, { ...extra(DIR), strictKnownMarketplaces: null })).toEqual([])
    expect(idsAt({}, { ...extra(DIR), allowedMarketplaces: null })).toEqual([])
    const both = { ...extra(DIR), strictKnownMarketplaces: null, allowedMarketplaces: [] }
    expect(idsAt({}, both)).toEqual([])
  })

  it('reports when a null list in one file sits next to a list of a sibling', () => {
    const files = { [`${DROP}/20-b.json`]: json(strict()) }
    expect(idsAt(files, { ...extra(DIR), strictKnownMarketplaces: null })).toEqual(['notAllowed'])
  })

  it('is silent when a list is not an array', () => {
    expect(idsAt({}, { ...extra(DIR), strictKnownMarketplaces: {} })).toEqual([])
    const files = { [`${DROP}/20-b.json`]: json({ strictKnownMarketplaces: 'x' }) }
    expect(idsAt(files, { ...extra(DIR), ...strict() })).toEqual([])
  })

  it('is silent for a source that the rule does not read', () => {
    for (const source of [
      undefined,
      null,
      'x',
      [DIR],
      {},
      { source: 1 },
      { source: ['github'], repo: 'acme/plugins' },
      { source: 'settings', name: 'acme', plugins: [] },
      { source: 'npm', package: 'x' },
      { source: 'toString' },
      { source: 'directory' },
      { source: 'directory', path: 1 },
      { source: 'github', repo: 'acme/*' },
      { ...GH, ref: 1 },
      { ...GH, path: null },
    ]) {
      expect(idsAt({}, { extraKnownMarketplaces: { acme: { source } }, ...strict() })).toEqual([])
    }
    expect(idsAt({}, { extraKnownMarketplaces: { acme: null }, ...strict() })).toEqual([])
    expect(idsAt({}, { extraKnownMarketplaces: { acme: 'x' }, ...strict() })).toEqual([])
  })

  it('is silent when extraKnownMarketplaces is not an object', () => {
    expect(idsAt({}, { extraKnownMarketplaces: [DIR], ...strict() })).toEqual([])
    expect(idsAt({}, { extraKnownMarketplaces: null, ...strict() })).toEqual([])
    expect(idsAt({}, strict())).toEqual([])
    expect(idsAt({}, '[1]')).toEqual([])
  })

  it('is silent when the source sets managedSourcesBehavior merge', () => {
    expect(idsAt({}, { ...extra(DIR), ...strict(), managedSourcesBehavior: 'merge' })).toEqual([])
    const files = { [`${DROP}/20-b.json`]: json({ managedSourcesBehavior: 'merge' }) }
    expect(idsAt(files, { ...extra(DIR), ...strict() })).toEqual([])
  })

  it('is silent when a sibling does not parse to an object', () => {
    for (const text of ['[1]', 'null', '1', '{']) {
      expect(idsAt({ [`${DROP}/20-b.json`]: text }, { ...extra(DIR), ...strict() })).toEqual([])
    }
  })

  it('is silent when a sibling is a dangling link', () => {
    const root = repo({})
    mkdirSync(path.join(root, DROP))
    symlinkSync(path.join(root, 'gone.json'), path.join(root, DROP, '20-b.json'))
    const text = json({ ...extra(DIR), ...strict() })
    expect(lintJson(name, text, path.join(root, MAIN))).toEqual([])
  })

  it('is silent when a sibling cannot be read', { skip: chmodCannotBlock }, () => {
    const root = repo({ [`${DROP}/20-b.json`]: '{}' })
    withoutAccess(path.join(root, DROP, '20-b.json'), () => {
      const text = json({ ...extra(DIR), ...strict() })
      expect(lintJson(name, text, path.join(root, MAIN))).toEqual([])
    })
  })

  it('is silent for text that JSON.parse rejects, such as a comment in a JSONC file', () => {
    const root = repo({})
    const messages = new Linter({ cwd: path.parse(root).root }).verify(
      `{\n  // comment\n  "strictKnownMarketplaces": [],\n  "extraKnownMarketplaces": {"acme": ${json({ source: DIR })}}\n}`,
      [
        {
          files: ['**/*.json'],
          plugins: { json: jsonPlugin, claude: plugin },
          language: 'json/jsonc',
          rules: { [`claude/${name}`]: 'error' },
        },
      ],
      { filename: path.join(root, MAIN) },
    )
    expect(messages).toEqual([])
  })

  it('is silent for a name that another file of the source registers', () => {
    // A later entry with the same name replaces the earlier one whole ("Split a file-based policy
    // across teams"). The rule does not model the order of the files.
    const later = { [`${DROP}/20-b.json`]: json({ ...extra(GH), ...strict(GH) }) }
    expect(idsAt(later, { ...extra(DIR), ...strict() })).toEqual([])
    const alias = {
      [`${DROP}/20-b.json`]: json({ additionalMarketplaces: { acme: { source: GH } } }),
    }
    expect(idsAt(alias, { ...extra(DIR), ...strict() })).toEqual([])
    const earlier = { [MAIN]: json({ ...extra(GH), ...strict(GH) }) }
    expect(idsAt(earlier, { ...extra(DIR), ...strict() }, `${DROP}/10-a.json`)).toEqual([])
  })

  it('is silent for a hidden drop-in', () => {
    expect(idsAt({}, { ...extra(DIR), ...strict() }, `${DROP}/.10-a.json`)).toEqual([])
  })
})
