// The size of an instruction file that loads at session start
// (docs/rules/claude-md-startup-max-chars.md). Claude Code shows a warning at startup and in
// `/status` for such a file when it is too large. With a 200K context window, the warning starts
// at 40,000 characters per file. These files load at session start:
// - the CLAUDE.md, .claude/CLAUDE.md and CLAUDE.local.md of the start folder;
// - the files that they import, to four hops, also a subfolder file or a rule file with `paths`;
// - a project rule file with no `paths`.
// The start folder is the git top above the home of the file, else the home, as in
// `claude-md-on-demand-max-chars`. That rule checks the files that load on demand. The rule
// counts one character for each code point, as `wc -m` does. It makes no report for a path that
// it cannot read, and reads no file out of the repository (ADR 001, Decision 14).
import path from 'node:path'
import type { MarkdownRuleDefinition } from '@eslint/markdown'
import { docsUrl } from '../docs-url.ts'
import { charCount, classifyMemoryFile, isScopedRule, memoryHome } from '../memory-files.ts'
import { isStartFolder, longImports, skipsLinted } from '../memory-imports.ts'
import { readFrontmatter } from '../skill-frontmatter.ts'
import { repositoryRoot } from '../skill-tree.ts'

const name = 'claude-md-startup-max-chars' as const

// The size at which the warning starts with a 200K context window, and the default of `max`. The
// context window moves the number, so the schema sets no maximum (ADR 001, Decision 2).
const LIMIT = 40000

type Options = [{ max: number }]

const rule: MarkdownRuleDefinition<{
  RuleOptions: Options
  MessageIds: 'tooLong' | 'overConfiguredLimit' | 'importTooLong' | 'importOverConfiguredLimit'
}> = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep an instruction file that loads at session start at or under 40,000 characters',
      url: docsUrl(name),
    },
    schema: [
      {
        type: 'object',
        properties: {
          max: { description: 'The most characters in the file.', type: 'integer', minimum: 1 },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ max: LIMIT }],
    messages: {
      tooLong:
        'This file loads at session start and has {{size}} characters. Claude Code warns at startup about such a file of more than {{max}} characters, with a 200K context window. Trim the file, or move part of it into path-scoped rules.',
      overConfiguredLimit:
        'This file loads at session start and has {{size}} characters. The configured limit is {{max}} characters.',
      importTooLong:
        'The file `{{file}}` that this import loads at session start has {{size}} characters. Claude Code warns at startup about such a file of more than {{max}} characters, with a 200K context window.',
      importOverConfiguredLimit:
        'The file `{{file}}` that this import loads at session start has {{size}} characters. The configured limit is {{max}} characters.',
    },
  },
  create(context) {
    const kind = classifyMemoryFile(context.filename)
    if (kind !== 'claude-md' && kind !== 'claude-local' && kind !== 'rule') {
      return {}
    }
    const file = path.resolve(context.filename)
    // Claude Code does not load a `CLAUDE.local.md` from `.claude/`, and `claude-md-location`
    // reports it.
    if (skipsLinted(file)) {
      return {}
    }
    const home = memoryHome(file)
    // The files of a subfolder load on demand.
    if (!isStartFolder(home)) {
      return {}
    }
    const [{ max }] = context.options
    const { sourceCode } = context
    let scoped = false
    return {
      yaml(node) {
        scoped = isScopedRule(readFrontmatter(sourceCode, node)?.data.paths)
      },
      'root:exit'() {
        // A project rule file with `paths` loads on demand.
        if (kind === 'rule' && scoped) {
          return
        }
        const size = charCount(sourceCode.text)
        if (size > max) {
          context.report({
            loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } },
            // At another value, the message names the configured limit and claims no warning.
            messageId: max === LIMIT ? 'tooLong' : 'overConfiguredLimit',
            data: { size: String(size), max: String(max) },
          })
        }
        // The docs name the imports of a CLAUDE.md or CLAUDE.local.md file, and not those of a
        // rule file.
        if (kind === 'rule') {
          return
        }
        // An import loads a subfolder file or a rule file with `paths` at launch. So the rule
        // reports it at the import, and `claude-md-on-demand-max-chars` stays silent on it.
        for (const long of longImports(
          file,
          sourceCode.text,
          repositoryRoot(home),
          max,
          'launch',
        )) {
          context.report({
            loc: {
              start: sourceCode.getLocFromIndex(long.token.index),
              end: sourceCode.getLocFromIndex(long.token.index + long.token.length),
            },
            messageId: max === LIMIT ? 'importTooLong' : 'importOverConfiguredLimit',
            data: { file: long.file, size: String(long.size), max: String(max) },
          })
        }
      },
    }
  },
}

export const target = {
  name,
  language: 'markdown' as const,
  files: ['**/CLAUDE.md', '**/CLAUDE.local.md', '**/.claude/rules/**/*.md'],
}

export default rule
