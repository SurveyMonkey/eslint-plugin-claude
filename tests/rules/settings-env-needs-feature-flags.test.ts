// The expected values come from the env vars reference
// (https://code.claude.com/docs/en/env-vars#variables). The row of `CCR_FORCE_BUNDLE` requires
// feature-flag fetching. Five variables turn fetching off. The rows of `DISABLE_TELEMETRY` and
// `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` turn it off at any non-empty value, `0` too. The rows
// of the other three say Boolean: `1`, `true`, `yes` and `on` turn them on. The rule reads one
// file at a time. The file globs are in `tests/configs.test.ts`.
import { describe, expect, it } from 'vitest'
import { jsonTester, lintJson, ruleOf } from '../rule-tester.test-support.ts'

const rule = ruleOf('settings-env-needs-feature-flags')

const project = '.claude/settings.json'
const local = '.claude/settings.local.json'
const managed = 'managed-settings.json'
const env = (value: object) => JSON.stringify({ env: value })
const error = { messageId: 'needsFlags' as const }

const BOOLEAN_OFF = ['CLAUDE_CODE_DISABLE_FEATURE_FLAGS', 'DISABLE_GROWTHBOOK', 'DO_NOT_TRACK']
const NON_EMPTY_OFF = ['DISABLE_TELEMETRY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC']

jsonTester.run('settings-env-needs-feature-flags (valid)', rule, {
  valid: [
    // No off variable.
    { code: env({ CCR_FORCE_BUNDLE: '1' }), filename: project },
    { code: env({ CCR_FORCE_BUNDLE: '1', OTHER: '1' }), filename: project },
    // An off variable alone.
    ...[...BOOLEAN_OFF, ...NON_EMPTY_OFF].map((key) => ({
      code: env({ [key]: '1' }),
      filename: project,
    })),
    // A Boolean variable at a value that leaves fetching on.
    ...BOOLEAN_OFF.flatMap((key) =>
      ['0', 'false', 'no', 'off', '', '2', 'x'].map((value) => ({
        code: env({ CCR_FORCE_BUNDLE: '1', [key]: value }),
        filename: project,
      })),
    ),
    // A variable that reads only whether it is set, with no value.
    ...NON_EMPTY_OFF.map((key) => ({
      code: env({ CCR_FORCE_BUNDLE: '1', [key]: '' }),
      filename: project,
    })),
    // A value that is not a string is for `settings-env-value-format`.
    ...[...BOOLEAN_OFF, ...NON_EMPTY_OFF].flatMap((key) =>
      [null, 1, 0, true, ['1']].map((value) => ({
        code: env({ CCR_FORCE_BUNDLE: '1', [key]: value }),
        filename: project,
      })),
    ),
    // `CCR_FORCE_BUNDLE` that is not on, or not a string.
    ...['0', 'false', 'no', 'off', '', '2'].map((value) => ({
      code: env({ CCR_FORCE_BUNDLE: value, DISABLE_TELEMETRY: '1' }),
      filename: project,
    })),
    ...[null, 1, true, ['1']].map((value) => ({
      code: env({ CCR_FORCE_BUNDLE: value, DISABLE_TELEMETRY: '1' }),
      filename: project,
    })),
    // The off variable is in a sibling file: each file is read alone.
    { code: env({ CCR_FORCE_BUNDLE: '1' }), filename: local },
    { code: env({ DISABLE_TELEMETRY: '1' }), filename: local },
    // No `env` block, or a block that is no object.
    { code: '{}', filename: project },
    { code: JSON.stringify({ env: 'CCR_FORCE_BUNDLE' }), filename: project },
    { code: JSON.stringify({ env: ['CCR_FORCE_BUNDLE', 'DISABLE_TELEMETRY'] }), filename: project },
    // The off variable sits outside `env`.
    { code: '{"env": {"CCR_FORCE_BUNDLE": "1"}, "DISABLE_TELEMETRY": "1"}', filename: project },
    // Two keys of one name: the last counts, as in `JSON.parse`.
    {
      code: '{"env": {"CCR_FORCE_BUNDLE": "1", "DISABLE_TELEMETRY": "1", "DISABLE_TELEMETRY": ""}}',
      filename: project,
    },
    {
      code: '{"env": {"CCR_FORCE_BUNDLE": "1", "CCR_FORCE_BUNDLE": "0", "DISABLE_TELEMETRY": "1"}}',
      filename: project,
    },
    // The last `env` block counts, as in `JSON.parse`.
    {
      code: '{"env": {"CCR_FORCE_BUNDLE": "1", "DISABLE_TELEMETRY": "1"}, "env": {}}',
      filename: project,
    },
    // A hidden drop-in is ignored by Claude Code.
    {
      code: env({ CCR_FORCE_BUNDLE: '1', DISABLE_TELEMETRY: '1' }),
      filename: 'managed-settings.d/.10-hidden.json',
    },
  ],
  invalid: [
    ...['1', 'true', 'Yes', 'ON'].flatMap((value) =>
      BOOLEAN_OFF.map((key) => ({
        code: env({ CCR_FORCE_BUNDLE: '1', [key]: value }),
        filename: project,
        errors: [error],
      })),
    ),
    ...['1', '0', 'false', 'no', ' ', 'x'].flatMap((value) =>
      NON_EMPTY_OFF.map((key) => ({
        code: env({ CCR_FORCE_BUNDLE: '1', [key]: value }),
        filename: project,
        errors: [error],
      })),
    ),
    // `CCR_FORCE_BUNDLE` is on at each on word, with any letter case.
    ...['true', 'yes', 'on', 'TRUE', 'Yes', 'ON'].map((value) => ({
      code: env({ CCR_FORCE_BUNDLE: value, DISABLE_TELEMETRY: '1' }),
      filename: project,
      errors: [error],
    })),
    // The last `env` block counts, as in `JSON.parse`.
    {
      code: '{"env": {}, "env": {"CCR_FORCE_BUNDLE": "1", "DISABLE_TELEMETRY": "1"}}',
      filename: project,
      errors: [error],
    },
    // The order of the keys does not matter. The other files get the same check.
    {
      code: env({ DISABLE_TELEMETRY: '1', CCR_FORCE_BUNDLE: 'true' }),
      filename: project,
      errors: [error],
    },
    {
      code: env({ CCR_FORCE_BUNDLE: '1', DISABLE_TELEMETRY: '1' }),
      filename: local,
      errors: [error],
    },
    {
      code: env({ CCR_FORCE_BUNDLE: '1', DISABLE_TELEMETRY: '1' }),
      filename: managed,
      errors: [error],
    },
    {
      code: env({ CCR_FORCE_BUNDLE: '1', DISABLE_TELEMETRY: '1' }),
      filename: 'managed-settings.d/10-a.json',
      errors: [error],
    },
    // The report is on `CCR_FORCE_BUNDLE`, once, with two off variables.
    {
      code: '{\n  "env": {\n    "DO_NOT_TRACK": "1",\n    "CCR_FORCE_BUNDLE": "1",\n    "DISABLE_TELEMETRY": "1"\n  }\n}',
      filename: project,
      errors: [{ messageId: 'needsFlags' as const, line: 4, column: 5 }],
    },
    // The last key of a name counts.
    {
      code: '{"env": {"DISABLE_TELEMETRY": "", "CCR_FORCE_BUNDLE": "0", "DISABLE_TELEMETRY": "1", "CCR_FORCE_BUNDLE": "1"}}',
      filename: project,
      errors: [error],
    },
  ],
})

describe('settings-env-needs-feature-flags: message', () => {
  it('names both variables and the effect', () => {
    const [message] = lintJson(
      'settings-env-needs-feature-flags',
      env({ CCR_FORCE_BUNDLE: '1', DO_NOT_TRACK: '1' }),
      `/repo/${project}`,
    )
    expect(message?.message).toContain('"CCR_FORCE_BUNDLE"')
    expect(message?.message).toContain('"DO_NOT_TRACK"')
    expect(message?.message).toContain('feature-flag fetching')
  })

  it('names the first off variable of the file', () => {
    const [message] = lintJson(
      'settings-env-needs-feature-flags',
      env({ CCR_FORCE_BUNDLE: '1', DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1' }),
      `/repo/${project}`,
    )
    expect(message?.message).toContain('"DISABLE_TELEMETRY"')
    expect(message?.message).not.toContain('"DO_NOT_TRACK"')
  })
})
