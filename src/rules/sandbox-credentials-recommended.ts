// From Claude Code v2.1.341, the sandbox hides `~/.aws`, `~/.ssh` and other credential locations
// by default (https://code.claude.com/docs/en/sandbox-reference#credentials-hidden-by-default).
// `sandbox.credentials.preset: "none"` turns that list off. Claude Code honors the key from user
// and managed settings only (docs/rules/sandbox-credentials-recommended.md). So the rule reports
// in two cases only: a managed source sets `preset` to "none", or `minVersion` is below 2.1.341.
// These entries count: a `filesystem.denyRead` entry, a `credentials.files` entry, and a `Read`
// deny rule that starts with `~` or `//`. Claude Code adds the `Read` deny rules to `denyRead`
// (https://code.claude.com/docs/en/settings-reference#sandbox-filesystem). A `mask` entry counts
// in a managed file only: Claude Code drops it from the two project files. A `filesystem.disabled`
// value counts in a managed file only, for the same reason. The rule adds up the project pair, or
// one managed source. It makes no report when it cannot read a file of the source. A user file is
// outside the repository (ADR 001, Decision 14) and can hold the entries. For this reason the rule
// is `off` in `recommended`. `sandbox-filesystem-disabled-conflict` and `sandbox-weakening-options`
// own `filesystem.disabled`, so the rule is silent there. The rule does not read `allowRead`.
import type { JSONRuleDefinition } from '@eslint/json'
import { HIDDEN_SINCE } from '../data/hidden-credentials.ts'
import { docsUrl } from '../docs-url.ts'
import type { ValueNode } from '../marketplace-json.ts'
import { MIN_VERSION_SCHEMA, supportsBefore } from '../min-version.ts'
import { SETTINGS_FILES } from '../permission-listener.ts'
import { sandboxPath, valueAt } from '../permission-sandbox.ts'
import {
  at,
  boolOf,
  isObject,
  listRules,
  type SettingsObject,
  sandboxOn,
  sourceOf,
  stringsAt,
} from '../permission-source.ts'
import { isHiddenDropIn, kindOf, MANAGED_SETTINGS_FILES } from '../settings-files.ts'

const name = 'sandbox-credentials-recommended' as const

/** The directories that the docs name. */
const DIRECTORIES = ['~/.aws', '~/.ssh']

/** A home directory, in the forms of the sandbox path prefixes. */
const HOME = `(?:~|/Users/[^/]+|/home/[^/]+|/root)`

/** True when the path `entry` keeps commands from reading `directory`: the directory, a path in
 *  it, or the home directory or the root above it. A path with no prefix, or with `./`, is
 *  relative to the project, so it does not count. */
function covers(entry: string, directory: string): boolean {
  const path = sandboxPath(entry)
  const segment = directory.slice(directory.lastIndexOf('/') + 1).replace('.', '\\.')
  return path === '/' || new RegExp(`^${HOME}(?:/${segment}(?:/|$)|$)`).test(path)
}

/** The paths that the source keeps unreadable. */
function protectedPaths(objects: readonly SettingsObject[], isManaged: boolean): string[] {
  // Claude Code drops a `mask` entry from the two project files.
  const modes = isManaged ? ['deny', 'mask'] : ['deny']
  const files = objects.flatMap((object) => {
    const list = at(object, ['sandbox', 'credentials', 'files'])
    return Array.isArray(list)
      ? list.flatMap((item) =>
          isObject(item) && typeof item.path === 'string' && modes.includes(String(item.mode))
            ? [item.path]
            : [],
        )
      : []
  })
  // A `Read` rule with no specifier denies every file. In a `Read` rule, `/path` is relative to
  // the project, so only `~` and `//` forms name a path outside it.
  const rules = listRules(objects, 'deny').flatMap((rule) =>
    rule.tool === 'Read' && (rule.specifier === null || /^(?:~|\/\/)/.test(rule.specifier))
      ? [rule.specifier ?? '~']
      : [],
  )
  return [...stringsAt(objects, ['sandbox', 'filesystem', 'denyRead']), ...files, ...rules]
}

/** True when a managed source turns the default list off: a file sets `preset` to "none", and
 *  no file sets it to "standard". The rule does not read the merge order, so a "standard" in any
 *  file makes it silent. */
function presetNone(objects: readonly SettingsObject[], isManaged: boolean): boolean {
  const presets = objects.map((object) => at(object, ['sandbox', 'credentials', 'preset']))
  return isManaged && presets.includes('none') && !presets.includes('standard')
}

type MessageId = 'open' | 'presetNone'

type Options = [{ minVersion?: string }]

const rule: JSONRuleDefinition<{ RuleOptions: Options; MessageIds: MessageId }> = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Deny sandboxed commands ~/.aws and ~/.ssh when Claude Code does not hide them by default',
      url: docsUrl(name),
    },
    schema: [MIN_VERSION_SCHEMA],
    defaultOptions: [{}],
    messages: {
      open: 'Before Claude Code v{{since}}, the sandbox hides no credential location by default, and your minVersion is {{minVersion}}. Nothing in this source keeps sandboxed commands from reading {{directories}}. Add "sandbox.credentials" entries with `"mode": "deny"`, or "sandbox.filesystem.denyRead" paths. A user settings file can hold them, and this rule cannot see it.',
      presetNone:
        'This managed source sets "sandbox.credentials.preset" to "none", so the sandbox does not hide credential locations by default. Nothing in this source keeps sandboxed commands from reading {{directories}}. Add "sandbox.credentials" entries with `"mode": "deny"`, or "sandbox.filesystem.denyRead" paths, or remove the "none" value.',
    },
  },
  create(context) {
    if (isHiddenDropIn(context.filename)) {
      return {}
    }
    const [{ minVersion }] = context.options
    const isManaged = kindOf(context.filename) === 'managed'
    const old = supportsBefore(minVersion, HIDDEN_SINCE)
    return {
      Document(node) {
        const enabled = valueAt(node, ['sandbox', 'enabled'])
        const { objects, complete } = sourceOf(context.filename, context.sourceCode.text)
        const none = presetNone(objects, isManaged)
        if (
          boolOf(at(objects[0], ['sandbox', 'enabled']), isManaged, true) !== true ||
          !complete ||
          !sandboxOn(objects, isManaged) ||
          (!none && !old)
        ) {
          return
        }
        // Without filesystem isolation, Claude Code enforces no read entry. It ignores `disabled`
        // in a project file. With the block on, sandboxed commands lose the home directory.
        const lifted = objects.some(
          (object) =>
            (isManaged &&
              boolOf(at(object, ['sandbox', 'filesystem', 'disabled']), true, false) === true) ||
            at(object, ['permissions', 'blockReadsOutsideWorkingDirectories']) === true,
        )
        const paths = protectedPaths(objects, isManaged)
        const open = DIRECTORIES.filter((dir) => !paths.some((entry) => covers(entry, dir)))
        if (!lifted && open.length > 0) {
          context.report({
            node: enabled as ValueNode,
            messageId: none ? 'presetNone' : 'open',
            data: {
              directories: open.map((dir) => `\`${dir}\``).join(' and '),
              minVersion: String(minVersion),
              since: HIDDEN_SINCE,
            },
          })
        }
      },
    }
  },
}

export const target = {
  name,
  language: 'json' as const,
  files: [...SETTINGS_FILES, ...MANAGED_SETTINGS_FILES],
}

export default rule
