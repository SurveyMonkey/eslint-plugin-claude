// A tool-event matcher is case-sensitive. `EndConversation` never matches on `PreToolUse`,
// `PostToolUse` or `PermissionRequest`, and the advisor tool never matches. A `web-fetch` matcher
// on `SubagentStart` or `SubagentStop` never fires outside managed settings
// (docs/rules/hooks-matcher-never-matches.md). The rule reports a value that can never match.
import type { Rule } from 'eslint'
import { TOOL_EVENTS } from '../data/hook-events.ts'
import { TOOL_NAMES } from '../data/tool-names.ts'
import { docsUrl } from '../docs-url.ts'
import { exactValues, groupsOf, HOOKS_TARGET, hooksListener } from '../hooks-config.ts'
import { kindOf } from '../settings-files.ts'

const name = 'hooks-matcher-never-matches' as const

/** The tool that the hooks reference says `PreToolUse`, `PostToolUse` and `PermissionRequest` skip. */
const END_CONVERSATION = 'EndConversation'
const SKIPS_END_CONVERSATION = ['PreToolUse', 'PostToolUse', 'PermissionRequest']

/** The built-in subagent whose `SubagentStart` and `SubagentStop` hooks run only from managed settings. */
const WEB_FETCH = 'web-fetch'
/** The events whose hooks run for `web-fetch` only from managed settings. */
const SUBAGENT_EVENTS = ['SubagentStart', 'SubagentStop']

/** The tool name that `segment` is a case variant of, or undefined. */
function caseVariantOf(segment: string): string | undefined {
  const folded = segment.toLowerCase()
  return TOOL_NAMES.find((tool) => tool.toLowerCase() === folded)
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Use a matcher value that a hook can match',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      caseVariant:
        'Tool names are case-sensitive. The matcher "{{segment}}" matches no tool. Write "{{tool}}".',
      endConversation:
        'Claude Code runs no {{event}} hook for EndConversation, so "{{segment}}" never matches.',
      advisor:
        'The advisor tool has no name that a hook matcher can use, so "{{segment}}" never matches.',
      webFetchSubagent:
        'Claude Code runs a {{event}} hook for the web-fetch subagent only from managed settings, so "web-fetch" never matches here. Use a PreToolUse or PostToolUse hook that matches WebFetch.',
    },
  },
  create(context) {
    return hooksListener(context, (source) => {
      const managed = source.kind === 'settings' && kindOf(context.filename) === 'managed'
      for (const { event, matcher } of groupsOf(source)) {
        if (matcher === undefined) {
          continue
        }
        if (SUBAGENT_EVENTS.includes(event)) {
          // A list of exact values can hold `web-fetch`. The rule does not read a regular expression.
          if (!managed && exactValues(matcher.value, false)?.includes(WEB_FETCH)) {
            context.report({ loc: matcher.loc, messageId: 'webFetchSubagent', data: { event } })
          }
          continue
        }
        if (!TOOL_EVENTS.includes(event)) {
          continue
        }
        // A matcher with another character is a regular expression, and the rule does not read it.
        for (const segment of exactValues(matcher.value, false) ?? []) {
          const loc = matcher.loc
          const tool = caseVariantOf(segment)
          if (tool === END_CONVERSATION && SKIPS_END_CONVERSATION.includes(event)) {
            // A case variant gets this message too: a fix of the case alone still never matches.
            context.report({ loc, messageId: 'endConversation', data: { event, segment } })
          } else if (segment.toLowerCase() === 'advisor') {
            context.report({ loc, messageId: 'advisor', data: { segment } })
          } else if (tool !== undefined && tool !== segment) {
            context.report({ loc, messageId: 'caseVariant', data: { segment, tool } })
          }
        }
      }
    })
  },
}

export const target = { name, ...HOOKS_TARGET }

export default rule
