// Claude Code drops a `mode: "mask"` entry of `sandbox.credentials.files` and `envVars` from the
// project file `.claude/settings.json` and the local file `.claude/settings.local.json`:
// https://code.claude.com/docs/en/settings-reference#sandbox-credentials-files
// https://code.claude.com/docs/en/settings-reference#sandbox-credentials-envvars
// In the same two files, Claude Code ignores an `allowRead` entry for a credential location that
// the sandbox hides by default, or for a path inside one:
// https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-allowread
// https://code.claude.com/docs/en/sandbox-reference#credentials-hidden-by-default
// The scope of a key is for `settings-key-scope`, which reports `sandbox.bwrapPath` and the other
// keys of the settings index. This rule reads the value of `mode`, which that rule cannot see.
import { describe, expect, it } from 'vitest'
import { lintJson } from '../rule-tester.test-support.ts'

const name = 'sandbox-scope'
const PROJECT = '/repo/.claude/settings.json'
const LOCAL = '/repo/.claude/settings.local.json'
const NESTED = '/repo/packages/a/.claude/settings.json'
const MANAGED = '/repo/managed-settings.json'
const DROP_IN = '/repo/managed-settings.d/10-a.json'
const HIDDEN = '/repo/managed-settings.d/.10-a.json'
const PROJECT_FILES = [PROJECT, LOCAL, NESTED]
const MANAGED_FILES = [MANAGED, DROP_IN]

const lint = (code: unknown, file = PROJECT) =>
  lintJson(name, typeof code === 'string' ? code : JSON.stringify(code), file)
const ids = (code: unknown, file = PROJECT) => lint(code, file).map((message) => message.messageId)
const FILE = { path: '~/.config/gh/hosts.yml', mode: 'mask' }
const VAR = { name: 'GITHUB_TOKEN', mode: 'mask', injectHosts: ['api.github.com'] }
const credentials = (fields: object) => ({ sandbox: { credentials: fields } })

describe(`${name}: a mask entry in a repository file`, () => {
  it('reports a file entry and a variable entry, in each project and local file', () => {
    for (const file of PROJECT_FILES) {
      expect(ids(credentials({ files: [FILE] }), file), file).toEqual(['mask'])
      expect(ids(credentials({ envVars: [VAR] }), file), file).toEqual(['mask'])
    }
  })

  it('reports each mask entry, and no deny entry', () => {
    const code = credentials({
      files: [{ path: '~/.aws', mode: 'deny' }, FILE, FILE],
      envVars: [VAR, { name: 'NPM_TOKEN', mode: 'deny' }],
    })
    expect(ids(code)).toEqual(['mask', 'mask', 'mask'])
  })

  it('names the list in the message', () => {
    const [file] = lint(credentials({ files: [FILE] }))
    expect(file?.message).toContain('"sandbox.credentials.files"')
    const [variable] = lint(credentials({ envVars: [VAR] }))
    expect(variable?.message).toContain('"sandbox.credentials.envVars"')
  })

  it('reports the value of mode, at its line and column', () => {
    const text =
      '{\n  "sandbox": {\n    "credentials": {\n      "files": [\n        { "path": "~/x", "mode": "mask" }\n      ]\n    }\n  }\n}'
    expect(
      lint(text).map(({ line, column, endLine, endColumn }) => [line, column, endLine, endColumn]),
    ).toEqual([[5, 34, 5, 40]])
  })

  it('reads the last of two keys of one name', () => {
    const first = '{"sandbox": {"credentials": {"files": [{"mode": "mask", "mode": "deny"}]}}}'
    expect(ids(first)).toEqual([])
    const second = '{"sandbox": {"credentials": {"files": [{"mode": "deny", "mode": "mask"}]}}}'
    expect(ids(second)).toEqual(['mask'])
    expect(
      ids('{"sandbox": {"credentials": {"files": [{"mode": "mask"}]}}, "sandbox": {}}'),
    ).toEqual([])
  })

  it('is silent when a value has another type, or mode is not the word mask', () => {
    expect(ids({ sandbox: 'x' })).toEqual([])
    expect(ids({ sandbox: { credentials: 'x' } })).toEqual([])
    expect(ids(credentials({ files: FILE, envVars: 'x' }))).toEqual([])
    expect(ids(credentials({ files: [1, null, 'mask', ['mask'], { mode: ['mask'] }] }))).toEqual([])
    expect(
      ids(credentials({ files: [{ mode: 'Mask' }, { mode: 'deny' }, { path: 'x' }] })),
    ).toEqual([])
    expect(ids('[1]')).toEqual([])
  })
})

describe(`${name}: a file that keeps the entry`, () => {
  it('is silent in each managed file', () => {
    for (const file of MANAGED_FILES) {
      expect(ids(credentials({ files: [FILE], envVars: [VAR] }), file), file).toEqual([])
    }
  })

  it('is silent in a hidden drop-in', () => {
    expect(ids(credentials({ files: [FILE] }), HIDDEN)).toEqual([])
  })
})

describe(`${name}: the scope of a key is for settings-key-scope`, () => {
  it('is silent for each key that the settings index gives a narrow scope', () => {
    const code = {
      sandbox: {
        bwrapPath: '/opt/bwrap',
        socatPath: '/opt/socat',
        allowAppleEvents: true,
        allowNestedUserNamespaces: true,
        ripgrep: { command: 'rg' },
        filesystem: { allowManagedReadPathsOnly: true, disabled: true },
        network: { allowManagedDomainsOnly: true, strictAllowlist: true, tlsTerminate: {} },
        credentials: { allowPlaintextInject: true, awsPairs: [], sigv4: {}, preset: 'none' },
      },
    }
    for (const file of PROJECT_FILES) {
      expect(ids(code, file), file).toEqual([])
    }
  })
})

const allowRead = (...entries: unknown[]) => ({ sandbox: { filesystem: { allowRead: entries } } })

describe(`${name}: an allowRead entry for a location hidden by default`, () => {
  it('reports each hidden location of the docs list, in each project and local file', () => {
    const hidden = [
      '~/.ssh',
      '~/.aws',
      '~/.config/gcloud',
      '~/.azure',
      '~/.okta',
      '~/.vault-token',
      '~/.terraform.d/credentials.tfrc.json',
      '~/.terraformrc',
      '~/.gnupg',
    ]
    for (const file of PROJECT_FILES) {
      for (const entry of hidden) {
        expect(ids(allowRead(entry), file), `${file} ${entry}`).toEqual(['hiddenRead'])
      }
    }
  })

  it('reports a path inside a hidden location, and the forms of the home directory', () => {
    for (const entry of [
      '~/.aws/credentials',
      '~/.aws/',
      '~/.aws/**',
      '~/.ssh/id_ed25519',
      '~/.ssh/config',
      '~/.ssh/*',
      '~/.gnupg/private-keys-v1.d',
      '/Users/me/.aws',
      '/home/me/.ssh/id_rsa',
      '/root/.azure',
      '//Users/me/.okta',
    ]) {
      expect(ids(allowRead(entry)), entry).toEqual(['hiddenRead'])
    }
  })

  it('is silent for the files of ~/.ssh that the docs except', () => {
    for (const entry of [
      '~/.ssh/known_hosts',
      '~/.ssh/allowed_signers',
      '~/.ssh/id_ed25519.pub',
      '~/.ssh/*.pub',
      '/Users/me/.ssh/known_hosts',
    ]) {
      expect(ids(allowRead(entry)), entry).toEqual([])
    }
    // The exception is for the exact names, directly in ~/.ssh.
    for (const entry of [
      '~/.ssh/known_hosts.old',
      '~/.ssh/keys/known_hosts',
      '~/.ssh/sub/a.pub',
      '~/.ssh/id_rsa.pub.bak',
    ]) {
      expect(ids(allowRead(entry)), entry).toEqual(['hiddenRead'])
    }
    // The exception is for ~/.ssh only, not for the same names in another location.
    for (const entry of ['~/.aws/known_hosts', '~/.aws/id.pub', '~/.gnupg/allowed_signers']) {
      expect(ids(allowRead(entry)), entry).toEqual(['hiddenRead'])
    }
  })

  it('is silent for a path outside the list, above it, or relative to the project', () => {
    for (const entry of [
      './build',
      '.',
      '.aws',
      './.aws',
      'secrets/.ssh',
      '/tmp/.aws',
      '~/work/.aws',
      '~/.awsome',
      '~/.sshd',
      '~/.config',
      '~/.config/gh',
      '~/.terraform.d',
      '~/.terraform.d/plugins',
      '~/.npmrc',
      '~/.kube/config',
      '~',
      '~/',
      '/',
      '/Users/me',
    ]) {
      expect(ids(allowRead(entry)), entry).toEqual([])
    }
  })

  it('reports each hidden entry at its string, with the entry in the message', () => {
    const text =
      '{\n  "sandbox": {\n    "filesystem": {\n      "allowRead": ["./build", "~/.aws"]\n    }\n  }\n}'
    const reports = lint(text)
    expect(reports.map(({ line, column, endColumn }) => [line, column, endColumn])).toEqual([
      [4, 32, 40],
    ])
    expect(reports[0]?.message).toContain('"~/.aws"')
    expect(ids(allowRead('~/.aws', 1, null, ['~/.ssh'], '~/.ssh'))).toEqual([
      'hiddenRead',
      'hiddenRead',
    ])
  })

  it('is silent when allowRead is not an array', () => {
    expect(ids({ sandbox: { filesystem: { allowRead: '~/.aws' } } })).toEqual([])
    expect(ids({ sandbox: { filesystem: '~/.aws' } })).toEqual([])
  })

  it('keeps the result of a managed file, which can open a hidden location', () => {
    for (const file of [...MANAGED_FILES, HIDDEN]) {
      expect(ids(allowRead('~/.aws', '~/.ssh/id_rsa'), file), file).toEqual([])
    }
  })
})
