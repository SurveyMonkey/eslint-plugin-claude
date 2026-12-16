// Claude Code warns at startup about a file that loads at session start and is too large. With a
// 200K context window, the warning starts at 40,000 characters per file
// (https://code.claude.com/docs/en/memory#my-claude-md-is-too-large). The docs count characters
// with `wc -m` (https://code.claude.com/docs/en/memory#claude-ignores-the-end-of-my-subdirectory-claude-md).
// The rule finds the start folder from the git top, so each case builds a tree on disk. The
// globs are in tests/configs.test.ts.
import { describe, expect, it } from 'vitest'
import plugin from '../../src/index.ts'
import { link, lintMemory, noLinks, tree } from '../memory-tree.test-support.ts'

const RULE = 'claude-md-startup-max-chars'

/** A text of `count` characters, each one byte. */
const chars = (count: number) => 'x'.repeat(count)

/** The messages for `code` as the file `file` of the tree `files`, at the default `max`. */
function lint(file: string, code: string, files: Record<string, string> = {}, git = true) {
  return lintMemory(RULE, tree(files, git), file, code)
}

const ids = (messages: { messageId?: string | null }[]) => messages.map((m) => m.messageId)

const SCOPED = '---\npaths:\n  - "src/**/*.ts"\n---\n'

describe(RULE, () => {
  it('reports a root CLAUDE.md of 40,001 characters, once, at the start of the file', () => {
    const messages = lint('CLAUDE.md', chars(40001))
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
      'This file loads at session start and has 40001 characters. Claude Code warns at startup about such a file of more than 40000 characters, with a 200K context window. Trim the file, or move part of it into path-scoped rules.',
    )
  })

  it('stays silent on a root CLAUDE.md of exactly 40,000 characters', () => {
    expect(lint('CLAUDE.md', chars(40000))).toEqual([])
  })

  it('counts characters as wc -m does, not bytes and not UTF-16 units', () => {
    // 40,000 characters of two bytes each: 80,000 bytes, and 40,000 for `wc -m`.
    expect(lint('CLAUDE.md', 'é'.repeat(40000))).toEqual([])
    expect(lint('CLAUDE.md', 'é'.repeat(40001))[0]?.message).toContain('has 40001 characters')
    // 40,000 emoji of four bytes each: 160,000 bytes, 80,000 UTF-16 units, 40,000 for `wc -m`.
    expect(lint('CLAUDE.md', '😀'.repeat(40000))).toEqual([])
    expect(lint('CLAUDE.md', `${'😀'.repeat(40000)}x`)[0]?.message).toContain(
      'has 40001 characters',
    )
    // `wc -m` counts the carriage return of a CRLF line end.
    expect(ids(lint('CLAUDE.md', `${chars(39999)}\r\n`))).toEqual(['tooLong'])
  })

  it('names the configured limit at another value of max, and claims no warning there', () => {
    const messages = lintMemory(RULE, tree({}), 'CLAUDE.md', chars(151), { max: 150 })
    expect(messages.map((m) => m.messageId)).toEqual(['overConfiguredLimit'])
    expect(messages.map((m) => m.message)).toEqual([
      'This file loads at session start and has 151 characters. The configured limit is 150 characters.',
    ])
    expect(lintMemory(RULE, tree({}), 'CLAUDE.md', chars(150), { max: 150 })).toEqual([])
    // A value above the default moves the limit up.
    expect(lintMemory(RULE, tree({}), 'CLAUDE.md', chars(40001), { max: 150000 })).toEqual([])
  })

  it('accepts an integer from 1 up, with no maximum, and nothing else', () => {
    const run = (options: object) => () => lintMemory(RULE, tree({}), 'CLAUDE.md', 'x\n', options)
    expect(run({ max: 1 })).not.toThrow()
    expect(run({ max: 200000 })).not.toThrow()
    expect(run({ max: 0 })).toThrow()
    expect(run({ max: 1.5 })).toThrow()
    expect(run({ min: 1 })).toThrow()
  })

  it('sets no maximum in the schema, and a default of 40,000', () => {
    const meta = plugin.rules[RULE]?.meta
    const schema = meta?.schema as { properties: { max: object } }[]
    expect(schema[0]?.properties.max).toEqual({
      description: 'The most characters in the file.',
      type: 'integer',
      minimum: 1,
    })
    expect(meta?.defaultOptions).toEqual([{ max: 40000 }])
  })
})

describe(`${RULE}: the files that load at session start`, () => {
  it('reports a CLAUDE.md, a .claude/CLAUDE.md and a CLAUDE.local.md of the start folder', () => {
    for (const file of ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md']) {
      expect(ids(lint(file, chars(40001))), file).toEqual(['tooLong'])
      expect(lint(file, chars(40000)), file).toEqual([])
    }
    // `paths` scopes a rule file only. A CLAUDE.md file with `paths` still loads at launch.
    expect(ids(lint('CLAUDE.md', `${SCOPED}${chars(40001)}`))).toEqual(['tooLong'])
  })

  it('reports a project rule file with no paths, at any depth, and counts the frontmatter', () => {
    expect(ids(lint('.claude/rules/a.md', chars(40001)))).toEqual(['tooLong'])
    expect(lint('.claude/rules/a.md', chars(40000))).toEqual([])
    expect(ids(lint('.claude/rules/deep/a.md', chars(40001)))).toEqual(['tooLong'])
    const empty = '---\npaths: []\n---\n'
    expect(ids(lint('.claude/rules/a.md', `${empty}${chars(40000 - empty.length + 1)}`))).toEqual([
      'tooLong',
    ])
    expect(lint('.claude/rules/a.md', `${empty}${chars(40000 - empty.length)}`)).toEqual([])
    expect(ids(lint('.claude/rules/a.md', `---\npaths: ""\n---\n${chars(40001)}`))).toEqual([
      'tooLong',
    ])
    // YAML that does not parse sets no scope, so the rule loads at launch.
    expect(ids(lint('.claude/rules/a.md', `---\npaths: [\n---\n${chars(40001)}`))).toEqual([
      'tooLong',
    ])
    // A `rules/` folder below the project `.claude/rules/` is not a subfolder `.claude/rules/`.
    expect(ids(lint('.claude/rules/x/rules/a.md', chars(40001)))).toEqual(['tooLong'])
  })

  it('leaves a rule file with paths to claude-md-on-demand-max-chars', () => {
    expect(lint('.claude/rules/api.md', `${SCOPED}${chars(40001)}`)).toEqual([])
    expect(lint('.claude/rules/a/b.md', `---\npaths: "*.ts"\n---\n${chars(40001)}`)).toEqual([])
  })

  it('leaves the files of a subfolder to claude-md-on-demand-max-chars', () => {
    for (const file of [
      'pkg/CLAUDE.md',
      'pkg/.claude/CLAUDE.md',
      'pkg/CLAUDE.local.md',
      'pkg/.claude/rules/a.md',
      'packages/a/b/CLAUDE.md',
    ]) {
      expect(lint(file, chars(40001)), file).toEqual([])
    }
  })

  it('leaves a .claude/CLAUDE.local.md, which does not load, to claude-md-location', () => {
    expect(lint('.claude/CLAUDE.local.md', chars(40001))).toEqual([])
    expect(lint('.claude/CLAUDE.local.md', '@big.md\n', { 'big.md': chars(40001) })).toEqual([])
  })

  it('does not check a file that is not a CLAUDE.md or rule file', () => {
    for (const file of ['AGENTS.md', 'AGENTS.local.md', 'docs/notes.md', 'claude.md']) {
      expect(lint(file, chars(40001)), file).toEqual([])
    }
  })
})

describe(`${RULE}: the start folder`, () => {
  it('takes the git top as the start, when .claude/ is in a subfolder of it', () => {
    const files = { 'app/.claude/settings.json': '{}' }
    expect(lint('app/CLAUDE.md', chars(40001), files)).toEqual([])
    expect(lint('app/.claude/rules/a.md', chars(40001), files)).toEqual([])
  })

  it('takes the folder that holds the file or its .claude/ as the start, with no .git', () => {
    expect(ids(lint('pkg/CLAUDE.md', chars(40001), {}, false))).toEqual(['tooLong'])
    expect(ids(lint('pkg/.claude/CLAUDE.md', chars(40001), {}, false))).toEqual(['tooLong'])
    expect(ids(lint('pkg/.claude/rules/a.md', chars(40001), {}, false))).toEqual(['tooLong'])
    expect(lint('pkg/.claude/rules/a.md', `${SCOPED}${chars(40001)}`, {}, false)).toEqual([])
  })
})

describe(`${RULE}: imports`, () => {
  const big = chars(40001)

  it('reports an import of the root CLAUDE.md that loads a file over max, at the import', () => {
    const messages = lint('CLAUDE.md', 'See @notes.md here.\n', { 'notes.md': big })
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({
      messageId: 'importTooLong',
      line: 1,
      column: 5,
      endLine: 1,
      endColumn: 14,
    })
    expect(messages[0]?.message).toBe(
      'The file `notes.md` that this import loads at session start has 40001 characters. Claude Code warns at startup about such a file of more than 40000 characters, with a 200K context window.',
    )
  })

  it('reports the imports of a .claude/CLAUDE.md and a CLAUDE.local.md', () => {
    const files = { 'docs/a.md': big }
    expect(ids(lint('.claude/CLAUDE.md', '@../docs/a.md\n', files))).toEqual(['importTooLong'])
    expect(ids(lint('CLAUDE.local.md', '@docs/a.md\n', files))).toEqual(['importTooLong'])
  })

  it('reports a file that a chain of imports loads, at the import of the linted file', () => {
    const files = { 'a.md': '@b.md\n', 'b.md': big }
    const messages = lint('CLAUDE.md', '# Project\n\n@a.md\n', files)
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]).toMatchObject({ line: 3, column: 1 })
    expect(messages[0]?.message).toContain('`b.md`')
  })

  it('reads imports to four hops, and not to five', () => {
    const chain = { '1.md': '@2.md\n', '2.md': '@3.md\n', '3.md': '@4.md\n' }
    expect(ids(lint('CLAUDE.md', '@1.md\n', { ...chain, '4.md': big }))).toEqual(['importTooLong'])
    const five = { ...chain, '4.md': '@5.md\n', '5.md': big }
    expect(lint('CLAUDE.md', '@1.md\n', five)).toEqual([])
  })

  it('names the configured limit at another value of max', () => {
    const messages = lintMemory(RULE, tree({ 'notes.md': chars(11) }), 'CLAUDE.md', '@notes.md\n', {
      max: 10,
    })
    expect(messages.map((m) => m.message)).toEqual([
      'The file `notes.md` that this import loads at session start has 11 characters. The configured limit is 10 characters.',
    ])
  })

  it('stays silent on an import at max, and on the imports of a subfolder CLAUDE.md', () => {
    expect(lint('CLAUDE.md', '@notes.md\n', { 'notes.md': chars(40000) })).toEqual([])
    expect(lint('pkg/CLAUDE.md', '@notes.md\n', { 'pkg/notes.md': big })).toEqual([])
  })

  it('leaves an imported file that loads at launch by itself to its own check', () => {
    const files = {
      'CLAUDE.local.md': big,
      '.claude/rules/r.md': big,
      '.claude/rules/empty.md': `---\npaths: []\n---\n${big}`,
    }
    const code = '@CLAUDE.local.md @.claude/rules/r.md @.claude/rules/empty.md\n'
    expect(lint('CLAUDE.md', code, files)).toEqual([])
    expect(lint('.claude/CLAUDE.md', '@../CLAUDE.local.md\n', files)).toEqual([])
    expect(lint('CLAUDE.local.md', '@CLAUDE.md\n', { 'CLAUDE.md': big })).toEqual([])
    // `paths` scopes a rule file only. An imported CLAUDE.md file with `paths` loads at launch.
    const scoped = { 'CLAUDE.local.md': `${SCOPED}${big}` }
    expect(lint('CLAUDE.md', '@CLAUDE.local.md\n', scoped)).toEqual([])
  })

  it('reports an imported subfolder CLAUDE.md at the import, as it loads at session start', () => {
    const messages = lint('CLAUDE.md', '# Project\n\n@pkg/CLAUDE.md\n', { 'pkg/CLAUDE.md': big })
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({
      messageId: 'importTooLong',
      line: 3,
      column: 1,
      endLine: 3,
      endColumn: 15,
    })
    expect(messages[0]?.message).toBe(
      'The file `pkg/CLAUDE.md` that this import loads at session start has 40001 characters. Claude Code warns at startup about such a file of more than 40000 characters, with a 200K context window.',
    )
  })

  it('reports each imported file of a subfolder, and an imported rule file with paths', () => {
    const files = {
      'pkg/CLAUDE.local.md': big,
      'pkg/.claude/CLAUDE.md': big,
      'pkg/.claude/rules/a.md': big,
      '.claude/rules/x.md': `${SCOPED}${big}`,
    }
    for (const imported of Object.keys(files)) {
      const messages = lint('CLAUDE.md', `@${imported}\n`, files)
      expect(ids(messages), imported).toEqual(['importTooLong'])
      expect(messages[0]?.message, imported).toContain(`\`${imported}\``)
    }
    // A chain of imports leads to the subfolder file. The report is at the import of the root.
    expect(
      ids(lint('CLAUDE.md', '@a.md\n', { 'a.md': '@pkg/CLAUDE.md\n', 'pkg/CLAUDE.md': big })),
    ).toEqual(['importTooLong'])
    // A subfolder file at max stays silent.
    expect(lint('CLAUDE.md', '@pkg/CLAUDE.md\n', { 'pkg/CLAUDE.md': chars(40000) })).toEqual([])
  })

  it('reports the imports of an imported subfolder CLAUDE.md, to four hops from the root', () => {
    const files = {
      'pkg/CLAUDE.md': '@a.md\n',
      'pkg/a.md': '@b.md\n',
      'pkg/b.md': '@c.md\n',
      'pkg/c.md': big,
    }
    const messages = lint('CLAUDE.md', '@pkg/CLAUDE.md\n', files)
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]?.message).toContain('`pkg/c.md`')
    // `pkg/d.md` is at hop five from the root, and does not load.
    const five = { ...files, 'pkg/c.md': '@d.md\n', 'pkg/d.md': big }
    expect(lint('CLAUDE.md', '@pkg/CLAUDE.md\n', five)).toEqual([])
  })

  it('leaves an imported CLAUDE.md of a subfolder with its own .git to its own check', () => {
    // The rule reads such a subfolder as a start folder, so its CLAUDE.md loads at launch.
    const files = { 'sub/.git/HEAD': 'ref\n', 'sub/CLAUDE.md': big }
    expect(lint('CLAUDE.md', '@sub/CLAUDE.md\n', files)).toEqual([])
    expect(ids(lint('sub/CLAUDE.md', big, files))).toEqual(['tooLong'])
  })

  it('reports a .claude/CLAUDE.local.md that an import loads, as it has no check of its own', () => {
    const files = { '.claude/CLAUDE.local.md': big }
    const messages = lint('CLAUDE.md', '@.claude/CLAUDE.local.md\n', files)
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]?.message).toContain('`.claude/CLAUDE.local.md`')
  })

  it.skipIf(noLinks)('reports a root CLAUDE.local.md that links into .claude/, once', () => {
    // Claude Code loads the root path at launch. The rule tests that path, and not the real path.
    const dir = tree({ '.claude/CLAUDE.local.md': big, 'big.md': big })
    link(dir, 'CLAUDE.local.md', '.claude/CLAUDE.local.md')
    expect(ids(lintMemory(RULE, dir, 'CLAUDE.local.md', big))).toEqual(['tooLong'])
    // The link has its own report, so an import of it gives no second report.
    expect(lintMemory(RULE, dir, 'CLAUDE.md', '@CLAUDE.local.md\n')).toEqual([])
    // An import of the `.claude/` path still gets a report, as that path has no check.
    expect(ids(lintMemory(RULE, dir, 'CLAUDE.md', '@.claude/CLAUDE.local.md\n'))).toEqual([
      'importTooLong',
    ])
    // The rule follows the imports of the link from the root, where Claude Code loads it.
    const messages = lintMemory(RULE, dir, 'CLAUDE.local.md', '@big.md\n')
    expect(ids(messages)).toEqual(['importTooLong'])
    expect(messages[0]?.message).toContain('`big.md`')
  })

  it.skipIf(noLinks)('skips a .claude/CLAUDE.local.md that links out of .claude/', () => {
    const dir = tree({ 'notes.md': big })
    link(dir, '.claude/CLAUDE.local.md', '../notes.md')
    expect(lintMemory(RULE, dir, '.claude/CLAUDE.local.md', big)).toEqual([])
  })

  it('does not follow the imports of a rule file', () => {
    expect(lint('.claude/rules/a.md', '@../../notes.md\n', { 'notes.md': big })).toEqual([])
  })

  it('makes no report for an import that it cannot find', () => {
    expect(lint('CLAUDE.md', '@missing.md\n')).toEqual([])
  })

  it('reads no import out of the repository', () => {
    // The repository is `repo/`. The long file is next to it, out of the repository.
    const dir = tree({ 'repo/.git/HEAD': 'ref\n', 'outside.md': big, 'repo/in.md': big }, false)
    expect(ids(lintMemory(RULE, dir, 'repo/CLAUDE.md', '@in.md\n'))).toEqual(['importTooLong'])
    expect(lintMemory(RULE, dir, 'repo/CLAUDE.md', '@../outside.md\n')).toEqual([])
  })
})
