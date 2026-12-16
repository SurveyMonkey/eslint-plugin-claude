// The size of an instruction file that loads on demand (docs/rules/claude-md-on-demand-max-chars.md).
// When such a file is over a per-file limit, Claude gets only the start of it. These files load
// on demand:
// - a CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md in a subfolder of the start folder;
// - the files that such a file imports;
// - a rule file in the `.claude/rules/` of a subfolder;
// - a rule file with `paths` in the project `.claude/rules/`.
// An import in a CLAUDE.md file of the start folder loads a file at launch. The rule skips such a
// file, and `claude-md-startup-max-chars` reports it at the import. An import chain of the start
// folder can hold a path in the repository that the rule cannot read. Then the rule skips a file.
// An import out of the repository, such as `@~/`, does not make the rule skip a file.
// Claude Code does not load a `CLAUDE.local.md` from a `.claude/` folder. The rule skips it, and
// the imports that it holds.
// The home of a file is its folder, or the folder that holds its `.claude/`. The start folder is
// the git top above the home, else the home, as in `claude-md-combined-size`. The docs check the
// size with `wc -m`, so the rule counts one character for each code point. It makes no report
// for a path that it cannot read. It reads no file in `~/.claude/rules/` (ADR 001, Decision 14).
// `claude-md-startup-max-chars` checks the files of the start folder that load at launch.
import path from 'node:path'
import type { MarkdownRuleDefinition } from '@eslint/markdown'
import { docsUrl } from '../docs-url.ts'
import { charCount, classifyMemoryFile, isScopedRule, memoryHome } from '../memory-files.ts'
import {
  gitTop,
  isStartFolder,
  longImports,
  mayLoadAtLaunch,
  skipsLinted,
} from '../memory-imports.ts'
import { readFrontmatter } from '../skill-frontmatter.ts'
import { repositoryRoot } from '../skill-tree.ts'

const name = 'claude-md-on-demand-max-chars' as const

// The limit of a 200K context window, and the default of `max`. The limit of a 1M context window
// is larger, and the model setting picks the window. So the schema sets no maximum.
const LIMIT = 40000

type Options = [{ max: number }]

const rule: MarkdownRuleDefinition<{
  RuleOptions: Options
  MessageIds: 'tooLong' | 'overConfiguredLimit' | 'importTooLong' | 'importOverConfiguredLimit'
}> = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Keep an instruction file that loads on demand at or under 40,000 characters',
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
        'This file loads on demand and has {{size}} characters. Claude gets only the start of an on-demand file of more than {{max}} characters. Trim the file, or move part of it into rules files.',
      overConfiguredLimit:
        'This file loads on demand and has {{size}} characters. The configured limit is {{max}} characters.',
      importTooLong:
        'The file `{{file}}` that this import loads on demand has {{size}} characters. Claude gets only the start of an on-demand file of more than {{max}} characters.',
      importOverConfiguredLimit:
        'The file `{{file}}` that this import loads on demand has {{size}} characters. The configured limit is {{max}} characters.',
    },
  },
  create(context) {
    const kind = classifyMemoryFile(context.filename)
    if (kind !== 'claude-md' && kind !== 'claude-local' && kind !== 'rule') {
      return {}
    }
    const file = path.resolve(context.filename)
    // Claude Code does not load a `CLAUDE.local.md` from `.claude/`, and `claude-md-location`
    // reports it. The rule follows no import of it either.
    if (skipsLinted(file)) {
      return {}
    }
    const [{ max }] = context.options
    const { sourceCode } = context
    const home = memoryHome(file)
    const nested = !isStartFolder(home)
    const bound = repositoryRoot(home)
    let scoped = false
    return {
      yaml(node) {
        scoped = isScopedRule(readFrontmatter(sourceCode, node)?.data.paths)
      },
      'root:exit'() {
        // The CLAUDE.md files of the start folder load at launch, and so does a project rule
        // file with no `paths`.
        if (!nested && !(kind === 'rule' && scoped)) {
          return
        }
        const size = charCount(sourceCode.text)
        // The docs name the imports of a CLAUDE.md or CLAUDE.local.md file, and not those of a
        // rule file.
        const longs =
          kind === 'rule' ? [] : longImports(file, sourceCode.text, bound, max, 'demand')
        // A file that a startup file imports loads at launch, with its imports.
        // `claude-md-startup-max-chars` reports it at that import. The rule also makes no report
        // when a startup chain holds a path in the repository that it cannot read.
        if (
          (size <= max && longs.length === 0) ||
          mayLoadAtLaunch(file, gitTop(home) ?? home, bound)
        ) {
          return
        }
        if (size > max) {
          context.report({
            loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } },
            // At another value, the message names the configured limit and claims no docs limit.
            messageId: max === LIMIT ? 'tooLong' : 'overConfiguredLimit',
            data: { size: String(size), max: String(max) },
          })
        }
        for (const long of longs) {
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
