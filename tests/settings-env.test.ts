// The lists of `src/data/settings-env.ts` against the reviewed copies of the docs in
// docs/docs-snapshot/. The snapshot is a source that the module does not share. The names below
// are written by hand from the same pages, and a name that the docs add makes a test fail.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ENV_FIRST_VERSIONS,
  envFirstVersion,
  envIgnoredIn,
  envValueForm,
  FEATURE_FLAG_NEEDING_VARS,
  FEATURE_FLAG_OFF_VARS,
  IGNORED_IN_EVERY_FILE,
  IGNORED_IN_PROJECT_FILES,
  removedEnvVarSince,
  turnsFetchingOff,
} from '../src/data/settings-env.ts'
import { NO_EFFECT_KEYS } from '../src/data/settings-keys.ts'

function snapshotText(page: string, id: string): string {
  const snapshot = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, `../docs/docs-snapshot/${page}.json`), 'utf8'),
  ) as { sources: { id: string; text: string }[] }
  const source = snapshot.sources.find((entry) => entry.id === id)
  if (source === undefined) {
    throw new Error(`The snapshot of ${page} has no source ${id}.`)
  }
  return source.text
}

const IGNORED = snapshotText('settings-reference', 'variables-claude-code-ignores-in-env')
const VARIABLES = snapshotText('env-vars', 'variables')

// A name in code font: an upper-case variable, or a Windows variable of the docs.
const NAME =
  /`((?:[A-Z][A-Z0-9_]*)|SystemRoot|ComSpec|ProgramData|LOCALAPPDATA|PATHEXT|PSModulePath|ProgramFiles)`/g

describe('the variables that settings cannot set, against the settings reference', () => {
  const named = [...new Set([...IGNORED.matchAll(NAME)].map(([, name]) => name ?? ''))]

  it('reads the names of the section', () => {
    expect(named.length).toBeGreaterThan(40)
  })

  it('knows each variable that the section names', () => {
    // `claude --debug` and the `/status` command are no variables, and the regular expression
    // skips them. The section also names `HOME`, which the module lists.
    const unknown = named.filter((name) => envIgnoredIn(name) === undefined)
    expect(unknown).toEqual([])
  })

  it('names the CLAUDE_AX_ family as ignored in project files', () => {
    expect(IGNORED).toContain('whose names start with `CLAUDE_AX_`')
    expect(envIgnoredIn('CLAUDE_AX_SCREEN_READER')).toBe('project-files')
    expect(envIgnoredIn('CLAUDE_AX_STARTUP_QUIET_MS')).toBe('project-files')
  })

  it('names each family of the module as a family in the section', () => {
    expect(IGNORED).toContain('`XDG_*` family')
    expect(IGNORED).toContain('`OTEL_EXPORTER_OTLP_*`')
    expect(IGNORED).toContain(
      '`_ENDPOINT`, `_HEADERS`, `_PROTOCOL`, `_CERTIFICATE`, `_CLIENT_KEY`, or `_INSECURE`',
    )
    expect(IGNORED).toContain('`ProgramFiles` family')
  })

  it('names the identity variables and the launch-environment variables as ignored in every file', () => {
    const everyFile = [
      'CLAUDE_CODE_REMOTE',
      'CLAUDE_CODE_ACCOUNT_UUID',
      'CLAUDE_CODE_MESSAGING_SOCKET',
      'CLAUDE_CODE_MESSAGING_TOKEN',
      'CLAUDE_CODE_PROJECT_DIR_NAME',
      'CLAUDE_CODE_RESTRICTED',
      'CLAUDE_CODE_DISABLE_POWERSHELL_CMD_RM_DENY',
      'CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT',
      'CLAUDE_CODE_DISABLE_SUBSTITUTION_RM_PROMPT',
      'CLAUDE_CODE_DISABLE_INLINE_SHELL_RM_PROMPT',
      'CLAUDE_CODE_DISABLE_MOUNTED_DRIVE_RM_PROMPT',
      'CLAUDE_CODE_WARN_DISK_FREE_GIB',
      'CLAUDE_CODE_WARN_MEMORY_FREE_GIB',
      'CLAUDE_CODE_ATTRIBUTION_PROJECT',
      'CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR',
    ]
    for (const name of everyFile) {
      expect(IGNORED).toContain(`\`${name}\``)
      expect(envIgnoredIn(name)).toBe('every-file')
    }
  })
})

describe('the names in the lists, against the docs', () => {
  // A name that the docs do not show is wrong. The RegExp entries are families, and the family
  // text test above checks their text.
  const hasRow = (name: string) => VARIABLES.includes(`| \`${name}\` |`)
  // The settings reference names each ignored variable, except these. Only the env vars
  // reference names them, in a table row.
  const ROW_ONLY = new Set([
    'CLAUDE_CODE_RESUME_HINT_COMMAND',
    'CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME',
    'OTEL_LOG_MANAGED_SETTINGS',
    'CLAUDE_CODE_DISABLE_PROXY_SCHEME_REPAIR',
    'CLAUDE_CODE_DISABLE_RESPONSE_COMPRESSION',
    'CLAUDE_CODE_RESTORE_CONFIG_FROM_BACKUP',
    'CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS',
  ])
  const ignoredNamed = (name: string) =>
    ROW_ONLY.has(name) ? hasRow(name) : IGNORED.includes(`\`${name}\``)
  const projectNames = IGNORED_IN_PROJECT_FILES.filter(
    (entry): entry is string => typeof entry === 'string',
  )

  it('gives a table row to each first-version variable in the env vars reference', () => {
    const names = [...ENV_FIRST_VERSIONS.keys()]
    expect(names.length).toBeGreaterThan(90)
    expect(names.filter((name) => !hasRow(name))).toEqual([])
  })

  it('names each variable that every file ignores in the docs', () => {
    const names = [...IGNORED_IN_EVERY_FILE]
    expect(names.length).toBeGreaterThan(10)
    expect(names.filter((name) => !ignoredNamed(name))).toEqual([])
  })

  it('names each variable that project files ignore in the docs', () => {
    expect(projectNames.length).toBeGreaterThan(30)
    expect(projectNames.filter((name) => !ignoredNamed(name))).toEqual([])
  })
})

describe('the removed variables, against the env vars reference', () => {
  const removed = [
    ...VARIABLES.matchAll(/^\| `([A-Z0-9_]+)` \| Removed in v(\d+\.\d+\.\d+)/gm),
  ].map(([, name, since]) => [name, since] as const)

  it('reads the removed rows', () => {
    expect(removed.length).toBeGreaterThanOrEqual(7)
  })

  it('gives each removed row the version of the docs', () => {
    expect(removed.map(([name]) => [name, removedEnvVarSince(name ?? '')])).toEqual(
      removed.map(([name, since]) => [name, since]),
    )
  })

  it('gives the variable that the docs accept and ignore the version after the last one it was needed in', () => {
    expect(VARIABLES).toMatch(
      /\| `CLAUDE_CODE_ENABLE_AUTO_MODE` \| Accepted for compatibility with older releases and has no effect\./,
    )
    expect(VARIABLES).toContain('In v2.1.158 through v2.1.206, setting this to `1` was required')
    expect(removedEnvVarSince('CLAUDE_CODE_ENABLE_AUTO_MODE')).toBe('2.1.207')
  })

  it('gives a variable that is not removed no version', () => {
    expect(removedEnvVarSince('API_TIMEOUT_MS')).toBeUndefined()
  })
})

describe('the value forms, against the docs', () => {
  it('has a row in the env vars reference for each variable with a form', () => {
    for (const name of [
      'CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH',
      'CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS',
      'CLAUDE_CODE_WEBFETCH_CACHE_TTL_MS',
      'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
      'BASH_MAX_OUTPUT_LENGTH',
      'CLAUDE_CODE_TOOL_MEMORY_LIMIT',
      'CLAUDE_CODE_TOOL_MEMORY_CGROUP_EXCLUDE',
      'ENABLE_TOOL_SEARCH',
      'MCP_SDK_GENERATION',
      'MCP_PROTOCOL_NEGOTIATION',
      'CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH',
      'CLAUDE_CODE_PROMPT_CACHE_TTL',
      'CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL',
      'CLAUDE_CODE_EFFORT_LEVEL',
      'CLAUDE_CODE_SHELL',
      'CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS',
      'CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION',
      'CLAUDE_CODE_RETRY_WATCHDOG_MAX_WAIT_MS',
      'CLAUDE_CODE_GATEWAY_MODEL_DISCOVERY_TIMEOUT_MS',
      'CLAUDE_CODE_OVERLOADED_RETRY_BASE_DELAY_MS',
      'CLAUDE_CODE_OVERLOADED_RETRY_MAX_DELAY_MS',
      'CLAUDE_CODE_GOAL_CHECKIN_MINUTES',
      'CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS',
      'CLAUDE_CODE_WEBFETCH_DEADLINE_MS',
      'CLAUDE_CODE_WEB_SEARCH_REFILLS_PER_HOUR',
      'CLAUDE_CODE_WORKER_CHECKIN_SCHEDULE',
      'HTTPS_PROXY',
      'HTTP_PROXY',
    ]) {
      expect(VARIABLES).toContain(`| \`${name}\` |`)
    }
    expect(VARIABLES).toContain('maximum: 150000')
    expect(VARIABLES).toContain('a token count of `100000` or more')
    // The ranges of the plain-digit forms.
    expect(VARIABLES).toContain('from 500 to 32000 in plain digits')
    expect(VARIABLES).toContain('from 32000 to 300000 in plain digits')
    expect(VARIABLES).toContain('at most `10080`')
    expect(VARIABLES).toContain('from `1` to `256`')
    expect(VARIABLES).toContain('from `1` to `86400`')
  })

  it('gives the proxy variables an example URL with a scheme, in the env vars reference and the network page', () => {
    const network = snapshotText('network-config', 'environment-variables')
    expect(network).toContain('HTTPS_PROXY=https://proxy.example.com:8080')
    expect(network).toContain('HTTP_PROXY=http://proxy.example.com:8080')
    for (const name of ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY']) {
      expect(network).toContain(`\`${name}\``)
    }
    expect(VARIABLES).toContain('plain `host:port` in `HTTPS_PROXY` or `https_proxy`')
  })

  it('gives each proxy variable a form that needs a scheme', () => {
    for (const name of ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY']) {
      const form = envValueForm(name)
      expect(form?.accepts('proxy:8080')).toBe(false)
      expect(form?.accepts('socks5://proxy:1080')).toBe(true)
    }
  })

  it('names the kinds of the memory limit as the tools reference does', () => {
    const text = snapshotText('tools-reference', 'memory-limit-on-linux-and-wsl')
    for (const kind of ['mcp', 'lsp', 'hooks', 'plugin', 'helper', 'agent']) {
      expect(text).toContain(`* \`${kind}\`: `)
    }
    expect(text).toContain('Set `0`, `off`, `false`, `no`, or `none` to turn the cap off.')
  })

  it('names the capabilities as the model configuration page does', () => {
    const text = snapshotText('model-config', 'customize-pinned-model-display-and-capabilities')
    for (const capability of [
      'effort',
      'xhigh_effort',
      'max_effort',
      'thinking',
      'adaptive_thinking',
      'interleaved_thinking',
    ]) {
      expect(text).toContain(`| \`${capability}\` |`)
    }
  })

  it('states the range of the tool search threshold', () => {
    expect(snapshotText('mcp', 'configure-tool-search')).toContain('where `N` is 0-100')
  })
})

describe('the keys with no effect, against the settings reference', () => {
  it('gives each key the version of its entry', () => {
    for (const [key, since] of Object.entries(NO_EFFECT_KEYS)) {
      const text = snapshotText('settings-reference', key.toLowerCase())
      expect(text, key).toMatch(
        new RegExp(`(?:Removed in|Deprecated since) v${since.replaceAll('.', '\\.')}\\b`),
      )
    }
  })

  it('lists the four keys that the entries mark as removed or deprecated with no effect', () => {
    expect(Object.keys(NO_EFFECT_KEYS).sort()).toEqual([
      'keybindingFlavor',
      'permissionExplainerEnabled',
      'taskOutputMaxChars',
      'teammateDefaultModel',
    ])
  })

  it('states that disableArtifact false is ignored', () => {
    expect(snapshotText('settings-reference', 'disableartifact')).toContain(
      'ignores `disableArtifact: false`',
    )
  })
})

describe('the first versions of the variables, against the env vars reference', () => {
  // A row is whole-variable when a sentence of it starts with "Requires Claude Code vX or later".
  // A sentence for one part of a variable has other words in front, for example "The interactive
  // default requires ...", and the list leaves that row out.
  const rows = [...VARIABLES.matchAll(/^\| `([A-Z0-9_]+)` \| (.*) \|$/gm)].map(
    ([, name, text]) => ({
      name: name ?? '',
      since: /(?:^|\. )Requires Claude Code v(\d+\.\d+\.\d+) or later/.exec(text ?? '')?.[1],
    }),
  )
  const atLeast = (version: string, floor: number[]) => {
    const parts = version.split('.').map(Number)
    const index = floor.findIndex((n, i) => n !== parts[i])
    return index === -1 || (parts[index] as number) > (floor[index] as number)
  }

  it('reads the rows of the table', () => {
    expect(rows.length).toBeGreaterThan(300)
  })

  it('gives each variable the version of its whole-variable sentence', () => {
    for (const { name, since } of rows) {
      const expected = since !== undefined && atLeast(since, [2, 1, 211]) ? since : undefined
      expect(envFirstVersion(name), name).toBe(expected)
    }
  })

  it('gives the five variables of #612 the versions of the env vars reference', () => {
    const expected = {
      CLAUDE_CODE_DISABLE_MCP_TASK_BACKGROUND: '2.1.304',
      CLAUDE_CODE_DISABLE_ULTRAREVIEW_TRUST_CHECK: '2.1.309',
      CLAUDE_CODE_ENABLE_SHARE_BUNDLE: '2.1.299',
      CLAUDE_CODE_WARN_DISK_FREE_GIB: '2.1.304',
      CLAUDE_CODE_WARN_MEMORY_FREE_GIB: '2.1.304',
    }
    for (const [name, version] of Object.entries(expected)) {
      expect(envFirstVersion(name), name).toBe(version)
      const row = VARIABLES.split('\n').find((line) => line.startsWith(`| \`${name}\` |`))
      expect(row, name).toContain(`Requires Claude Code v${version} or later`)
    }
  })

  it('gives CLAUDE_CODE_DISABLE_FEATURE_FLAGS the version of the env vars reference', () => {
    expect(envFirstVersion('CLAUDE_CODE_DISABLE_FEATURE_FLAGS')).toBe('2.1.319')
    const row = VARIABLES.split('\n').find((line) =>
      line.startsWith('| `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` |'),
    )
    expect(row).toContain('Requires Claude Code v2.1.319 or later')
  })

  it('keeps the version limit of the DISABLE_GROWTHBOOK message in the env vars reference', () => {
    expect(VARIABLES).toContain('unless a machine on v2.1.318 or earlier reads the configuration')
  })

  it('leaves out the three variables with a sentence for one part', () => {
    for (const name of ['BASH_DEFAULT_TIMEOUT_MS', 'BASH_MAX_TIMEOUT_MS', 'MCP_DISCOVERY_CACHE']) {
      expect(envFirstVersion(name), name).toBeUndefined()
      expect(VARIABLES, name).toMatch(new RegExp(`\\| \`${name}\` \\|.*requires Claude Code v`))
    }
  })
})

describe('the feature-flag lists, against the env vars reference', () => {
  const section = snapshotText('env-vars', 'features-that-need-feature-flag-fetching')
  const row = (name: string) =>
    VARIABLES.split('\n').find((line) => line.startsWith(`| \`${name}\` |`)) ?? ''

  it('names the variables of the off list in the bullet of the section, and the old name in a row', () => {
    const bullet = section.split('\n').find((line) => line.includes('each variable'))
    const named = [...(bullet ?? '').matchAll(/`([A-Z_]+)`/g)].map(([, name]) => name)
    expect([...FEATURE_FLAG_OFF_VARS.keys()].sort()).toEqual(
      [...named, 'DISABLE_GROWTHBOOK'].sort(),
    )
    expect(row('DISABLE_GROWTHBOOK')).toContain('turn off [feature-flag fetching]')
  })

  it('gives each variable of the needing list a row that requires fetching', () => {
    expect(FEATURE_FLAG_NEEDING_VARS.length).toBeGreaterThan(0)
    for (const name of FEATURE_FLAG_NEEDING_VARS) {
      expect(row(name), name).toContain('Requires [feature-flag fetching]')
      expect(row(name), name).toContain('Set to `1`')
    }
  })

  it('lists each variable that a row calls any non-empty value, and no other', () => {
    const nonEmpty = [...FEATURE_FLAG_OFF_VARS]
      .filter(([, form]) => form === 'non-empty')
      .map(([name]) => name)
    for (const name of FEATURE_FLAG_OFF_VARS.keys()) {
      expect(row(name).includes('Set to any non-empty value'), name).toBe(nonEmpty.includes(name))
    }
    expect(nonEmpty).toHaveLength(2)
  })

  it('keeps the `0` and `false` value of the non-empty rows, and the Boolean row of DO_NOT_TRACK', () => {
    expect(row('DISABLE_TELEMETRY')).toContain('Setting it to `0` or `false` still opts out')
    expect(row('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC')).toContain(
      'Setting it to `0` or `false` still disables',
    )
    expect(row('DO_NOT_TRACK')).toContain('standard boolean, so `0` leaves telemetry on')
    expect(row('CLAUDE_CODE_DISABLE_FEATURE_FLAGS')).toContain('Set to `1` to turn off')
    expect(row('DISABLE_GROWTHBOOK')).toContain('Set to `1` to turn off')
  })

  it('turns fetching off at the values of each form', () => {
    for (const name of ['DISABLE_TELEMETRY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC']) {
      expect(turnsFetchingOff(name, '0'), name).toBe(true)
      expect(turnsFetchingOff(name, 'false'), name).toBe(true)
      expect(turnsFetchingOff(name, ' '), name).toBe(true)
      expect(turnsFetchingOff(name, ''), name).toBe(false)
    }
    for (const name of [
      'CLAUDE_CODE_DISABLE_FEATURE_FLAGS',
      'DISABLE_GROWTHBOOK',
      'DO_NOT_TRACK',
    ]) {
      expect(turnsFetchingOff(name, 'TRUE'), name).toBe(true)
      expect(turnsFetchingOff(name, '1'), name).toBe(true)
      expect(turnsFetchingOff(name, '0'), name).toBe(false)
      expect(turnsFetchingOff(name, 'false'), name).toBe(false)
      expect(turnsFetchingOff(name, ''), name).toBe(false)
    }
  })
})
