// A skill or command named like a built-in command or a bundled skill. The folder of a skill
// and the path of a command file give the name that replaces a command. A `name` field that is
// such a name does not take. A plugin file has a namespace, so the rule skips it.
import { pluginCommand, pluginSkill } from '../plugin-fixture.test-support.ts'
import { markdownTester, ruleOf } from '../rule-tester.test-support.ts'

const inFolder = (folder: string) => `.claude/skills/${folder}/SKILL.md`
const named = (value: string) => `---\nname: ${value}\ndescription: d\n---\n\n# S\n`
const bare = '---\ndescription: d\n---\n\n# S\n'

markdownTester.run('skill-name-shadows-builtin', ruleOf('skill-name-shadows-builtin'), {
  valid: [
    { code: named('deploy'), filename: inFolder('deploy') },
    { code: bare, filename: inFolder('deploy') },
    // `allow` covers a `name` field that does not take.
    { code: named('clear'), filename: inFolder('s'), options: [{ allow: ['clear'] }] },
    // An alias keeps its command. The skills page says a skill replaces the name, not its aliases.
    { code: bare, filename: inFolder('review') },
    { code: bare, filename: inFolder('cost') },
    { code: bare, filename: inFolder('stats') },
    { code: bare, filename: inFolder('update') },
    // The docs describe a project skill named `verify` as a supported setup.
    { code: bare, filename: inFolder('verify') },
    // `/release-notes` is an alias of `/changelog` from v2.1.345, and an alias is not in a list.
    { code: bare, filename: inFolder('release-notes') },
    // A workflow is neither a built-in command nor a bundled skill.
    { code: bare, filename: inFolder('deep-research') },
    // The match is exact.
    { code: named('Clear'), filename: inFolder('s') },
    { code: bare, filename: inFolder('clear-all') },
    // A command in a subfolder has a name with `:`.
    { code: '# C\n', filename: '.claude/commands/ns/clear.md' },
    // The `name` field of a command file is not read.
    { code: named('clear'), filename: '.claude/commands/deploy.md' },
    { code: '# C\n', filename: '.claude/commands/deploy.md' },
    // The option `allow` lists names that the repository means to replace.
    { code: bare, filename: inFolder('clear'), options: [{ allow: ['clear'] }] },
    { code: named('batch'), filename: inFolder('s'), options: [{ allow: ['batch', 'x'] }] },
    { code: '# C\n', filename: '.claude/commands/compact.md', options: [{ allow: ['compact'] }] },
    // The option `allow` covers the names that Claude Code does not load.
    ...['ship', 'ship-local', 'steward'].flatMap((id) => [
      { code: bare, filename: inFolder(id), options: [{ allow: [id] }] },
      { code: '# C\n', filename: `.claude/commands/${id}.md`, options: [{ allow: [id] }] },
      { code: named(id), filename: inFolder('s'), options: [{ allow: [id] }] },
    ]),
    {
      code: named('clear'),
      filename: inFolder('ship-local'),
      options: [{ allow: ['ship-local'] }],
    },
    // Leave `.claude/skills/steward/SKILL.md` as it is: PR Steward and the watch read it as
    // instructions (ship-command-troubleshooting). The rule makes no report for it.
    { code: bare, filename: inFolder('steward') },
    { code: named('steward'), filename: inFolder('steward') },
    { code: named('clear'), filename: inFolder('steward') },
    // The match is exact, and a command in a subfolder has a name with `:`.
    { code: bare, filename: inFolder('Ship') },
    { code: bare, filename: inFolder('ship-it') },
    { code: named('steward-notes'), filename: inFolder('s') },
    { code: named('Steward'), filename: inFolder('s') },
    { code: '# C\n', filename: '.claude/commands/ns/ship.md' },
    // A plugin skill and a plugin command have the namespace `plugin:name`.
    { code: bare, filename: pluginSkill('ship') },
    { code: named('clear'), filename: pluginSkill('clear') },
    { code: bare, filename: pluginSkill('batch') },
    { code: '# C\n', filename: pluginCommand('clear') },
    // Not a skill or command file.
    { code: named('clear'), filename: 'docs/SKILL.md' },
    // The `name` field is not a name.
    { code: '---\nname: 5\n---\n', filename: inFolder('deploy') },
    { code: '---\nname: [clear]\n---\n', filename: inFolder('deploy') },
  ],
  invalid: [
    // A direction control or a zero-width space in the folder shows as its code point.
    {
      code: named('clear'),
      filename: inFolder('x\u202Ey'),
      errors: [{ messageId: 'notTaken', data: { name: 'clear', folder: 'x<U+202E>y' } }],
    },
    {
      code: named('clear'),
      filename: inFolder('x\u200By'),
      errors: [{ messageId: 'notTaken', data: { name: 'clear', folder: 'x<U+200B>y' } }],
    },
    {
      code: named('clear'),
      filename: inFolder('s'),
      errors: [
        {
          // The docs say that the name does not take and the folder name invokes the skill.
          message:
            '`clear` is the name of a command that Claude Code owns, so the field `name` does not take it. The folder name `s` still invokes the skill. Use another name, or add the name to the option `allow`.',
          line: 2,
          column: 7,
          endLine: 2,
          endColumn: 12,
        },
      ],
    },
    // The folder invokes the skill, so the folder name replaces the command.
    {
      code: named('deploy'),
      filename: inFolder('clear'),
      errors: [
        {
          message:
            '`clear` is the name of a built-in command. In a local terminal session, a skill with this name replaces the command, but not its aliases. Rename the skill, or add the name to the option `allow`.',
          line: 1,
          column: 1,
        },
      ],
    },
    // The command `/restart` has the alias `/update`. The alias stays out of the list.
    {
      code: bare,
      filename: inFolder('restart'),
      errors: [{ messageId: 'builtIn', data: { name: 'restart' }, line: 1, column: 1 }],
    },
    // A non-string `name` is the fault of the schema rule, and the folder still gives the name.
    {
      code: '---\nname: 5\n---\n',
      filename: inFolder('clear'),
      errors: [{ messageId: 'builtIn' }],
    },
    {
      code: '---\nname: [clear]\n---\n',
      filename: inFolder('batch'),
      errors: [{ messageId: 'bundled' }],
    },
    // The `name` field and the folder are both names that Claude Code owns.
    {
      code: named('batch'),
      filename: inFolder('clear'),
      errors: [
        { messageId: 'builtIn', data: { name: 'clear' }, line: 1, column: 1 },
        { messageId: 'notTaken', data: { name: 'batch', folder: 'clear' }, line: 2, column: 7 },
      ],
    },
    // The `name` field equals the folder: one report, on the field.
    {
      code: named('clear'),
      filename: inFolder('clear'),
      errors: [{ messageId: 'builtIn', line: 2, column: 7, endLine: 2, endColumn: 12 }],
    },
    {
      code: named('batch'),
      filename: inFolder('s'),
      errors: [
        {
          message:
            '`batch` is the name of a command that Claude Code owns, so the field `name` does not take it. The folder name `s` still invokes the skill. Use another name, or add the name to the option `allow`.',
          line: 2,
          column: 7,
        },
      ],
    },
    // With no `name`, the folder gives the name.
    {
      code: bare,
      filename: inFolder('compact'),
      errors: [{ messageId: 'builtIn', data: { name: 'compact' }, line: 1, column: 1 }],
    },
    {
      code: bare,
      filename: inFolder('code-review'),
      errors: [{ messageId: 'bundled', data: { name: 'code-review' } }],
    },
    // The bundled skills of the 2026-12-07 docs snapshot, and the built-in command `access`.
    ...['motion', 'whiteboard', 'claude-approvals'].map((folder) => ({
      code: bare,
      filename: inFolder(folder),
      errors: [{ messageId: 'bundled' as const, data: { name: folder } }],
    })),
    {
      code: bare,
      filename: inFolder('access'),
      errors: [{ messageId: 'builtIn', data: { name: 'access' } }],
    },
    // The commands table of 2026-12-14: `/changelog` and `/tags` (v2.1.345), and the bundled
    // skills `/eval-builder` and `/simplify`.
    ...['changelog', 'tags'].map((folder) => ({
      code: bare,
      filename: inFolder(folder),
      errors: [{ messageId: 'builtIn' as const, data: { name: folder } }],
    })),
    ...['eval-builder', 'simplify'].map((folder) => ({
      code: bare,
      filename: inFolder(folder),
      errors: [{ messageId: 'bundled' as const, data: { name: folder } }],
    })),
    {
      code: named('simplify'),
      filename: inFolder('s'),
      errors: [{ messageId: 'notTaken', data: { name: 'simplify', folder: 's' } }],
    },
    // An empty `name` gives no second name.
    {
      code: '---\nname: ""\n---\n',
      filename: inFolder('help'),
      errors: [{ messageId: 'builtIn', data: { name: 'help' } }],
    },
    // No frontmatter, and frontmatter that does not parse.
    {
      code: '# S\n',
      filename: inFolder('login'),
      errors: [{ messageId: 'builtIn', data: { name: 'login' } }],
    },
    {
      code: '---\nname: [unclosed\n---\n',
      filename: inFolder('loop'),
      errors: [{ messageId: 'bundled', data: { name: 'loop' } }],
    },
    // Claude Code does not load a skill or command named `ship`, `ship-local` or `steward`.
    // The skill folder `steward` is the exception, and it is in the valid cases.
    ...['ship', 'ship-local'].map((folder) => ({
      code: bare,
      filename: inFolder(folder),
      errors: [{ messageId: 'notLoaded' as const, data: { name: folder }, line: 1, column: 1 }],
    })),
    {
      code: '# C\n',
      filename: '.claude/commands/ship.md',
      errors: [{ messageId: 'notLoaded', data: { name: 'ship' } }],
    },
    ...['steward', 'ship-local'].map((command) => ({
      code: '# C\n',
      filename: `.claude/commands/${command}.md`,
      errors: [{ messageId: 'notLoaded' as const, data: { name: command } }],
    })),
    // A `name` field with one of these names does not take. The folder `s` still invokes the
    // skill (skills.md, How a skill gets its command name).
    ...['ship', 'ship-local', 'steward'].map((field) => ({
      code: named(field),
      filename: inFolder('s'),
      errors: [
        { messageId: 'notTaken' as const, data: { name: field, folder: 's' }, line: 2, column: 7 },
      ],
    })),
    {
      code: named('ship'),
      filename: inFolder('clear'),
      errors: [
        { messageId: 'builtIn', data: { name: 'clear' }, line: 1, column: 1 },
        { messageId: 'notTaken', data: { name: 'ship', folder: 'clear' }, line: 2, column: 7 },
      ],
    },
    // Claude Code does not load a skill in the folder `ship`, so the folder does not invoke it.
    // The `name` field gets no report. A valid case shows the same when `allow` silences the folder.
    ...['clear', 'batch', 'steward'].map((field) => ({
      code: named(field),
      filename: inFolder('ship'),
      errors: [{ messageId: 'notLoaded' as const, data: { name: 'ship' }, line: 1, column: 1 }],
    })),
    // The folder and the `name` field give one report, on the field.
    {
      code: named('ship'),
      filename: inFolder('ship'),
      errors: [{ messageId: 'notLoaded', data: { name: 'ship' }, line: 2, column: 7 }],
    },
    // The text of the message.
    {
      code: '# S\n\nNo frontmatter.\n',
      filename: inFolder('ship'),
      errors: [
        {
          message:
            'Claude Code does not load a skill or command with the name `ship`, where `/ship` is available. The bundled `/ship` or `/steward` runs instead. Rename the skill, or add the name to the option `allow` to silence this report.',
        },
      ],
    },
    // `allow` covers one name only.
    {
      code: bare,
      filename: inFolder('ship-local'),
      options: [{ allow: ['ship'] }],
      errors: [{ messageId: 'notLoaded', data: { name: 'ship-local' } }],
    },
    // A command file takes its name from its path.
    {
      code: '# C\n',
      filename: '.claude/commands/model.md',
      errors: [{ messageId: 'builtIn', data: { name: 'model' } }],
    },
    {
      code: '# C\n',
      filename: '.claude/commands/debug.md',
      errors: [{ messageId: 'bundled', data: { name: 'debug' } }],
    },
    // The `name` field of a command file is not read.
    {
      code: named('deploy'),
      filename: '.claude/commands/usage.md',
      errors: [{ messageId: 'builtIn', data: { name: 'usage' } }],
    },
    // `allow` does not cover another name.
    {
      code: bare,
      filename: inFolder('clear'),
      options: [{ allow: ['compact'] }],
      errors: [{ messageId: 'builtIn' }],
    },
    { code: bare, filename: inFolder('clear'), options: [{}], errors: [{ messageId: 'builtIn' }] },
  ],
})
