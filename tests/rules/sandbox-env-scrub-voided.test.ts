// With `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` on, Claude Code ignores four sandbox keys. It ignores
// `filesystem.disabled`, and a `true` in `allowNestedUserNamespaces`. On Linux and WSL2 it
// ignores the whole `excludedCommands` list. The scrub turns auto-allow off:
// https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-disabled
// https://code.claude.com/docs/en/settings-reference#sandbox-excludedcommands
// https://code.claude.com/docs/en/settings-reference#sandbox-allownestedusernamespaces
// https://code.claude.com/docs/en/settings-reference#sandbox-autoallowbashifsandboxed
// An on value is `1`, `true`, `yes` or `on`, with any letter case. A settings `env` entry sets the
// variable: https://code.claude.com/docs/en/env-vars#variables
// https://code.claude.com/docs/en/env-vars#set-variables-in-settings-files
// In a managed file, Claude Code reads a quoted `"true"` as `true`:
// https://code.claude.com/docs/en/managed-settings#invalid-values-inside-sandbox
import { describe, expect, it } from 'vitest'
import { lintJson } from '../rule-tester.test-support.ts'

const name = 'sandbox-env-scrub-voided'
const PROJECT = '/repo/.claude/settings.json'
const LOCAL = '/repo/.claude/settings.local.json'
const MANAGED = '/repo/managed-settings.json'
const DROP_IN = '/repo/managed-settings.d/10-a.json'
const HIDDEN = '/repo/managed-settings.d/.10-a.json'
const PROJECT_FILES = [PROJECT, LOCAL]
const MANAGED_FILES = [MANAGED, DROP_IN]
const LINUX = [{ platforms: ['linux'] }]

const lint = (code: unknown, file = MANAGED, options: unknown[] = []) =>
  lintJson(name, typeof code === 'string' ? code : JSON.stringify(code), file, options)
const ids = (code: unknown, file = MANAGED, options: unknown[] = []) =>
  lint(code, file, options).map((message) => message.messageId)
const scrubbed = (sandbox: unknown, value: unknown = '1') => ({
  env: { CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: value },
  sandbox,
})

describe(`${name}: a key that the scrub voids`, () => {
  it('reports autoAllowBashIfSandboxed true, in each project and managed file', () => {
    const code = {
      env: { CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' },
      sandbox: { autoAllowBashIfSandboxed: true },
    }
    for (const file of [...PROJECT_FILES, ...MANAGED_FILES]) {
      expect(ids(code, file), file).toEqual(['autoAllow'])
    }
  })

  it('reports filesystem.disabled true, in each managed file', () => {
    for (const file of MANAGED_FILES) {
      expect(ids(scrubbed({ filesystem: { disabled: true } }), file), file).toEqual(['disabled'])
    }
  })

  it('reports allowNestedUserNamespaces true, in each managed file', () => {
    for (const file of MANAGED_FILES) {
      expect(ids(scrubbed({ allowNestedUserNamespaces: true }), file), file).toEqual(['nested'])
    }
  })

  it('reports a non-empty excludedCommands on linux or wsl, in each project and managed file', () => {
    const code = scrubbed({ excludedCommands: ['docker compose *'] })
    for (const platforms of [['linux'], ['wsl'], ['macos', 'wsl']]) {
      for (const file of [...PROJECT_FILES, ...MANAGED_FILES]) {
        expect(ids(code, file, [{ platforms }]), `${file} ${platforms}`).toEqual(['excluded'])
      }
    }
  })

  it('reports each of the four keys once, at the value of the key', () => {
    const text = [
      '{',
      '  "env": { "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1" },',
      '  "sandbox": {',
      '    "autoAllowBashIfSandboxed": true,',
      '    "allowNestedUserNamespaces": true,',
      '    "excludedCommands": ["docker *"],',
      '    "filesystem": { "disabled": true }',
      '  }',
      '}',
    ].join('\n')
    expect(
      lint(text, MANAGED, LINUX).map(({ messageId, line, column, endLine, endColumn }) => [
        messageId,
        line,
        column,
        endLine,
        endColumn,
      ]),
    ).toEqual([
      ['autoAllow', 4, 33, 4, 37],
      ['nested', 5, 34, 5, 38],
      ['excluded', 6, 25, 6, 37],
      ['disabled', 7, 33, 7, 37],
    ])
  })

  it('names the key, the variable and the docs condition in each message', () => {
    const code = scrubbed({
      autoAllowBashIfSandboxed: true,
      allowNestedUserNamespaces: true,
      excludedCommands: ['docker *'],
      filesystem: { disabled: true },
    })
    const messages = Object.fromEntries(
      lint(code, MANAGED, LINUX).map((message) => [message.messageId, message.message]),
    )
    for (const text of Object.values(messages)) {
      expect(text).toContain('`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`')
    }
    expect(messages.autoAllow).toContain('"sandbox.autoAllowBashIfSandboxed"')
    expect(messages.nested).toContain('"sandbox.allowNestedUserNamespaces"')
    expect(messages.excluded).toContain('"sandbox.excludedCommands"')
    expect(messages.excluded).toContain('On Linux and WSL2')
    expect(messages.disabled).toContain('"sandbox.filesystem.disabled"')
  })

  it('reads each on value of the env vars reference, in any casing', () => {
    for (const value of ['1', 'true', 'TRUE', 'yes', 'Yes', 'on', 'ON']) {
      expect(ids(scrubbed({ autoAllowBashIfSandboxed: true }, value)), value).toEqual(['autoAllow'])
    }
  })

  it('reads a quoted true as true in a managed file, as Claude Code does', () => {
    const code = scrubbed({
      autoAllowBashIfSandboxed: 'true',
      allowNestedUserNamespaces: 'true',
      filesystem: { disabled: 'true' },
    })
    expect(ids(code)).toEqual(['autoAllow', 'nested', 'disabled'])
  })
})

describe(`${name}: no scrub, or no key that it voids`, () => {
  const all = {
    autoAllowBashIfSandboxed: true,
    allowNestedUserNamespaces: true,
    excludedCommands: ['docker *'],
    filesystem: { disabled: true },
  }

  it('is silent with no scrub variable, and with no env', () => {
    expect(ids({ sandbox: all }, MANAGED, LINUX)).toEqual([])
    expect(ids({ env: { OTHER: '1' }, sandbox: all }, MANAGED, LINUX)).toEqual([])
    expect(ids({ env: 'x', sandbox: all }, MANAGED, LINUX)).toEqual([])
  })

  it('is silent for an off value, a value that is not an on word, and a value of another type', () => {
    const values = ['0', 'false', 'off', 'no', '', ' 1', '1 ', '2', 'enabled', 1, true, null]
    for (const value of values) {
      expect(ids(scrubbed(all, value), MANAGED, LINUX), String(value)).toEqual([])
    }
  })

  it('is silent when each key is false or unset', () => {
    const off = {
      autoAllowBashIfSandboxed: false,
      allowNestedUserNamespaces: false,
      filesystem: { disabled: false },
    }
    expect(ids(scrubbed(off), MANAGED, LINUX)).toEqual([])
    expect(ids(scrubbed({ enabled: true }), MANAGED, LINUX)).toEqual([])
    expect(ids(scrubbed('x'), MANAGED, LINUX)).toEqual([])
    expect(ids('[1]', MANAGED, LINUX)).toEqual([])
  })

  it('is silent for a quoted "false" and a value of another type', () => {
    const code = scrubbed({
      autoAllowBashIfSandboxed: 'false',
      allowNestedUserNamespaces: 1,
      filesystem: { disabled: 'yes' },
    })
    expect(ids(code)).toEqual([])
  })

  it('reads a quoted true as no Boolean in a project file', () => {
    for (const file of PROJECT_FILES) {
      expect(ids(scrubbed({ autoAllowBashIfSandboxed: 'true' }), file), file).toEqual([])
    }
  })

  it('is silent for excludedCommands with no linux or wsl in platforms', () => {
    const code = scrubbed({ excludedCommands: ['docker *'] })
    expect(ids(code)).toEqual([])
    expect(ids(code, MANAGED, [{}])).toEqual([])
    expect(ids(code, MANAGED, [{ platforms: [] }])).toEqual([])
    expect(ids(code, MANAGED, [{ platforms: ['macos', 'windows-git-bash'] }])).toEqual([])
  })

  it('is silent for an empty excludedCommands, or one with no string entry', () => {
    expect(ids(scrubbed({ excludedCommands: [] }), MANAGED, LINUX)).toEqual([])
    expect(ids(scrubbed({ excludedCommands: [1, null] }), MANAGED, LINUX)).toEqual([])
    expect(ids(scrubbed({ excludedCommands: 'docker *' }), MANAGED, LINUX)).toEqual([])
  })

  it('reads the last of two keys of one name', () => {
    const later =
      '{"env": {"CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1", "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "0"}, "sandbox": {"autoAllowBashIfSandboxed": true}}'
    expect(ids(later)).toEqual([])
    const earlier =
      '{"env": {"CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "0", "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1"}, "sandbox": {"autoAllowBashIfSandboxed": true}}'
    expect(ids(earlier)).toEqual(['autoAllow'])
  })
})

describe(`${name}: a file that Claude Code does not read the key from`, () => {
  it('is silent for disabled and allowNestedUserNamespaces in a project or local file', () => {
    const code = scrubbed({ allowNestedUserNamespaces: true, filesystem: { disabled: true } })
    for (const file of PROJECT_FILES) {
      expect(ids(code, file, LINUX), file).toEqual([])
    }
  })

  it('is silent in a hidden drop-in, which Claude Code ignores', () => {
    const code = scrubbed({
      autoAllowBashIfSandboxed: true,
      allowNestedUserNamespaces: true,
      excludedCommands: ['docker *'],
      filesystem: { disabled: true },
    })
    expect(ids(code, HIDDEN, LINUX)).toEqual([])
  })
})

describe(`${name}: the option platforms`, () => {
  it('refuses an unknown platform, a repeated platform and an unknown option', () => {
    expect(() => lint('{}', MANAGED, [{ platforms: ['plan9'] }])).toThrow('allowed values')
    expect(() => lint('{}', MANAGED, [{ platforms: ['linux', 'linux'] }])).toThrow('duplicate')
    expect(() => lint('{}', MANAGED, [{ platform: ['linux'] }])).toThrow('additional')
  })
})
