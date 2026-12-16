// Twelve events match on a fixed set of values. The sets are in the hooks reference, "Matcher
// patterns" (https://code.claude.com/docs/en/hooks#matcher-patterns).
import { describe, expect, it } from 'vitest'
import { MATCHER_VALUES } from '../../src/data/hook-events.ts'
import {
  command,
  FILES,
  frontmatter,
  hooks,
  jsonIds,
  markdownIds,
  SETTINGS,
  settings,
} from '../hooks.test-support.ts'
import { lintJson } from '../rule-tester.test-support.ts'

const name = 'hooks-matcher-enum'
const ids = (event: string, matcher: unknown, file = FILES.project) =>
  jsonIds(name, settings(hooks(event, [command()], matcher)), file)

describe(`${name}: the value sets`, () => {
  it('holds twelve events', () => {
    expect([...MATCHER_VALUES.keys()].sort()).toEqual([
      'ConfigChange',
      'DirectoryAdded',
      'InstructionsLoaded',
      'Interrupt',
      'Notification',
      'PostCompact',
      'PreCompact',
      'PreSkillShellCommand',
      'SessionEnd',
      'SessionStart',
      'Setup',
      'StopFailure',
    ])
  })

  it('is silent for each documented value of each event', () => {
    for (const [event, values] of MATCHER_VALUES) {
      for (const value of values) {
        expect(ids(event, value), `${event} ${value}`).toEqual([])
      }
      expect(ids(event, values.join('|')), event).toEqual([])
    }
  })

  it('is silent for plugin_notification on Notification', () => {
    expect(ids('Notification', 'plugin_notification')).toEqual([])
  })

  it('is silent for auth_storage_failure on Notification', () => {
    expect(ids('Notification', 'auth_storage_failure')).toEqual([])
  })

  it('reports a value that the event does not send', () => {
    for (const event of MATCHER_VALUES.keys()) {
      expect(ids(event, 'bogus'), event).toEqual(['unknown'])
    }
  })

  it('reports the near miss of a value, and a value of another event', () => {
    expect(ids('SessionStart', 'startUp')).toEqual(['unknown'])
    expect(ids('SessionStart', 'manual')).toEqual(['unknown'])
    expect(ids('PreCompact', 'startup')).toEqual(['unknown'])
  })

  it('reports each unknown segment of a list', () => {
    expect(ids('SessionStart', 'startup|bogus|resume|nope')).toEqual(['unknown', 'unknown'])
    expect(ids('SessionStart', 'startup, bogus')).toEqual(['unknown'])
    expect(ids('SessionStart', 'bogus,startup')).toEqual(['unknown'])
  })

  it('names the segment, the event and the values', () => {
    const [message] = lintJson(
      name,
      settings(hooks('PreCompact', [command()], 'now')),
      FILES.project,
    )
    expect(message?.message).toBe(
      'Claude Code never sends "now" on PreCompact. The values are "manual" and "auto".',
    )
  })

  it('reports at the matcher value', () => {
    const text = '{\n  "hooks": {\n    "Setup": [{"matcher": "x", "hooks": []}]\n  }\n}'
    const found = lintJson(name, text, FILES.project)
    expect(found.map(({ line, column }) => [line, column])).toEqual([[3, 27]])
  })
})

describe(`${name}: what the rule does not read`, () => {
  it('is silent for a match-all matcher', () => {
    for (const matcher of [undefined, '', '*']) {
      expect(ids('SessionStart', matcher), String(matcher)).toEqual([])
    }
  })

  it('is silent for a regular expression that matches a value', () => {
    for (const matcher of ['^start', 'start.*', '(startup|resume)', '^(startup|resume)$', 'up$']) {
      expect(ids('SessionStart', matcher), matcher).toEqual([])
    }
  })

  it('is silent for an empty segment', () => {
    expect(ids('SessionStart', 'startup||resume')).toEqual([])
    expect(ids('SessionStart', 'startup, ,resume')).toEqual([])
  })

  it('is silent for an event without a fixed set, and for an event that is not known', () => {
    for (const event of [
      'PreToolUse',
      'FileChanged',
      'SubagentStart',
      'Elicitation',
      'Bogus',
      'Stop',
    ]) {
      expect(ids(event, 'whatever'), event).toEqual([])
    }
  })

  it('is silent for a matcher that is no string', () => {
    expect(ids('SessionStart', ['bogus'])).toEqual([])
    expect(ids('SessionStart', 7)).toEqual([])
  })

  it('leaves the removed SessionEnd value to hooks-matcher-deprecated-value', () => {
    expect(ids('SessionEnd', 'bypass_permissions_disabled')).toEqual([])
    expect(ids('SessionEnd', 'logout|bypass_permissions_disabled')).toEqual([])
    expect(ids('SessionStart', 'bypass_permissions_disabled')).toEqual(['unknown'])
  })
})

// The hooks reference, "Matcher patterns": "`Interrupt` | interrupt source | `user`, `session`,
// `system`".
describe(`${name}: Interrupt`, () => {
  it('is silent for each source and for a list of sources', () => {
    for (const matcher of ['user', 'session', 'system', 'user|system']) {
      expect(ids('Interrupt', matcher), matcher).toEqual([])
    }
  })

  it('reports a source in the wrong case, and a value that is not a source', () => {
    expect(ids('Interrupt', 'User')).toEqual(['unknown'])
    expect(ids('Interrupt', 'user|System')).toEqual(['unknown'])
    expect(ids('Interrupt', 'esc')).toEqual(['unknown'])
  })
})

// The hooks reference, "Matcher patterns": "`PreSkillShellCommand` | tool that runs the command |
// `Bash`, `PowerShell`". "PreSkillShellCommand" says to use `Bash|PowerShell`.
describe(`${name}: PreSkillShellCommand`, () => {
  it('is silent for Bash, PowerShell and both', () => {
    for (const matcher of ['Bash', 'PowerShell', 'Bash|PowerShell']) {
      expect(ids('PreSkillShellCommand', matcher), matcher).toEqual([])
    }
  })

  it('reports a tool name in the wrong case, and a tool that runs no injected command', () => {
    expect(ids('PreSkillShellCommand', 'bash')).toEqual(['unknown'])
    expect(ids('PreSkillShellCommand', 'Bash|powershell')).toEqual(['unknown'])
    expect(ids('PreSkillShellCommand', 'Edit')).toEqual(['unknown'])
  })

  it('names the two tools', () => {
    const [message] = lintJson(
      name,
      settings(hooks('PreSkillShellCommand', [command()], 'bash')),
      FILES.project,
    )
    expect(message?.message).toBe(
      'Claude Code never sends "bash" on PreSkillShellCommand. The values are "Bash" and "PowerShell".',
    )
  })
})

describe(`${name}: StopFailure`, () => {
  it('accepts only "|" as a separator in the exact set', () => {
    expect(ids('StopFailure', 'rate_limit|server_error')).toEqual([])
    expect(ids('StopFailure', 'rate_limit|bogus')).toEqual(['unknown'])
  })

  it('reports overloaded, which the list of error types does not hold', () => {
    // "StopFailure input": "For an HTTP `529` overloaded response, the value is `server_error`".
    // (https://code.claude.com/docs/en/hooks#stopfailure-input)
    expect(ids('StopFailure', 'overloaded')).toEqual(['unknown'])
    expect(ids('StopFailure', 'server_error|overloaded')).toEqual(['unknown'])
  })

  it('leaves a comma, a space or a hyphen to hooks-matcher-syntax', () => {
    for (const matcher of [
      'rate_limit, server_error',
      'rate_limit,server_error',
      'rate-limit',
      'rate limit',
    ]) {
      expect(ids('StopFailure', matcher), matcher).toEqual([])
    }
  })

  it('reports a regular expression with another character that matches no value', () => {
    expect(ids('StopFailure', 'bogus.*')).toEqual(['noMatch'])
  })

  it('is silent for a regular expression that matches a value', () => {
    expect(ids('StopFailure', 'rate_limit.*')).toEqual([])
  })
})

describe(`${name}: a regular expression`, () => {
  it('reports one that matches no value, and names it', () => {
    expect(ids('SessionStart', '^(startu|resum)$')).toEqual(['noMatch'])
    expect(ids('SessionStart', 'bogus$')).toEqual(['noMatch'])
    const [message] = lintJson(
      name,
      settings(hooks('PreCompact', [command()], '^now$')),
      FILES.project,
    )
    expect(message?.message).toBe(
      'The matcher "^now$" is a regular expression that matches no value that Claude Code sends on PreCompact. The values are "manual" and "auto".',
    )
  })

  it('is silent for the same regular expression with a value that it matches', () => {
    expect(ids('SessionStart', '^(startup|resume)$')).toEqual([])
    expect(ids('SessionStart', 'startup|resume')).toEqual([])
  })

  it('reads the values of each event', () => {
    expect(ids('Interrupt', '^(user|system)$')).toEqual([])
    expect(ids('Interrupt', '^User$')).toEqual(['noMatch'])
    expect(ids('PreSkillShellCommand', '^(Bash|PowerShell)$')).toEqual([])
    expect(ids('PreSkillShellCommand', '^bash$')).toEqual(['noMatch'])
  })

  it('is silent for a regular expression that matches only a removed value', () => {
    // hooks-matcher-deprecated-value reports it, as for the exact form.
    expect(ids('SessionEnd', '^bypass_permissions_disabled$')).toEqual([])
    expect(ids('SessionStart', '^bypass_permissions_disabled$')).toEqual(['noMatch'])
  })

  it('is silent for a regular expression that matches only a value of a later version', () => {
    // hooks-matcher-legacy-version reports it, as for the exact form.
    expect(ids('Notification', '^quota_auto_resume_stale$')).toEqual([])
    expect(ids('StopFailure', '^cloud_credential_error$')).toEqual([])
  })

  it('does not read a value of another event', () => {
    expect(ids('SessionStart', '^manual$')).toEqual(['noMatch'])
    expect(ids('PreCompact', '^startup$')).toEqual(['noMatch'])
  })

  it('leaves a tool name with a specifier to hooks-matcher-syntax', () => {
    expect(ids('PreSkillShellCommand', 'Bash(rm *)')).toEqual([])
    expect(ids('PreSkillShellCommand', 'PowerShell(Get-*)')).toEqual([])
  })

  it('reports a tool name with a specifier on another event, where hooks-matcher-syntax is silent', () => {
    expect(ids('SessionStart', 'Bash(rm *)')).toEqual(['noMatch'])
  })

  it('reports at the matcher value', () => {
    const text = '{\n  "hooks": {\n    "Setup": [{"matcher": "^x$", "hooks": []}]\n  }\n}'
    const found = lintJson(name, text, FILES.project)
    expect(found.map(({ line, column }) => [line, column])).toEqual([[3, 27]])
  })

  it('leaves a regular expression that does not compile to hooks-matcher-syntax', () => {
    for (const matcher of ['(startup', '[', 'start\\']) {
      expect(ids('SessionStart', matcher), matcher).toEqual([])
    }
  })
})

describe(`${name}: the files`, () => {
  it('reads every settings file and the hooks.json of a plugin', () => {
    for (const file of [...SETTINGS, FILES.plugin]) {
      expect(ids('SessionStart', 'bogus', file), file).toEqual(['unknown'])
      expect(ids('SessionStart', 'startup', file), file).toEqual([])
    }
  })

  it('reads the frontmatter of a skill and of a project subagent', () => {
    const yaml = (matcher: string) =>
      frontmatter(
        `SessionStart:\n  - matcher: ${matcher}\n    hooks:\n      - type: command\n        command: c\n`,
      )
    for (const file of [FILES.skill, FILES.agent]) {
      expect(markdownIds(name, yaml('bogus'), file), file).toEqual(['unknown'])
      expect(markdownIds(name, yaml('startup'), file), file).toEqual([])
    }
  })

  it('is silent in a hidden drop-in, and in a hooks.json of a hidden folder', () => {
    expect(ids('SessionStart', 'bogus', FILES.hidden)).toEqual([])
    expect(ids('SessionStart', 'bogus', '/repo/.github/hooks/hooks.json')).toEqual([])
  })
})
