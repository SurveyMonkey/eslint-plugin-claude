// An injected command aborts the whole skill invocation when it fails or when no permission rule
// allows it (docs/rules/skill-inject-robustness.md). The rule is a heuristic. It reads the
// commands as text, and it reads no settings file. The option `allow` gives it the rules that a
// settings file holds.
import type { MarkdownRuleDefinition } from '@eslint/markdown'
import { READ_ONLY_WITHOUT_PATH } from '../data/bash-commands.ts'
import { docsUrl } from '../docs-url.ts'
import { parsedEntries, skillEntries } from '../permission-entries.ts'
import { parsePermissionRule } from '../permission-rule.ts'
import { followsBang, READ_ONLY, subcommands, wordsOf } from '../shell-split.ts'
import { classifySkillFile } from '../skill-files.ts'
import { readFrontmatter } from '../skill-frontmatter.ts'

const name = 'skill-inject-robustness' as const

/** The commands that change nothing. `|| true` is the fallback that the docs give. */
const NO_OP = new Set(['true', ':'])

/** The wrappers that Claude Code strips before it matches a rule. The rule does not strip them
 *  and does not judge a command that starts with one. The rule also skips a command that starts
 *  with a `NAME=value`. Claude Code strips only known-safe variables, so this hides some real
 *  faults. */
const WRAPPERS = new Set([
  'timeout',
  'time',
  'nice',
  'nohup',
  'stdbuf',
  'command',
  'builtin',
  'noglob',
  'xargs',
])

/** The words that end a block, a `for` head and a test. The rule does not judge them. */
const NOT_A_COMMAND = /^(?:(?:fi|done|esac|for)(?![\w-])|[[\])}])/

/** The programs that run a script file given as their first argument. */
const INTERPRETERS = new Set(['bash', 'sh', 'zsh', 'node', 'python', 'python3', 'ruby', 'perl'])

const SCRIPT_EXTENSION = /\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl)$/

/** The file name of a script that reports a problem by its exit code. */
const CHECK_NAME = /(?<![a-z])(?:check|lint|verify|validate)(?![a-z])/i

/** True when the Bash rule `specifier` allows the command `command`. A `*` stands for any text.
 *  A ` *` at the end that is the only `*` also allows the bare command. `:*` at the end is the same
 *  as ` *`. */
function allows(specifier: string | null, command: string): boolean {
  if (specifier === null) {
    return true
  }
  const pattern = specifier.endsWith(':*') ? `${specifier.slice(0, -2)} *` : specifier
  const parts = pattern.split('*')
  const escaped = parts.map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return (
    new RegExp(`^${escaped.join('.*')}$`, 's').test(command) ||
    (parts.length === 2 && pattern.endsWith(' *') && command === pattern.slice(0, -2))
  )
}

/** The redirect operator at the start of a word, such as `<`, `2>`, `>&` or `&>>`. After `>&`, a
 *  digit or `-` is a file descriptor, and it reads as inside. */
const REDIRECT = /^(?:&>>?|\d*[<>]{1,2}&?)/

/** The operator of a here-doc or a here-string, such as `<<EOF` or `<<<`. The docs do not check
 *  it, because no file is behind it. */
const HERE = /^\d*<</

/** The operator of a here-doc or a here-string with no text after it in the word. */
const BARE_HERE = /^\d*<<[<-]?$/

/** True when `path` is outside the working directory. It starts with `/` or `~`, or it has a `..`
 *  that leaves the directory. A relative path is inside. The docs do not check a redirect to
 *  `/dev/null`. The rule also counts `/dev/null` as inside when it is an argument. */
function isOutsidePath(path: string): boolean {
  if (path === '/dev/null') {
    return false
  }
  if (/^[/~]/.test(path)) {
    return true
  }
  let depth = 0
  for (const segment of path.split('/')) {
    if (segment === '..') {
      depth -= 1
    } else if (segment !== '' && segment !== '.') {
      depth += 1
    }
    if (depth < 0) {
      return true
    }
  }
  return false
}

/** True when the word `word` names a path outside the working directory. A flag names the value
 *  after its `=`, as in `--file=/etc/x`. The rule judges a flag with no `=` whole. It starts with
 *  `-`, so only a `..` in it can leave. The rule removes one quote at the start of the value, so
 *  `--file="/etc/x"` names `/etc/x`. */
function isOutside(word: string): boolean {
  const value = word.startsWith('-') ? word.slice(word.indexOf('=') + 1) : word
  return isOutsidePath(value.replace(/^["']/, ''))
}

/** The words of `args` that the rule judges as paths. The rule removes a redirect operator, so
 *  `</etc/x` gives `/etc/x`. An operator alone in its word gives the next word. The rule drops a
 *  here-doc and a here-string. With `targetsOnly`, the result holds only the redirect targets. */
function paths(args: readonly string[], targetsOnly: boolean): string[] {
  const found: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] as string
    const operator = REDIRECT.exec(word)?.[0]
    if (HERE.test(word)) {
      index += BARE_HERE.test(word) ? 1 : 0
    } else if (operator === undefined) {
      found.push(...(targetsOnly ? [] : [word]))
    } else if (operator === word) {
      index += 1
      found.push(args[index] ?? '')
    } else {
      found.push(word.slice(operator.length))
    }
  }
  return found
}

/** True for a read-only name that the rule skips. The docs say that the set runs "on paths in
 *  your working directories", so a path outside can prompt. For `git` and the commands that take
 *  no path, the rule judges only the redirect targets. The docs check a redirect target for each
 *  command: "A redirect such as `ls > out.txt` adds a check on the target." */
function readOnly(subcommand: string): boolean {
  const [program, ...args] = wordsOf(subcommand) as [string, ...string[]]
  if (!READ_ONLY.has(program)) {
    return false
  }
  const targetsOnly = program === 'git' || READ_ONLY_WITHOUT_PATH.includes(program)
  return !paths(args, targetsOnly).some(isOutside)
}

/** True when the rule does not judge the subcommand. These are a read-only command that
 *  `readOnly` skips, a no-op, a word that ends a block, a test, a command with a wrapper, and a
 *  command with a variable. */
function skipped(subcommand: string): boolean {
  const program = wordsOf(subcommand)[0] as string
  return (
    readOnly(subcommand) ||
    NO_OP.has(program) ||
    NOT_A_COMMAND.test(subcommand) ||
    WRAPPERS.has(program) ||
    /^[A-Za-z_]\w*=/.test(program)
  )
}

/** The script path of a subcommand, or null. It is the program when that holds a `/`. It is the
 *  first argument of an interpreter when that is no flag and holds a `/` or a script extension. */
function scriptPath(subcommand: string): string | null {
  const [program, argument] = wordsOf(subcommand) as [string, string | undefined]
  if (INTERPRETERS.has(program)) {
    return argument !== undefined &&
      !argument.startsWith('-') &&
      (argument.includes('/') || SCRIPT_EXTENSION.test(argument))
      ? argument
      : null
  }
  return program.includes('/') ? program : null
}

/** True for a path that depends on the working directory: it does not start with `/`, `~` or `$`. */
function isRelative(file: string): boolean {
  return !/^[/~$]/.test(file)
}

type Options = [{ allow: string[] }]

/** The specifiers of the Bash rules in the option `allow`. A string that is not a Bash rule gives
 *  none. */
function allowed(option: string[]): (string | null)[] {
  return option.flatMap((text) => {
    const parsed = parsePermissionRule(text)
    return parsed.ok && parsed.tool === 'Bash' ? [parsed.specifier] : []
  })
}

type MessageId = 'unmatched' | 'relativePath' | 'checkExit' | 'nested'

/** The first fault of each kind in one command. `rules` is null when the rule cannot read the
 *  Bash rules of the skill. Then it makes no `unmatched` report. */
function faults(
  text: string,
  rules: (string | null)[] | null,
  bash: boolean,
): [MessageId, string][] {
  const found: [MessageId, string][] = []
  const parts = subcommands(text)
  if (parts.length === 0) {
    return found
  }
  const unmatched =
    rules === null
      ? undefined
      : parts.find((part) => !skipped(part) && !rules.some((rule) => allows(rule, part)))
  if (unmatched !== undefined) {
    found.push(['unmatched', unmatched])
  }
  const relative = parts
    .map(scriptPath)
    .filter((file) => file !== null)
    .find(isRelative)
  if (relative !== undefined) {
    found.push(['relativePath', relative])
  }
  // The exit code of the last subcommand is the exit code of the command.
  // A word that ends a block, such as `fi`, does not set the exit code of its own.
  const last = parts.findLast((part) => !NOT_A_COMMAND.test(part)) ?? ''
  const tail = scriptPath(last)
  if (bash && tail !== null && CHECK_NAME.test(tail.split('/').pop() as string)) {
    found.push(['checkExit', tail])
  }
  if (text.includes('!`')) {
    found.push(['nested', '!`'])
  }
  return found
}

const rule: MarkdownRuleDefinition<{ RuleOptions: Options; MessageIds: MessageId }> = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Make the injected commands of a skill robust',
      url: docsUrl(name),
    },
    // The option `allow` lists permission rules that the rule cannot see, such as the rules in the
    // user settings. They have the grammar of `allowed-tools`.
    schema: [
      {
        type: 'object',
        properties: {
          allow: {
            description:
              'Bash permission rules that the rule treats as allowed, as in allowed-tools.',
            type: 'array',
            items: { type: 'string', minLength: 1 },
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ allow: [] }],
    messages: {
      unmatched:
        'No `allowed-tools` Bash rule matches `{{found}}`. Outside auto mode, Claude Code aborts the skill invocation for a command that no rule allows. Add a `Bash(...)` rule to `allowed-tools`.',
      relativePath:
        '`{{found}}` is a relative path. An injected command runs in the working directory of the session shell, which moves when Claude runs `cd`. Start the path with `{{skillDir}}` or `{{projectDir}}`.',
      checkExit:
        'A non-zero exit code of `{{found}}` aborts the skill invocation. Add `|| true` to a check script that exits 1 when it finds problems.',
      nested:
        'Claude Code does not scan the output of an injected command for another placeholder. A command cannot print `{{found}}` for a later pass to expand.',
    },
  },
  create(context) {
    if (classifySkillFile(context.filename) === null) {
      return {}
    }
    const { sourceCode } = context
    const [{ allow }] = context.options
    const extra = allowed(allow)
    // The Bash rules of `allowed-tools`. Null when the rule cannot read them. A skill with no
    // frontmatter has none.
    let rules: (string | null)[] | null = extra
    // False for a `powershell` shell. The `|| true` fallback is a Bash form.
    let bash = true
    const commands: { text: string; loc: ReturnType<typeof sourceCode.getLoc> }[] = []
    return {
      yaml(node) {
        const fm = readFrontmatter(sourceCode, node)
        // A bad block hides the rules. A `powershell` shell can need `PowerShell` rules instead.
        if (fm !== null && fm.data.shell === 'powershell') {
          bash = false
        }
        if (fm === null || fm.data.shell === 'powershell') {
          rules = null
          return
        }
        rules = [
          ...extra,
          ...parsedEntries(skillEntries(fm, node.value)).flatMap(({ list, rule: entry }) =>
            list === 'allow' && entry.tool === 'Bash' ? [entry.specifier] : [],
          ),
        ]
      },
      // The inline form: `!` at the start of a line or after whitespace, then a code span.
      inlineCode(node) {
        if (followsBang(sourceCode.text, sourceCode.getRange(node)[0])) {
          commands.push({ text: node.value, loc: sourceCode.getLoc(node) })
        }
      },
      // The block form: a fence with the info string `!`.
      code(node) {
        if (node.lang === '!') {
          commands.push({ text: node.value, loc: sourceCode.getLoc(node) })
        }
      },
      'root:exit'() {
        for (const { text, loc } of commands) {
          for (const [messageId, found] of faults(text, rules, bash)) {
            context.report({
              loc,
              messageId,
              data: {
                found,
                skillDir: `\${CLAUDE_SKILL_DIR}`,
                projectDir: `\${CLAUDE_PROJECT_DIR}`,
              },
            })
          }
        }
      },
    }
  },
}

export const target = {
  name,
  language: 'markdown' as const,
  files: ['**/SKILL.md', '**/commands/**/*.md'],
}

export default rule
