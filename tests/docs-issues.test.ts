// The issue step opens issues for the changed blocks. Two or more uncited
// blocks of one page share a digest issue. These tests inject the gh runner,
// so no test calls GitHub.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { Finding, JevFetch, Tracked } from '../scripts/docs-classify.ts'
import * as classify from '../scripts/docs-classify.ts'
import type { Run } from '../scripts/docs-issues.ts'
import * as api from '../scripts/docs-issues.ts'
import type { SourceMap } from '../scripts/docs-watch.ts'
import * as watch from '../scripts/docs-watch.ts'

const URL_ = 'https://code.claude.com/docs/en/skills'
const REPO = 'SurveyMonkey/eslint-plugin-claude'

const update: Finding = {
  kind: 'rule-update',
  page: URL_,
  heading: 'Frontmatter reference',
  blockId: 'frontmatter-reference',
  oldHash: 'a'.repeat(64),
  newHash: 'b'.repeat(64),
  rules: ['skill-description-max-length'],
  probability: 0.59,
  confidence: 0.18,
  reason: 'Jev gives 0.59 that the change alters what skill-description-max-length checks',
  link: `${URL_}#frontmatter-reference`,
  change: 'changed',
  oldText: '### Frontmatter reference\n\nThe text is truncated at 250 characters.',
  newText: '### Frontmatter reference\n\nThe text is truncated at 1,536 characters.',
}
const newRule: Finding = {
  ...update,
  kind: 'new-rule',
  heading: 'Agent frontmatter',
  blockId: 'agent-frontmatter',
  rules: [],
  link: URL_,
  change: 'added',
  oldText: null,
  newText: '### Agent frontmatter\n\nA plugin agent accepts `effort`.',
}

const ENV = 'https://code.claude.com/docs/en/env-vars'
// The shape of #117: a renamed heading that a rule and an inventory row cite.
const moved: Finding = {
  kind: 'moved',
  page: ENV,
  heading: 'In settings files',
  blockId: 'in-settings-files',
  oldHash: 'c'.repeat(64),
  newHash: 'd'.repeat(64),
  rules: ['settings-env-value-format'],
  probability: null,
  confidence: null,
  reason:
    'The block moved to a new heading on the same page, and its body did not change. No model call.',
  link: `${ENV}#in-settings-files`,
  change: 'moved',
  oldText: '### In settings files\n\nAdd variables under the `env` key.',
  newText: '### Set variables in settings files\n\nAdd variables under the `env` key.',
  move: {
    heading: 'Set variables in settings files',
    blockId: 'set-variables-in-settings-files',
    sections: [{ section: 'Settings', rules: ['settings-env-ignored-var'] }],
  },
}

// A fake gh: it serves `open` as the open issues and records every call.
function fakeGh(open: { number: number; body: string | null }[] = []) {
  const calls: { args: string[]; input?: string }[] = []
  const run: Run = (args, input) => {
    calls.push({ args, input })
    if (args.includes('--paginate')) return open.map((issue) => JSON.stringify(issue)).join('\n')
    return `https://github.com/${REPO}/issues/${100 + calls.length}\n`
  }
  const posts = () => calls.filter((call) => call.args.includes('POST'))
  return { run, calls, posts }
}
const quiet = () => {}

describe('markerOf and titleOf', () => {
  it('marks the kind, the page, the block, the new hash and the rules', () => {
    expect(api.markerOf(update)).toBe(
      `<!-- docs-watch:rule-update:${URL_}#frontmatter-reference:${'b'.repeat(64)} rules=skill-description-max-length -->`,
    )
    const removal = { ...update, kind: 'rule-removal' as const, newHash: null, rules: ['a', 'b'] }
    expect(api.markerOf(removal)).toContain(
      `#frontmatter-reference:gone:${'a'.repeat(64)} rules=a,b -->`,
    )
    expect(api.markerOf(newRule)).toBe(
      `<!-- docs-watch:new-rule:${URL_}#agent-frontmatter:${'b'.repeat(64)} -->`,
    )
  })

  it('writes a Conventional Commit title of fewer than 70 characters', () => {
    expect(api.titleOf(update)).toBe(
      'docs(skill-description-max-length): update for Frontmatter reference',
    )
    expect(api.titleOf({ ...update, kind: 'rule-removal' })).toBe(
      'docs(skill-description-max-length): review removal of Frontmatter...',
    )
    expect(api.titleOf(newRule)).toBe('feat: new rule candidate from Agent frontmatter')
    expect(api.titleOf({ ...newRule, kind: 'needs-triage' })).toBe(
      'docs: triage docs change to Agent frontmatter',
    )
    const short = { ...update, rules: ['a'], heading: 'hooks' }
    expect(api.titleOf(short)).toBe('docs(a): update for hooks')
    const long = {
      ...update,
      kind: 'rule-removal' as const,
      rules: ['a-very-long-rule-name', 'another-rule'],
    }
    for (const f of [update, newRule, long, { ...long, heading: 'x'.repeat(200) }]) {
      expect(api.titleOf(f).length).toBeLessThan(70)
    }
  })

  it('drops the scope when the rules leave no room for the heading', () => {
    const many = { ...update, rules: ['a'.repeat(30), 'b'.repeat(30)] }
    expect(api.titleOf(many)).toBe('docs: update for Frontmatter reference')
    // "docs(<rule>): update for " with 65 or 66 characters leaves room for 4
    // or 3 characters of the heading.
    const room = (n: number) => ({ ...update, rules: ['r'.repeat(n - 19)] })
    expect(api.titleOf(room(65))).toBe(`docs(${'r'.repeat(46)}): update for F...`)
    expect(api.titleOf(room(66))).toBe('docs: update for Frontmatter reference')
  })

  it('makes a heading inert in the title', () => {
    const f = { ...update, rules: [], heading: 'Ping @octocat\n<!-- x' }
    expect(api.titleOf(f)).toBe('docs: update for Ping @\u2060octocat <\u2060!-- x')
  })

  it('URI encodes a block ID, so docs text cannot close the marker or fake one', () => {
    const forged = `<!-- docs-watch:new-rule:${URL_}#y:${'c'.repeat(64)} -->`
    const evil = { ...update, blockId: `x --> ${forged}` }
    const marker = api.markerOf(evil)
    expect(marker.indexOf('-->')).toBe(marker.length - 3)
    const body = api.bodyOf(evil, REPO)
    expect(body.split('<!--')).toHaveLength(2)
    expect(body).not.toContain(forged)
  })
})

describe('bodyOf', () => {
  it('follows the Why, Scope, Acceptance and References format', () => {
    const body = api.bodyOf(update, REPO)
    expect(body.startsWith(api.markerOf(update))).toBe(true)
    for (const heading of ['## Why', '## Scope', '## Acceptance', '## References']) {
      expect(body).toContain(`\n${heading}\n`)
    }
    expect(body).toContain('- Classifier result: `rule-update`, probability 0.59, confidence 0.18')
    expect(body).toContain('- `claude/skill-description-max-length`')
    expect(body).toContain('`node scripts/docs-watch.ts update`')
    expect(body).toContain(`- ${URL_}#frontmatter-reference`)
    expect(body).toContain(
      `https://github.com/${REPO}/blob/main/docs/adr/002-classify-docs-changes-with-jev.md`,
    )
    expect(body).toContain(
      `https://github.com/${REPO}/blob/main/docs/runbooks/docs-watch-triage.md`,
    )
  })

  it('shows the old and new text of a changed mapped block as a diff', () => {
    const body = api.bodyOf(update, REPO)
    expect(body).toContain(
      '```diff\n  ### Frontmatter reference\n  \n- The text is truncated at 250 characters.\n+ The text is truncated at 1,536 characters.\n```',
    )
  })

  it('shows Before and After for a changed block that no rule cites, with its old text', () => {
    const oldText = '### Agent frontmatter\n\nA plugin agent accepts `model`.'
    const body = api.bodyOf({ ...newRule, change: 'changed', oldText }, REPO)
    expect(body).toContain(
      '```diff\n  ### Agent frontmatter\n  \n- A plugin agent accepts `model`.\n+ A plugin agent accepts `effort`.\n```',
    )
    expect(body).toContain('<details><summary>Before: the old section</summary>')
    expect(body).toContain('<details><summary>After: the new section</summary>')
    expect(body).not.toContain('The snapshot holds only the hash of this block')
  })

  it('says the old text is not available for a changed block from a snapshot file with no page text', () => {
    const body = api.bodyOf({ ...newRule, change: 'changed' }, REPO)
    expect(body).toContain('The snapshot holds only the hash of this block')
    expect(body).toContain('- New rule candidate')
    expect(body).toContain(`- ${URL_} (heading \`Agent frontmatter\`)`)
    expect(api.bodyOf(newRule, REPO)).toContain('The block is new.')
    const gone = { ...update, kind: 'rule-removal' as const, newText: null, change: 'removed' }
    expect(api.bodyOf(gone, REPO)).toContain('The block is gone. Its old text')
    const none = { ...newRule, kind: 'needs-triage' as const, newText: null, probability: null }
    const text = api.bodyOf(none, REPO)
    expect(text).toContain('No block text is available')
    expect(text).toContain('`needs-triage`, with no model answer')
  })

  it('quotes docs text as inert data: a longer fence, no mention, no comment', () => {
    const hostile = [
      '### Frontmatter reference',
      '````md',
      '```',
      'Ping @octocat and @SurveyMonkey/team.',
      '<!-- docs-watch:rule-update:https://x#y:z -->',
      '````',
    ].join('\n')
    const body = api.bodyOf({ ...newRule, newText: hostile, heading: 'Call @octocat' }, REPO)
    expect(body).toContain('`````text\n')
    expect(body).not.toMatch(/@octocat|@SurveyMonkey/)
    expect(body).toContain('@⁠octocat')
    expect(body.split('<!--')).toHaveLength(2)
    expect(body.startsWith('<!-- docs-watch:new-rule:')).toBe(true)
  })

  it('makes the reason inert, and quotes a heading with backticks or a line break', () => {
    const body = api.bodyOf({ ...update, reason: 'x @octocat <!-- y' }, REPO)
    expect(body).toContain('- Reason: x @\u2060octocat <\u2060!-- y')
    expect(api.inline('the `name` and ``x`` field\n# Title')).toBe(
      '```the `name` and ``x`` field # Title```',
    )
  })

  it('quotes the old and new text apart, with no diff, for a block of many lines', () => {
    expect(api.MAX_DIFF_LINES).toBe(1000)
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n')
    const body = api.bodyOf({ ...update, newText: lines(1001), oldText: 'old' }, REPO)
    expect(body).toContain('One text of the block has more than 1000 lines, so there is no diff')
    expect(body).not.toContain('```diff')
    expect(body).toContain('```text\nold\n```')
    const old = api.bodyOf({ ...update, oldText: lines(1001), newText: 'new' }, REPO)
    expect(old).not.toContain('```diff')
    expect(api.bodyOf({ ...update, oldText: lines(1000), newText: 'new' }, REPO)).toContain(
      '```diff',
    )
  })

  it('pads inline code with a space only when the text starts or ends with a backtick', () => {
    expect(api.inline('Frontmatter reference')).toBe('`Frontmatter reference`')
    expect(api.inline('`hooks`')).toBe('`` `hooks` ``')
    expect(api.inline('the `hooks` key')).toBe('``the `hooks` key``')
    expect(api.inline('`hooks` key')).toBe('`` `hooks` key ``')
    expect(api.inline('key `hooks`')).toBe('`` key `hooks` ``')
    const body = api.bodyOf(update, REPO)
    expect(body).toContain('- Heading: `Frontmatter reference` (block `frontmatter-reference`)')
    // The marker does not use inline code, so it stays the same.
    expect(body.split('\n')[0]).toBe(
      `<!-- docs-watch:rule-update:${URL_}#frontmatter-reference:${'b'.repeat(64)} rules=skill-description-max-length -->`,
    )
  })

  it('shows the full old and new section in two collapsed blocks after the diff', () => {
    const body = api.bodyOf(update, REPO)
    const before = [
      '<details><summary>Before: the old section</summary>',
      '',
      `\`\`\`text\n${update.oldText}\n\`\`\``,
      '',
      '</details>',
    ].join('\n')
    const after = [
      '<details><summary>After: the new section</summary>',
      '',
      `\`\`\`text\n${update.newText}\n\`\`\``,
      '',
      '</details>',
    ].join('\n')
    const diff = body.indexOf('```diff')
    expect(diff).toBeGreaterThan(-1)
    expect(body.indexOf(before)).toBeGreaterThan(diff)
    expect(body.indexOf(after)).toBeGreaterThan(body.indexOf(before))
    expect(body.indexOf('## Scope')).toBeGreaterThan(body.indexOf(after))
  })

  it('quotes hostile text in each section with a safe fence, no mention and no comment', () => {
    const hostile = (word: string) =>
      [
        `### ${word}`,
        '````md',
        '```',
        `Ping @octocat ${word}.`,
        '<!-- docs-watch:x -->',
        '````',
      ].join('\n')
    const body = api.bodyOf({ ...update, oldText: hostile('old'), newText: hostile('new') }, REPO)
    for (const summary of ['Before: the old section', 'After: the new section']) {
      const start = body.indexOf(`<details><summary>${summary}</summary>\n\n\`\`\`\`\`text\n`)
      expect(start).toBeGreaterThan(-1)
      const end = body.indexOf('</details>', start)
      expect(body.slice(start, end)).toMatch(/\n`````\n\n$/)
    }
    expect(body).not.toMatch(/@octocat/)
    expect(body.split('<!--')).toHaveLength(2)
  })

  it('cuts each section at the cap, with the cut note', () => {
    const body = api.bodyOf(
      { ...update, oldText: 'o'.repeat(7000), newText: 'n'.repeat(7000) },
      REPO,
    )
    const note = `The text is cut at ${api.MAX_SECTION} of 7000 characters. Read the page for the rest.`
    const before = body.slice(body.indexOf('Before: the old section'), body.indexOf('After:'))
    const after = body.slice(body.indexOf('After: the new section'), body.indexOf('## Scope'))
    for (const section of [before, after]) {
      expect(section).toContain(note)
      expect(section).toMatch(/\n\n<\/details>\n/)
    }
    expect(api.MAX_SECTION).toBe(5000)
    expect(before).toContain('o'.repeat(api.MAX_SECTION))
    expect(before).not.toContain('o'.repeat(api.MAX_SECTION + 1))
  })

  it('adds no section to a long block, or to an added or gone block', () => {
    const lines = Array.from({ length: 1001 }, (_, i) => `line ${i}`).join('\n')
    const long = api.bodyOf({ ...update, oldText: 'old', newText: lines }, REPO)
    expect(long).not.toContain('<details>')
    expect(long.split('```text\nold\n```')).toHaveLength(2)
    expect(api.bodyOf(newRule, REPO)).not.toContain('<details>')
    const gone = { ...update, kind: 'rule-removal' as const, newText: null, change: 'removed' }
    expect(api.bodyOf(gone, REPO)).not.toContain('<details>')
  })

  it('keeps the worst-case body under 60,000 characters', () => {
    // Long lines with long backtick runs make each fence as long as it can be.
    const ticks = '`'.repeat(20_000)
    const text = (word: string) =>
      [
        ticks,
        ...Array.from({ length: 400 }, (_, i) => `${word} ${i} ${'`'.repeat(50)} @x <!--`),
      ].join('\n')
    const rules = Array.from({ length: 12 }, (_, i) => `a-rule-with-a-long-name-${i}`)
    const worst: Finding = {
      ...update,
      heading: `${'`'.repeat(10)} ${'Heading '.repeat(40)}`,
      blockId: 'b'.repeat(200),
      rules,
      reason: rules
        .map((rule) => `rule-update: Jev gives 0.9 that the change alters what ${rule} checks`)
        .join('; '),
      oldText: text('old'),
      newText: text('new'),
    }
    const body = api.bodyOf(worst, REPO)
    expect(body).toContain('<details><summary>After: the new section</summary>')
    expect(body.length).toBeLessThan(60_000)
  })

  it('keeps a body with a long reason and heading under the limit, with its marker (#218)', () => {
    const long: Finding = {
      ...update,
      heading: `Heading ${'h'.repeat(70_000)}`,
      reason: Array.from({ length: 2000 }, (_, i) => `Jev gives 0.9 for part ${i}`).join('; '),
    }
    const body = api.bodyOf(long, REPO)
    expect(body.length).toBeLessThanOrEqual(api.MAX_COMMENT)
    expect(body.split('\n')[0]).toBe(api.markerOf(long))
    expect(body).toContain('- Reason: Jev gives 0.9 for part 0; ')
    expect(body).toMatch(/The reason is cut at \d+ of \d+ characters\./)
    expect(body).toContain('<details><summary>After: the new section</summary>')
  })

  it('keeps a body with many possible moves and a long rows line under the limit (#218)', () => {
    const near = Array.from({ length: 500 }, (_, i) => ({
      heading: `Near ${i} ${'n'.repeat(500)}`,
      blockId: `near-${i}`,
    }))
    const added: Finding = { ...newRule, possibleMoves: near }
    const rows: Tracked = {
      ...common,
      // 6,000 rows make a line of about 80,000 characters.
      sections: [
        { section: 'Hooks', rules: Array.from({ length: 6000 }, (_, i) => `a-rule-${i}`) },
      ],
    }
    const body = api.bodyOf(added, REPO, rows)
    expect(body.length).toBeLessThanOrEqual(api.MAX_COMMENT)
    expect(body.split('\n')[0]).toBe(api.markerOf(added))
    expect(body).toContain('- Possible move: `Near 0 ')
    expect(body.match(/^- Possible move: /gm)).toHaveLength(api.MAX_MOVES)
    expect(body).toContain('\n- 495 more possible moves. See the page.\n')
    expect(body).toContain('- Inventory rows that cite the block: Hooks: `a-rule-0`')
    // Each section and fence of the body is whole.
    expect(body).toContain('## References')
  })

  it('keeps the worst-case body with a very long reason under the limit (#218)', () => {
    const ticks = '`'.repeat(20_000)
    const text = (word: string) =>
      [ticks, ...Array.from({ length: 400 }, (_, i) => `${word} ${i} ${'`'.repeat(50)}`)].join('\n')
    const rules = Array.from({ length: 12 }, (_, i) => `a-rule-with-a-long-name-${i}`)
    const worst: Finding = {
      ...update,
      heading: 'h'.repeat(5000),
      blockId: 'b'.repeat(200),
      rules,
      reason: 'r'.repeat(100_000),
      oldText: text('old'),
      newText: text('new'),
    }
    const body = api.bodyOf(worst, REPO)
    expect(body.length).toBeLessThanOrEqual(api.MAX_COMMENT)
    expect(body.split('\n')[0]).toBe(api.markerOf(worst))
    expect(body).toMatch(
      /\n## References\n\n- https:\S+\n- \[ADR 002\]\(.+\)\n- \[Triage runbook\]\(.+\)\n$/,
    )
  })

  it('drops the Before and After parts when the body does not fit with them (#218)', () => {
    const ticks = '`'.repeat(20_000)
    const text = (word: string) => [ticks, `${word} text`].join('\n')
    // 200 rules make the marker and the Scope long.
    const rules = Array.from({ length: 200 }, (_, i) => `a-rule-with-a-long-name-${i}`)
    const f: Finding = { ...update, rules, oldText: text('old'), newText: text('new') }
    const body = api.bodyOf(f, REPO)
    expect(body.length).toBeLessThanOrEqual(api.MAX_COMMENT)
    expect(body.split('\n')[0]).toBe(api.markerOf(f))
    expect(body).not.toContain('<details>')
    expect(body).toContain('The diff of the block text, old to new, as quoted data:')
    expect(body).toContain('- `claude/a-rule-with-a-long-name-199`')
    // With 12 rules, the body keeps the two parts.
    expect(api.bodyOf({ ...f, rules: rules.slice(0, 12) }, REPO)).toContain('<details>')
  })

  it('fails before it writes for a body that does not fit at all (#218)', async () => {
    const rules = Array.from({ length: 2000 }, (_, i) => `a-rule-with-a-long-name-${i}`)
    const f: Finding = { ...update, rules }
    expect(() => api.bodyOf(f, REPO)).toThrow(
      `the issue body for ${api.keyOf(f)} does not fit in ${api.MAX_COMMENT} characters`,
    )
    const gh = fakeGh()
    await expect(
      api.openIssues({ findings: [f], repo: REPO, run: gh.run, dryRun: false, log: quiet }),
    ).rejects.toThrow('does not fit')
    expect(gh.posts()).toEqual([])
  })

  it('keeps a moved body with a very long reason under the limit, with its marker (#218)', () => {
    const long: Finding = { ...moved, reason: 'r'.repeat(100_000) }
    const body = api.bodyOf(long, REPO)
    expect(body.length).toBeLessThanOrEqual(api.MAX_COMMENT)
    expect(body.split('\n')[0]).toBe(api.markerOf(long))
  })

  it('fails for a moved body that does not fit (#218)', () => {
    // A moved body has no short form. 2,000 rules give a footnote line each.
    const rules = Array.from({ length: 2000 }, (_, i) => `a-rule-with-a-long-name-${i}`)
    const f: Finding = { ...moved, rules }
    expect(() => api.bodyOf(f, REPO)).toThrow(
      `the issue body for ${api.keyOf(f)} does not fit in ${api.MAX_COMMENT} characters`,
    )
  })

  it('cuts a long text and says so', () => {
    const text = api.fence('y'.repeat(7000))
    expect(text).toContain('The text is cut at 6000 of 7000 characters.')
    expect(text.length).toBeLessThan(6100)
  })

  // A high half with no low half after it, or a low half with no high half
  // before it.
  const broken = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

  it('cuts a text before a surrogate pair, not between its two halves (#218)', () => {
    // "a" and then 4,000 emoji: unit 6,000 is the high half of an emoji.
    const text = api.fence(`a${'\u{1F600}'.repeat(4000)}`)
    const body = text.slice(text.indexOf('\n') + 1, text.indexOf('\n```'))
    expect(body).not.toMatch(broken)
    expect(body).toBe(`a${'\u{1F600}'.repeat(2999)}`)
    expect(text).toContain('The text is cut at 6000 of 8001 characters.')
  })

  it('keeps a whole surrogate pair when the cut falls after it (#218)', () => {
    // 4,000 emoji: unit 6,000 is the low half of an emoji.
    const text = api.fence('\u{1F600}'.repeat(4000))
    const body = text.slice(text.indexOf('\n') + 1, text.indexOf('\n```'))
    expect(body).toBe('\u{1F600}'.repeat(3000))
  })

  it('cuts a long heading in a title before a surrogate pair (#218)', () => {
    const title = api.titleOf({ ...update, rules: [], heading: `ab${'\u{1F600}'.repeat(40)}` })
    expect(title).not.toMatch(broken)
    expect(title).toBe(`docs: update for ab${'\u{1F600}'.repeat(23)}...`)
  })
})

describe('diffLines', () => {
  it('marks old lines with "-" and new lines with "+"', () => {
    expect(api.diffLines('a\nb\nc', 'a\nc\nd')).toBe('  a\n- b\n  c\n+ d')
    expect(api.diffLines('', 'x')).toBe('- \n+ x')
  })

  it('keeps three unchanged lines on each side of a change, and elides the rest', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`)
    const edited = lines.map((line) => (line === 'line 10' ? 'line ten' : line))
    expect(api.diffLines(lines.join('\n'), edited.join('\n'))).toBe(
      [
        '  ...',
        '  line 7',
        '  line 8',
        '  line 9',
        '- line 10',
        '+ line ten',
        '  line 11',
        '  line 12',
        '  line 13',
        '  ...',
      ].join('\n'),
    )
  })
})

describe('openIssues', () => {
  it('opens one Task issue for each finding, with the claude-docs-change label', async () => {
    const gh = fakeGh()
    const result = await api.openIssues({
      findings: [update, newRule],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(result.opened).toHaveLength(2)
    const [first] = gh.posts()
    expect(first?.args).toEqual([
      'api',
      '--method',
      'POST',
      `repos/${REPO}/issues`,
      '--input',
      '-',
      '--jq',
      '.html_url',
    ])
    const sent = JSON.parse(first?.input ?? '{}')
    expect(Object.keys(sent).sort()).toEqual(['body', 'labels', 'title', 'type'])
    expect(sent.type).toBe('Task')
    expect(sent.labels).toEqual(['claude-docs-change'])
    expect(sent.body).toContain(api.markerOf(update))
  })

  it('opens nothing on a repeat run, when an open issue has the marker', async () => {
    const gh = fakeGh([
      { number: 7, body: `${api.markerOf(update)}\n\n## Why` },
      { number: 8, body: api.bodyOf(newRule, REPO) },
    ])
    const logs: string[] = []
    const result = await api.openIssues({
      findings: [update, newRule],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    expect(gh.posts()).toEqual([])
    expect(result).toEqual({
      opened: [],
      skipped: 2,
      wouldOpen: 0,
      commented: [],
      wouldComment: 0,
    })
    expect(logs[0]).toContain('skip: #7')
    const twice = await api.openIssues({
      findings: [update, { ...update, reason: 'another reason' }],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(twice).toEqual({
      opened: [],
      skipped: 2,
      wouldOpen: 0,
      commented: [],
      wouldComment: 0,
    })
  })

  it('reads the open issues of the repository, not its pull requests', async () => {
    const gh = fakeGh([{ number: 9, body: null }])
    await api.openIssues({ findings: [update], repo: REPO, run: gh.run, dryRun: true, log: quiet })
    expect(gh.calls[0]?.args).toEqual([
      'api',
      '--paginate',
      `repos/${REPO}/issues?state=open&per_page=100`,
      '--jq',
      '.[] | select(.pull_request == null) | {number, body}',
    ])
  })

  it('opens nothing when an open issue has the block and hash with another kind', async () => {
    const gh = fakeGh([{ number: 7, body: api.bodyOf(update, REPO) }])
    const flipped = { ...update, kind: 'needs-triage' as const, probability: 0.49 }
    await api.openIssues({
      findings: [flipped],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.posts()).toEqual([])
  })

  it('reads the marker of an open issue of each kind', async () => {
    for (const kind of api.KINDS) {
      const f = kind === 'moved' ? moved : { ...update, kind }
      const gh = fakeGh([{ number: 7, body: api.markerOf(f) }])
      await api.openIssues({ findings: [f], repo: REPO, run: gh.run, dryRun: false, log: quiet })
      expect(gh.posts()).toEqual([])
    }
  })

  it('opens an issue for a rule that the open issue for the block does not name', async () => {
    const gh = fakeGh([{ number: 7, body: api.bodyOf(update, REPO) }])
    const logs: string[] = []
    const both = { ...update, rules: [...update.rules, 'b-rule'] }
    await api.openIssues({
      findings: [both],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    expect(gh.posts()).toHaveLength(1)
    expect(logs[0]).toContain('open: #7 has')
    expect(logs[0]).toContain('but not b-rule')
    // Two open issues that name the rules between them stop a new issue.
    const b = { ...update, rules: ['b-rule'] }
    const two = fakeGh([
      { number: 7, body: api.bodyOf(update, REPO) },
      { number: 8, body: api.bodyOf(b, REPO) },
    ])
    await api.openIssues({ findings: [both], repo: REPO, run: two.run, dryRun: false, log: quiet })
    expect(two.posts()).toEqual([])
  })

  it('does not match the issue for new text with the removal of that block', async () => {
    // The snapshot took the new text, then the block went away.
    const gh = fakeGh([{ number: 7, body: api.bodyOf(update, REPO) }])
    const removal: Finding = {
      ...update,
      kind: 'rule-removal',
      oldHash: update.newHash,
      newHash: null,
      change: 'removed',
      newText: null,
    }
    await api.openIssues({
      findings: [removal],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.posts()).toHaveLength(1)
  })

  it('opens the rest on the next run after gh fails', async () => {
    const other = { ...newRule, newHash: 'c'.repeat(64) }
    const open: { number: number; body: string | null }[] = []
    let posts = 0
    const run: Run = (args, input) => {
      if (args.includes('--paginate')) return open.map((issue) => JSON.stringify(issue)).join('\n')
      posts += 1
      if (posts === 2) throw new Error('gh: HTTP 502')
      open.push({ number: posts, body: JSON.parse(input ?? '{}').body })
      return `https://github.com/${REPO}/issues/${posts}\n`
    }
    const findings = [
      update,
      { ...update, kind: 'needs-triage' as const, rules: ['b-rule'] },
      other,
    ]
    await expect(
      api.openIssues({ findings, repo: REPO, run, dryRun: false, log: quiet }),
    ).rejects.toThrow('HTTP 502')
    const again = await api.openIssues({ findings, repo: REPO, run, dryRun: false, log: quiet })
    expect(again.opened).toHaveLength(1)
    expect(open.map((issue) => issue.body?.split('\n')[0])).toEqual([
      api.markerOf({ ...update, rules: [...update.rules, 'b-rule'] }),
      api.markerOf(other),
    ])
  })

  it('opens a new issue when the block changes again and has a new hash', async () => {
    const gh = fakeGh([{ number: 7, body: api.bodyOf(update, REPO) }])
    const again = { ...update, oldHash: update.newHash, newHash: 'c'.repeat(64) }
    await api.openIssues({ findings: [again], repo: REPO, run: gh.run, dryRun: false, log: quiet })
    expect(gh.posts()).toHaveLength(1)
  })

  it('opens one issue for two findings with one marker', async () => {
    const gh = fakeGh()
    const result = await api.openIssues({
      findings: [update, { ...update }],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.posts()).toHaveLength(1)
    expect(result.skipped).toBe(0)
  })

  it('opens one issue for findings of two kinds on one block, named by the first kind', async () => {
    const gh = fakeGh()
    const triage = { ...update, kind: 'needs-triage' as const, rules: ['b-rule'], reason: 'b' }
    const cand = { ...update, kind: 'new-rule' as const, rules: [], reason: 'c' }
    await api.openIssues({
      findings: [cand, triage, update],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.posts()).toHaveLength(1)
    const sent = JSON.parse(gh.posts()[0]?.input ?? '{}')
    expect(sent.title).toBe('docs(b-rule,skill-description-max-length): update for Frontmatter...')
    expect(sent.body).toContain(
      `- Reason: new-rule: c; needs-triage: b; rule-update: ${update.reason}\n`,
    )
    const removal = { ...update, kind: 'rule-removal' as const, rules: ['c-rule'] }
    expect(api.merge([update, removal, triage]).kind).toBe('rule-removal')
    expect(api.merge([cand, triage]).kind).toBe('needs-triage')
    expect(() => api.merge([])).toThrow('one finding or more')
  })

  it('keeps the highest probability of the kind that names the issue', () => {
    const code = { ...update, kind: 'rule-removal' as const, probability: null, confidence: null }
    const jev = { ...code, rules: ['b-rule'], probability: 0.9, confidence: 0.8, reason: 'j' }
    const low = { ...jev, probability: 0.7, confidence: 0.4 }
    const merged = api.merge([code, low, jev, { ...update, probability: 0.99 }])
    expect([merged.probability, merged.confidence]).toEqual([0.9, 0.8])
  })

  it('ranks a finding with no probability below one with a probability, in either order', () => {
    const none = { ...update, probability: null, confidence: null, reason: 'n' }
    const some = { ...update, probability: 0.4, confidence: 0.2, reason: 's' }
    expect(api.merge([none, some]).probability).toBe(0.4)
    expect(api.merge([some, none]).probability).toBe(0.4)
    expect(api.merge([none, none]).probability).toBeNull()
  })

  it('keeps each part of a reason once, and every rule once', () => {
    const a = { ...update, rules: ['a', 'b'], reason: 'x; y' }
    const merged = api.merge([a, { ...a, rules: ['b', 'c'], reason: 'y; z' }, { ...a }])
    expect(merged.reason).toBe('x; y; z')
    expect(merged.rules).toEqual(['a', 'b', 'c'])
    expect(a.rules).toEqual(['a', 'b'])
  })

  it('joins the rules and the reasons of two findings with one marker', async () => {
    const gh = fakeGh()
    const b = { ...update, rules: ['b-rule'], reason: 'second reason' }
    await api.openIssues({
      findings: [update, b, { ...b }],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    const [post] = gh.posts()
    const sent = JSON.parse(post?.input ?? '{}')
    expect(gh.posts()).toHaveLength(1)
    expect(sent.body).toContain('- `claude/skill-description-max-length`\n- `claude/b-rule`')
    expect(sent.body).toContain(`${update.reason}; second reason\n`)
  })

  it('creates nothing in a dry run, and prints each issue that would open', async () => {
    const gh = fakeGh()
    const logs: string[] = []
    const result = await api.openIssues({
      findings: [update],
      repo: REPO,
      run: gh.run,
      dryRun: true,
      log: (text) => logs.push(text),
    })
    expect(gh.posts()).toEqual([])
    expect(result.wouldOpen).toBe(1)
    expect(logs[0]).toContain(`would open: ${api.titleOf(update)}`)
    expect(logs[0]).toContain('## Acceptance')
  })

  it('fails before it opens any issue for too many issues or a finding that is not valid', async () => {
    const gh = fakeGh()
    const many = Array.from({ length: 3 }, (_, i) => ({ ...update, newHash: String(i).repeat(64) }))
    await expect(
      api.openIssues({
        findings: many,
        repo: REPO,
        run: gh.run,
        dryRun: false,
        max: 2,
        log: quiet,
      }),
    ).rejects.toThrow('3 new issues is more than the limit of 2')
    await expect(
      api.openIssues({
        findings: [{ ...update, kind: 'no-change' }],
        repo: REPO,
        run: gh.run,
        dryRun: false,
        log: quiet,
      }),
    ).rejects.toThrow('a finding has an unknown kind: no-change')
    expect(gh.posts()).toEqual([])
    expect(() => api.validate(null)).toThrow('a finding has an unknown kind: undefined')
    expect(() => api.validate(undefined)).toThrow('a finding has an unknown kind: undefined')
    expect(() => api.validate({ ...update, heading: '' })).toThrow('has no heading')
    expect(() => api.validate({ ...update, rules: 'a' })).toThrow('has no rules list')
    expect(() => api.validate({ ...update, oldHash: null, newHash: null })).toThrow('has no hash')
    expect(() => api.validate({ ...update, reason: '' })).toThrow('has no reason')
    expect(() => api.validate({ ...update, rules: [{}] })).toThrow('has no rules list')
    expect(() => api.validate({ ...update, rules: ['a', {}] })).toThrow('has no rules list')
    expect(() => api.validate({ ...update, newHash: 'x -->' })).toThrow('not a SHA-256 hash')
    const tail = `${'a'.repeat(64)} --> <!-- x`
    for (const hash of [tail, `x${'a'.repeat(64)}`, 'A'.repeat(64), 'a'.repeat(63)]) {
      expect(() => api.validate({ ...update, oldHash: hash })).toThrow('oldHash that is not')
      expect(() => api.validate({ ...update, newHash: hash })).toThrow('newHash that is not')
    }
    expect(() => api.validate({ ...update, newHash: undefined })).toThrow('newHash that is not')
    for (const field of ['oldText', 'newText', 'probability', 'confidence']) {
      expect(() => api.validate({ ...update, [field]: undefined })).toThrow(`${field} that is not`)
    }
    expect(() => api.validate({ ...update, probability: '0.5' })).toThrow('probability that')
    for (const page of ['https://x y', 'see https://x', 'http://x']) {
      expect(() => api.validate({ ...update, page })).toThrow('page that is not an https URL')
      expect(() => api.validate({ ...update, link: page })).toThrow('link that is not an https')
    }
    for (const rules of [[''], ['a`b'], ['a b'], ['a', 'a']]) {
      expect(() => api.validate({ ...update, rules })).toThrow('rule ID that is not valid')
    }
    for (const kind of ['rule-update', 'rule-removal']) {
      expect(() => api.validate({ ...update, kind, rules: [] })).toThrow('names no rule')
    }
    expect(() => api.validate({ ...update, change: 'x <!-- y' })).toThrow('unknown change')
    for (const f of [update, newRule, { ...newRule, kind: 'needs-triage', change: 'new source' }]) {
      expect(() => api.validate(f)).not.toThrow()
    }
  })

  it('opens at most 20 new issues in a live run, and has no limit in a dry run', async () => {
    const hash = (i: number) => i.toString(16).padStart(64, '0')
    const findings = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...update, newHash: hash(i) }))
    const gh = fakeGh()
    await expect(
      api.openIssues({
        findings: findings(21),
        repo: REPO,
        run: gh.run,
        dryRun: false,
        log: quiet,
      }),
    ).rejects.toThrow('21 new issues is more than the limit of 20')
    expect(gh.posts()).toEqual([])
    const dry = await api.openIssues({
      findings: findings(21),
      repo: REPO,
      run: gh.run,
      dryRun: true,
      log: quiet,
    })
    expect(dry.wouldOpen).toBe(21)
    await api.openIssues({
      findings: findings(20),
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.posts()).toHaveLength(20)
    const open = findings(25).map((f, i) => ({ number: i, body: api.markerOf(f) }))
    const all = fakeGh(open)
    const result = await api.openIssues({
      findings: findings(25),
      repo: REPO,
      run: all.run,
      dryRun: false,
      log: quiet,
    })
    expect(result.skipped).toBe(25)
  })

  it('fails when gh fails', async () => {
    const run: Run = () => {
      throw new Error('gh: HTTP 403')
    }
    await expect(
      api.openIssues({ findings: [update], repo: REPO, run, dryRun: false, log: quiet }),
    ).rejects.toThrow('gh: HTTP 403')
  })

  it('fails, and records no empty URL, when gh prints nothing for a new issue (#219)', async () => {
    const calls: string[][] = []
    const run: Run = (args) => {
      calls.push(args)
      if (args.includes('--paginate')) return ''
      return calls.length === 2 ? `https://github.com/${REPO}/issues/7\n` : ' \n'
    }
    const logs: string[] = []
    await expect(
      api.openIssues({
        findings: [update, { ...newRule, rules: ['a-rule'] }],
        repo: REPO,
        run,
        dryRun: false,
        log: (text) => logs.push(text),
      }),
    ).rejects.toThrow(
      'gh printed no URL for the issue "feat: new rule candidate from Agent frontmatter"',
    )
    // The first issue opened, and stays. The second has no URL, so the step stops.
    expect(logs).toEqual([`opened: https://github.com/${REPO}/issues/7`])
  })
})

const HOOKS = 'https://code.claude.com/docs/en/hooks'
const common: Tracked = {
  page: HOOKS,
  heading: 'Common fields',
  blockId: 'common-fields',
  change: 'changed',
  oldHash: 'c'.repeat(64),
  newHash: 'd'.repeat(64),
  oldText: null,
  newText: '#### Common fields\n\nThese fields apply to all hook types.',
  sections: [{ section: 'Hooks', rules: ['hooks-config-schema', 'hooks-if-condition'] }],
}
const exits: Tracked = {
  ...common,
  heading: 'Other exit codes',
  blockId: 'other-exit-codes',
  newHash: 'e'.repeat(64),
  newText: '#### Other exit codes\n\nExit code 1 is a non-blocking error.',
  sections: [{ section: 'Hooks', rules: ['hooks-script-exists'] }],
}
// The new-rule finding that the classifier gives for the `common` block.
const commonRule: Finding = {
  ...newRule,
  page: HOOKS,
  heading: 'Common fields',
  blockId: 'common-fields',
  oldHash: common.oldHash,
  newHash: common.newHash,
  change: 'changed',
  link: HOOKS,
  probability: 0.79,
  confidence: 0.58,
  reason: 'Jev gives 0.79 that the block states a requirement a lint check can measure',
  newText: common.newText,
}

// A fake gh for the comment path: `groups` gives the state and the comment
// bodies of each group issue, and `open` gives the open issues.
function groupGh(
  groups: Record<number, { state: string; comments?: (string | null)[] }>,
  open: { number: number; body: string | null }[] = [],
) {
  const calls: { args: string[]; input?: string }[] = []
  const run: Run = (args, input) => {
    calls.push({ args, input })
    const endpoint = args.find((arg) => arg.startsWith('repos/')) ?? ''
    const comments = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments/.exec(endpoint)
    const issue = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)$/.exec(endpoint)
    if (args.includes('POST')) return `https://github.com/${REPO}/issues/${comments?.[1] ?? 1}\n`
    if (comments) {
      const bodies = groups[Number(comments[1])]?.comments ?? []
      return bodies.map((body) => JSON.stringify({ body })).join('\n')
    }
    if (issue) return `${groups[Number(issue[1])]?.state}\n`
    if (args.includes('--paginate')) return open.map((one) => JSON.stringify(one)).join('\n')
    throw new Error(`unexpected gh call: ${args.join(' ')}`)
  }
  const posts = () => calls.filter((call) => call.args.includes('POST'))
  const commentPosts = () =>
    posts().filter((call) => call.args.some((a) => a.endsWith('/comments')))
  const issuePosts = () => posts().filter((call) => call.args.includes(`repos/${REPO}/issues`))
  return { run, calls, posts, commentPosts, issuePosts }
}
// A live run of the issue step on a fake gh, with no log.
const live = (gh: { run: Run }, tracked: unknown[], findings: unknown[] = []) =>
  api.openIssues({ findings, tracked, repo: REPO, run: gh.run, dryRun: false, log: quiet })

describe('the group comment path for tracked blocks', () => {
  it('posts one comment on the open group issue, with a marker for each block, and opens no issue', async () => {
    const gh = groupGh({ 10: { state: 'open' } })
    const logs: string[] = []
    const result = await api.openIssues({
      findings: [commonRule],
      tracked: [common, exits],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    const reads = gh.calls.map((c) => c.args)
    expect(reads).toContainEqual(['api', `repos/${REPO}/issues/10`, '--jq', '.state'])
    expect(reads).toContainEqual([
      'api',
      '--paginate',
      `repos/${REPO}/issues/10/comments?per_page=100`,
      '--jq',
      '.[] | {body}',
    ])
    expect(gh.issuePosts()).toEqual([])
    const [post] = gh.commentPosts()
    expect(gh.commentPosts()).toHaveLength(1)
    expect(post?.args).toEqual([
      'api',
      '--method',
      'POST',
      `repos/${REPO}/issues/10/comments`,
      '--input',
      '-',
      '--jq',
      '.html_url',
    ])
    const { body } = JSON.parse(post?.input ?? '{}') as { body: string }
    expect(body.split('\n').slice(0, 3)).toEqual([
      `<!-- docs-watch-tracked:${HOOKS}#common-fields:${'d'.repeat(64)} -->`,
      `<!-- docs-watch-tracked:${HOOKS}#other-exit-codes:${'e'.repeat(64)} -->`,
      '',
    ])
    expect(body.match(/<!-- docs-watch-tracked:/g)).toHaveLength(2)
    expect(body).toContain('- Rows: `hooks-config-schema`, `hooks-if-condition`')
    expect(body).toContain('- Rows: `hooks-script-exists`')
    expect(body).toContain('These fields apply to all hook types.')
    expect(body).toContain('The snapshot holds only the hash of this block')
    expect(result).toEqual({
      opened: [],
      skipped: 1,
      wouldOpen: 0,
      commented: [`https://github.com/${REPO}/issues/10`],
      wouldComment: 0,
    })
    expect(logs.some((l) => l.startsWith('comment: ') && l.includes('common-fields'))).toBe(true)
  })

  it('posts nothing and opens nothing on a second run, when the comment has the markers', async () => {
    const first = groupGh({ 10: { state: 'open' } })
    await api.openIssues({
      findings: [commonRule],
      tracked: [common, exits],
      repo: REPO,
      run: first.run,
      dryRun: false,
      log: quiet,
    })
    const posted = (JSON.parse(first.commentPosts()[0]?.input ?? '{}') as { body: string }).body
    const comments = [null, 'A person wrote this.', posted]
    const second = groupGh({ 10: { state: 'open', comments } })
    const logs: string[] = []
    const result = await api.openIssues({
      findings: [commonRule],
      tracked: [common, exits],
      repo: REPO,
      run: second.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    expect(second.posts()).toEqual([])
    expect(result.commented).toEqual([])
    expect(logs).toContain('skip: #10 already has 2 tracked block(s)')
    // Only the new block of a later run goes in the next comment.
    const later = { ...exits, newHash: 'f'.repeat(64) }
    const third = groupGh({ 10: { state: 'open', comments: [posted] } })
    await api.openIssues({
      findings: [],
      tracked: [common, later],
      repo: REPO,
      run: third.run,
      dryRun: false,
      log: quiet,
    })
    const next = (JSON.parse(third.commentPosts()[0]?.input ?? '{}') as { body: string }).body
    expect(next.match(/<!-- docs-watch-tracked:/g)).toHaveLength(1)
    expect(next).toContain(api.trackedMarkerOf(later))
  })

  it('opens the new-rule issue with the rows line when the group issue is closed', async () => {
    const gh = groupGh({ 10: { state: 'closed' } })
    const logs: string[] = []
    const result = await api.openIssues({
      findings: [commonRule],
      tracked: [common],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    expect(gh.commentPosts()).toEqual([])
    expect(gh.calls.some((c) => c.args.some((a) => a.includes('/comments')))).toBe(false)
    expect(result.opened).toHaveLength(1)
    const sent = JSON.parse(gh.issuePosts()[0]?.input ?? '{}') as { title: string; body: string }
    expect(sent.title).toBe('feat: new rule candidate from Common fields')
    expect(sent.body).toContain(api.markerOf(commonRule))
    expect(sent.body).toContain(
      '- Inventory rows that cite the block: Hooks: `hooks-config-schema`, `hooks-if-condition`. Their group issues are closed.',
    )
    expect(logs).toContain('closed: #10, so no comment for 1 tracked block(s)')
    // A tracked block with no finding and a closed group issue gets nothing.
    const none = groupGh({ 10: { state: 'closed' } })
    await live(none, [common])
    expect(none.posts()).toEqual([])
  })

  it('posts on the open group issue and opens no issue when one of two group issues is closed', async () => {
    const both: Tracked = {
      ...common,
      sections: [
        { section: 'Hooks', rules: ['hooks-config-schema'] },
        { section: 'Settings', rules: ['settings-schema'] },
      ],
    }
    const gh = groupGh({ 10: { state: 'open' }, 14: { state: 'closed' } })
    const result = await api.openIssues({
      findings: [commonRule],
      tracked: [both],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.issuePosts()).toEqual([])
    expect(gh.commentPosts().map((c) => c.args[3])).toEqual([`repos/${REPO}/issues/10/comments`])
    const { body } = JSON.parse(gh.commentPosts()[0]?.input ?? '{}') as { body: string }
    expect(body).toContain('- Rows: `hooks-config-schema`')
    expect(body).not.toContain('settings-schema')
    expect(result.skipped).toBe(1)
    // Each section posts on its own group issue.
    const open = groupGh({ 10: { state: 'open' }, 14: { state: 'open' } })
    await live(open, [both])
    expect(open.commentPosts().map((c) => c.args[3])).toEqual([
      `repos/${REPO}/issues/10/comments`,
      `repos/${REPO}/issues/14/comments`,
    ])
  })

  it('maps each inventory section to its group issue', async () => {
    const groups = {
      'Skills and commands': 50,
      'Subagents and output styles': 9,
      Hooks: 10,
      'Plugin manifest and layout': 11,
      'Marketplace manifest': 12,
      'CLAUDE.md, rules and memory': 13,
      Settings: 14,
      'Permissions and sandbox': 15,
      'MCP and LSP servers': 16,
    }
    // The `###` sections of "Rules by group" in the real inventory are these
    // nine, so a new or renamed section fails here and not in the daily run.
    const inventory = readFileSync(
      path.join(import.meta.dirname, '../docs/rules-inventory.md'),
      'utf8',
    )
    const part = inventory.split(/^## /m).find((p) => p.startsWith('Rules by group\n')) ?? ''
    const sections = [...part.matchAll(/^### (.+)$/gm)].map((m) => m[1]?.trim())
    expect(sections).toEqual(Object.keys(groups))
    for (const [section, issue] of Object.entries(groups)) {
      const gh = groupGh({ [issue]: { state: 'open' } })
      const t = { ...common, sections: [{ section, rules: ['a-rule'] }] }
      await live(gh, [t])
      const endpoints = gh.commentPosts().map((c) => c.args[3])
      expect(endpoints, section).toEqual([`repos/${REPO}/issues/${issue}/comments`])
    }
  })

  it('fails before any gh call for a section with no group issue', async () => {
    for (const section of ['Agent teams', 'toString', 'hooks']) {
      const gh = groupGh({ 10: { state: 'open' } })
      await expect(
        api.openIssues({
          findings: [commonRule],
          tracked: [common, { ...exits, sections: [{ section, rules: ['a-rule'] }] }],
          repo: REPO,
          run: gh.run,
          dryRun: false,
          log: quiet,
        }),
      ).rejects.toThrow(`the inventory section "${section}" has no group issue`)
      expect(gh.calls).toEqual([])
    }
  })

  it('fails before it posts for a group issue state that is not open or closed', async () => {
    for (const state of ['', 'null', 'OPEN']) {
      const gh = groupGh({ 10: { state } })
      await expect(live(gh, [common], [commonRule]), state).rejects.toThrow(
        'issue #10 has a state that is not open or closed',
      )
      expect(gh.posts()).toEqual([])
    }
  })

  it('prints each comment in a dry run, posts none, and does not count comments toward --max', async () => {
    const gh = groupGh({ 10: { state: 'open' } })
    const logs: string[] = []
    const result = await api.openIssues({
      findings: [commonRule],
      tracked: [common],
      repo: REPO,
      run: gh.run,
      dryRun: true,
      log: (text) => logs.push(text),
    })
    expect(gh.posts()).toEqual([])
    expect(result.wouldComment).toBe(1)
    expect(result.wouldOpen).toBe(0)
    const printed = logs.find((l) => l.startsWith('would comment on #10:'))
    expect(printed).toContain(api.trackedMarkerOf(common))
    const live = groupGh({ 10: { state: 'open' } })
    const capped = await api.openIssues({
      findings: [],
      tracked: [common, exits],
      repo: REPO,
      run: live.run,
      dryRun: false,
      max: 0,
      log: quiet,
    })
    expect(capped.commented).toHaveLength(1)
  })

  it('opens no issue for a needs-triage finding that names no rule, on a tracked block with an open group issue', async () => {
    const gh = groupGh({ 10: { state: 'open' } })
    const triage: Finding = {
      ...commonRule,
      kind: 'needs-triage',
      probability: null,
      confidence: null,
      reason: 'The Jev request failed: HTTP 500.',
    }
    const result = await live(gh, [common], [triage])
    expect(gh.issuePosts()).toEqual([])
    expect(gh.commentPosts()).toHaveLength(1)
    expect(result.skipped).toBe(1)
  })

  it('opens an issue for a finding that names a rule, on a tracked block with an open group issue', async () => {
    const gh = groupGh({ 10: { state: 'open' } })
    const update: Finding = { ...commonRule, kind: 'rule-update', rules: ['hooks-config-schema'] }
    const result = await api.openIssues({
      findings: [update, commonRule],
      tracked: [common],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(result.opened).toHaveLength(1)
    const sent = JSON.parse(gh.issuePosts()[0]?.input ?? '{}') as { body: string }
    expect(sent.body).toContain(api.markerOf(update))
    expect(sent.body).not.toContain('Inventory rows')
    expect(gh.commentPosts()).toHaveLength(1)
  })

  it('does not read a tracked marker in an open issue as an issue marker', async () => {
    const gh = fakeGh([{ number: 7, body: api.trackedMarkerOf(common) }])
    const result = await api.openIssues({
      findings: [commonRule],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(result.opened).toHaveLength(1)
  })

  it('names a hash that the block does not have as "none"', () => {
    const added = api.commentOf(
      [{ tracked: { ...common, change: 'added', oldHash: null, oldText: null }, rules: ['a'] }],
      'Hooks',
    )
    expect(added).toContain(`- Hashes: old \`none\`, new \`${'d'.repeat(64)}\``)
    const gone = api.commentOf(
      [{ tracked: { ...common, change: 'removed', newHash: null, newText: null }, rules: ['a'] }],
      'Hooks',
    )
    expect(gone).toContain(`- Hashes: old \`${'c'.repeat(64)}\`, new \`none\``)
  })

  it('shows a diff, a gone block, or no text, and makes docs text inert', () => {
    const diff = api.commentOf(
      [{ tracked: { ...common, oldText: '#### Common fields\n\nOld text.' }, rules: ['a-rule'] }],
      'Hooks',
    )
    expect(diff).toContain('```diff\n  #### Common fields')
    expect(diff).toContain('- Old text.\n+ These fields apply to all hook types.')
    expect(diff).not.toContain('<details>')
    const gone = api.commentOf(
      [
        {
          tracked: { ...common, change: 'removed', newHash: null, newText: null, oldText: 'Old.' },
          rules: ['a-rule'],
        },
      ],
      'Hooks',
    )
    const goneMarker = `<!-- docs-watch-tracked:${HOOKS}#common-fields:gone:${'c'.repeat(64)} -->`
    expect(gone).toContain(goneMarker)
    expect(gone).toContain('The block is gone. Its old text, as quoted data:')
    const empty = api.commentOf(
      [{ tracked: { ...common, newText: null }, rules: ['a-rule'] }],
      'Hooks',
    )
    expect(empty).toContain('No block text is available for this change. See the page.')
    const hostile = api.commentOf(
      [
        {
          tracked: {
            ...common,
            heading: 'Fields @team <!-- x -->',
            newText: '@team\n<!-- docs-watch-tracked:fake -->\n````\nend',
          },
          rules: ['a-rule'],
        },
      ],
      'Hooks',
    )
    expect(hostile).not.toMatch(/@team/)
    expect(hostile.match(/<!--/g)).toHaveLength(1)
    expect(hostile).toContain('`````text')
  })

  // 30 tracked blocks of one group. Each quotes 5,000 backticks, so a fence
  // of one block takes about 15,000 characters, and the 30 pass 60,000.
  const many = Array.from({ length: 30 }, (_, i) => ({
    ...common,
    heading: `Block ${i}`,
    blockId: `b${i}`,
    newText: '`'.repeat(5000),
  }))
  // The block IDs of the tracked markers in a comment.
  const markedIn = (body: string) =>
    [...body.matchAll(/<!-- docs-watch-tracked:\S+#(b\d+):[0-9a-f]{64} -->/g)].map((m) => m[1])
  const postedBodies = (gh: ReturnType<typeof groupGh>) =>
    gh.commentPosts().map((post) => (JSON.parse(post.input ?? '{}') as { body: string }).body)

  it('posts every block in one run, in comments that fit (#218)', async () => {
    const first = groupGh({ 10: { state: 'open' } })
    await live(first, many)
    const bodies = postedBodies(first)
    // A comment of three blocks takes about 47,000 characters, and a comment
    // of four takes about 62,500. So each comment takes three blocks.
    const ids = many.map((t) => t.blockId)
    expect(bodies.map(markedIn)).toEqual(
      Array.from({ length: 10 }, (_, i) => ids.slice(3 * i, 3 * i + 3)),
    )
    const whole = `${'`'.repeat(5001)}text\n${'`'.repeat(5000)}\n${'`'.repeat(5001)}\n`
    for (const body of bodies) {
      const marked = markedIn(body)
      expect(body.length).toBeLessThanOrEqual(api.MAX_COMMENT)
      // Each marker has the section and the whole text of its block. No other
      // block has a section, and nothing is cut.
      for (const [i, t] of many.entries()) {
        const section = `### \`Block ${i}\`\n`
        expect(body.includes(section), t.blockId).toBe(marked.includes(t.blockId))
      }
      expect(body.split(whole)).toHaveLength(marked.length + 1)
      expect(body).not.toContain('is cut at')
    }
    // The next run reads the markers of every comment, and posts nothing.
    const second = groupGh({ 10: { state: 'open', comments: bodies } })
    await live(second, many)
    expect(second.posts()).toEqual([])
  })

  it('fails before it posts for a tracked block that does not fit alone (#218)', async () => {
    const huge = { ...common, page: `${HOOKS}?${'x'.repeat(api.MAX_COMMENT)}` }
    const gh = groupGh({ 10: { state: 'open' } })
    await expect(live(gh, [common, huge])).rejects.toThrow(
      `does not fit in a comment of ${api.MAX_COMMENT} characters`,
    )
    expect(gh.posts()).toEqual([])
  })

  it('fails, and records no empty URL, when gh prints nothing for a new comment (#219)', async () => {
    const gh = groupGh({ 10: { state: 'open' } })
    const run: Run = (args, input) => (args.includes('POST') ? '' : gh.run(args, input))
    const logs: string[] = []
    await expect(
      api.openIssues({
        findings: [update],
        tracked: [common],
        repo: REPO,
        run,
        dryRun: false,
        log: (text) => logs.push(text),
      }),
    ).rejects.toThrow('gh printed no URL for the comment on #10')
    // The step stops before it opens the issue of the finding.
    expect(logs.filter((line) => /^(opened|commented): /.test(line))).toEqual([])
  })

  it('fails before any gh call for a tracked block that is not valid', async () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ page: '' }, 'has no page'],
      [{ heading: '' }, 'has no heading'],
      [{ blockId: 3 }, 'has no blockId'],
      [{ page: 'http://x' }, 'page that is not an https URL'],
      [{ change: 'moved' }, 'unknown change: moved'],
      [{ change: ['removed'], newHash: null, newText: null }, 'unknown change: removed'],
      [{ oldHash: null, newHash: null }, 'has no hash'],
      [{ oldHash: 'x -->' }, 'oldHash that is not a SHA-256 hash'],
      [{ oldHash: undefined }, 'oldHash that is not a SHA-256 hash'],
      [{ oldHash: null }, 'do not fit the change changed'],
      [{ newText: null }, 'do not fit the change changed'],
      [{ change: 'added' }, 'do not fit the change added'],
      [{ change: 'added', oldHash: null, oldText: 'Old.' }, 'do not fit the change added'],
      [{ change: 'removed', newText: null }, 'do not fit the change removed'],
      [{ change: 'removed', newHash: null }, 'do not fit the change removed'],
      [{ newHash: 'A'.repeat(64) }, 'newHash that is not a SHA-256 hash'],
      [{ oldText: 3 }, 'oldText that is not text'],
      [{ newText: undefined }, 'newText that is not text'],
      [{ sections: [] }, 'has no sections list'],
      [{ sections: 'Hooks' }, 'has no sections list'],
      [{ sections: [{ section: '', rules: ['a'] }] }, 'a section with no name'],
      [{ sections: [null] }, 'a section with no name'],
      [
        {
          sections: [
            { section: 'Hooks', rules: ['a'] },
            { section: 'Hooks', rules: ['b'] },
          ],
        },
        'a section twice',
      ],
      [{ sections: [{ section: 'Hooks', rules: [] }] }, 'a section with no rules'],
      [{ sections: [{ section: 'Hooks', rules: 'a' }] }, 'a section with no rules'],
      [{ sections: [{ section: 'Hooks', rules: ['a b'] }] }, 'a rule ID that is not valid'],
      // A number whose text is a valid rule ID: only the type check refuses it.
      [{ sections: [{ section: 'Hooks', rules: [7] }] }, 'a rule ID that is not valid'],
      [{ sections: [{ section: 'Hooks', rules: ['a', 'a'] }] }, 'or twice'],
    ]
    for (const [fields, message] of bad) {
      const gh = groupGh({ 10: { state: 'open' } })
      await expect(
        api.openIssues({
          findings: [],
          tracked: [{ ...common, ...fields }],
          repo: REPO,
          run: gh.run,
          dryRun: false,
          log: quiet,
        }),
        JSON.stringify(fields),
      ).rejects.toThrow(message)
      expect(gh.calls).toEqual([])
    }
    expect(() => api.validateTracked(null)).toThrow('has no page')
    const gh = groupGh({ 10: { state: 'open' } })
    await expect(live(gh, [common, { ...common }])).rejects.toThrow(
      'a tracked block is in the list twice',
    )
    expect(gh.calls).toEqual([])
    const removed = { ...common, change: 'removed', newHash: null, newText: null }
    for (const t of [common, removed, { ...common, change: 'added', oldHash: null }]) {
      expect(() => api.validateTracked(t)).not.toThrow()
    }
  })
})

describe('replay of the five tracked hooks blocks (#44, #45, #121, #122, #123)', () => {
  // The old hash, the new hash and the Jev requirement value from each
  // closed issue. The page fixture holds the new text from each issue body.
  const CASES = [
    {
      issue: 44,
      blockId: 'common-fields',
      old: '892963d2890197af43a611978c907486221b02fa3c83962698d46060588af86e',
      new: 'c21a7787217a5b4e5c5074eedfd88f10f1df8e4aede1ab757553356697fca91a',
      requirement: 0.79,
    },
    {
      issue: 45,
      blockId: 'pretooluse-decision-control',
      old: '2abd3fb95446b2de1a36731fc51ff9e2b0635c6da7a67c3898ee295b30e42f29',
      new: 'ed7e5ac643b7d34787c39bbe41f8f9549fafb4decd52952ab9bde1568a04b1ef',
      requirement: 0.58,
    },
    {
      issue: 121,
      blockId: 'command-hook-fields',
      old: '0985903a8f04aa02ef2a3d2297e6dcc762192d9bc7995a5189d4327d4ded2d56',
      new: 'f1f0a8f07e057710409824eaeb2cf815ca7241cb687a8381fd0efe89596057ec',
      requirement: 0.67,
    },
    {
      issue: 122,
      blockId: 'http-hook-fields',
      old: '55f69008271efe7c2b0ae85a002496755d748bf1f3c7fb9d636af62537086385',
      new: 'd8e1e284e3dbb58bf90b86b9ea65f7d6c44dbd9fa43326907502f1c0084d6145',
      requirement: 0.75,
    },
    {
      issue: 123,
      blockId: 'other-exit-codes',
      old: '73247f97fdf080acedc2ef0d6a4989329dbddbe594d5debc91204e69a8425823',
      new: '7c04aec83b59938ad3320736900a52329f1e04cb619a31fce4232c2364c51d43',
      requirement: 0.33,
    },
  ]
  // The rows that cite each block in docs/rules-inventory.md on 2026-10-10.
  const ROWS: Record<string, string[]> = {
    'common-fields': [
      'hooks-config-schema',
      'hooks-handler-field-ignored',
      'hooks-if-condition',
      'hooks-timeout-units',
      'hooks-if-dir-glob-depth',
    ],
    'pretooluse-decision-control': ['hooks-broad-auto-approve', 'hooks-output-deprecated-fields'],
    'command-hook-fields': ['hooks-config-schema', 'hooks-handler-field-ignored'],
    'http-hook-fields': [
      'hooks-config-schema',
      'hooks-http-env-allowlist',
      'hooks-http-literal-secret',
    ],
    'other-exit-codes': ['hooks-script-exists', 'hooks-output-blocking-exit-code'],
  }

  it('tracks each block under Hooks, posts one comment on #10, and opens no issue', async () => {
    const fixture = path.join(import.meta.dirname, 'fixtures/docs-classify/hooks-replay.md')
    const page = readFileSync(fixture, 'utf8')
    const map: SourceMap = { 'hooks-event-name-known': [{ url: HOOKS, heading: 'Hook lifecycle' }] }
    const stored = await watch.readPage(HOOKS, ['Hook lifecycle'], async () => page)
    const newHash = new Map(stored.blocks.map((b) => [b.id, b.hash]))
    for (const c of CASES) expect(newHash.get(c.blockId), `#${c.issue}`).toBe(c.new)
    const before = {
      ...stored,
      hash: '0'.repeat(64),
      blocks: stored.blocks.map((b) => {
        const c = CASES.find((one) => one.blockId === b.id)
        return c ? { id: b.id, hash: c.old } : b
      }),
    }
    const value = new Map(CASES.map((c) => [c.blockId, c.requirement]))
    const fetch: JevFetch = async (_url, init) => {
      const request = JSON.parse(init.body) as { state: { docs_block: { heading: string } } }
      const id = request.state.docs_block.heading.toLowerCase().replaceAll(' ', '-')
      const answers = { requirement: { type: 'noul', noul: value.get(id) ?? 0 } }
      return new Response(JSON.stringify({ model: 'jev-1.13.0', answers }), { status: 200 })
    }
    const output = await classify.classify({
      map,
      inventory: classify.loadInventory(path.join(import.meta.dirname, '..')),
      snapshots: new Map([[watch.snapshotName(HOOKS), before]]),
      rules: new Map(),
      links: new Map(),
      fetchText: async () => page,
      jev: { fetch, key: 'test-key-not-real' },
    })
    expect(output.tracked.map((t) => t.blockId).sort()).toEqual(CASES.map((c) => c.blockId).sort())
    for (const t of output.tracked) {
      const rows = ROWS[t.blockId] ?? ['none']
      expect(t.sections.map((s) => s.section)).toEqual(['Hooks'])
      expect(t.sections[0]?.rules, t.blockId).toEqual(expect.arrayContaining(rows))
      expect(t.oldHash).toBe(CASES.find((c) => c.blockId === t.blockId)?.old)
    }
    // Four new-rule findings, as on the day. #123 is below the 0.4 no value.
    expect(output.findings.map((f) => [f.kind, f.blockId]).sort()).toEqual([
      ['new-rule', 'command-hook-fields'],
      ['new-rule', 'common-fields'],
      ['new-rule', 'http-hook-fields'],
      ['new-rule', 'pretooluse-decision-control'],
    ])
    const gh = groupGh({ 10: { state: 'open' } })
    const result = await api.openIssues({
      findings: output.findings,
      tracked: output.tracked,
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: quiet,
    })
    expect(gh.issuePosts()).toEqual([])
    expect(gh.commentPosts()).toHaveLength(1)
    const { body } = JSON.parse(gh.commentPosts()[0]?.input ?? '{}') as { body: string }
    for (const c of CASES) {
      expect(body, `#${c.issue}`).toContain(
        `<!-- docs-watch-tracked:${HOOKS}#${c.blockId}:${c.new} -->`,
      )
    }
    expect(body.length).toBeLessThanOrEqual(65_536)
    expect(result.skipped).toBe(4)
  })
})

describe('the moved kind (#152)', () => {
  it('is in every kind table: the kinds, the marker, the order, the title and the reason', async () => {
    expect(api.KINDS).toContain('moved')
    const gh = fakeGh([{ number: 7, body: api.markerOf(moved) }])
    await api.openIssues({ findings: [moved], repo: REPO, run: gh.run, dryRun: false, log: quiet })
    expect(gh.posts()).toEqual([])
    // A moved finding names the issue, and keeps its move, beside another kind.
    const removal = { ...moved, kind: 'rule-removal' as const, change: 'removed', move: undefined }
    const merged = api.merge([removal, moved])
    expect([merged.kind, merged.move?.blockId]).toEqual([
      'moved',
      'set-variables-in-settings-files',
    ])
    expect(api.bodyOf(moved, REPO)).toContain(
      'A block that a rule or an inventory row cites moved to a new heading on the same page. Its body did not change.',
    )
  })

  it('has a marker with the old block and the new hash', () => {
    expect(api.markerOf(moved)).toBe(
      `<!-- docs-watch:moved:${ENV}#in-settings-files:${'d'.repeat(64)} rules=settings-env-value-format -->`,
    )
  })

  it('titles the issue with the rule, or with the inventory when no rule cites the block', () => {
    expect(api.titleOf({ ...moved, rules: ['a'] })).toBe(
      'docs(a): move the footnote of a to the renamed heading',
    )
    // The moved title for the rule of #117 is too long, so the cut rule of
    // every title applies.
    expect(api.titleOf(moved)).toBe(
      'docs(settings-env-value-format): move the footnote of settings-env...',
    )
    expect(api.titleOf({ ...moved, rules: [] })).toBe(
      'docs: move the footnote of the inventory to the renamed heading',
    )
    const many = { ...moved, rules: ['a'.repeat(30), 'b'.repeat(30)] }
    expect(api.titleOf(many)).toBe(`docs: move the footnote of ${'a'.repeat(30)},bbbbbbbb...`)
  })

  it('names the headings, the new anchor and each footnote, with the runbook steps as its Scope', () => {
    const body = api.bodyOf(moved, REPO)
    expect(body.startsWith(`${api.markerOf(moved)}\n\n## Why\n`)).toBe(true)
    for (const line of [
      '- Old heading: `In settings files` (block `in-settings-files`)',
      '- New heading: `Set variables in settings files` (block `set-variables-in-settings-files`)',
      `- New anchor: ${ENV}#set-variables-in-settings-files`,
      '- Change: moved',
      '- Classifier result: `moved`, with no model answer',
      `- Hashes: old \`${'c'.repeat(64)}\`, new \`${'d'.repeat(64)}\``,
      '- `docs/rules/settings-env-value-format.md`: the footnote that cites `In settings files`',
      '- `docs/rules-inventory.md`: the footnote that cites `In settings files`, for the Settings rows `settings-env-ignored-var`',
      '1. In each file above, change the footnote to the new heading and the anchor `set-variables-in-settings-files`. Keep the one-line form `[^id]: [Page title: New heading](https://code.claude.com/docs/en/<page>#<anchor>)`. Compare the anchor with the anchor on the page, because the site anchor is not always the slug of the heading.',
      '2. Run `pnpm docs:seed`, then `node scripts/docs-watch.ts update`.',
      '3. Make sure that the rule stays in `src/rules/` and that `pnpm test` passes.',
      '4. Close this issue with the pull request.',
      '- [ ] No footnote cites the old block `in-settings-files` of this page.',
      `- ${ENV}#set-variables-in-settings-files`,
    ]) {
      expect(body.split('\n'), line).toContain(line)
    }
    expect(body).toContain('```text\n### Set variables in settings files\n')
    expect(body).not.toContain('A person decides')
    const sections = body.split('\n').filter((line) => line.startsWith('## '))
    expect(sections).toEqual(['## Why', '## Scope', '## Acceptance', '## References'])
  })

  it('names only the inventory footnote when no rule cites the block, and makes docs text inert', () => {
    const inventoryOnly = {
      ...moved,
      rules: [],
      move: { heading: 'Ping @octocat', blockId: 'a b', sections: moved.move?.sections ?? [] },
    }
    const body = api.bodyOf(inventoryOnly, REPO)
    expect(body).not.toContain('docs/rules/')
    expect(body).toContain('`docs/rules-inventory.md`: the footnote that cites')
    expect(body).toContain('- New heading: `Ping @⁠octocat` (block `a b`)')
    expect(body).toContain(`- New anchor: ${ENV}#a%20b`)
  })

  it('shows the cross-reference line in the body of a removed or an added block', () => {
    const near = [
      { heading: 'Set variables in settings files', blockId: 'set-variables-in-settings-files' },
    ]
    const removal: Finding = {
      ...update,
      kind: 'rule-removal',
      change: 'removed',
      newHash: null,
      newText: null,
      possibleMoves: near,
    }
    expect(api.bodyOf(removal, REPO).split('\n')).toContain(
      '- Possible move: `Set variables in settings files` (block `set-variables-in-settings-files`) on the same page shares three or more words with this heading. The job did not match the two blocks as a move. See "A moved section" in the triage runbook.',
    )
    expect(api.bodyOf(update, REPO)).not.toContain('Possible move')
    // Only a block with more than MAX_MOVES possible moves gets a count line.
    expect(api.bodyOf(removal, REPO)).not.toContain('more possible moves')
    const five = Array.from({ length: api.MAX_MOVES }, (_, i) => ({
      heading: `Near ${i}`,
      blockId: `near-${i}`,
    }))
    const body = api.bodyOf({ ...removal, possibleMoves: five }, REPO)
    expect(body.match(/^- Possible move: /gm)).toHaveLength(api.MAX_MOVES)
    expect(body).not.toContain('more possible moves')
  })

  it('refuses a moved finding whose hashes, texts or move do not fit its kind', () => {
    const fit = 'change or a move that does not fit its kind'
    expect(() => api.validate({ ...moved, move: undefined })).toThrow(
      `a moved finding has a ${fit}`,
    )
    expect(() => api.validate({ ...moved, change: 'removed' })).toThrow(fit)
    expect(() => api.validate({ ...update, move: moved.move })).toThrow(
      `a rule-update finding has a ${fit}`,
    )
    expect(() => api.validate({ ...update, change: 'moved' })).toThrow(fit)
    for (const field of ['oldHash', 'newHash', 'newText']) {
      expect(() => api.validate({ ...moved, [field]: null })).toThrow(
        'a moved finding has no old hash, no new hash or no new text',
      )
    }
    const move = moved.move as NonNullable<Finding['move']>
    for (const bad of [
      { ...move, heading: '' },
      { ...move, heading: 3 },
      { ...move, blockId: '' },
      { ...move, blockId: 3 },
      { ...move, blockId: 'in-settings-files' },
    ]) {
      expect(() => api.validate({ ...moved, move: bad })).toThrow(
        'a moved finding has no new heading or new block, or its old block again',
      )
    }
    for (const sections of [
      undefined,
      [{ section: '', rules: ['a'] }],
      [{ section: 'Settings', rules: [] }],
      [{ section: 'Settings', rules: ['a b'] }],
      [{ section: 'Settings', rules: ['a', 'a'] }],
      [{ section: 'Settings', rules: 'a' }],
      [
        { section: 'Settings', rules: ['a'] },
        { section: 'Settings', rules: ['b'] },
      ],
      [null],
      [{ section: 3, rules: ['a'] }],
      [{ section: 'Settings', rules: [3] }],
    ]) {
      expect(() => api.validate({ ...moved, move: { ...move, sections } })).toThrow(
        'a moved finding has no sections list, or a section that is not valid',
      )
    }
    expect(() => api.validate({ ...moved, rules: [], move: { ...move, sections: [] } })).toThrow(
      'a moved finding names no rule and no inventory row',
    )
    expect(() => api.validate({ ...moved, move: null })).toThrow('no new heading or new block')
    for (const f of [
      moved,
      { ...moved, oldText: null },
      { ...moved, rules: [] },
      { ...moved, move: { ...move, sections: [] } },
    ]) {
      expect(() => api.validate(f)).not.toThrow()
    }
  })

  it('refuses a possible move that is not valid, or on a block that is not removed or added', () => {
    const near = [{ heading: 'A heading', blockId: 'a-heading' }]
    const removal = { ...update, kind: 'rule-removal', change: 'removed', newHash: null }
    const added = { ...newRule, possibleMoves: near }
    for (const possibleMoves of [
      [],
      'x',
      [{ heading: '', blockId: 'a' }],
      [{ heading: 'A', blockId: '' }],
      [{ heading: 'A' }],
      [{ blockId: 'a' }],
      [{ heading: 3, blockId: 'a' }],
      [null],
    ]) {
      expect(() => api.validate({ ...removal, possibleMoves })).toThrow(
        'a rule-removal finding has a possible move that is not valid',
      )
    }
    expect(() => api.validate({ ...update, possibleMoves: near })).toThrow('possible move')
    expect(() => api.validate({ ...moved, possibleMoves: near })).toThrow('possible move')
    expect(() => api.validate({ ...removal, possibleMoves: near })).not.toThrow()
    expect(() => api.validate(added)).not.toThrow()
  })

  describe('replay of #117 and #129, and of #131', () => {
    const MCP = 'https://code.claude.com/docs/en/mcp'
    const fixture = (name: string) =>
      readFileSync(path.join(import.meta.dirname, 'fixtures/docs-classify', name), 'utf8')
    // Jev gave #129 a requirement value of 0.57, and #131 a value of 0.63. A
    // call with this fake would give a new-rule finding.
    const fetch: JevFetch = async () =>
      new Response(
        JSON.stringify({
          model: 'jev-1.13.0',
          answers: { requirement: { type: 'noul', noul: 0.6 } },
        }),
        { status: 200 },
      )
    const classifyPage = async (
      url: string,
      map: SourceMap,
      base: string,
      edited: string,
      inventory: classify.Cite[],
    ) => {
      const headings = Object.values(map).flatMap((list) => list.map((s) => s.heading))
      const stored = await watch.readPage(url, headings, async () => base)
      return classify.classify({
        map,
        inventory: new Map([[url, inventory]]),
        snapshots: new Map([[watch.snapshotName(url), stored]]),
        rules: new Map(),
        links: new Map(),
        fetchText: async () => edited,
        jev: { fetch, key: 'test-key-not-real' },
      })
    }

    it('opens one moved issue for #117 and #129, and no rule-removal or new-rule issue', async () => {
      const page = fixture('env-vars-moved.md')
      const before = page.replace('### Set variables in settings files', '### In settings files')
      const map: SourceMap = {
        'settings-env-value-format': [{ url: ENV, heading: 'In settings files' }],
      }
      const inventory = [
        {
          heading: 'In settings files',
          anchor: 'in-settings-files',
          rows: [{ section: 'Settings', rules: ['settings-env-ignored-var'] }],
        },
      ]
      const output = await classifyPage(ENV, map, before, page, inventory)
      const gh = fakeGh()
      await api.openIssues({
        findings: output.findings,
        tracked: output.tracked,
        repo: REPO,
        run: gh.run,
        dryRun: false,
        log: quiet,
      })
      expect(gh.posts()).toHaveLength(1)
      const issue = JSON.parse(gh.posts()[0]?.input ?? '{}') as { title: string; body: string }
      expect(issue.title).toBe(
        'docs(settings-env-value-format): move the footnote of settings-env...',
      )
      expect(issue.body).toContain(
        `<!-- docs-watch:moved:${ENV}#in-settings-files:83d7638f1288ac12bf078291fad8e9ee752d87a2ba81348b37ad0f73bd8142d6 rules=settings-env-value-format -->`,
      )
      expect(issue.body).toContain(`- New anchor: ${ENV}#set-variables-in-settings-files`)
      expect(issue.body).toContain('for the Settings rows `settings-env-ignored-var`')
    })

    it('opens one moved issue for #131 that names the inventory footnote', async () => {
      const page = fixture('mcp-moved.md')
      const before = page.replace(
        '#### Add a server from an `mcpServers` JSON block',
        '#### From an `mcpServers` JSON block',
      )
      const map: SourceMap = {
        'settings-env-value-format': [{ url: MCP, heading: 'Configure tool search' }],
      }
      const inventory = [
        {
          heading: 'From an mcpServers JSON block',
          anchor: 'from-an-mcpservers-json-block',
          rows: [{ section: 'MCP and LSP servers', rules: ['mcp-server-name-format'] }],
        },
      ]
      const output = await classifyPage(MCP, map, before, page, inventory)
      const gh = fakeGh()
      await api.openIssues({
        findings: output.findings,
        tracked: output.tracked,
        repo: REPO,
        run: gh.run,
        dryRun: false,
        log: quiet,
      })
      expect(gh.posts()).toHaveLength(1)
      const issue = JSON.parse(gh.posts()[0]?.input ?? '{}') as { title: string; body: string }
      expect(issue.title).toBe('docs: move the footnote of the inventory to the renamed heading')
      expect(issue.body).toContain(
        '- `docs/rules-inventory.md`: the footnote that cites `From an mcpServers JSON block`, for the MCP and LSP servers rows `mcp-server-name-format`',
      )
      expect(issue.body).not.toContain('docs/rules/')
    })
  })
})

describe('the digest issue for the uncited blocks of a page (#151)', () => {
  const hash = (i: number) => (i + 1).toString(16).padStart(64, '0')
  // A new-rule finding that names no rule, for block i of a page.
  const uncited = (i: number, page = HOOKS): Finding => ({
    ...newRule,
    page,
    link: page,
    heading: `Block ${i}`,
    blockId: `block-${i}`,
    newHash: hash(i),
    newText: `#### Block ${i}\n\nThe text of block ${i}.`,
  })
  const sent = (gh: { posts: () => { input?: string }[] }) =>
    gh.posts().map((p) => JSON.parse(p.input ?? '{}') as { title: string; body: string })
  const markers = (body: string) => body.match(/<!-- docs-watch:[^\n]*? -->/g) ?? []
  const sections = (body: string) => body.match(/^### /gm) ?? []
  const cuts = (body: string) => body.match(/The text is cut at /g) ?? []
  // The contract of each live run: every body fits in MAX_COMMENT, each
  // digest has a section for each of its markers, and each marker of the
  // findings is in exactly one issue.
  const packed = (issues: { body: string }[], findings: Finding[]) => {
    for (const { body } of issues) {
      expect(body.length).toBeLessThanOrEqual(60_000)
      if (markers(body).length > 1) expect(sections(body)).toHaveLength(markers(body).length)
    }
    const all = issues.flatMap((s) => markers(s.body))
    expect(all.sort()).toEqual(findings.map(api.markerOf).sort())
  }

  it('opens one issue with three sections and three markers, and nothing on a repeat run', async () => {
    const three = [uncited(0), uncited(1), uncited(2)]
    const gh = fakeGh()
    const logs: string[] = []
    const result = await api.openIssues({
      findings: three,
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    expect(result.opened).toHaveLength(1)
    const [issue] = sent(gh)
    expect(issue?.title).toBe('docs(hooks): triage 3 changed blocks')
    const body = issue?.body ?? ''
    // The three markers come first, one on each line, before any text.
    expect(new Set(body.split('\n').slice(0, 3))).toEqual(new Set(three.map(api.markerOf)))
    expect(body.split('\n')[3]).toBe('')
    expect(markers(body)).toHaveLength(3)
    expect(sections(body)).toHaveLength(3)
    for (const i of [0, 1, 2]) {
      expect(body).toContain(
        `### \`Block ${i}\`\n\n- Heading: \`Block ${i}\` (block \`block-${i}\`)`,
      )
      expect(body).toContain(`The text of block ${i}.`)
    }
    expect(body).toContain(`- Page: ${HOOKS}`)
    expect(body).not.toContain('<details>')
    expect(cuts(body)).toEqual([])
    for (const heading of ['## Why', '## Scope', '## Acceptance', '## References']) {
      expect(body).toContain(`\n${heading}\n`)
    }
    expect(body).toContain('section "A digest issue"')
    expect(logs).toContain(`digest: 3 blocks of ${HOOKS} in one issue`)
    // The next run finds the same three blocks, and the digest is open.
    const again = fakeGh([{ number: 140, body }])
    const repeat = await api.openIssues({
      findings: three,
      repo: REPO,
      run: again.run,
      dryRun: false,
      log: quiet,
    })
    expect(again.posts()).toEqual([])
    expect(repeat.skipped).toBe(3)
  })

  it('opens a single-block issue for a fourth block while the digest of the first three is open', async () => {
    const first = fakeGh()
    await live(first, [], [uncited(0), uncited(1), uncited(2)])
    const digest = sent(first)[0]?.body ?? ''
    const gh = fakeGh([{ number: 140, body: digest }])
    const result = await live(gh, [], [uncited(0), uncited(1), uncited(2), uncited(3)])
    expect(result.opened).toHaveLength(1)
    expect(result.skipped).toBe(3)
    // A digest of one block is the issue of that block, with today's shape.
    expect(sent(gh)).toHaveLength(1)
    expect(sent(gh)[0]?.title).toBe('feat: new rule candidate from Block 3')
    expect(sent(gh)[0]?.body).toBe(api.bodyOf(uncited(3), REPO))
  })

  it("keeps today's title and body for one uncited finding on a page, and digests two", async () => {
    const one = fakeGh()
    await live(one, [], [uncited(0), uncited(1, URL_)])
    const bodies = sent(one)
    expect(bodies).toHaveLength(2)
    expect(bodies).toContainEqual(
      expect.objectContaining({
        title: 'feat: new rule candidate from Block 0',
        body: api.bodyOf(uncited(0), REPO),
      }),
    )
    expect(bodies).toContainEqual(
      expect.objectContaining({ body: api.bodyOf(uncited(1, URL_), REPO) }),
    )
    const two = fakeGh()
    await live(two, [], [uncited(0), uncited(1)])
    expect(sent(two).map((s) => s.title)).toEqual(['docs(hooks): triage 2 changed blocks'])
  })

  it('gives a moved, a rule-update, a rule-removal and a whole-page rule finding their own issues beside the digest', async () => {
    const own: Finding[] = [
      // A moved finding that only an inventory row cites names no rule.
      { ...moved, page: HOOKS, link: `${HOOKS}#in-settings-files`, rules: [] },
      { ...update, page: HOOKS, link: HOOKS, blockId: 'b-update', rules: ['hooks-config-schema'] },
      {
        ...update,
        kind: 'rule-removal',
        page: HOOKS,
        link: HOOKS,
        blockId: 'b-removal',
        newHash: null,
        newText: null,
        change: 'removed',
        rules: ['hooks-config-schema'],
      },
      // A rule that cites the whole hooks page names this block.
      {
        ...uncited(9),
        kind: 'needs-triage',
        rules: ['hooks-event-name-known'],
        probability: 0.3,
      },
    ]
    // An uncited needs-triage finding with no text enters the digest too.
    const quietTriage: Finding = {
      ...uncited(1),
      kind: 'needs-triage',
      newText: null,
      probability: null,
      confidence: null,
    }
    const gh = fakeGh()
    const result = await live(gh, [], [...own, uncited(0), quietTriage])
    expect(result.opened).toHaveLength(5)
    const issues = sent(gh)
    const digest = issues.find((s) => s.title === 'docs(hooks): triage 2 changed blocks')
    expect(new Set(markers(digest?.body ?? ''))).toEqual(
      new Set([api.markerOf(uncited(0)), api.markerOf(quietTriage)]),
    )
    expect(digest?.body).toContain('No block text is available for this change. See the page.')
    for (const f of own) {
      const issue = issues.find((s) => s.title === api.titleOf(f))
      expect(issue?.body, f.kind).toBe(api.bodyOf(f, REPO))
      expect(markers(issue?.body ?? '')).toEqual([api.markerOf(f)])
    }
  })

  it('puts a fallback finding of a tracked block, with its rows line, in the digest when its group issue is closed', async () => {
    const closed = groupGh({ 10: { state: 'closed' } })
    await live(closed, [common], [commonRule, uncited(0)])
    expect(closed.commentPosts()).toEqual([])
    const [issue] = closed
      .issuePosts()
      .map((p) => JSON.parse(p.input ?? '{}') as { title: string; body: string })
    expect(closed.issuePosts()).toHaveLength(1)
    expect(issue?.title).toBe('docs(hooks): triage 2 changed blocks')
    expect(issue?.body).toContain(api.markerOf(commonRule))
    expect(issue?.body).toContain(
      '- Hashes: old `' +
        'c'.repeat(64) +
        '`, new `' +
        'd'.repeat(64) +
        '`\n- Inventory rows that cite the block: Hooks: `hooks-config-schema`, `hooks-if-condition`. Their group issues are closed.',
    )
    expect(issue?.body.match(/- Inventory rows that cite the block/g)).toHaveLength(1)
    // While #10 is open, the comment covers the tracked block. The other
    // block is then alone on its page, and keeps its own issue.
    const open = groupGh({ 10: { state: 'open' } })
    await live(open, [common], [commonRule, uncited(0)])
    expect(open.commentPosts()).toHaveLength(1)
    const [alone] = open.issuePosts().map((p) => JSON.parse(p.input ?? '{}') as { body: string })
    expect(open.issuePosts()).toHaveLength(1)
    expect(alone?.body).toBe(api.bodyOf(uncited(0), REPO))
  })

  it('opens one digest for each page, and counts a digest once toward --max', async () => {
    const PLUGINS = 'https://code.claude.com/docs/en/plugins-reference'
    const two = fakeGh()
    await live(two, [], [uncited(0), uncited(1, PLUGINS), uncited(2), uncited(3, PLUGINS)])
    expect(
      sent(two)
        .map((s) => s.title)
        .sort(),
    ).toEqual([
      'docs(hooks): triage 2 changed blocks',
      'docs(plugins-reference): triage 2 changed blocks',
    ])
    // 25 uncited blocks on two pages are two issues, under the limit of 20.
    const many = Array.from({ length: 25 }, (_, i) => uncited(i, i < 13 ? HOOKS : PLUGINS))
    const gh = fakeGh()
    const result = await live(gh, [], many)
    expect(result.opened).toHaveLength(2)
    expect(
      sent(gh)
        .map((s) => s.title)
        .sort(),
    ).toEqual([
      'docs(hooks): triage 13 changed blocks',
      'docs(plugins-reference): triage 12 changed blocks',
    ])
    expect(sent(gh).flatMap((s) => markers(s.body))).toHaveLength(25)
    const dry = await api.openIssues({
      findings: many,
      repo: REPO,
      run: fakeGh().run,
      dryRun: true,
      log: quiet,
    })
    expect(dry.wouldOpen).toBe(2)
    // 20 rule-update issues and one digest are 21 issues.
    const updates = Array.from({ length: 20 }, (_, i) => ({ ...update, newHash: hash(100 + i) }))
    const over = fakeGh()
    await expect(live(over, [], [...updates, uncited(0), uncited(1)])).rejects.toThrow(
      '21 new issues is more than the limit of 20',
    )
    expect(over.posts()).toEqual([])
  })

  it('splits a page with more than 20 uncited blocks into digests of at most 20', async () => {
    expect(api.MAX_DIGEST_BLOCKS).toBe(20)
    const gh = fakeGh()
    await live(
      gh,
      [],
      Array.from({ length: 21 }, (_, i) => uncited(i)),
    )
    expect(
      sent(gh)
        .map((s) => s.title)
        .sort(),
    ).toEqual(['docs(hooks): triage 20 changed blocks', 'feat: new rule candidate from Block 20'])
    const more = fakeGh()
    await live(
      more,
      [],
      Array.from({ length: 42 }, (_, i) => uncited(i)),
    )
    expect(
      sent(more)
        .map((s) => s.title)
        .sort(),
    ).toEqual([
      'docs(hooks): triage 2 changed blocks',
      'docs(hooks): triage 20 changed blocks',
      'docs(hooks): triage 20 changed blocks',
    ])
  })

  it('opens one digest for a page of exactly 20 uncited blocks', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => uncited(i))
    const gh = fakeGh()
    await live(gh, [], twenty)
    expect(sent(gh).map((s) => s.title)).toEqual(['docs(hooks): triage 20 changed blocks'])
    packed(sent(gh), twenty)
  })

  it('titles a digest with the page path, and drops the scope when it does not fit', () => {
    expect(api.digestTitleOf(HOOKS, 3)).toBe('docs(hooks): triage 3 changed blocks')
    expect(api.digestTitleOf('https://code.claude.com/docs/en/agent-sdk/hooks', 2)).toBe(
      'docs(agent-sdk/hooks): triage 2 changed blocks',
    )
    expect(api.digestTitleOf('https://example.com/x', 2)).toBe('docs: triage 2 changed blocks')
    // "docs(" and "): triage 2 changed blocks" take 31 characters, so a path
    // of 38 characters fills the 69 characters of MAX_TITLE.
    const path38 = `https://code.claude.com/docs/en/${'p'.repeat(38)}`
    expect(api.digestTitleOf(path38, 2)).toBe(`docs(${'p'.repeat(38)}): triage 2 changed blocks`)
    expect(api.digestTitleOf(path38, 2)).toHaveLength(69)
    expect(api.digestTitleOf(`${path38}p`, 2)).toBe('docs: triage 2 changed blocks')
    expect(api.digestTitleOf('https://code.claude.com/docs/en/', 2)).toBe(
      'docs: triage 2 changed blocks',
    )
    expect(api.digestTitleOf('https://code.claude.com/docs/en/@x<!--', 2)).toBe(
      'docs(@⁠x<⁠!--): triage 2 changed blocks',
    )
  })

  // A section with a text of backticks of more than MAX_DIFF_LINES lines on
  // each side: two fences, each three times the cap.
  const worstFinding = (i: number, extra: Partial<Finding> = {}): Finding => {
    const text = (word: string) =>
      ['`'.repeat(2000), ...Array.from({ length: 1001 }, (_, n) => `${word} ${n} \`\``)].join('\n')
    return {
      ...uncited(i),
      kind: 'needs-triage',
      heading: `A long heading for block number ${i} of the page`,
      blockId: `a-long-heading-for-block-number-${i}-of-the-page`,
      change: 'changed',
      oldHash: hash(500 + i),
      probability: 0.45,
      confidence: 0.1,
      reason: 'Jev gives 0.45 that the block states a requirement a lint check can measure',
      oldText: text('old'),
      newText: text('new'),
      ...extra,
    }
  }

  it('keeps the worst-case body of 20 sections in 60,000 characters, with every marker and no cut', () => {
    expect(api.MAX_DIGEST_QUOTE).toBe(280)
    expect(api.MAX_COMMENT).toBe(60_000)
    // The rows of the common-fields block on 2026-10-10, the longest of the
    // replay of #44, #45, #121, #122 and #123.
    const rows = [
      'hooks-config-schema',
      'hooks-handler-field-ignored',
      'hooks-if-condition',
      'hooks-timeout-units',
      'hooks-if-dir-glob-depth',
    ]
    const blocks = Array.from({ length: 20 }, (_, i) => {
      const f = worstFinding(i)
      const tracked: Tracked = {
        page: f.page,
        heading: f.heading,
        blockId: f.blockId,
        change: f.change,
        oldHash: f.oldHash,
        newHash: f.newHash,
        oldText: f.oldText,
        newText: f.newText,
        sections: [{ section: 'Hooks', rules: rows }],
      }
      return { finding: f, tracked }
    })
    const body = api.digestOf(HOOKS, blocks, REPO)
    // The length that the comment on MAX_DIGEST_QUOTE derives.
    expect(body.length).toBe(57_826)
    expect(markers(body)).toHaveLength(20)
    expect(sections(body)).toHaveLength(20)
    expect(body.match(/- Inventory rows that cite the block: /g)).toHaveLength(20)
    // Each section has two fences of 281 backticks. The step cuts the text
    // in each fence at the cap, and cuts nothing else.
    expect(cuts(body)).toHaveLength(40)
    expect(body.match(/The text is cut at 280 of /g)).toHaveLength(40)
    expect(body.match(/^`{281}text$/gm)).toHaveLength(40)
    expect(body.endsWith('section "A digest issue"\n')).toBe(true)
  })

  it('splits 20 blocks into more digests when their whole body does not fit, and cuts no section', async () => {
    // A reason of 3,000 characters makes each section about 5,800
    // characters, so 20 sections do not fit in 60,000.
    const big = Array.from({ length: 20 }, (_, i) => worstFinding(i, { reason: 'r'.repeat(3000) }))
    const gh = fakeGh()
    const result = await live(gh, [], big)
    const issues = sent(gh)
    expect(issues.length).toBeGreaterThan(1)
    expect(result.opened).toHaveLength(issues.length)
    packed(issues, big)
    // Only the fences have a cut note: two for each block.
    expect(issues.flatMap((s) => cuts(s.body))).toHaveLength(40)
    // A repeat run with these issues open opens nothing.
    const open = issues.map((s, i) => ({ number: 300 + i, body: s.body }))
    const again = fakeGh(open)
    expect((await live(again, [], big)).skipped).toBe(20)
    expect(again.posts()).toEqual([])
    // The split issues count toward --max: with enough rule-update issues
    // to make 21 issues in all, the run fails before any write.
    const updates = Array.from({ length: 21 - issues.length }, (_, i) => ({
      ...update,
      newHash: hash(100 + i),
    }))
    const over = fakeGh()
    await expect(live(over, [], [...updates, ...big])).rejects.toThrow(
      '21 new issues is more than the limit of 20',
    )
    expect(over.posts()).toEqual([])
  })

  it('splits a digest when long block IDs make the markers long', async () => {
    const long = Array.from({ length: 20 }, (_, i) => ({
      ...uncited(i),
      blockId: `${i}-${'b'.repeat(3000)}`,
    }))
    const gh = fakeGh()
    await live(gh, [], long)
    expect(sent(gh).length).toBeGreaterThan(1)
    packed(sent(gh), long)
  })

  it('opens one digest whose body is exactly 60,000 characters, and splits one character past it', async () => {
    const pad = (n: number): Finding => ({ ...uncited(1), reason: 'r'.repeat(n) })
    const size = (n: number) =>
      api.digestOf(HOOKS, [{ finding: uncited(0) }, { finding: pad(n) }], REPO).length
    const fill = 1 + 60_000 - size(1)
    expect(size(fill)).toBe(60_000)
    const fits = fakeGh()
    await live(fits, [], [uncited(0), pad(fill)])
    expect(sent(fits).map((s) => s.title)).toEqual(['docs(hooks): triage 2 changed blocks'])
    expect(sent(fits)[0]?.body).toHaveLength(60_000)
    // One character more: each block gets the issue of that block.
    const over = fakeGh()
    await live(over, [], [uncited(0), pad(fill + 1)])
    expect(
      sent(over)
        .map((s) => s.body)
        .sort(),
    ).toEqual([api.bodyOf(uncited(0), REPO), api.bodyOf(pad(fill + 1), REPO)].sort())
  })

  it('gives a block that does not fit alone its own issue, and keeps the other blocks in one digest', async () => {
    const huge = (i: number): Finding => ({ ...uncited(i), reason: 'r'.repeat(61_000) })
    const gh = fakeGh()
    const logs: string[] = []
    await api.openIssues({
      findings: [uncited(0), huge(1), uncited(2), uncited(3)],
      repo: REPO,
      run: gh.run,
      dryRun: false,
      log: (text) => logs.push(text),
    })
    expect(logs).toContain(
      `alone: ${HOOKS}#block-1:${hash(1)} does not fit in a digest of 60000 characters`,
    )
    expect(logs.filter((l) => l.startsWith('alone: '))).toHaveLength(1)
    const issues = sent(gh)
    expect(issues).toHaveLength(2)
    expect(issues.map((s) => s.body)).toContain(api.bodyOf(huge(1), REPO))
    const digest = issues.find((s) => s.title === 'docs(hooks): triage 3 changed blocks')
    expect(new Set(markers(digest?.body ?? ''))).toEqual(
      new Set([uncited(0), uncited(2), uncited(3)].map(api.markerOf)),
    )
    // Two blocks that do not fit alone give two issues, and no empty digest.
    const two = fakeGh()
    await live(two, [], [huge(0), huge(1)])
    expect(
      sent(two)
        .map((s) => s.body)
        .sort(),
    ).toEqual([api.bodyOf(huge(0), REPO), api.bodyOf(huge(1), REPO)].sort())
  })

  it('puts a block whose digest alone is exactly 60,000 characters in a group, and gives one character more its own issue', async () => {
    const pad = (n: number): Finding => ({ ...uncited(1), reason: 'r'.repeat(n) })
    const size = (n: number) => api.digestOf(HOOKS, [{ finding: pad(n) }], REPO).length
    const fill = 1 + 60_000 - size(1)
    expect(size(fill)).toBe(60_000)
    const bodies = (gh: ReturnType<typeof fakeGh>) => sent(gh).map((s) => s.body)
    // The block fits alone, so it joins the group. It fits with no
    // neighbour, so each of the three blocks gets the issue of that block.
    const fits = fakeGh()
    await live(fits, [], [uncited(0), pad(fill), uncited(2)])
    expect(bodies(fits).sort()).toEqual(
      [uncited(0), pad(fill), uncited(2)].map((f) => api.bodyOf(f, REPO)).sort(),
    )
    // One character more: the block does not fit alone, so it gets its own
    // issue at once, and its two neighbours share a digest.
    const over = fakeGh()
    await live(over, [], [uncited(0), pad(fill + 1), uncited(2)])
    expect(bodies(over)).toHaveLength(2)
    expect(bodies(over)).toContain(api.bodyOf(pad(fill + 1), REPO))
    const digest = sent(over).find((s) => s.title === 'docs(hooks): triage 2 changed blocks')
    expect(new Set(markers(digest?.body ?? ''))).toEqual(
      new Set([uncited(0), uncited(2)].map(api.markerOf)),
    )
  })

  it('cuts the text of each kind of fence in a digest section at 280 characters', async () => {
    const line = (c: string) => c.repeat(500)
    const blocks: Finding[] = [
      // Two texts of one line each give a diff.
      {
        ...uncited(0),
        change: 'changed',
        oldHash: hash(700),
        oldText: line('o'),
        newText: line('n'),
      },
      // The new text only.
      { ...uncited(1), newText: line('a') },
      // The old text only, of a removed block.
      {
        ...uncited(2),
        kind: 'needs-triage',
        change: 'removed',
        oldHash: hash(701),
        newHash: null,
        oldText: line('g'),
        newText: null,
      },
    ]
    const gh = fakeGh()
    await live(gh, [], blocks)
    const [digest] = sent(gh)
    expect(digest?.title).toBe('docs(hooks): triage 3 changed blocks')
    expect(digest?.body.match(/The text is cut at 280 of /g)).toHaveLength(3)
    expect(digest?.body).toContain('The diff of the block text, old to new, as quoted data:')
    expect(digest?.body).toContain('The block is gone. Its old text, as quoted data:')
    expect(digest?.body).not.toContain('<details>')
  })

  describe('replay of the five issues of one change (#121 to #125)', () => {
    // From each case file: the kind, the Jev value and the hashes of the
    // marker and the Hashes line. All five are on the hooks page, and none
    // has ` rules=` in its marker. #124 has a rule-like title, but its marker
    // names no rule, so it is an uncited block here.
    const CASES = [
      {
        issue: 121,
        kind: 'new-rule',
        heading: 'Command hook fields',
        blockId: 'command-hook-fields',
        change: 'changed',
        p: 0.67,
        c: 0.34,
        old: '0985903a8f04aa02ef2a3d2297e6dcc762192d9bc7995a5189d4327d4ded2d56',
        new: 'f1f0a8f07e057710409824eaeb2cf815ca7241cb687a8381fd0efe89596057ec',
      },
      {
        issue: 122,
        kind: 'new-rule',
        heading: 'HTTP hook fields',
        blockId: 'http-hook-fields',
        change: 'changed',
        p: 0.75,
        c: 0.5,
        old: '55f69008271efe7c2b0ae85a002496755d748bf1f3c7fb9d636af62537086385',
        new: 'd8e1e284e3dbb58bf90b86b9ea65f7d6c44dbd9fa43326907502f1c0084d6145',
      },
      {
        issue: 123,
        kind: 'needs-triage',
        heading: 'Other exit codes',
        blockId: 'other-exit-codes',
        change: 'changed',
        p: 0.33,
        c: 0.34,
        old: '73247f97fdf080acedc2ef0d6a4989329dbddbe594d5debc91204e69a8425823',
        new: '7c04aec83b59938ad3320736900a52329f1e04cb619a31fce4232c2364c51d43',
      },
      {
        issue: 124,
        kind: 'new-rule',
        heading: 'Block the action when a hook fails',
        blockId: 'block-the-action-when-a-hook-fails',
        change: 'added',
        p: 0.66,
        c: 0.32,
        old: null,
        new: 'eadd5b8ca15d955bb6b5519d409965881d243537ec77461a5b74bc235c9628c7',
      },
      {
        issue: 125,
        kind: 'needs-triage',
        heading: 'UserPromptSubmit',
        blockId: 'userpromptsubmit',
        change: 'changed',
        p: 0.22,
        c: 0.56,
        old: 'f850fa297e8c0ccc6759045faee9cd770738c6a9dff5406679da31d29f57b6e9',
        new: '3523a1638d31ad3fb28e5b8cc3778224dbca7e005c8f926e564de00fa8685df2',
      },
    ] as const
    const findings: Finding[] = CASES.map((c) => ({
      kind: c.kind,
      page: HOOKS,
      heading: c.heading,
      blockId: c.blockId,
      oldHash: c.old,
      newHash: c.new,
      rules: [],
      probability: c.p,
      confidence: c.c,
      reason: `Jev gives ${c.p} that the block states a requirement a lint check can measure`,
      link: HOOKS,
      change: c.change,
      oldText: null,
      newText: `#### ${c.heading}\n\nThe new text of #${c.issue}.`,
    }))
    // A fixed inventory of the three footnotes that cite the blocks of #121,
    // #122 and #123, with one row each. It is not the real inventory: a later
    // layer that cites more hooks blocks must not change this replay.
    const cites: classify.Cite[] = [
      {
        heading: 'Command hook fields',
        anchor: 'command-hook-fields',
        rows: [{ section: 'Hooks', rules: ['hooks-command-field'] }],
      },
      {
        heading: 'HTTP hook fields',
        anchor: 'http-hook-fields',
        rows: [{ section: 'Hooks', rules: ['hooks-http-field'] }],
      },
      {
        heading: 'Other exit codes',
        anchor: 'other-exit-codes',
        rows: [{ section: 'Hooks', rules: ['hooks-exit-code'] }],
      },
    ]
    const tracked: Tracked[] = findings.flatMap((f) => {
      const cite = cites.find((one) => one.anchor === f.blockId)
      if (cite === undefined) return []
      const { page, heading, blockId, change, oldHash, newHash, oldText, newText } = f
      const block = { page, heading, blockId, change, oldHash, newHash, oldText, newText }
      return [{ ...block, sections: cite.rows }]
    })

    it('tracks #121, #122 and #123 from a fixed inventory, and not #124 or #125', () => {
      // The fixed inventory above cites only these three blocks, not the
      // blocks of #124 and #125.
      expect(tracked.map((t) => t.blockId).sort()).toEqual([
        'command-hook-fields',
        'http-hook-fields',
        'other-exit-codes',
      ])
      for (const t of tracked) expect(t.sections.map((s) => s.section)).toEqual(['Hooks'])
    })

    it('comments on #10 for the tracked blocks, and digests #124 and #125, while #10 is open', async () => {
      const gh = groupGh({ 10: { state: 'open' } })
      const result = await live(gh, tracked, findings)
      expect(gh.commentPosts()).toHaveLength(1)
      const comment = (JSON.parse(gh.commentPosts()[0]?.input ?? '{}') as { body: string }).body
      expect(comment.match(/<!-- docs-watch-tracked:/g)).toHaveLength(3)
      expect(result.skipped).toBe(3)
      expect(gh.issuePosts()).toHaveLength(1)
      const issue = JSON.parse(gh.issuePosts()[0]?.input ?? '{}') as { title: string; body: string }
      expect(issue.title).toBe('docs(hooks): triage 2 changed blocks')
      expect(markers(issue.body).sort()).toEqual(
        [
          `<!-- docs-watch:needs-triage:${HOOKS}#userpromptsubmit:${CASES[4].new} -->`,
          `<!-- docs-watch:new-rule:${HOOKS}#block-the-action-when-a-hook-fails:${CASES[3].new} -->`,
        ].sort(),
      )
      expect(issue.body).not.toContain('Inventory rows that cite the block')
    })

    it('opens one digest of the five blocks, three with the rows line, when #10 is closed', async () => {
      const gh = groupGh({ 10: { state: 'closed' } })
      const result = await live(gh, tracked, findings)
      expect(gh.commentPosts()).toEqual([])
      expect(result.opened).toHaveLength(1)
      const issue = JSON.parse(gh.issuePosts()[0]?.input ?? '{}') as { title: string; body: string }
      expect(issue.title).toBe('docs(hooks): triage 5 changed blocks')
      expect(markers(issue.body)).toHaveLength(5)
      for (const c of CASES) expect(issue.body, `#${c.issue}`).toContain(`#${c.blockId}:${c.new}`)
      expect(issue.body.match(/- Inventory rows that cite the block: Hooks: /g)).toHaveLength(3)
      // The five old issues have the five markers, so the next run opens none.
      const bodies = CASES.map((c, i) => ({
        number: c.issue,
        body: api.markerOf(findings[i] as Finding),
      }))
      const again = groupGh({ 10: { state: 'closed' } }, bodies)
      expect((await live(again, tracked, findings)).skipped).toBe(5)
      expect(again.posts()).toEqual([])
    })
  })
})

describe('trackedMarkersIn', () => {
  it('gives the key of each tracked marker in a body, and none for other text', () => {
    const body = [
      'text',
      '<!-- docs-watch-tracked:page#a:changed:h1 -->',
      `<!-- docs-watch:rule-update:${'x'} -->`,
      '<!-- docs-watch-tracked:page#b:gone:h2 -->',
    ].join('\n')
    expect(api.trackedMarkersIn(body)).toEqual(['page#a:changed:h1', 'page#b:gone:h2'])
    expect(api.trackedMarkersIn('no marker')).toEqual([])
  })
})

describe('execRunner', () => {
  const echo =
    'process.stdout.write(process.argv.slice(1).join("|") + require("fs").readFileSync(0, "utf8"))'

  it('runs the command with the arguments and the input, and returns its stdout as text', () => {
    const run = api.execRunner(process.execPath)
    expect(run(['-e', echo, 'x', 'y'], '<input>')).toBe('x|y<input>')
  })

  // The open issue bodies were more than the 1 MiB default buffer of execFileSync (#1433).
  it('returns stdout that is larger than 1 MiB', () => {
    const run = api.execRunner(process.execPath)
    const size = 4 * 1024 * 1024
    expect(run(['-e', `process.stdout.write("x".repeat(${size}))`])).toHaveLength(size)
  })

  it('throws when the command fails', () => {
    const run = api.execRunner(process.execPath)
    expect(() => run(['-e', 'process.exit(3)'])).toThrow(/Command failed/)
  })
})

describe('main', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  const findingsFile = (value: unknown) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'docs-issues-'))
    dirs.push(dir)
    const file = path.join(dir, 'findings.json')
    writeFileSync(file, JSON.stringify(value))
    return file
  }

  it('reads the findings file and takes the repository from the environment', async () => {
    const gh = fakeGh()
    const logs: string[] = []
    const file = findingsFile({ findings: [update], tracked: [] })
    const code = await api.main([file, '--dry-run'], { GITHUB_REPOSITORY: REPO }, gh.run, (t) =>
      logs.push(t),
    )
    expect(code).toBe(0)
    expect(gh.posts()).toEqual([])
    expect(logs.at(-1)).toBe('0 opened, 1 would open, 0 skipped, 0 commented, 0 would comment')
    const other = fakeGh()
    await api.main(['--repo', 'o/r', '--max', '5', file], {}, other.run, quiet)
    expect(other.posts()[0]?.args).toContain('repos/o/r/issues')
  })

  it('exits 1 when it fails, as a script', () => {
    const script = path.join(import.meta.dirname, '../scripts/docs-issues.ts')
    // Node 22.13 to 22.17 needs the flag to run a .ts file.
    const flags = process.features.typescript ? [] : ['--experimental-strip-types']
    const result = spawnSync(process.execPath, [...flags, script], { encoding: 'utf8', env: {} })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('usage')
  })

  it('fails with no file, no repository, a bad --max, no findings list or no tracked list', async () => {
    const gh = fakeGh()
    const file = findingsFile({ findings: [], tracked: [] })
    await expect(api.main([], { GITHUB_REPOSITORY: REPO }, gh.run, quiet)).rejects.toThrow('usage')
    await expect(api.main([file], {}, gh.run, quiet)).rejects.toThrow('set --repo')
    await expect(
      api.main([file, '--max', 'x'], { GITHUB_REPOSITORY: REPO }, gh.run, quiet),
    ).rejects.toThrow('--max takes a whole number')
    await expect(
      api.main([findingsFile({})], { GITHUB_REPOSITORY: REPO }, gh.run, quiet),
    ).rejects.toThrow('has no findings list')
    for (const tracked of [undefined, {}, 'x']) {
      const bad = findingsFile({ findings: [], tracked })
      await expect(api.main([bad], { GITHUB_REPOSITORY: REPO }, gh.run, quiet)).rejects.toThrow(
        'has no tracked list',
      )
    }
    expect(gh.calls).toEqual([])
  })
})
