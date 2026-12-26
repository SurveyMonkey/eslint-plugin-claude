// An `env` variable that needs feature-flag fetching, next to a variable of the same file that
// turns fetching off (docs/rules/settings-env-needs-feature-flags.md). The names and the off
// values are in `src/data/settings-env.ts`. The rule reads one file at a time.
import type { JSONRuleDefinition } from '@eslint/json'
import {
  FEATURE_FLAG_NEEDING_VARS,
  FEATURE_FLAG_OFF_VARS,
  isEnvOn,
  turnsFetchingOff,
} from '../data/settings-env.ts'
import { docsUrl } from '../docs-url.ts'
import { keyOf, lastMember } from '../marketplace-json.ts'
import { SETTINGS_FILES } from '../permission-listener.ts'
import { isHiddenDropIn, MANAGED_SETTINGS_FILES } from '../settings-files.ts'

const name = 'settings-env-needs-feature-flags' as const

const rule: JSONRuleDefinition<{ RuleOptions: []; MessageIds: 'needsFlags' }> = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Do not set a variable that needs feature-flag fetching where the file turns it off',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      needsFlags:
        '"{{name}}" needs feature-flag fetching, and "{{off}}" in the same "env" block turns that fetching off. "claude --cloud" then cannot upload the repository. Remove one of the two.',
    },
  },
  create(context) {
    if (isHiddenDropIn(context.filename)) {
      return {}
    }
    return {
      Document(node) {
        const env = lastMember(node.body, 'env')?.value
        if (env?.type !== 'Object') {
          return
        }
        // Two keys of one name: the last counts, as in `JSON.parse`. A value that is not a
        // string is for `settings-env-value-format`.
        const stringValue = (member: (typeof env.members)[number], variable: string) =>
          lastMember(env, variable) === member && member.value.type === 'String'
            ? member.value.value
            : undefined
        const offMember = env.members.find((member) => {
          const variable = keyOf(member.name)
          const value = stringValue(member, variable)
          return (
            FEATURE_FLAG_OFF_VARS.has(variable) &&
            value !== undefined &&
            turnsFetchingOff(variable, value)
          )
        })
        if (offMember === undefined) {
          return
        }
        const off = keyOf(offMember.name)
        for (const member of env.members) {
          const variable = keyOf(member.name)
          const value = stringValue(member, variable)
          if (
            FEATURE_FLAG_NEEDING_VARS.includes(variable) &&
            value !== undefined &&
            isEnvOn(value)
          ) {
            context.report({
              node: member.name,
              messageId: 'needsFlags',
              data: { name: variable, off },
            })
          }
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
