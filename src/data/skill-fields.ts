// The frontmatter fields of a skill. Source: the Frontmatter reference table,
// https://code.claude.com/docs/en/skills#frontmatter-reference, checked on
// Claude Code 2.1.286. Review this list on or before 2027-03-30, the
// `stale_after` date of docs/rules/skill-frontmatter-schema.md.

/** Every field that a `SKILL.md` accepts. */
export const SKILL_FIELDS = [
  'name',
  'description',
  'when_to_use',
  'argument-hint',
  'arguments',
  'disable-model-invocation',
  'user-invocable',
  'allowed-tools',
  'disallowed-tools',
  'model',
  'effort',
  'context',
  'agent',
  'background',
  'hooks',
  'paths',
  'shell',
  'metadata',
  'license',
  'compatibility',
] as const

/** The fields that a command file does not accept. */
export const COMMAND_EXCLUDED: readonly string[] = ['name', 'paths']

/** The fields that hold a Boolean and that exist before v2.1.218. Claude Code
 *  reads `yes`, `no`, `on`, `off`, `1` and `0` in them from v2.1.218. The field
 *  `background` is not here, because it needs v2.1.218 itself. */
export const SKILL_BOOLEAN_FIELDS: readonly string[] = [
  'disable-model-invocation',
  'user-invocable',
]

/** The bundled skills: the rows of the commands reference that it marks as a skill
 *  (https://code.claude.com/docs/en/commands#all-commands), checked on Claude Code 2.1.296 on
 *  2026-10-10. The rows of `ship` and `steward` come from the docs snapshot of 0b1afbd
 *  (2026-11-23). The rows of `claude-approvals`, `motion` and `whiteboard` come from the docs
 *  snapshot of eb4b47d (2026-12-07). The row of `eval-builder` comes from the docs snapshot of 96cee1a
 *  (2026-12-14). `verify` is here and not in `BUNDLED_SKILLS` of `command-names.ts`. A session can lack some of them, such as `claude-in-chrome` and `workflow-authoring`, so the
 *  list is a set of valid names, not of available ones.
 *  A bundled skill has no file on disk, so `agent-skills-exist` cannot find it there.
 *  A project can define a skill of the same name, and then the rule finds that file.
 *  Review it on or before the `stale_after` date of
 *  docs/rules/settings-skilloverrides-unknown-skill.md and docs/rules/agent-skills-exist.md. */
export const BUNDLED_SKILLS: readonly string[] = [
  'artifact-capabilities',
  'artifact-diagramming',
  'batch',
  'claude-api',
  'claude-approvals',
  'claude-in-chrome',
  'code-review',
  'dataviz',
  'debug',
  'design',
  'design-sync',
  'doctor',
  'eval-builder',
  'fewer-permission-prompts',
  'loop',
  'motion',
  'run',
  'run-skill-generator',
  'ship',
  'simplify',
  'slides',
  'steward',
  'update-config',
  'verify',
  'whiteboard',
  'workflow-authoring',
]
