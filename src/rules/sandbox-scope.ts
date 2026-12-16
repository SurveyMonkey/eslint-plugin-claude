// Claude Code drops a `mode: "mask"` entry of `sandbox.credentials.files` and `envVars` from the
// project file and the local file (docs/rules/sandbox-scope.md). `settings-key-scope` reports a
// key of the sandbox that the settings index limits to managed settings, or to user and managed
// settings, such as `sandbox.bwrapPath`. It cannot see the value of `mode`, so this rule reads the entries.
// In the same two files, Claude Code ignores a `filesystem.allowRead` entry for a credential
// location that the sandbox hides by default, or for a path inside one. The rule reports it.
import type { JSONRuleDefinition } from '@eslint/json'
import {
  HIDDEN_CREDENTIAL_PATHS,
  SSH_PUBLIC_KEY_SUFFIX,
  SSH_READABLE_FILES,
} from '../data/hidden-credentials.ts'
import { docsUrl } from '../docs-url.ts'
import { lastMember } from '../marketplace-json.ts'
import { SETTINGS_FILES } from '../permission-listener.ts'
import { sandboxPath, stringEntries, valueAt } from '../permission-sandbox.ts'
import { kindOf } from '../settings-files.ts'

const name = 'sandbox-scope' as const

type MessageId = 'mask' | 'hiddenRead'

const LISTS = ['files', 'envVars']

/** The absolute path of a home directory, for any user. The docs do not give these forms. */
const HOME = /^(?:\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/

/** True when the `allowRead` entry `entry` names a hidden location or a path inside one. The
 *  rule writes an absolute home directory as `~`. A path that is relative to the project, or a
 *  path above a location, names none. The files of `~/.ssh` that the docs except name none. */
function isHidden(entry: string): boolean {
  const path = sandboxPath(entry).replace(HOME, '~')
  if (path.startsWith('~/.ssh/')) {
    const rest = path.slice('~/.ssh/'.length)
    if (
      SSH_READABLE_FILES.includes(rest) ||
      (!rest.includes('/') && rest.endsWith(SSH_PUBLIC_KEY_SUFFIX))
    ) {
      return false
    }
  }
  return HIDDEN_CREDENTIAL_PATHS.some(
    (location) => path === location || path.startsWith(`${location}/`),
  )
}

const rule: JSONRuleDefinition<{ RuleOptions: []; MessageIds: MessageId }> = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Do not put a mask entry, or an allowRead entry for a hidden credential, in a project or local settings file',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      mask: 'Claude Code drops a "mask" entry of "sandbox.credentials.{{list}}" from this file. Move the entry to user or managed settings.',
      hiddenRead:
        'Claude Code ignores the "sandbox.filesystem.allowRead" entry "{{entry}}" in this file, because the sandbox hides that credential location by default. Move the entry to user or managed settings.',
    },
  },
  create(context) {
    // A managed file keeps the entry. A hidden drop-in is a managed file that Claude Code ignores.
    if (kindOf(context.filename) === 'managed') {
      return {}
    }
    return {
      Document(node) {
        for (const list of LISTS) {
          const entries = valueAt(node, ['sandbox', 'credentials', list])
          if (entries?.type !== 'Array') {
            continue
          }
          for (const { value: entry } of entries.elements) {
            const mode = lastMember(entry, 'mode')?.value
            if (mode?.type === 'String' && mode.value === 'mask') {
              context.report({ node: mode, messageId: 'mask', data: { list } })
            }
          }
        }
        for (const entry of stringEntries(valueAt(node, ['sandbox', 'filesystem', 'allowRead']))) {
          if (isHidden(entry.value)) {
            context.report({ node: entry, messageId: 'hiddenRead', data: { entry: entry.value } })
          }
        }
      },
    }
  },
}

export const target = {
  name,
  language: 'json' as const,
  files: SETTINGS_FILES,
}

export default rule
