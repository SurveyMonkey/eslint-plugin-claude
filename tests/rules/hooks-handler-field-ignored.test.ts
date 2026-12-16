// A handler field that Claude Code reads and does not act on. The docs are the hooks reference:
// "Common fields", "Command hook fields", "Configure an async hook", "Response schema" and the
// SessionEnd section (https://code.claude.com/docs/en/hooks).
import { describe, expect, it } from 'vitest'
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
import { pluginAgent } from '../plugin-fixture.test-support.ts'
import { lintJson, lintMarkdown } from '../rule-tester.test-support.ts'

const name = 'hooks-handler-field-ignored'
const ids = (event: string, handler: object, file = FILES.project) =>
  jsonIds(name, settings(hooks(event, [handler])), file)
const http = (fields: object = {}) => ({ type: 'http', url: 'http://x.test', ...fields })
const prompt = (fields: object = {}) => ({ type: 'prompt', prompt: 'Is it safe?', ...fields })

describe(`${name}: async and asyncRewake`, () => {
  it('reports async and asyncRewake on a handler that is not a command', () => {
    expect(ids('Stop', http({ async: true }))).toEqual(['asyncType'])
    expect(ids('Stop', prompt({ asyncRewake: true }))).toEqual(['asyncType'])
    expect(ids('Stop', { type: 'mcp_tool', server: 's', tool: 't', async: false })).toEqual([
      'asyncType',
    ])
    expect(ids('Stop', { type: 'agent', prompt: 'p', async: true })).toEqual(['asyncType'])
  })

  it('is silent on a command handler', () => {
    expect(ids('PostToolUse', command({ async: true }))).toEqual([])
    expect(ids('PostToolUse', command({ asyncRewake: true }))).toEqual([])
  })

  // "Command hook fields": `async` and `asyncRewake` are "Ignored on `Interrupt`".
  it('reports async and asyncRewake on an Interrupt command hook, once for each field', () => {
    expect(ids('Interrupt', command({ async: true }))).toEqual(['asyncEvent'])
    expect(ids('Interrupt', command({ asyncRewake: true }))).toEqual(['asyncEvent'])
    expect(ids('Interrupt', command({ async: true, asyncRewake: true }))).toEqual([
      'asyncEvent',
      'asyncEvent',
    ])
  })

  it('gives the Interrupt message in place of timeoutAsync and onFailureAsync', () => {
    expect(ids('Interrupt', command({ async: true, timeout: 30 }))).toEqual(['asyncEvent'])
    expect(ids('Interrupt', command({ async: true, onFailure: 'block' }))).toEqual(['asyncEvent'])
    expect(ids('Interrupt', command({ asyncRewake: true, onFailure: 'block' }))).toEqual([
      'asyncEvent',
    ])
  })

  it('is silent on an Interrupt command hook that runs in the foreground', () => {
    expect(ids('Interrupt', command())).toEqual([])
    expect(ids('Interrupt', command({ async: false, timeout: 30 }))).toEqual([])
    expect(ids('Interrupt', command({ onFailure: 'block' }))).toEqual([])
  })

  it('reports only asyncType on an Interrupt hook that is not a command', () => {
    expect(ids('Interrupt', http({ async: true }))).toEqual(['asyncType'])
  })

  it('names the event and the field in the Interrupt message', () => {
    const [message] = lintJson(
      name,
      settings(hooks('Interrupt', [command({ asyncRewake: true })])),
      FILES.project,
    )
    expect(message?.message).toBe('Claude Code ignores "asyncRewake" on Interrupt.')
  })

  it('says which field and which type in the message', () => {
    const [message] = lintJson(
      name,
      settings(hooks('Stop', [http({ async: true })])),
      FILES.project,
    )
    expect(message?.message).toBe(
      '"async" works on a command hook only. Claude Code ignores it on a "http" hook.',
    )
  })
})

describe(`${name}: continueOnBlock`, () => {
  it('reports continueOnBlock on a handler that is not a prompt', () => {
    expect(ids('Stop', command({ continueOnBlock: true }))).toEqual(['continueOnBlockType'])
    expect(ids('Stop', { type: 'agent', prompt: 'p', continueOnBlock: true })).toEqual([
      'continueOnBlockType',
    ])
  })

  it('reports continueOnBlock on PostToolUseFailure and TaskCreated', () => {
    for (const event of ['PostToolUseFailure', 'TaskCreated']) {
      expect(ids(event, prompt({ continueOnBlock: true })), event).toEqual(['continueOnBlockEvent'])
    }
  })

  it('is silent on a prompt handler of another event', () => {
    for (const event of ['PreToolUse', 'PostToolUse', 'TeammateIdle', 'Stop']) {
      expect(ids(event, prompt({ continueOnBlock: true })), event).toEqual([])
    }
  })
})

describe(`${name}: shell, once and timeout`, () => {
  it('reports shell on a handler that sets args', () => {
    expect(ids('Stop', command({ shell: 'powershell', args: [] }))).toEqual(['shellWithArgs'])
    expect(ids('Stop', command({ shell: 'bash', args: ['a'] }))).toEqual(['shellWithArgs'])
  })

  it('is silent on shell with no args, and on args with no shell', () => {
    expect(ids('Stop', command({ shell: 'powershell' }))).toEqual([])
    expect(ids('Stop', command({ args: ['a'] }))).toEqual([])
    expect(ids('Stop', command({ shell: 'bash', args: 'a' }))).toEqual([])
  })

  it('reports once: true in a settings file and in a subagent', () => {
    for (const file of SETTINGS) {
      expect(ids('Stop', command({ once: true }), file), file).toEqual(['onceIgnored'])
    }
    const yaml =
      'Stop:\n  - hooks:\n      - type: command\n        command: ./a.sh\n        once: true\n'
    expect(markdownIds(name, frontmatter(yaml), FILES.agent)).toEqual(['onceIgnored'])
  })

  it('says where Claude Code ignores once', () => {
    const [message] = lintJson(
      name,
      settings(hooks('Stop', [command({ once: true })])),
      FILES.project,
    )
    expect(message?.message).toBe(
      '"once" works in skill frontmatter only. Claude Code ignores it in a settings file.',
    )
  })

  it('names agent frontmatter as the place', () => {
    const yaml =
      'Stop:\n  - hooks:\n      - type: command\n        command: ./a.sh\n        once: true\n'
    const [message] = lintMarkdown(name, frontmatter(yaml), FILES.agent)
    expect(message?.message).toContain('ignores it in agent frontmatter')
  })

  it('is silent on once in a skill, in a plugin hooks.json, and when it is false', () => {
    const yaml =
      'Stop:\n  - hooks:\n      - type: command\n        command: ./a.sh\n        once: true\n'
    expect(markdownIds(name, frontmatter(yaml), FILES.skill)).toEqual([])
    expect(ids('Stop', command({ once: true }), FILES.plugin)).toEqual([])
    expect(ids('Stop', command({ once: false }))).toEqual([])
  })

  it('reports timeout on a command hook that runs with async: true', () => {
    expect(ids('PostToolUse', command({ async: true, timeout: 30 }))).toEqual(['timeoutAsync'])
  })

  it('is silent on timeout with asyncRewake, which Claude Code still enforces', () => {
    expect(ids('PostToolUse', command({ asyncRewake: true, timeout: 30 }))).toEqual([])
    expect(ids('PostToolUse', command({ async: true, asyncRewake: true, timeout: 30 }))).toEqual([])
    expect(ids('PostToolUse', command({ async: false, timeout: 30 }))).toEqual([])
    expect(ids('PostToolUse', command({ async: true }))).toEqual([])
  })
})

describe(`${name}: SessionEnd timeout`, () => {
  it('reports a timeout above 60 in a settings file, a skill and a subagent', () => {
    expect(ids('SessionEnd', command({ timeout: 61 }))).toEqual(['timeoutSessionEnd'])
    expect(ids('SessionEnd', command({ timeout: 120 }), FILES.managed)).toEqual([
      'timeoutSessionEnd',
    ])
    const yaml =
      'SessionEnd:\n  - hooks:\n      - type: command\n        command: ./a.sh\n        timeout: 90\n'
    expect(markdownIds(name, frontmatter(yaml), FILES.skill)).toEqual(['timeoutSessionEnd'])
    expect(markdownIds(name, frontmatter(yaml), FILES.agent)).toEqual(['timeoutSessionEnd'])
  })

  it('is silent at 60 and below in a settings file', () => {
    expect(ids('SessionEnd', command({ timeout: 60 }))).toEqual([])
    expect(ids('SessionEnd', command({ timeout: 5 }))).toEqual([])
    expect(ids('SessionEnd', command())).toEqual([])
    expect(ids('SessionEnd', command({ timeout: '90' }))).toEqual([])
  })

  it('reports a plugin timeout above 1.5, and only that one', () => {
    expect(ids('SessionEnd', command({ timeout: 1.6 }), FILES.plugin)).toEqual([
      'timeoutSessionEndPlugin',
    ])
    expect(ids('SessionEnd', command({ timeout: 100 }), FILES.plugin)).toEqual([
      'timeoutSessionEndPlugin',
    ])
    expect(ids('SessionEnd', command({ timeout: 1.5 }), FILES.plugin)).toEqual([])
    expect(ids('SessionEnd', command({ timeout: 1 }), FILES.plugin)).toEqual([])
  })

  it('names the limit in the message', () => {
    const [plain] = lintJson(
      name,
      settings(hooks('SessionEnd', [command({ timeout: 61 })])),
      FILES.project,
    )
    expect(plain?.message).toBe(
      'Claude Code raises the SessionEnd budget to 60 seconds at most. This "timeout" has no effect above 60.',
    )
    const [plugin] = lintJson(
      name,
      settings(hooks('SessionEnd', [command({ timeout: 5 })])),
      FILES.plugin,
    )
    expect(plugin?.message).toBe(
      'A "timeout" on a plugin hook does not raise the SessionEnd budget of 1.5 seconds.',
    )
  })

  it('refuses an option that is not a positive number, or not known', () => {
    const lint = (options: object) =>
      lintJson(name, settings(hooks('SessionEnd', [command({ timeout: 5 })])), FILES.project, [
        options,
      ])
    expect(() => lint({ sessionEndMax: 0 })).toThrow()
    expect(() => lint({ sessionEndPluginMax: -1 })).toThrow()
    expect(() => lint({ sessionEndMax: '60' })).toThrow()
    expect(() => lint({ typo: 1 })).toThrow()
  })

  it('moves each limit with the options, and names the configured limit', () => {
    const lint = (timeout: number, file: string, options: object) =>
      lintJson(name, settings(hooks('SessionEnd', [command({ timeout })])), file, [options])
    expect(lint(61, FILES.project, { sessionEndMax: 120 })).toEqual([])
    expect(lint(120, FILES.project, { sessionEndMax: 120 })).toEqual([])
    const [over] = lint(121, FILES.project, { sessionEndMax: 120 })
    expect(over?.messageId).toBe('timeoutSessionEndLimit')
    expect(over?.message).toBe(
      'This SessionEnd "timeout" is above the configured limit of 120 seconds.',
    )
    expect(lint(61, FILES.project, { sessionEndMax: 30 })[0]?.messageId).toBe(
      'timeoutSessionEndLimit',
    )
    expect(lint(61, FILES.project, { sessionEndPluginMax: 5 })[0]?.messageId).toBe(
      'timeoutSessionEnd',
    )
    expect(lint(5, FILES.plugin, { sessionEndPluginMax: 10 })).toEqual([])
    expect(lint(11, FILES.plugin, { sessionEndPluginMax: 10 })[0]?.messageId).toBe(
      'timeoutSessionEndLimit',
    )
    expect(lint(2, FILES.plugin, { sessionEndMax: 120 })[0]?.messageId).toBe(
      'timeoutSessionEndPlugin',
    )
  })

  it('is silent on timeout above 60 for another event', () => {
    expect(ids('Stop', command({ timeout: 120 }))).toEqual([])
    expect(ids('Stop', command({ timeout: 120 }), FILES.plugin)).toEqual([])
  })

  it('reports the async fault and not the SessionEnd fault on the same field', () => {
    expect(ids('SessionEnd', command({ async: true, timeout: 90 }))).toEqual(['timeoutAsync'])
  })
})

describe(`${name}: onFailure`, () => {
  it('reports onFailure on a handler that is not a command, http or mcp_tool', () => {
    expect(ids('PreToolUse', prompt({ onFailure: 'block' }))).toEqual(['onFailureType'])
    expect(ids('PreToolUse', { type: 'agent', prompt: 'Is it safe?', onFailure: 'block' })).toEqual(
      ['onFailureType'],
    )
  })

  it('is silent on onFailure on an mcp_tool hook', () => {
    expect(
      ids('PreToolUse', { type: 'mcp_tool', server: 's', tool: 't', onFailure: 'block' }),
    ).toEqual([])
  })

  it('reports onFailure on the events where exit code 2 keeps Claude working', () => {
    for (const event of ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle']) {
      expect(ids(event, command({ onFailure: 'block' })), event).toEqual(['onFailureEvent'])
    }
  })

  it('reports onFailure on an mcp_tool hook of the events where exit code 2 keeps Claude working', () => {
    for (const event of ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle']) {
      expect(
        ids(event, { type: 'mcp_tool', server: 's', tool: 't', onFailure: 'block' }),
        event,
      ).toEqual(['onFailureEvent'])
    }
  })

  it('reports only async on an mcp_tool hook that sets async and onFailure', () => {
    expect(
      ids('PreToolUse', {
        type: 'mcp_tool',
        server: 's',
        tool: 't',
        async: true,
        onFailure: 'block',
      }),
    ).toEqual(['asyncType'])
  })

  it('reports onFailure on a background command hook', () => {
    expect(ids('PreToolUse', command({ onFailure: 'block', async: true }))).toEqual([
      'onFailureAsync',
    ])
    expect(ids('PreToolUse', command({ onFailure: 'block', asyncRewake: true }))).toEqual([
      'onFailureAsync',
    ])
  })

  it('is silent on a command or http hook of a blocking event', () => {
    expect(ids('PreToolUse', command({ onFailure: 'block' }))).toEqual([])
    expect(ids('UserPromptSubmit', http({ onFailure: 'continue' }))).toEqual([])
    expect(ids('PreToolUse', command({ onFailure: 'block', async: false }))).toEqual([])
  })
})

describe(`${name}: one handler with several faults`, () => {
  it('reports each field once, on the branch that fits the handler', () => {
    expect(ids('Stop', http({ async: true, timeout: 5 }))).toEqual(['asyncType'])
    expect(ids('PreToolUse', http({ async: true, onFailure: 'block' }))).toEqual(['asyncType'])
    expect(ids('TaskCreated', command({ continueOnBlock: true }))).toEqual(['continueOnBlockType'])
    expect(ids('PostToolUseFailure', { continueOnBlock: true })).toEqual(['continueOnBlockEvent'])
    expect(ids('Stop', prompt({ onFailure: 'block' }))).toEqual(['onFailureType'])
    expect(ids('Stop', command({ async: true, onFailure: 'block' }))).toEqual(['onFailureEvent'])
  })

  it('reads the last of two events of one name', () => {
    const text = '{"hooks":{"Stop":[{"hooks":[{"type":"http","url":"u","async":true}]}],"Stop":[]}}'
    expect(jsonIds(name, text, FILES.project)).toEqual([])
  })
})

describe(`${name}: what the rule leaves alone`, () => {
  it('is silent for a handler with no type, an unknown type, or a type of another kind', () => {
    expect(ids('Stop', { async: true })).toEqual([])
    expect(ids('Stop', { type: 'script', async: true })).toEqual([])
    expect(ids('Stop', { type: 5, async: true })).toEqual([])
  })

  it('is silent in a hidden drop-in', () => {
    expect(ids('Stop', http({ async: true }), FILES.hidden)).toEqual([])
  })

  it('is silent in a plugin agent, where Claude Code ignores hooks', () => {
    const yaml =
      'Stop:\n  - hooks:\n      - type: command\n        command: ./a.sh\n        once: true\n'
    expect(markdownIds(name, frontmatter(yaml), pluginAgent())).toEqual([])
  })

  it('is silent on a malformed config, which hooks-config-schema reports', () => {
    expect(jsonIds(name, settings([]), FILES.project)).toEqual([])
    expect(jsonIds(name, settings({ Stop: [{ hooks: [1] }] }), FILES.project)).toEqual([])
  })

  it('skips a malformed event, group and handler, and reads the handler next to them', () => {
    const value = {
      Stop: 1,
      PreToolUse: ['x', { matcher: 'a' }, { hooks: 'x' }, { hooks: ['x', http({ async: true })] }],
    }
    expect(jsonIds(name, settings(value), FILES.project)).toEqual(['asyncType'])
  })

  it('reports each field once, at its key', () => {
    const text =
      '{\n  "hooks": {\n    "Stop": [{"hooks": [{"type": "http", "url": "u", "async": true}]}]\n  }\n}'
    const found = lintJson(name, text, FILES.project)
    expect(found.map(({ messageId, line, column }) => [messageId, line, column])).toEqual([
      ['asyncType', 3, 54],
    ])
  })
})
