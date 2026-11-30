// `hasInvalidSandboxValue` reads a plain `sandbox` object by the types of `SANDBOX_SHAPES`. A
// wrong type of a known key or array entry is invalid. An unknown key is not. `credentials` is
// not read. A key set to `null` is no value. Source:
// https://code.claude.com/docs/en/managed-settings#invalid-values-inside-sandbox
// The docs give the quoted Boolean reading with the per-field handling of v2.1.283. Before it, a
// quoted Boolean is invalid, and a `null` array entry is invalid (ruling 7 of #979).
import { describe, expect, it } from 'vitest'
import { SANDBOX_SHAPES, type Shape } from '../src/data/sandbox-keys.ts'
import { hasInvalidSandboxValue } from '../src/sandbox-values.ts'

/** True for `credentials` and each key below it. The check uses the same test. */
const isCredentials = (key: string): boolean =>
  key === 'sandbox.credentials' || key.startsWith('sandbox.credentials.')

/** The types of `shape` and of each field below it. */
const typesOf = (shape: Shape): string[] => [
  shape.type,
  ...(shape.type === 'object' ? Object.values(shape.fields ?? {}).flatMap(typesOf) : []),
  ...(shape.type === 'list' ? typesOf(shape.item) : []),
]

describe('hasInvalidSandboxValue', () => {
  it('accepts a valid block, an unset field and a null', () => {
    const sandbox = {
      enabled: true,
      excludedCommands: ['git'],
      bwrapPath: '/usr/bin/bwrap',
      ripgrep: { command: 'rg', args: null },
      ignoreViolations: { '*': ['/tmp'] },
      filesystem: { allowWrite: ['/a'], disabled: false },
      network: { allowMachLookup: ['x'], httpProxyPort: 8080, tlsTerminate: { caCertPath: '/c' } },
      autoAllowBashIfSandboxed: null,
    }
    expect(hasInvalidSandboxValue(sandbox)).toBe(false)
    expect(hasInvalidSandboxValue({})).toBe(false)
  })

  it('reads a value that is not an object as no block', () => {
    for (const value of [undefined, null, 'x', 1, [1]]) {
      expect(hasInvalidSandboxValue(value), String(value)).toBe(false)
    }
  })

  it('reports a wrong type of a known key', () => {
    const bad: object[] = [
      { enabled: 'true' },
      { enabled: 1 },
      { excludedCommands: 'x' },
      { bwrapPath: 1 },
      { ripgrep: 'rg' },
      { ripgrep: { command: 1 } },
      { ripgrep: { args: 'x' } },
      { ignoreViolations: [] },
      { ignoreViolations: { a: 'x' } },
      { ignoreViolations: { a: [1] } },
      { ignoreViolations: { a: ['/x'], b: 'y' } },
      { filesystem: [] },
      { filesystem: { allowWrite: 'x' } },
      { network: 'x' },
      { network: { httpProxyPort: '80' } },
      { network: { allowMachLookup: [1] } },
      { network: { tlsTerminate: { caCertPath: 1 } } },
    ]
    for (const sandbox of bad) {
      expect(hasInvalidSandboxValue(sandbox), JSON.stringify(sandbox)).toBe(true)
    }
  })

  it('reports an array entry of the wrong type', () => {
    expect(hasInvalidSandboxValue({ excludedCommands: [1] })).toBe(true)
    expect(hasInvalidSandboxValue({ excludedCommands: ['a', null] })).toBe(true)
  })

  it('does not report an unknown key, and does not read credentials', () => {
    expect(hasInvalidSandboxValue({ foo: 1, network: { bar: [] } })).toBe(false)
    expect(hasInvalidSandboxValue({ credentials: { files: 'x', allowPlaintextInject: 1 } })).toBe(
      false,
    )
    // The docs keep `credentials` itself too: "drops every `sandbox` field except `credentials`".
    for (const credentials of ['x', []]) {
      expect(hasInvalidSandboxValue({ credentials }), JSON.stringify(credentials)).toBe(false)
    }
  })

  // The check reads a `list` shape as a string. That is wrong for a list, so no `list` shape can
  // be outside `credentials`. A new type of shape there needs a case in the check.
  it('meets only the shapes that it reads, outside credentials', () => {
    const read = [
      'boolean',
      'port',
      'strings',
      'machNames',
      'violations',
      'object',
      'string',
      'absolutePath',
    ]
    const types = Object.entries(SANDBOX_SHAPES)
      .filter(([key]) => !isCredentials(key))
      .flatMap(([, shape]) => typesOf(shape))
    expect(types.filter((type) => !read.includes(type))).toEqual([])
    // The walk reaches the fields of an object and the item of a list: below `credentials`, it
    // finds the other types.
    const below = Object.entries(SANDBOX_SHAPES)
      .filter(([key]) => isCredentials(key))
      .flatMap(([, shape]) => typesOf(shape))
    expect(below).toEqual(expect.arrayContaining(['list', 'enum', 'envName']))
  })
})
