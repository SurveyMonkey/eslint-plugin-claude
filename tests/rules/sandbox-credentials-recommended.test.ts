// From Claude Code v2.1.341, the sandbox hides `~/.aws`, `~/.ssh` and other credential locations
// by default. `sandbox.credentials.preset: "none"` turns the list off, from user or managed
// settings only:
// https://code.claude.com/docs/en/sandbox-reference#credentials-hidden-by-default
// https://code.claude.com/docs/en/settings-reference#sandbox-credentials-preset
// https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-denyread
// So the rule reports only for a managed `preset: "none"`, or for a `minVersion` below 2.1.341.
// Most cases below set `minVersion` to 2.1.300. The rule reads the project pair, or one managed
// source, from disk. A `filesystem.denyRead` entry, a `credentials.files` entry and a `Read` deny
// rule all count. The `sandbox` example of the settings reference denies `~/.pgpass` only, so
// with an old `minVersion` it reports both directories. Claude Code drops a `mask` entry and the
// key `filesystem.disabled` from the two project files.
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { repo } from '../agent-settings.test-support.ts'
import { lintJson } from '../rule-tester.test-support.ts'

const name = 'sandbox-credentials-recommended'
const PROJECT = '.claude/settings.json'
const LOCAL = '.claude/settings.local.json'
const MANAGED = 'managed-settings.json'
const DROP_IN = 'managed-settings.d/10-a.json'
const HIDDEN = 'managed-settings.d/.10-a.json'
const OLD = [{ minVersion: '2.1.300' }]

const file = (fields: object) => JSON.stringify(fields)
const ON = { sandbox: { enabled: true } }
const deny = (...paths: string[]) => ({
  sandbox: { enabled: true, filesystem: { denyRead: paths } },
})
const at = (root: string, name_: string, text: string, options: unknown[] = OLD) =>
  lintJson(name, text, path.join(root, name_), options)
const ids = (root: string, name_: string, fields: object | string, options: unknown[] = OLD) =>
  at(root, name_, typeof fields === 'string' ? fields : file(fields), options).map(
    (message) => message.messageId,
  )
const alone = (fields: object | string, name_ = PROJECT, options: unknown[] = OLD) =>
  ids(repo({}), name_, fields, options)
const message = (fields: object, name_ = PROJECT, options: unknown[] = OLD) =>
  at(repo({}), name_, file(fields), options)[0]?.message ?? ''
const preset = (value: unknown, fields: object = {}) => ({
  sandbox: { enabled: true, ...fields, credentials: { preset: value } },
})

describe(`${name}: the locations that the sandbox hides by default`, () => {
  it('is silent with no minVersion, in every kind of file', () => {
    for (const name_ of [PROJECT, LOCAL, MANAGED, DROP_IN]) {
      expect(alone(ON, name_, []), name_).toEqual([])
    }
  })

  it('reports a minVersion below 2.1.341, and is silent from 2.1.341', () => {
    for (const minVersion of ['2.1.300', '2.1.340', '2.0.999', '1.9.400']) {
      expect(alone(ON, PROJECT, [{ minVersion }]), minVersion).toEqual(['open'])
    }
    for (const minVersion of ['2.1.341', '2.1.400', '2.2.0', '3.0.0']) {
      expect(alone(ON, PROJECT, [{ minVersion }]), minVersion).toEqual([])
    }
  })

  it('names the version in the message, and no default deny list claim', () => {
    const text = message(ON, PROJECT, [{ minVersion: '2.1.300' }])
    expect(text).toContain('v2.1.341')
    expect(text).toContain('2.1.300')
    expect(text).not.toContain('default read policy')
  })

  it('reports preset none in a managed file, with no minVersion', () => {
    for (const name_ of [MANAGED, DROP_IN]) {
      expect(alone(preset('none'), name_, []), name_).toEqual(['presetNone'])
    }
    const text = message(preset('none'), MANAGED, [])
    expect(text).toContain('"none"')
    expect(text).toContain('`~/.aws` and `~/.ssh`')
  })

  it('is silent for preset none in a project file, which Claude Code ignores there', () => {
    for (const name_ of [PROJECT, LOCAL]) {
      expect(alone(preset('none'), name_, []), name_).toEqual([])
    }
  })

  it('is silent for preset standard, or a preset that is not the word none', () => {
    for (const value of ['standard', 'None', true, null, ['none']]) {
      expect(alone(preset(value), MANAGED, []), JSON.stringify(value)).toEqual([])
    }
  })

  it('is silent for preset none when the source keeps both directories unreadable', () => {
    const filesystem = { filesystem: { denyRead: ['~/.aws', '~/.ssh'] } }
    expect(alone(preset('none', filesystem), MANAGED, [])).toEqual([])
    const half = { filesystem: { denyRead: ['~/.aws'] } }
    expect(message(preset('none', half), MANAGED, [])).toContain('`~/.ssh`')
    expect(message(preset('none', half), MANAGED, [])).not.toContain('`~/.aws`')
  })

  it('gives one report when a managed preset none meets an old minVersion', () => {
    expect(alone(preset('none'), MANAGED)).toEqual(['presetNone'])
  })

  it('reads the preset of each file of a managed source', () => {
    const none = file({ sandbox: { credentials: { preset: 'none' } } })
    const standard = file({ sandbox: { credentials: { preset: 'standard' } } })
    expect(ids(repo({ [DROP_IN]: none }), MANAGED, ON, [])).toEqual(['presetNone'])
    // A file that sets "standard" can override the "none" of another.
    expect(ids(repo({ [DROP_IN]: standard }), MANAGED, preset('none'), [])).toEqual([])
    // The rule does not read the merge order, so a "standard" in the linted file wins too.
    expect(ids(repo({ [DROP_IN]: none }), MANAGED, preset('standard'), [])).toEqual([])
    // A project file is not part of a managed source.
    expect(ids(repo({ [PROJECT]: none }), MANAGED, ON, [])).toEqual([])
  })
})

describe(`${name}: one file`, () => {
  it('reports the sandbox on with no entry, in every kind of file', () => {
    for (const name_ of [PROJECT, LOCAL, MANAGED, DROP_IN]) {
      expect(alone(ON, name_), name_).toEqual(['open'])
    }
  })

  it('names the missing directories, at the value of enabled', () => {
    const text = '{\n  "sandbox": {\n    "enabled": true\n  }\n}'
    const [report] = lintJson(name, text, '/repo/.claude/settings.json', OLD)
    expect([report?.line, report?.column]).toEqual([3, 16])
    expect(report?.message).toContain('`~/.aws`')
    expect(report?.message).toContain('`~/.ssh`')
  })

  it('names only the directory that is missing', () => {
    expect(message(deny('~/.aws/credentials'))).toContain('`~/.ssh`')
    expect(message(deny('~/.aws/credentials'))).not.toContain('`~/.aws`')
    expect(message(deny('~/.ssh'))).toContain('`~/.aws`')
    expect(message(deny('~/.ssh'))).not.toContain('`~/.ssh`')
  })

  it('reports the sandbox example of the settings reference, for both directories', () => {
    const example = {
      sandbox: {
        enabled: true,
        autoAllowBashIfSandboxed: true,
        excludedCommands: ['docker compose *'],
        filesystem: { allowWrite: ['/tmp/build', '~/.kube'], denyRead: ['~/.pgpass'] },
        network: { allowedDomains: ['github.com', '*.npmjs.org'] },
      },
    }
    expect(message(example)).toContain('`~/.aws` and `~/.ssh`')
    expect(alone(example, PROJECT, [])).toEqual([])
  })

  it('is silent when denyRead names both directories, or a path below them', () => {
    expect(alone(deny('~/.aws', '~/.ssh'))).toEqual([])
    expect(alone(deny('~/.aws/credentials', '~/.ssh/id_ed25519'))).toEqual([])
    expect(alone(deny('~/.aws/', '~/.ssh/**'))).toEqual([])
    expect(alone(deny('/home/me/.aws', '/Users/me/.ssh'))).toEqual([])
  })

  it('is silent when denyRead denies the home directory, as the docs example does', () => {
    for (const entry of ['~/', '~', '~/**', '/Users/me', '/home/me', '/root', '/']) {
      expect(alone(deny(entry)), entry).toEqual([])
    }
  })

  it('is silent when credentials.files denies or masks both directories, in a managed file', () => {
    const files = [
      { path: '~/.aws/credentials', mode: 'deny' },
      { path: '~/.ssh', mode: 'mask' },
    ]
    expect(alone({ sandbox: { enabled: true, credentials: { files } } }, MANAGED)).toEqual([])
  })

  it('does not count a mask entry in a project file, which Claude Code drops', () => {
    const files = [
      { path: '~/.aws', mode: 'mask' },
      { path: '~/.ssh', mode: 'deny' },
    ]
    for (const name_ of [PROJECT, LOCAL]) {
      expect(alone({ sandbox: { enabled: true, credentials: { files } } }, name_), name_).toEqual([
        'open',
      ])
    }
    expect(message({ sandbox: { enabled: true, credentials: { files } } })).toContain('`~/.aws`')
  })

  it('does not count a path that is relative to the project or inside another directory', () => {
    for (const prefix of ['./', '', 'secrets/', '/tmp/', '~/work/']) {
      const text = message(deny(`${prefix}.aws`, `${prefix}.ssh`))
      expect(text, prefix).toContain('`~/.aws` and `~/.ssh`')
    }
    for (const prefix of ['./', '', '/Users/me/', '/']) {
      const permissions = { deny: [`Read(${prefix}.aws/**)`, `Read(${prefix}.ssh)`] }
      expect(message({ ...ON, permissions }), prefix).toContain('`~/.aws` and `~/.ssh`')
    }
  })

  it('counts a Read deny rule with no specifier, which denies every file', () => {
    expect(alone({ ...ON, permissions: { deny: ['Read'] } })).toEqual([])
    expect(alone({ ...ON, permissions: { allow: ['Read'] } })).toEqual(['open'])
  })

  it('counts a Read deny rule that starts with two slashes, and not a path below the home', () => {
    const permissions = { deny: ['Read(//Users/me/.aws/**)', 'Read(//home/me/.ssh)'] }
    expect(alone({ ...ON, permissions })).toEqual([])
    expect(message(deny('/Users/me/work/.aws', '/Users/me/work/.ssh'))).toContain(
      '`~/.aws` and `~/.ssh`',
    )
  })

  it('counts the entries of both lists together', () => {
    const credentials = { files: [{ path: '~/.aws', mode: 'deny' }] }
    expect(
      alone({ sandbox: { enabled: true, credentials, filesystem: { denyRead: ['~/.ssh'] } } }),
    ).toEqual([])
  })

  it('reports an entry that names another directory, or is not a string or a deny rule', () => {
    expect(alone(deny('~/.config', '~/.awsome', '~/.sshd'))).toEqual(['open'])
    expect(alone({ ...ON, permissions: { deny: ['Read(~/.aws/**)', 'Edit(~/.ssh/**)'] } })).toEqual(
      ['open'],
    )
    expect(
      alone({ ...ON, permissions: { allow: ['Read(~/.aws/**)', 'Read(~/.ssh/**)'] } }),
    ).toEqual(['open'])
    expect(alone({ sandbox: { enabled: true, filesystem: { denyRead: [1, null] } } })).toEqual([
      'open',
    ])
    for (const credentials of [
      'x',
      5,
      { files: 'x' },
      { files: { path: '~/.aws', mode: 'deny' } },
    ]) {
      expect(
        alone({ sandbox: { enabled: true, credentials } }),
        JSON.stringify(credentials),
      ).toEqual(['open'])
    }
    const files = [
      { path: '~/.aws', mode: 'allow' },
      { path: '~/.ssh', mode: 'deny' },
      'x',
      { path: 5, mode: 'deny' },
    ]
    const credentials = { files }
    expect(alone({ sandbox: { enabled: true, credentials } })).toEqual(['open'])
    expect(message({ sandbox: { enabled: true, credentials } })).toContain('`~/.aws`')
    expect(message({ sandbox: { enabled: true, credentials } })).not.toContain('`~/.ssh`')
  })

  it('is silent when filesystem isolation is off in a managed file', () => {
    const disabled = (value: unknown) => ({
      sandbox: { enabled: true, filesystem: { disabled: value } },
    })
    expect(alone(disabled(true), MANAGED)).toEqual([])
    expect(alone(disabled('true'), MANAGED)).toEqual([])
    expect(alone(disabled(5), MANAGED)).toEqual(['open'])
    expect(alone(disabled(false), MANAGED)).toEqual(['open'])
    // Claude Code ignores `disabled` in a project file, so the entries stay in force.
    for (const name_ of [PROJECT, LOCAL]) {
      expect(alone(disabled(true), name_), name_).toEqual(['open'])
    }
    // A sibling of the managed source speaks for it.
    const root = repo({ [DROP_IN]: file(disabled(true)) })
    expect(ids(root, MANAGED, ON)).toEqual([])
  })

  it('is silent when reads outside the working directory are blocked', () => {
    expect(alone({ ...ON, permissions: { blockReadsOutsideWorkingDirectories: true } })).toEqual([])
    expect(alone({ ...ON, permissions: { blockReadsOutsideWorkingDirectories: false } })).toEqual([
      'open',
    ])
  })

  it('is silent when the sandbox is off, unset, or not true', () => {
    for (const sandbox of [{ enabled: false }, {}, { enabled: 'true' }, { enabled: null }]) {
      expect(alone({ sandbox }), JSON.stringify(sandbox)).toEqual([])
    }
    expect(alone({})).toEqual([])
    expect(alone('[1]')).toEqual([])
  })

  it('counts a quoted true in a managed file', () => {
    expect(alone({ sandbox: { enabled: 'true' } }, MANAGED)).toEqual(['open'])
  })

  it('is silent in a hidden drop-in', () => {
    expect(alone(ON, HIDDEN)).toEqual([])
  })
})

describe(`${name}: the project pair, on disk`, () => {
  it('reports in the file that enables the sandbox, and not in the other', () => {
    expect(ids(repo({ [LOCAL]: file({}) }), PROJECT, ON)).toEqual(['open'])
    expect(ids(repo({ [PROJECT]: file(ON) }), LOCAL, {})).toEqual([])
  })

  it('is silent when the other file holds the entries or turns the sandbox off', () => {
    const entries = repo({
      [LOCAL]: file({ sandbox: { filesystem: { denyRead: ['~/.aws', '~/.ssh'] } } }),
    })
    expect(ids(entries, PROJECT, ON)).toEqual([])
    const rule = repo({ [LOCAL]: file({ permissions: { deny: ['Read(~/)'] } }) })
    expect(ids(rule, PROJECT, ON)).toEqual([])
    const off = repo({ [LOCAL]: file({ sandbox: { enabled: false } }) })
    expect(ids(off, PROJECT, ON)).toEqual([])
  })

  it('adds the entries of the two files', () => {
    const root = repo({ [LOCAL]: file({ sandbox: { filesystem: { denyRead: ['~/.ssh'] } } }) })
    expect(ids(root, PROJECT, deny('~/.aws'))).toEqual([])
    const half = repo({ [LOCAL]: file({ sandbox: { filesystem: { denyRead: ['~/.config'] } } }) })
    expect(ids(half, PROJECT, deny('~/.aws'))).toEqual(['open'])
  })

  it('does not read a managed file for a project file', () => {
    const root = repo({ [MANAGED]: file(deny('~/')) })
    expect(ids(root, PROJECT, ON)).toEqual(['open'])
  })

  it('is silent when the other file does not read', () => {
    for (const text of ['[1]', '{', '{"sandbox":']) {
      expect(ids(repo({ [LOCAL]: text }), PROJECT, ON), text).toEqual([])
    }
  })
})

describe(`${name}: a managed source, on disk`, () => {
  it('is silent when a file of the source holds the entries', () => {
    const root = repo({ [MANAGED]: file(deny('~/.aws', '~/.ssh')) })
    expect(ids(root, DROP_IN, ON)).toEqual([])
    expect(ids(repo({ [DROP_IN]: file(deny('~/')) }), MANAGED, ON)).toEqual([])
  })

  it('does not read a project file for a managed file', () => {
    const root = repo({ [PROJECT]: file(deny('~/')) })
    expect(ids(root, MANAGED, ON)).toEqual(['open'])
  })

  it('ignores a hidden sibling, and is silent when a sibling does not read', () => {
    const hidden = repo({ 'managed-settings.d/.20-b.json': file(deny('~/')) })
    expect(ids(hidden, DROP_IN, ON)).toEqual(['open'])
    const bad = repo({ 'managed-settings.d/20-b.json': '[1]' })
    expect(ids(bad, DROP_IN, ON)).toEqual([])
  })
})
