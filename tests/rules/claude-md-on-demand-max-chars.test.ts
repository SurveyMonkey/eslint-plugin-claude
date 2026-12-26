// When a file that loads on demand is over a per-file size limit, Claude gets only the start of
// it. The limit is 40,000 characters for a 200K context window, as `wc -m` counts them
// (https://code.claude.com/docs/en/memory#claude-ignores-the-end-of-my-subdirectory-claude-md).
// The rule finds the start folder from the git top, so each case builds a tree on disk. The
// globs are in tests/configs.test.ts.
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { link, lintMemory, noLinks, tree } from '../memory-tree.test-support.ts'
import { chmodCannotBlock, withoutAccess } from '../rule-tester.test-support.ts'

const RULE = 'claude-md-on-demand-max-chars'

/** A text of `count` characters, each one byte. */
const chars = (count: number) => 'x'.repeat(count)

/** The messages for `code` as the file `file` of the tree `files`, at the default `max`. */
function lint(file: string, code: string, files: Record<string, string> = {}, git = true) {
  return lintMemory(RULE, tree(files, git), file, code)
}

const ids = (messages: { messageId?: string | null }[]) => messages.map((m) => m.messageId)

const SCOPED = '---\npaths:\n  - "src/**/*.ts"\n---\n'

describe(RULE, () => {
  it('reports a subfolder CLAUDE.md of 40,001 characters, once, at the start of the file', () => {
    const messages = lint('pkg/CLAUDE.md', chars(40001))
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({
      ruleId: `claude/${RULE}`,
      messageId: 'tooLong',
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 2,
    })
    expect(messages[0]?.message).toBe(
      'This file loads on demand and has 40001 characters. Claude gets only the start of an on-demand file of more than 40000 characters. Trim the file, or move part of it into rules files.',
    )
  })

  it('stays silent on a subfolder CLAUDE.md of exactly 40,000 characters', () => {
    expect(lint('pkg/CLAUDE.md', chars(40000))).toEqual([])
  })

  it('counts characters as wc -m does, not bytes and not UTF-16 units', () => {
    // 40,000 characters of two bytes each: 80,000 bytes, and 40,000 for `wc -m`.
    expect(lint('pkg/CLAUDE.md', 'é'.repeat(40000))).toEqual([])
    expect(lint('pkg/CLAUDE.md', 'é'.repeat(40001))[0]?.message).toContain('has 40001 characters')
    // 40,000 emoji of four bytes each: 160,000 bytes, 80,000 UTF-16 units, 40,000 for `wc -m`.
    expect(lint('pkg/CLAUDE.md', '😀'.repeat(40000))).toEqual([])
    expect(ids(lint('pkg/CLAUDE.md', `${'😀'.repeat(40000)}x`))).toEqual(['tooLong'])
    // `wc -m` counts the carriage return of a CRLF line end.
    expect(ids(lint('pkg/CLAUDE.md', `${chars(39999)}\r\n`))).toEqual(['tooLong'])
  })

  it('names the configured limit at another value of max', () => {
    const messages = lintMemory(RULE, tree({}), 'pkg/CLAUDE.md', chars(151), { max: 150 })
    expect(messages.map((m) => m.message)).toEqual([
      'This file loads on demand and has 151 characters. The configured limit is 150 characters.',
    ])
    expect(lintMemory(RULE, tree({}), 'pkg/CLAUDE.md', chars(150), { max: 150 })).toEqual([])
  })

  it('accepts an integer from 1 up, with no maximum, and nothing else', () => {
    const run = (options: object) => () =>
      lintMemory(RULE, tree({}), 'pkg/CLAUDE.md', 'x\n', options)
    expect(run({ max: 1 })).not.toThrow()
    expect(run({ max: 200000 })).not.toThrow()
    expect(run({ max: 0 })).toThrow()
    expect(run({ max: 1.5 })).toThrow()
    expect(run({ min: 1 })).toThrow()
  })
})

describe(`${RULE}: the files that load on demand`, () => {
  it('reports a CLAUDE.md, a .claude/CLAUDE.md and a CLAUDE.local.md in a subfolder', () => {
    for (const file of [
      'pkg/CLAUDE.md',
      'pkg/.claude/CLAUDE.md',
      'pkg/CLAUDE.local.md',
      'packages/a/b/CLAUDE.md',
    ]) {
      expect(ids(lint(file, chars(40001))), file).toEqual(['tooLong'])
    }
  })

  it('stays silent on the CLAUDE.md files of the start folder, which load at launch', () => {
    for (const file of ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md']) {
      expect(lint(file, chars(40001)), file).toEqual([])
    }
    // `paths` scopes a rule file only. A CLAUDE.md file with `paths` still loads at launch.
    expect(lint('CLAUDE.md', `${SCOPED}${chars(40001)}`)).toEqual([])
  })

  it('stays silent on a .claude/CLAUDE.local.md in any folder, which Claude Code does not load', () => {
    expect(lint('pkg/.claude/CLAUDE.local.md', chars(40001))).toEqual([])
    expect(lint('.claude/CLAUDE.local.md', chars(40001))).toEqual([])
    // The silent file does not load its imports either.
    const files = { 'pkg/.claude/big.md': chars(40001) }
    expect(lint('pkg/.claude/CLAUDE.local.md', '@big.md\n', files)).toEqual([])
  })

  it('still reports a CLAUDE.local.md beside the .claude/ folder, at 40,001 characters', () => {
    expect(ids(lint('pkg/CLAUDE.local.md', chars(40001)))).toEqual(['tooLong'])
  })

  it('reports a rule file in the .claude/rules/ of a subfolder, with or without paths', () => {
    expect(ids(lint('pkg/.claude/rules/a.md', chars(40001)))).toEqual(['tooLong'])
    expect(ids(lint('pkg/.claude/rules/deep/a.md', `${SCOPED}${chars(40001)}`))).toEqual([
      'tooLong',
    ])
  })

  it('reports a project rule file with paths, and counts the frontmatter', () => {
    expect(ids(lint('.claude/rules/api.md', `${SCOPED}${chars(40001)}`))).toEqual(['tooLong'])
    expect(
      ids(lint('.claude/rules/api.md', `${SCOPED}${chars(40000 - SCOPED.length + 1)}`)),
    ).toEqual(['tooLong'])
    expect(lint('.claude/rules/api.md', `${SCOPED}${chars(40000 - SCOPED.length)}`)).toEqual([])
    expect(ids(lint('.claude/rules/a/b.md', `---\npaths: "*.ts"\n---\n${chars(40001)}`))).toEqual([
      'tooLong',
    ])
  })

  it('stays silent on a project rule file that sets no scope, which loads at launch', () => {
    expect(lint('.claude/rules/a.md', chars(40001))).toEqual([])
    expect(lint('.claude/rules/a.md', `---\npaths: []\n---\n${chars(40001)}`)).toEqual([])
    expect(lint('.claude/rules/a.md', `---\npaths: ""\n---\n${chars(40001)}`)).toEqual([])
    // YAML that does not parse sets no scope.
    expect(lint('.claude/rules/a.md', `---\npaths: [\n---\n${chars(40001)}`)).toEqual([])
    // A `rules/` folder below the project `.claude/rules/` is not a subfolder `.claude/rules/`.
    expect(lint('.claude/rules/x/rules/a.md', chars(40001))).toEqual([])
  })

  it('does not check a file that is not a CLAUDE.md or rule file', () => {
    for (const file of [
      'pkg/AGENTS.md',
      'pkg/AGENTS.local.md',
      'pkg/docs/notes.md',
      'pkg/claude.md',
    ]) {
      expect(lint(file, chars(40001)), file).toEqual([])
    }
  })
})

describe(`${RULE}: the start folder`, () => {
  it('takes the git top as the start, when .claude/ is in a subfolder of it', () => {
    const files = { 'app/.claude/settings.json': '{}' }
    expect(ids(lint('app/.claude/rules/a.md', chars(40001), files))).toEqual(['tooLong'])
    expect(ids(lint('app/CLAUDE.md', chars(40001), files))).toEqual(['tooLong'])
    expect(ids(lint('app/.claude/CLAUDE.md', chars(40001), files))).toEqual(['tooLong'])
  })

  it('takes the folder that holds the file or its .claude/ as the start, with no .git', () => {
    expect(lint('pkg/CLAUDE.md', chars(40001), {}, false)).toEqual([])
    expect(lint('pkg/.claude/rules/a.md', chars(40001), {}, false)).toEqual([])
    expect(ids(lint('pkg/.claude/rules/a.md', `${SCOPED}${chars(40001)}`, {}, false))).toEqual([
      'tooLong',
    ])
  })
})

describe(`${RULE}: imports`, () => {
  const big = chars(40001)

  it('reports an import of a subfolder CLAUDE.md that loads a file over max, at the import', () => {
    const messages = lint('pkg/CLAUDE.md', 'See @notes.md here.\n', { 'pkg/notes.md': big })
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({
      messageId: 'importTooLong',
      line: 1,
      column: 5,
      endLine: 1,
      endColumn: 14,
    })
    expect(messages[0]?.message).toBe(
      'The file `pkg/notes.md` that this import loads on demand has 40001 characters. Claude gets only the start of an on-demand file of more than 40000 characters.',
    )
  })

  it('reports a .claude/CLAUDE.local.md that an import loads, as it has no check of its own', () => {
    const files = { 'pkg/.claude/CLAUDE.local.md': big }
    const messages = lint('pkg/CLAUDE.md', '@.claude/CLAUDE.local.md\n', files)
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]?.message).toContain('`pkg/.claude/CLAUDE.local.md`')
  })

  it('reports a file that a chain of imports loads, at the import of the linted file', () => {
    const files = { 'pkg/a.md': '@b.md\n', 'pkg/b.md': big }
    const messages = lint('pkg/CLAUDE.md', '# Pkg\n\n@a.md\n', files)
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]).toMatchObject({ line: 3, column: 1 })
    expect(messages[0]?.message).toContain('`pkg/b.md`')
  })

  it('reports each import at its own place, after an import that it leaves', () => {
    const files = { 'pkg/sub/CLAUDE.md': big, 'pkg/a.md': 'x', 'pkg/b.md': big }
    const messages = lint('pkg/CLAUDE.md', '@sub/CLAUDE.md @a.md @b.md\n', files)
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]).toMatchObject({ line: 1, column: 22, endLine: 1, endColumn: 27 })
    expect(messages[0]?.message).toContain('`pkg/b.md`')
  })

  it('reads imports to four hops, and not to five', () => {
    const chain = { 'pkg/1.md': '@2.md\n', 'pkg/2.md': '@3.md\n', 'pkg/3.md': '@4.md\n' }
    // `pkg/4.md` is at hop four, and loads.
    expect(ids(lint('pkg/CLAUDE.md', '@1.md\n', { ...chain, 'pkg/4.md': big }))).toEqual([
      'importTooLong',
    ])
    // `pkg/5.md` is at hop five, and does not load.
    const five = { ...chain, 'pkg/4.md': '@5.md\n', 'pkg/5.md': big }
    expect(lint('pkg/CLAUDE.md', '@1.md\n', five)).toEqual([])
  })

  it('names the configured limit at another value of max', () => {
    const messages = lintMemory(
      RULE,
      tree({ 'pkg/notes.md': chars(11) }),
      'pkg/CLAUDE.md',
      '@notes.md\n',
      { max: 10 },
    )
    expect(messages.map((m) => m.message)).toEqual([
      'The file `pkg/notes.md` that this import loads on demand has 11 characters. The configured limit is 10 characters.',
    ])
  })

  it('stays silent on an import at max, and on the imports of the root CLAUDE.md', () => {
    expect(lint('pkg/CLAUDE.md', '@notes.md\n', { 'pkg/notes.md': chars(40000) })).toEqual([])
    expect(lint('CLAUDE.md', '@notes.md\n', { 'notes.md': big })).toEqual([])
  })

  it('leaves an imported CLAUDE.md or rule file to its own check', () => {
    const files = {
      'pkg/sub/CLAUDE.md': big,
      'pkg/sub/CLAUDE.local.md': big,
      'pkg/sub/.claude/CLAUDE.md': big,
      '.claude/rules/r.md': big,
    }
    const code =
      '@sub/CLAUDE.md @sub/CLAUDE.local.md @sub/.claude/CLAUDE.md @../.claude/rules/r.md\n'
    expect(lint('pkg/CLAUDE.md', code, files)).toEqual([])
  })

  it('does not follow the imports of a rule file', () => {
    expect(lint('pkg/.claude/rules/a.md', '@../../notes.md\n', { 'pkg/notes.md': big })).toEqual([])
  })

  it('makes no report for an import that it cannot find', () => {
    expect(lint('pkg/CLAUDE.md', '@missing.md\n')).toEqual([])
  })

  it.skipIf(noLinks)('reports a pkg/CLAUDE.local.md that links into .claude/, once', () => {
    // Claude Code loads the `pkg/` path on demand. The rule tests that path, and not the real path.
    const dir = tree({ 'pkg/.claude/CLAUDE.local.md': big, 'pkg/big.md': big })
    link(dir, 'pkg/CLAUDE.local.md', '.claude/CLAUDE.local.md')
    expect(ids(lintMemory(RULE, dir, 'pkg/CLAUDE.local.md', big))).toEqual(['tooLong'])
    // The link has its own report, so an import of it gives no second report.
    expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', '@CLAUDE.local.md\n')).toEqual([])
    // An import of the `.claude/` path still gets a report, as that path has no check.
    const messages = lintMemory(RULE, dir, 'pkg/CLAUDE.md', '@.claude/CLAUDE.local.md\n')
    expect(ids(messages)).toEqual(['importTooLong'])
    // The rule follows the imports of the link from `pkg/`, where Claude Code loads it.
    const own = lintMemory(RULE, dir, 'pkg/CLAUDE.local.md', '@big.md\n')
    expect(ids(own)).toEqual(['importTooLong'])
    expect(own[0]?.message).toContain('`pkg/big.md`')
  })

  it.skipIf(noLinks)('skips a pkg/.claude/CLAUDE.local.md that links out of .claude/', () => {
    const dir = tree({ 'pkg/notes.md': big })
    link(dir, 'pkg/.claude/CLAUDE.local.md', '../notes.md')
    expect(lintMemory(RULE, dir, 'pkg/.claude/CLAUDE.local.md', big)).toEqual([])
  })
})

// An `@path` import loads the file with the file that imports it
// (https://code.claude.com/docs/en/memory#import-additional-files). So a file that a startup file
// imports loads at session start, and `claude-md-startup-max-chars` reports it at the import.
describe(`${RULE}: a file that a startup file imports`, () => {
  const big = chars(40001)

  it('stays silent on a subfolder CLAUDE.md that the root CLAUDE.md imports', () => {
    const files = { 'CLAUDE.md': '@pkg/CLAUDE.md\n', 'pkg/CLAUDE.md': big }
    expect(lint('pkg/CLAUDE.md', big, files)).toEqual([])
    // The same file with no import loads on demand.
    expect(
      ids(lint('pkg/CLAUDE.md', big, { 'CLAUDE.md': '# Project\n', 'pkg/CLAUDE.md': big })),
    ).toEqual(['tooLong'])
  })

  it('stays silent when a .claude/CLAUDE.md or CLAUDE.local.md of the start folder imports it', () => {
    for (const start of ['.claude/CLAUDE.md', 'CLAUDE.local.md']) {
      const at = start === 'CLAUDE.local.md' ? '@pkg/CLAUDE.md\n' : '@../pkg/CLAUDE.md\n'
      expect(lint('pkg/CLAUDE.md', big, { [start]: at, 'pkg/CLAUDE.md': big }), start).toEqual([])
    }
  })

  it('still reports a file that only a .claude/CLAUDE.local.md or a rule file imports', () => {
    // Claude Code does not load a `.claude/CLAUDE.local.md`. The docs name the imports of a
    // CLAUDE.md file, and not those of a rule file.
    for (const start of ['.claude/CLAUDE.local.md', '.claude/rules/a.md']) {
      const at = start.startsWith('.claude/rules/')
        ? '@../../pkg/CLAUDE.md\n'
        : '@../pkg/CLAUDE.md\n'
      const files = { [start]: at, 'pkg/CLAUDE.md': big }
      expect(ids(lint('pkg/CLAUDE.md', big, files)), start).toEqual(['tooLong'])
    }
  })

  it('stays silent on a file that a chain of imports loads, to four hops, and not to five', () => {
    const chain = { 'CLAUDE.md': '@1.md\n', '1.md': '@2.md\n', '2.md': '@3.md\n' }
    // `pkg/CLAUDE.md` is at hop four, and loads at launch.
    const four = { ...chain, '3.md': '@pkg/CLAUDE.md\n', 'pkg/CLAUDE.md': big }
    expect(lint('pkg/CLAUDE.md', big, four)).toEqual([])
    // `pkg/CLAUDE.md` is at hop five, and does not load at launch.
    const five = { ...chain, '3.md': '@4.md\n', '4.md': '@pkg/CLAUDE.md\n', 'pkg/CLAUDE.md': big }
    expect(ids(lint('pkg/CLAUDE.md', big, five))).toEqual(['tooLong'])
  })

  it('stays silent on the imports of a file that a startup file imports', () => {
    const files = {
      'CLAUDE.md': '@pkg/CLAUDE.md\n',
      'pkg/CLAUDE.md': '@notes.md\n',
      'pkg/notes.md': big,
    }
    expect(lint('pkg/CLAUDE.md', '@notes.md\n', files)).toEqual([])
  })

  it('stays silent on a rule file with paths, or a subfolder rule file, that the root imports', () => {
    const files = {
      'CLAUDE.md': '@.claude/rules/x.md @pkg/.claude/rules/a.md\n',
      '.claude/rules/x.md': `${SCOPED}${big}`,
      'pkg/.claude/rules/a.md': big,
    }
    expect(lint('.claude/rules/x.md', `${SCOPED}${big}`, files)).toEqual([])
    expect(lint('pkg/.claude/rules/a.md', big, files)).toEqual([])
    // The same rule file with paths and no import loads on demand.
    const alone = { '.claude/rules/x.md': `${SCOPED}${big}` }
    expect(ids(lint('.claude/rules/x.md', `${SCOPED}${big}`, alone))).toEqual(['tooLong'])
  })

  it('still reports when a startup file is a directory, or its import is missing', () => {
    expect(ids(lint('pkg/CLAUDE.md', big, { 'CLAUDE.md/x': 'x\n' }))).toEqual(['tooLong'])
    expect(ids(lint('pkg/CLAUDE.md', big, { 'CLAUDE.md': '@missing.md\n' }))).toEqual(['tooLong'])
  })

  // Mid-round ruling 35 on #1453: a file out of the project seldom imports a file of the project.
  it('still reports when a chain of a startup file imports a path out of the repository', () => {
    expect(ids(lint('pkg/CLAUDE.md', big, { 'CLAUDE.md': '@~/.claude/mine.md\n' }))).toEqual([
      'tooLong',
    ])
    const nested = { 'CLAUDE.md': '@a.md\n', 'a.md': '@../outside.md\n' }
    expect(ids(lint('pkg/CLAUDE.md', big, nested))).toEqual(['tooLong'])
  })

  it.skipIf(noLinks)('makes no report when a chain of a startup file holds a dangling link', () => {
    const dir = tree({ 'CLAUDE.md': '@a.md\n' })
    link(dir, 'a.md', 'gone.md')
    expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', big)).toEqual([])
  })

  it.skipIf(chmodCannotBlock)(
    'makes no report when it cannot read a file of a startup chain',
    () => {
      const dir = tree({ 'CLAUDE.md': '@a.md\n', 'a.md': '# A\n' })
      withoutAccess(path.join(dir, 'a.md'), () => {
        expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', big)).toEqual([])
      })
    },
  )

  it('stays silent on an import of an imported file at hop five from the root', () => {
    // The root imports `pkg/CLAUDE.md`, so the chain of its imports counts from the root. The
    // file `pkg/d.md` is at hop five, and does not load.
    const files = {
      'CLAUDE.md': '@pkg/CLAUDE.md\n',
      'pkg/CLAUDE.md': '@a.md\n',
      'pkg/a.md': '@b.md\n',
      'pkg/b.md': '@c.md\n',
      'pkg/c.md': '@d.md\n',
      'pkg/d.md': big,
    }
    expect(lint('pkg/CLAUDE.md', '@a.md\n', files)).toEqual([])
    // With no import from the root, `pkg/d.md` is at hop four from `pkg/CLAUDE.md`, and loads.
    const alone = { ...files, 'CLAUDE.md': '# Project\n' }
    expect(ids(lint('pkg/CLAUDE.md', '@a.md\n', alone))).toEqual(['importTooLong'])
  })

  it('finds the start folder with no .git, for a rule file with paths that the root imports', () => {
    const files = { 'CLAUDE.md': '@.claude/rules/x.md\n', '.claude/rules/x.md': `${SCOPED}${big}` }
    expect(lint('.claude/rules/x.md', `${SCOPED}${big}`, files, false)).toEqual([])
  })

  it.skipIf(noLinks)('stays silent on a link that a startup file imports by its real path', () => {
    const dir = tree({ 'CLAUDE.md': '@docs/guide.md\n', 'docs/guide.md': big })
    link(dir, 'pkg/CLAUDE.md', '../docs/guide.md')
    expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', big)).toEqual([])
  })

  it.skipIf(noLinks)('makes no report when a startup file is a dangling link', () => {
    const dir = tree({})
    link(dir, 'CLAUDE.md', 'gone.md')
    expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', big)).toEqual([])
  })

  it.skipIf(chmodCannotBlock)('makes no report when it cannot read a startup file', () => {
    const dir = tree({ 'CLAUDE.md': '# Project\n' })
    withoutAccess(path.join(dir, 'CLAUDE.md'), () => {
      expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', big)).toEqual([])
    })
  })

  it.skipIf(noLinks)('stays silent when a startup file is a link to the linted file', () => {
    const dir = tree({ 'pkg/CLAUDE.md': big })
    link(dir, 'CLAUDE.md', 'pkg/CLAUDE.md')
    expect(lintMemory(RULE, dir, 'pkg/CLAUDE.md', big)).toEqual([])
  })
})
