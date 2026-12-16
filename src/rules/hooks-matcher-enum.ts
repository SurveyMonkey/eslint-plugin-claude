// Twelve events match on a fixed set of values, such as the source of a session or the trigger of a
// compaction (docs/rules/hooks-matcher-enum.md). A matcher value outside the set never matches.
// A regular expression that matches no value of the set never matches either.
import type { Rule } from 'eslint'
import {
  MATCHER_VALUES,
  NARROW_MATCHER_EVENTS,
  REMOVED_MATCHER_VALUES,
} from '../data/hook-events.ts'
import { docsUrl } from '../docs-url.ts'
import {
  compileMatcher,
  exactValues,
  groupsOf,
  HOOKS_TARGET,
  hooksListener,
  isToolSpec,
  quotedList,
} from '../hooks-config.ts'

const name = 'hooks-matcher-enum' as const

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Use a matcher value that the hook event sends',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      unknown: 'Claude Code never sends "{{segment}}" on {{event}}. The values are {{values}}.',
      noMatch:
        'The matcher "{{matcher}}" is a regular expression that matches no value that Claude Code sends on {{event}}. The values are {{values}}.',
    },
  },
  create(context) {
    return hooksListener(context, (source) => {
      for (const { event, matcher } of groupsOf(source)) {
        const known = MATCHER_VALUES.get(event)
        if (matcher === undefined || known === undefined) {
          continue
        }
        const narrow = NARROW_MATCHER_EVENTS.includes(event)
        const segments = exactValues(matcher.value, narrow)
        const removed = REMOVED_MATCHER_VALUES.get(event) ?? []
        // A matcher with another character is a regular expression. `*` means match-all. It
        // does not compile, so it gets no report here. Keep it that way.
        if (segments === null) {
          const expression = compileMatcher(matcher.value)
          // `hooks-matcher-syntax` owns a wrong separator on a narrow event, and a tool name with
          // a specifier. Each fault gets one report. The rule reads the values after the fix.
          const owned =
            (narrow && exactValues(matcher.value, false) !== null) ||
            (event === 'PreSkillShellCommand' && isToolSpec(matcher.value))
          if (
            expression !== undefined &&
            !owned &&
            ![...known, ...removed].some((value) => expression.test(value))
          ) {
            context.report({
              loc: matcher.loc,
              messageId: 'noMatch',
              data: { matcher: matcher.value, event, values: quotedList(known) },
            })
          }
        }
        for (const segment of segments ?? []) {
          if (!known.includes(segment) && !removed.includes(segment)) {
            context.report({
              loc: matcher.loc,
              messageId: 'unknown',
              data: { segment, event, values: quotedList(known) },
            })
          }
        }
      }
    })
  },
}

export const target = { name, ...HOOKS_TARGET }

export default rule
