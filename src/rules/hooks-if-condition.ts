// The `if` field of a hook handler holds one permission rule, and Claude Code evaluates it on tool
// events and `PreSkillShellCommand` only (docs/rules/hooks-if-condition.md). The rule uses the parser
// of `src/permission-rule.ts`, the one parser of the permission rule grammar. The tool of the rule must
// be one that the matcher of the group selects, and on `PreSkillShellCommand` one that runs an
// injected command. The rule reports a pattern in parentheses on a known tool that the hooks guide
// does not list for a pattern.
// `hooks-config-schema` reports an `if` that is not a string.
import type { Rule } from 'eslint'
import { HOOK_EVENTS, IF_EVENTS, MATCHER_VALUES } from '../data/hook-events.ts'
import { isFullMcpName, MCP_PREFIX, TOOL_NAMES } from '../data/tool-names.ts'
import { docsUrl } from '../docs-url.ts'
import {
  exactValues,
  HOOKS_TARGET,
  handlersOf,
  hooksListener,
  memberOf,
  quotedList,
} from '../hooks-config.ts'
import { type ParseFailureReason, parsePermissionRule } from '../permission-rule.ts'

const name = 'hooks-if-condition' as const

/** The tools that take a pattern in parentheses in `if`, from the list of the hooks guide, "Filter by
 *  tool name and arguments with the `if` field". A pattern names one tool. "For other tools, use the
 *  tool's full name alone and check the input in your script." */
const PATTERN_TOOLS: readonly string[] = [
  'Bash',
  'PowerShell',
  'Monitor',
  'Read',
  'Edit',
  'Write',
  'NotebookEdit',
  'Grep',
  'Glob',
]

/** The tools whose call a `Bash` rule matches on a tool event. A matcher that includes Monitor gives
 *  the hook the Monitor call, and an `if` that names Bash still runs. A `Bash` matcher gives the hook a
 *  Bash call, so an `if` that names Monitor does not run (hooks reference, "Match Monitor commands").
 *  The docs state the case of a matcher that includes Monitor for `PreToolUse` and `PermissionRequest`
 *  only. The rule reads a `Bash` rule this way on every tool event. */
const BASH_RULE_TOOLS: readonly string[] = ['Bash', 'Monitor']

/** What follows the end of the first rule: `&&`, `||` or a comma, then what looks like another rule. That
 *  is a name, then a parenthesis, the end of the text or another operator. */
const AFTER_RULE = /^\s*(&&|\|\||,)\s*[A-Za-z_][\w-]*\s*(?:\(|$|&&|\|\||,)/
/** An operator in the tool part, such as `Bash && Edit`. */
const OPERATOR_IN_TOOL = /&&|\|\||,/

const parseMessages: Record<ParseFailureReason, string> = {
  emptyTool: 'The "if" field is not a permission rule: it has no tool name.',
  unbalanced: 'The "if" field is not a permission rule: it has unbalanced parentheses.',
  trailingText: 'The "if" field is not a permission rule: it has text after the final parenthesis.',
  nulByte: 'The "if" field is not a permission rule: it holds a NUL byte.',
}

/** The operator that joins two rules in `text`, or undefined. The check reads the raw text, because
 *  the parser reads `Bash(a) && Edit(b)` as one rule for `Bash`. It ends the first rule at the `)`
 *  that closes the first `(`. A parenthesis inside a specifier opens and closes in pairs, so it does not end the
 *  rule early. */
function operatorOf(text: string): string | undefined {
  const open = text.indexOf('(')
  const inTool = OPERATOR_IN_TOOL.exec(open === -1 ? text : text.slice(0, open))?.[0]
  if (inTool !== undefined || open === -1) {
    return inTool
  }
  let depth = 0
  for (let index = open; index < text.length; index++) {
    depth += text[index] === '(' ? 1 : text[index] === ')' ? -1 : 0
    if (depth === 0) {
      return AFTER_RULE.exec(text.slice(index + 1))?.[1]
    }
  }
  return undefined
}

/** True when the matcher selects one of `tools`, or when the rule cannot tell. A case variant
 *  counts as a selection, because `hooks-matcher-never-matches` reports it. */
function selects(matcher: string, tools: readonly string[]): boolean {
  if (matcher === '' || matcher === '*') {
    return true
  }
  const values = exactValues(matcher, false)
  if (values !== null) {
    const folded = tools.map((tool) => tool.toLowerCase())
    return values.some((value) => folded.includes(value.toLowerCase()))
  }
  try {
    const pattern = new RegExp(matcher)
    return tools.some((tool) => pattern.test(tool))
  } catch {
    // `hooks-matcher-syntax` reports a pattern that does not compile.
    return true
  }
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Write the if field of a hook as one permission rule on an event that reads it',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      event:
        'The "if" field works on tool events and PreSkillShellCommand only. On {{event}} the hook never runs.',
      multiple:
        'The "if" field holds one permission rule. Use one handler for each rule, not "{{operator}}".',
      toolNotMatched:
        'The matcher "{{matcher}}" never selects the tool "{{tool}}" of this "if" rule, so the hook never runs.',
      patternTool:
        'The hooks guide does not list "{{tool}}" among the tools that take a pattern in "if". It says: "For other tools, use the tool\'s full name alone and check the input in your script."',
      eventTool:
        'Claude Code sends only {{tools}} on {{event}}. The "if" rule for "{{tool}}" never matches, so the hook never runs.',
      ...parseMessages,
    },
  },
  create(context) {
    return hooksListener(context, (source) => {
      for (const { event, matcher, handler } of handlersOf(source)) {
        const node = memberOf(handler, 'if')?.value
        // `hooks-config-schema` reports an `if` that is not a string.
        if (node?.kind !== 'string' || !HOOK_EVENTS.includes(event)) {
          continue
        }
        const { loc, value } = node
        // The docs do not say what an empty string does, on any event.
        if (value === '') {
          continue
        }
        if (!IF_EVENTS.includes(event)) {
          context.report({ loc, messageId: 'event', data: { event } })
          continue
        }
        const operator = operatorOf(value)
        if (operator !== undefined) {
          context.report({ loc, messageId: 'multiple', data: { operator } })
          continue
        }
        const parsed = parsePermissionRule(value)
        if (!parsed.ok) {
          context.report({ loc, messageId: parsed.reason })
          continue
        }
        const { tool } = parsed
        // A built-in tool, or a full MCP tool name. `mcp__server` is the rule of a whole server.
        const known = TOOL_NAMES.includes(tool) || (isFullMcpName(tool) && !tool.includes('*'))
        // Of the events that read `if`, only `PreSkillShellCommand` has a fixed set of matcher values:
        // the tools that run an injected command. A rule for another tool never matches there. An MCP
        // rule of any form, such as `mcp__memory` or `mcp__memory__*`, names no such tool.
        const sent = MATCHER_VALUES.get(event)
        if (sent !== undefined && !sent.includes(tool) && (known || tool.startsWith(MCP_PREFIX))) {
          context.report({
            loc,
            messageId: 'eventTool',
            data: { tools: quotedList(sent), event, tool },
          })
          continue
        }
        if (!known) {
          continue
        }
        if (matcher !== undefined) {
          // No Monitor call reaches a `PreSkillShellCommand` hook, so a `Bash` rule there covers Bash only.
          const tools = sent === undefined && tool === 'Bash' ? BASH_RULE_TOOLS : [tool]
          if (!selects(matcher, tools)) {
            context.report({ loc, messageId: 'toolNotMatched', data: { matcher, tool } })
            continue
          }
        }
        if (parsed.specifier !== null && !PATTERN_TOOLS.includes(tool)) {
          context.report({ loc, messageId: 'patternTool', data: { tool } })
        }
      }
    })
  },
}

export const target = { name, ...HOOKS_TARGET }

export default rule
