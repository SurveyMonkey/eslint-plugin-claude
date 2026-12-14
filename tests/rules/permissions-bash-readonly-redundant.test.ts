// Claude Code runs the built-in read-only commands without a prompt, so an allow rule for one adds
// nothing: https://code.claude.com/docs/en/permissions#read-only-commands
import { describe, expect, it } from 'vitest'
import { lintJson } from '../rule-tester.test-support.ts'

const name = 'permissions-bash-readonly-redundant'
const PROJECT = '/repo/.claude/settings.json'
const LOCAL = '/repo/.claude/settings.local.json'
const MANAGED = '/repo/managed-settings.json'
const DROP_IN = '/repo/managed-settings.d/10-a.json'
const HIDDEN = '/repo/managed-settings.d/.10-a.json'

const lint = (code: unknown, file = PROJECT) =>
  lintJson(name, typeof code === 'string' ? code : JSON.stringify(code), file)
const ids = (code: unknown, file = PROJECT) => lint(code, file).map((message) => message.messageId)
const allow = (...rules: string[]) => ({ permissions: { allow: rules } })

describe(`${name}: the reports`, () => {
  it('reports the example of the docs, in a project, local or managed file', () => {
    for (const file of [PROJECT, LOCAL, MANAGED, DROP_IN]) {
      expect(ids(allow('Bash(ls)'), file), file).toEqual(['redundant'])
    }
  })

  it('reports the bare form of each command of the docs', () => {
    for (const command of [
      'ls',
      'cat',
      'echo',
      'pwd',
      'head',
      'tail',
      'grep',
      'find',
      'wc',
      'which',
      'diff',
      'stat',
      'du',
      'cd',
    ]) {
      expect(ids(allow(`Bash(${command})`)), command).toEqual(['redundant'])
    }
  })

  it('reports the prefix rule of echo and pwd, which take no path', () => {
    for (const command of ['echo', 'pwd']) {
      expect(ids(allow(`Bash(${command} *)`, `Bash(${command}:*)`)), command).toEqual([
        'redundant',
        'redundant',
      ])
    }
  })

  it('reports a Monitor rule, which has the rules of Bash', () => {
    expect(ids(allow('Monitor(ls)'))).toEqual(['redundant'])
  })

  it('names the rule and the command', () => {
    const [message] = lint(allow('Bash(echo *)'))
    expect(message?.message).toContain('`Bash(echo *)`')
    expect(message?.message).toContain('`echo`')
    expect(message?.message).toContain('without a prompt')
  })

  it('reports the entry, at its line and column', () => {
    const [message] = lint(JSON.stringify(allow('Bash(ls)')))
    expect([message?.line, message?.column]).toEqual([1, 26])
  })
})

describe(`${name}: the rules that it leaves alone`, () => {
  it('is silent for a command that is not read-only', () => {
    expect(ids(allow('Bash(npm test)', 'Bash(rm)', 'Bash(git status)', 'Bash(git *)'))).toEqual([])
  })

  it('is silent for the prefix rule of a command that takes a path: a path outside the working directories prompts', () => {
    for (const command of ['ls', 'cat', 'head', 'tail', 'grep', 'wc', 'diff', 'stat', 'du']) {
      expect(ids(allow(`Bash(${command} *)`, `Bash(${command}:*)`)), command).toEqual([])
    }
  })

  it('is silent for find with an argument: an action or a glob still prompts', () => {
    expect(
      ids(
        allow('Bash(find *)', 'Bash(find . -delete)', 'Bash(find . -exec rm {} ;)', 'Bash(find:*)'),
      ),
    ).toEqual([])
  })

  it('is silent for cd with a target: a target out of the working directories prompts', () => {
    expect(ids(allow('Bash(cd *)', 'Bash(cd /tmp)', 'Bash(cd src)'))).toEqual([])
  })

  it('is silent for which with an argument: a flag such as -i or --read-alias still prompts', () => {
    expect(ids(allow('Bash(which *)', 'Bash(which:*)', 'Bash(which node)'))).toEqual([])
  })

  it('is silent for a rule with more words than the command', () => {
    expect(ids(allow('Bash(ls -la)', 'Bash(cat /etc/hosts)', 'Bash(grep -r foo *)'))).toEqual([])
  })

  it('is silent for a longer program name, a glued wildcard, and a wrapper', () => {
    expect(ids(allow('Bash(lsof)', 'Bash(ls*)', 'Bash(timeout 5 ls)'))).toEqual([])
  })

  it('is silent in deny and ask: a rule there requires a prompt, which the docs advise', () => {
    expect(ids({ permissions: { deny: ['Bash(cat *)'], ask: ['Bash(ls)'] } })).toEqual([])
  })

  it('is silent when a deny or ask rule covers the allow rule: permissions-dead-allow reports it', () => {
    expect(ids({ permissions: { allow: ['Bash(ls)'], deny: ['Bash(ls)'] } })).toEqual([])
  })

  it('is silent for a bare tool, a PowerShell rule, and a rule that does not parse', () => {
    expect(ids(allow('Bash', 'PowerShell(ls)', 'Bash(ls'))).toEqual([])
  })

  it('is silent in a hidden drop-in, and with no rules', () => {
    expect(ids(allow('Bash(ls)'), HIDDEN)).toEqual([])
    expect(ids('{}')).toEqual([])
  })
})
