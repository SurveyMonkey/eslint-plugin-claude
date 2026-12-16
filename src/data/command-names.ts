// The command names that Claude Code owns, from the All commands table of
// https://code.claude.com/docs/en/commands#all-commands, checked on Claude
// Code 2.1.296 on 2026-10-10. Review this list on or before 2027-04-10, the
// `stale_after` date of docs/rules/skill-name-shadows-builtin.md. The rows of `ship` and
// `steward` come from the docs snapshot of 0b1afbd (2026-11-23). The rows of `access`,
// `claude-approvals`, `motion` and `whiteboard` come from the docs snapshot of eb4b47d (2026-12-07).
// The rows of `changelog`, `tags` and `eval-builder` come from the docs snapshot of 96cee1a
// (2026-12-14). `changelog` and `tags` need Claude Code v2.1.345 or later.
// The row of `buddy` comes from the docs snapshot of 2026-12-16. It needs Claude Code v2.1.347
// or later, and the docs give it from December 15 through January 3 UTC.
//
// An alias is not in any list of this module. The skills page says that a skill replaces
// the command with its name, but not its aliases (`/review`, `/cost`, `/stats`). `/release-notes`
// is an alias of `/changelog` from v2.1.345, so a client before v2.1.345 is not covered for that name.

/** The built-in commands: each row of the table that is not a skill, a workflow
 *  or an alias. */
export const BUILT_IN_COMMANDS: readonly string[] = [
  'access',
  'add-dir',
  'advisor',
  'agents',
  'artifacts',
  'auto-mode-setup',
  'autocompact',
  'autofix-pr',
  'background',
  'branch',
  'btw',
  'buddy',
  'bug',
  'cd',
  'changelog',
  'chrome',
  'clear',
  'color',
  'compact',
  'config',
  'context',
  'copy',
  'design-login',
  'desktop',
  'diff',
  'effort',
  'exit',
  'export',
  'fast',
  'feedback',
  'focus',
  'fork',
  'goal',
  'heapdump',
  'help',
  'hooks',
  'ide',
  'import',
  'init',
  'insights',
  'install-github-app',
  'install-slack-app',
  'keybindings',
  'list-agents',
  'login',
  'logout',
  'mcp',
  'memory',
  'mobile',
  'model',
  'output-style',
  'passes',
  'permissions',
  'plan',
  'plugin',
  'plugin-authoring',
  'powerup',
  'pr-comments',
  'privacy-settings',
  'radio',
  'rate-limit-options',
  'recap',
  'reload-plugins',
  'reload-skills',
  'remote-control',
  'remote-env',
  'rename',
  'restart',
  'resume',
  'rewind',
  'sandbox',
  'schedule',
  'scroll-speed',
  'security-review',
  'setup-bedrock',
  'setup-vertex',
  'skill-doctor',
  'skills',
  'status',
  'statusline',
  'stickers',
  'stop',
  'subtask',
  'tags',
  'tasks',
  'team-onboarding',
  'teleport',
  'terminal-setup',
  'theme',
  'tui',
  'ultraplan',
  'ultrareview',
  'upgrade',
  'usage',
  'usage-credits',
  'vim',
  'voice',
  'web-setup',
  'workflows',
]

/** The bundled skills: each row of the table that the table marks as a Skill.
 *  Two names are left out on purpose. The skills page describes a project skill
 *  named `verify` as a supported setup: `/verify` records its recipe in
 *  `.claude/skills/verify/SKILL.md`, and Claude Code runs a skill with that
 *  name before each commit. `BUNDLED_SKILLS` of `skill-fields.ts` keeps `verify`,
 *  because it is a valid name for `agent-skills-exist`. The workflow
 *  `deep-research` is not a skill, and the docs do not say what a skill of that
 *  name does. `simplify` is in the list: the table marks it as a Skill. */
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
  'whiteboard',
  'workflow-authoring',
]

/** The folder or file names that Claude Code does not load for a skill or command of yours,
 *  where `/ship` is available. The skills page, "Resolve skills that share a name", lists
 *  them: the bundled `/ship` or `/steward` runs instead. `ship-local` is not a row of the
 *  commands table, so it is in this set only. The rule makes no report for the skill folder
 *  `.claude/skills/steward/`, although the set keeps `steward`, because the ship troubleshooting page says to leave it as it is.
 *  Checked on 2026-11-24. Review this set with `BUNDLED_SKILLS`. */
export const NOT_LOADED_SKILLS: readonly string[] = ['ship', 'ship-local', 'steward']
