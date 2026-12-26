import type { HandlerType } from '../hooks-config.ts'

// The hook event names that Claude Code knows. Source: the hooks reference,
// "Hook lifecycle" (https://code.claude.com/docs/en/hooks#hook-lifecycle),
// checked on Claude Code 2.1.332 on 2026-12-09. Review this list on or before
// 2027-06-09. This date is separate from the `stale_after` date of
// docs/rules-inventory.md. The lists of this file were checked again, and
// the inventory was not. A team
// on a newer release can add a name with the `additionalEvents` option of
// `hooks-event-name-known`. `PreSkillShellCommand`
// requires Claude Code v2.1.332 or later
// (https://code.claude.com/docs/en/hooks#preskillshellcommand). `Interrupt`
// requires v2.1.335 or later (https://code.claude.com/docs/en/hooks#interrupt).
export const HOOK_EVENTS: readonly string[] = [
  'SessionStart',
  'Setup',
  'UserPromptSubmit',
  'UserPromptExpansion',
  'PreSkillShellCommand',
  'PreToolUse',
  'PermissionRequest',
  'PermissionDenied',
  'PostToolUse',
  'PostToolUseFailure',
  'PostToolBatch',
  'Notification',
  'MessageDisplay',
  'SubagentStart',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Stop',
  'StopFailure',
  'Interrupt',
  'TeammateIdle',
  'InstructionsLoaded',
  'ConfigChange',
  'CwdChanged',
  'DirectoryAdded',
  'FileChanged',
  'WorktreeCreate',
  'WorktreeRemove',
  'PreCompact',
  'PostCompact',
  'PreModelSwitch',
  'PostModelSwitch',
  'Elicitation',
  'ElicitationResult',
  'SessionEnd',
]

// The matcher facts per event. Source: the hooks reference, "Matcher patterns"
// (https://code.claude.com/docs/en/hooks#matcher-patterns), checked on 2026-12-09.
// Review this section on or before 2027-06-09.

/** The events that run a hook for every occurrence and ignore a `matcher`. */
export const NO_MATCHER_EVENTS: readonly string[] = [
  'UserPromptSubmit',
  'PostToolBatch',
  'Stop',
  'TeammateIdle',
  'TaskCreated',
  'TaskCompleted',
  'WorktreeCreate',
  'WorktreeRemove',
  'MessageDisplay',
  'CwdChanged',
]

/** The events whose matcher selects a tool name. `PreSkillShellCommand` also matches on a tool, but
 *  only on `Bash` and `PowerShell`, so it is in `MATCHER_VALUES` and not here. */
export const TOOL_EVENTS: readonly string[] = [
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
]

/** The events where Claude Code reads the `if` field of a handler: the tool events and
 *  `PreSkillShellCommand`. Source: the hooks reference, "Common fields", the `if` row
 *  (https://code.claude.com/docs/en/hooks#common-fields), checked on 2026-12-09: "Only evaluated on
 *  `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied`, and
 *  `PreSkillShellCommand`". Review this list on or before 2027-06-09. */
export const IF_EVENTS: readonly string[] = [...TOOL_EVENTS, 'PreSkillShellCommand']

/** The events with a fixed set of matcher values, and the values. */
export const MATCHER_VALUES: ReadonlyMap<string, readonly string[]> = new Map([
  ['SessionStart', ['startup', 'resume', 'clear', 'compact', 'fork']],
  ['Setup', ['init', 'maintenance']],
  ['SessionEnd', ['clear', 'resume', 'logout', 'prompt_input_exit', 'other']],
  [
    'Notification',
    [
      'permission_prompt',
      'idle_prompt',
      'auth_success',
      'auth_storage_failure',
      'elicitation_dialog',
      'elicitation_url_dialog',
      'elicitation_complete',
      'elicitation_response',
      'agent_needs_input',
      'agent_completed',
      'quota_auto_resume_fired',
      'quota_auto_resume_stale',
      'quota_auto_resume_disabled',
      'plugin_notification',
    ],
  ],
  ['PreCompact', ['manual', 'auto']],
  ['PostCompact', ['manual', 'auto']],
  [
    'ConfigChange',
    ['user_settings', 'project_settings', 'local_settings', 'policy_settings', 'skills'],
  ],
  ['DirectoryAdded', ['slash_command', 'register_repo_root']],
  [
    'StopFailure',
    [
      'rate_limit',
      'authentication_failed',
      'oauth_org_not_allowed',
      'account_on_hold',
      'billing_error',
      'invalid_request',
      'model_not_found',
      'server_error',
      'max_output_tokens',
      'cloud_credential_error',
      'unknown',
    ],
  ],
  [
    'InstructionsLoaded',
    ['session_start', 'nested_traversal', 'path_glob_match', 'include', 'compact'],
  ],
  // The matcher table: "`PreSkillShellCommand` | tool that runs the command | `Bash`, `PowerShell`".
  ['PreSkillShellCommand', ['Bash', 'PowerShell']],
  // The matcher table: "`Interrupt` | interrupt source | `user`, `session`, `system`".
  ['Interrupt', ['user', 'session', 'system']],
])

/** A matcher value that Claude Code no longer sends, for each event. The docs list it as removed,
 *  so it is not a value that Claude Code does not know. */
export const REMOVED_MATCHER_VALUES: ReadonlyMap<string, readonly string[]> = new Map([
  ['SessionEnd', ['bypass_permissions_disabled']],
])

/** A matcher value that only a later Claude Code sends, with the first version. Source: the hooks
 *  reference, "Matcher patterns" for `cloud_credential_error` and "Notification" for the three
 *  `quota_auto_resume_*` values and for `auth_storage_failure`. */
export const MATCHER_VALUE_SINCE: readonly {
  event: string
  values: readonly string[]
  version: string
}[] = [
  { event: 'StopFailure', values: ['cloud_credential_error'], version: '2.1.267' },
  {
    event: 'Notification',
    values: ['quota_auto_resume_fired', 'quota_auto_resume_stale', 'quota_auto_resume_disabled'],
    version: '2.1.234',
  },
  { event: 'Notification', values: ['auth_storage_failure'], version: '2.1.288' },
]

/** The events whose matcher is a list of exact values with `|` as the one separator. Every other
 *  event with matcher support also accepts `,`, a space and `-`. */
export const NARROW_MATCHER_EVENTS: readonly string[] = ['FileChanged', 'StopFailure']

// The events that set `CLAUDE_ENV_FILE`. Source: the hooks reference, "Persist environment
// variables" (https://code.claude.com/docs/en/hooks#persist-environment-variables), checked on
// 2026-10-10. Hooks on other events do not have the variable. Review this section on or before 2027-04-10.

/** The events whose hooks get the `CLAUDE_ENV_FILE` environment variable. */
export const ENV_FILE_EVENTS: readonly string[] = [
  'SessionStart',
  'Setup',
  'CwdChanged',
  'FileChanged',
]

// The fields of a hook handler. Source: the hooks reference, "Hook handler fields"
// (https://code.claude.com/docs/en/hooks#hook-handler-fields), checked on 2026-10-10. Review this
// section on or before 2027-04-10.

/** The fields of every handler type. */
export const COMMON_HANDLER_FIELDS: readonly string[] = [
  'type',
  'if',
  'timeout',
  'statusMessage',
  'once',
]

/** The fields of each handler type, beyond the common fields. `onFailure` is on `command`, `http` and
 *  `mcp_tool` hooks. `continueOnBlock` is on `prompt` hooks. */
export const HANDLER_FIELDS: Readonly<Record<HandlerType, readonly string[]>> = {
  command: ['command', 'args', 'async', 'asyncRewake', 'shell', 'onFailure'],
  http: ['url', 'headers', 'allowedEnvVars', 'onFailure'],
  mcp_tool: ['server', 'tool', 'input', 'onFailure'],
  prompt: ['prompt', 'model', 'continueOnBlock'],
  agent: ['prompt', 'model'],
}

// The events that run an agent hook. Source: the hooks reference, "Agent-based hooks"
// (https://code.claude.com/docs/en/hooks#agent-based-hooks), checked on 2026-10-10. Agent hooks run on the
// events that run prompt hooks, except `PermissionRequest`. The list of those events is in "Prompt-based
// hooks" (https://code.claude.com/docs/en/hooks#prompt-based-hooks), which `hooks-handler-type-event-support`
// cites. `PermissionDenied` is also not in this list: Claude Code runs an agent hook there and discards
// its output. Review this section on or before 2027-04-10.

/** The events whose agent hooks Claude Code runs and acts on. */
export const AGENT_HOOK_EVENTS: readonly string[] = [
  'UserPromptSubmit',
  'UserPromptExpansion',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PostToolBatch',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Stop',
  'TeammateIdle',
]

// The events whose hooks can block or decide. Source: the hooks reference, "Exit code 2 behavior per
// event" (https://code.claude.com/docs/en/hooks#exit-code-2-behavior-per-event), the rows that say
// "Yes" under "Can block?", checked on 2026-12-09. `PermissionRequest` says "No" there, because it
// decides through the `decision` object of its JSON output
// (https://code.claude.com/docs/en/hooks#decision-control). A background hook can do none of this.
// Review this section on or before 2027-06-09.

/** The events whose output can block an action or decide it. */
export const BLOCKING_EVENTS: readonly string[] = [
  'PreToolUse',
  'PermissionRequest',
  'UserPromptSubmit',
  'UserPromptExpansion',
  'PreSkillShellCommand',
  'Stop',
  'SubagentStop',
  'TeammateIdle',
  'TaskCreated',
  'TaskCompleted',
  'ConfigChange',
  'PostToolBatch',
  'PreCompact',
  'PreModelSwitch',
  'Elicitation',
  'ElicitationResult',
  'WorktreeCreate',
  'WorktreeRemove',
]

// The output facts that the hooks output rules use. Source: the hooks reference, "Exit code 2 behavior per
// event" (https://code.claude.com/docs/en/hooks#exit-code-2-behavior-per-event), "Block the action when a hook
// fails" (https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails), "Exit code 0"
// (https://code.claude.com/docs/en/hooks#exit-code-0) and the "input" section of each event, checked on
// 2026-10-10. Review this section on or before 2027-04-10.

/** The events in `BLOCKING_EVENTS` where exit code 2 is not the way to block. `PermissionRequest` does not honor
 *  it and decides through JSON. On `WorktreeCreate` and `WorktreeRemove`, any non-zero code acts. */
export const EXIT_CODE_TWO_NOT_THE_WAY: readonly string[] = [
  'PermissionRequest',
  'WorktreeCreate',
  'WorktreeRemove',
]

/** The events where `onFailure: "block"` has no effect, because exit code 2 there sends Claude back to work. */
export const ON_FAILURE_IGNORED: readonly string[] = [
  'Stop',
  'SubagentStop',
  'TaskCompleted',
  'TeammateIdle',
]

/** The events where Claude Code adds the plain-text stdout of a hook to the context of Claude. */
export const PLAIN_STDOUT_EVENTS: readonly string[] = [
  'UserPromptSubmit',
  'UserPromptExpansion',
  'SessionStart',
  'PostModelSwitch',
]

/** The events where Claude Code cuts the plain-text stdout of a hook at the 10,000-character cap and appends a
 *  marker (https://code.claude.com/docs/en/hooks#precompact-output). It does not save that stdout to a file
 *  (https://code.claude.com/docs/en/hooks#json-output: "except for PreCompact stdout"). */
export const CUT_STDOUT_EVENTS: readonly string[] = ['PreCompact']

/** The JSON output that Claude Code discards, for each event whose section of the hooks reference says so. The value
 *  `'all'` means every JSON field. A list names the discarded fields only. Claude Code keeps none of that text, so a
 *  size cap does not apply to it. The sentences, checked on 2026-11-10 (https://code.claude.com/docs/en/hooks):
 *  - PreCompact (#precompact): "Claude Code discards a PreCompact hook's `systemMessage` and `continue` fields."
 *    The reference names no string field of PreCompact JSON that Claude Code adds to
 *    context, so the rule counts the whole object as discarded. Only plain stdout is cut at the cap (#precompact-output).
 *  - PostCompact (#postcompact): "Claude Code discards a PostCompact hook's `systemMessage` and `continue` fields."
 *  - Setup (#setup-decision-control): "On every exit code, Claude Code discards a Setup hook's JSON output fields,
 *    such as `systemMessage`, `continue`, and `hookSpecificOutput.additionalContext`."
 *  - WorktreeRemove (#worktreeremove): "Claude Code discards a WorktreeRemove hook's JSON output fields, such as
 *    `systemMessage` and `continue`."
 *  - InstructionsLoaded (#instructionsloaded): "Claude Code discards their JSON output fields, such as
 *    `systemMessage` and `continue`."
 *  - SessionEnd (#sessionend): "Claude Code discards their JSON output fields, such as `systemMessage`."
 *  - StopFailure (#stopfailure): "Claude Code ignores the hook's output and exit code, apart from `terminalSequence`."
 *  - Interrupt (#interrupt): "Apart from `terminalSequence`, Claude Code ignores the hook's output and exit code."
 *  - Notification (#notification): "Claude Code discards their `systemMessage` and `continue` fields but still emits
 *    `terminalSequence`".
 *  - MessageDisplay (#messagedisplay): "Claude Code acts on `displayContent` from their JSON output and discards
 *    `systemMessage` and `continue`."
 *  - ConfigChange (#configchange): "Claude Code acts on the blocking decision from a ConfigChange hook's JSON output
 *    and discards `systemMessage` and `continue`."
 *  - WorktreeCreate (#worktreecreate): "Claude Code acts on the hook's success and the returned path, and discards
 *    `systemMessage` and `continue`."
 *  - Elicitation (#elicitation): "Claude Code discards `reason`, `systemMessage`, and `continue` from an Elicitation
 *    hook's JSON output, whichever `action` you return."
 *  - ElicitationResult (#elicitationresult): "Claude Code discards `reason`, `systemMessage`, and `continue` from an
 *    ElicitationResult hook's JSON output, whichever `action` you return."
 *
 *  CwdChanged, DirectoryAdded and FileChanged discard only `continue`, which no size cap measures. They are not in
 *  the map. */
export const DISCARDED_JSON_OUTPUT: ReadonlyMap<string, 'all' | readonly string[]> = new Map<
  string,
  'all' | readonly string[]
>([
  ['PreCompact', 'all'],
  ['PostCompact', ['systemMessage', 'continue']],
  ['Setup', 'all'],
  ['WorktreeRemove', 'all'],
  ['InstructionsLoaded', 'all'],
  ['SessionEnd', 'all'],
  ['StopFailure', 'all'],
  ['Interrupt', 'all'],
  ['Notification', ['systemMessage', 'continue']],
  ['MessageDisplay', ['systemMessage', 'continue']],
  ['ConfigChange', ['systemMessage', 'continue']],
  ['WorktreeCreate', ['systemMessage', 'continue']],
  ['Elicitation', ['reason', 'systemMessage', 'continue']],
  ['ElicitationResult', ['reason', 'systemMessage', 'continue']],
])

/** The events whose input has the deprecated field `team_name`. */
export const TEAM_NAME_EVENTS: readonly string[] = ['TaskCreated', 'TaskCompleted', 'TeammateIdle']
