// A matcher form that an older Claude Code reads in another way, or does not know
// (docs/rules/hooks-matcher-legacy-version.md). The option `minVersion` is the oldest version that
// the team supports. Without it, the rule makes no report.
import type { Rule } from 'eslint'
import {
  MATCHER_VALUE_SINCE,
  MATCHER_VALUES,
  NARROW_MATCHER_EVENTS,
  NO_MATCHER_EVENTS,
} from '../data/hook-events.ts'
import { docsUrl } from '../docs-url.ts'
import {
  compileMatcher,
  exactValues,
  groupsOf,
  HOOKS_TARGET,
  hooksListener,
  matchedValues,
} from '../hooks-config.ts'
import { isBelow } from '../min-version.ts'

const name = 'hooks-matcher-legacy-version' as const

/** The first version that exact-matches a hyphenated name. Before it, Claude Code matched the name
 *  as a substring. Source: the Claude Code changelog, v2.1.195. */
const HYPHEN_FIXED = '2.1.195'
/** The first version that reads a comma list. Before it, a comma matcher never fired. Source: the
 *  Claude Code changelog, v2.1.191. */
const COMMA_FIXED = '2.1.191'

interface Options {
  minVersion?: string
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Write the hook matchers so that the oldest supported Claude Code reads them',
      url: docsUrl(name),
    },
    schema: [
      {
        type: 'object',
        properties: {
          minVersion: {
            description:
              'The oldest Claude Code version that the team supports, as major.minor.patch.',
            type: 'string',
            pattern: '^\\d+\\.\\d+\\.\\d+$',
          },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{}],
    messages: {
      hyphen: `Before v${HYPHEN_FIXED}, Claude Code matched the hyphenated name "{{segment}}" as a substring. The option minVersion is {{min}}. Write "^{{segment}}$".`,
      comma: `Before v${COMMA_FIXED}, a hook matcher with a comma never fired. The option minVersion is {{min}}. Separate the values with "|".`,
      value:
        'Claude Code sends "{{segment}}" on {{event}} from v{{version}}. The option minVersion is {{min}}.',
    },
  },
  create(context) {
    const [{ minVersion }] = context.options as [Options]
    if (minVersion === undefined) {
      return {}
    }
    return hooksListener(context, (source) => {
      for (const { event, matcher } of groupsOf(source)) {
        if (matcher === undefined) {
          continue
        }
        const { loc, value } = matcher
        const data = { min: minVersion }
        const narrow = NARROW_MATCHER_EVENTS.includes(event)
        // The events with the narrow set are for `hooks-matcher-syntax`, and the events without matcher
        // support are for `hooks-matcher-unsupported-event`.
        const free = !narrow && !NO_MATCHER_EVENTS.includes(event)
        const wide = exactValues(value, false)
        if (free && wide !== null && value.includes(',') && isBelow(minVersion, COMMA_FIXED)) {
          context.report({ loc, messageId: 'comma', data })
        }
        // An event with a fixed set of values is for `hooks-matcher-enum`.
        if (free && !MATCHER_VALUES.has(event) && isBelow(minVersion, HYPHEN_FIXED)) {
          for (const segment of wide ?? []) {
            if (/\w-\w/.test(segment)) {
              context.report({ loc, messageId: 'hyphen', data: { min: minVersion, segment } })
            }
          }
        }
        // The values of this event that Claude Code at `minVersion` does not send yet.
        const later = MATCHER_VALUE_SINCE.filter(
          (since) => since.event === event && isBelow(minVersion, since.version),
        )
        const segments = exactValues(value, narrow)
        for (const since of later) {
          for (const segment of segments ?? []) {
            if (since.values.includes(segment)) {
              context.report({
                loc,
                messageId: 'value',
                data: { min: minVersion, segment, event, version: since.version },
              })
            }
          }
        }
        // A regular expression counts when each current value that it matches is a later value.
        // The values can come from two versions. It gets one report, for the first version.
        // `hooks-matcher-enum` is silent for it.
        if (segments === null) {
          const matched = matchedValues(event, compileMatcher(value))
          const laterValues = later.flatMap((since) => since.values)
          if (matched.length > 0 && matched.every((known) => laterValues.includes(known))) {
            for (const since of later) {
              const [segment] = matched.filter((known) => since.values.includes(known))
              if (segment !== undefined) {
                context.report({
                  loc,
                  messageId: 'value',
                  data: { min: minVersion, segment, event, version: since.version },
                })
                break
              }
            }
          }
        }
      }
    })
  },
}

export const target = { name, ...HOOKS_TARGET }

export default rule
