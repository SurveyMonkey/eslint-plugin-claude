// With `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` on, Claude Code ignores four sandbox keys
// (docs/rules/sandbox-env-scrub-voided.md):
//   - It ignores `filesystem.disabled`.
//   - On Linux and WSL2, it ignores the whole `excludedCommands` list. The option `platforms`
//     turns this part on, as in `sandbox-platform-limits`.
//   - It ignores a `true` in `allowNestedUserNamespaces` from every source.
//   - The scrub turns auto-allow off, so a `true` in `autoAllowBashIfSandboxed` does not remove
//     the permission prompt.
// A settings `env` entry sets the variable. An on value is `1`, `true`, `yes` or `on`, with any
// letter case. The rule reads the variable and the keys in one file. A project or local file
// cannot set `filesystem.disabled`. It cannot set a `true` in `allowNestedUserNamespaces` either.
// So the rule reads those two keys in the managed files only. `settings-key-scope` reports them
// in a project file.
import type { JSONRuleDefinition } from '@eslint/json'
import { PLATFORMS } from '../data/platforms.ts'
import { isEnvOn } from '../data/settings-env.ts'
import { docsUrl } from '../docs-url.ts'
import type { DocumentNode } from '../marketplace-json.ts'
import { SETTINGS_FILES } from '../permission-listener.ts'
import { isOn, stringEntries, valueAt } from '../permission-sandbox.ts'
import { isHiddenDropIn, kindOf, MANAGED_SETTINGS_FILES } from '../settings-files.ts'

const name = 'sandbox-env-scrub-voided' as const

type MessageId = 'disabled' | 'excluded' | 'nested' | 'autoAllow'

const LINUX_LIKE = ['linux', 'wsl']

/** True when the `env` block of `document` sets `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` to an on
 *  value. `sandbox-filesystem-disabled-conflict` reads it too: Claude Code then ignores
 *  `disabled`, so that rule has no fault to report. */
export function scrubIsOn(document: DocumentNode): boolean {
  const value = valueAt(document, ['env', 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB'])
  return value?.type === 'String' && isEnvOn(value.value)
}

const rule: JSONRuleDefinition<{ RuleOptions: [{ platforms?: string[] }]; MessageIds: MessageId }> =
  {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Do not set a sandbox key that Claude Code ignores while CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is on',
        url: docsUrl(name),
      },
      schema: [
        {
          type: 'object',
          properties: {
            platforms: {
              description: 'The platforms where the team runs Claude Code.',
              type: 'array',
              items: { enum: PLATFORMS },
              uniqueItems: true,
            },
          },
          additionalProperties: false,
        },
      ],
      defaultOptions: [{}],
      messages: {
        disabled:
          'Claude Code ignores "sandbox.filesystem.disabled" while `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` is on in "env", so filesystem isolation stays on. Remove "disabled", or remove the variable.',
        excluded:
          'On Linux and WSL2, Claude Code ignores the whole "sandbox.excludedCommands" list while `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` is on in "env". Remove the list, or remove the variable.',
        nested:
          'Claude Code ignores a `true` in "sandbox.allowNestedUserNamespaces" while `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` is on in "env". Remove the key, or remove the variable.',
        autoAllow:
          '`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` in "env" turns auto-allow off, so a `true` in "sandbox.autoAllowBashIfSandboxed" does not remove the permission prompt. Remove the key, or remove the variable.',
      },
    },
    create(context) {
      if (isHiddenDropIn(context.filename)) {
        return {}
      }
      const [{ platforms }] = context.options
      const linux = platforms?.some((entry) => LINUX_LIKE.includes(entry)) === true
      const isManaged = kindOf(context.filename) === 'managed'
      return {
        Document(node) {
          if (!scrubIsOn(node)) {
            return
          }
          const auto = valueAt(node, ['sandbox', 'autoAllowBashIfSandboxed'])
          if (auto !== undefined && isOn(auto, isManaged)) {
            context.report({ node: auto, messageId: 'autoAllow' })
          }
          const excluded = valueAt(node, ['sandbox', 'excludedCommands'])
          if (linux && excluded !== undefined && stringEntries(excluded).length > 0) {
            context.report({ node: excluded, messageId: 'excluded' })
          }
          if (!isManaged) {
            return
          }
          const nested = valueAt(node, ['sandbox', 'allowNestedUserNamespaces'])
          if (nested !== undefined && isOn(nested, true)) {
            context.report({ node: nested, messageId: 'nested' })
          }
          const disabled = valueAt(node, ['sandbox', 'filesystem', 'disabled'])
          if (disabled !== undefined && isOn(disabled, true)) {
            context.report({ node: disabled, messageId: 'disabled' })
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
