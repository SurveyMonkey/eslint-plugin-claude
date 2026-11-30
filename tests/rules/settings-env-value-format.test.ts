// The expected values come from the env vars reference
// (https://code.claude.com/docs/en/env-vars#variables), the `env` entry of the settings
// reference (https://code.claude.com/docs/en/settings-reference#env), the tool search table of
// the MCP page, the memory limit section of the tools reference, and the capabilities table of
// the model configuration page.
import { jsonTester, ruleOf } from '../rule-tester.test-support.ts'

const rule = ruleOf('settings-env-value-format')

const project = '.claude/settings.json'
const local = '.claude/settings.local.json'
const managed = 'managed-settings.json'
const dropIn = 'managed-settings.d/10-x.json'
const ALL = [project, local, managed, dropIn]
const env = (value: object) => JSON.stringify({ env: value })

// The variables of `settings-env-format-heuristic`. This rule must not report them, whatever the
// value, so one rule never doubles a report of the other.
const HEURISTIC_VARIABLES = [
  'MAX_MCP_OUTPUT_TOKENS',
  'MCP_TIMEOUT',
  'MCP_TOOL_TIMEOUT',
  'CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT',
  'CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS',
  'CLAUDE_CODE_USE_POWERSHELL_TOOL',
]

// A variable, the values that its form accepts, and the values that it does not.
const FORMS: { name: string; pass: string[]; fail: string[]; expected: string }[] = [
  {
    // "Accepts a positive whole number in plain digits; anything else is ignored".
    name: 'CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH',
    pass: ['1', '3', '10'],
    fail: ['0', '-1', '1.5', '3 ', '1e1', 'three', '5x'],
    expected: 'a positive whole number in plain digits',
  },
  {
    // The same text.
    name: 'CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS',
    pass: ['1', '20'],
    fail: ['0', '2.5', 'many', '+3'],
    expected: 'a positive whole number in plain digits',
  },
  {
    // "Takes plain digits only; 0, a decimal, or any other spelling keeps the default".
    name: 'CLAUDE_CODE_WEBFETCH_CACHE_TTL_MS',
    pass: ['900000', '1'],
    fail: ['0', '1.5', '15m', '9e5'],
    expected: 'a positive whole number in plain digits',
  },
  {
    // "a token count of 100000 or more. Suffixed values such as 200k require v2.1.304 or later".
    // The docs name the k suffix only. The M suffix and any letter case are choices of the plugin.
    name: 'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
    pass: [
      '100000',
      '500000',
      '1000000',
      '1000001',
      '1500000',
      '200k',
      '1M',
      '2M',
      '1000k',
      '1001k',
      '200K',
      '1m',
      '100k',
      '0001M',
    ],
    fail: [
      '99999',
      '50k',
      '5e5',
      '500_000',
      '500000.0',
      '1.5M',
      'k',
      'M',
      '200kk',
      '-200k',
      ' 200k',
      '200k ',
      '0M',
      '99k',
    ],
    expected: 'plain digits, with an optional k or M suffix, of at least 100000 tokens',
  },
  {
    // "default: 30000; maximum: 150000".
    name: 'BASH_MAX_OUTPUT_LENGTH',
    pass: ['30000', '150000', '1'],
    fail: ['150001', '200000'],
    expected: 'at most 150000',
  },
  {
    // "Write the size as a number of bytes or with a K, M, G, or T suffix. Set 0, off, false, no,
    // or none to turn the cap off. Claude Code ignores any other value it can't read as a size,
    // such as 4e9". Lower-case spellings are a choice of the plugin.
    name: 'CLAUDE_CODE_TOOL_MEMORY_LIMIT',
    pass: ['4G', '512M', '1024', '2T', '64K', '0', 'off', 'false', 'no', 'none', '4g', 'OFF', 'No'],
    fail: ['4e9', '4 GB', 'G', '1.5G', 'unlimited', '4GB', '4P', '4B', '4KM', '4GG'],
    expected:
      'a size in plain digits with an optional K, M, G or T suffix, or one of 0, off, false, no, none',
  },
  {
    // "none", "all-new", or a comma-separated list of kinds. "Unknown names: Claude Code ignores
    // names it doesn't recognize", so a name that is not in the table is valid.
    name: 'CLAUDE_CODE_TOOL_MEMORY_CGROUP_EXCLUDE',
    pass: [
      'none',
      'all-new',
      'mcp',
      'mcp,lsp',
      'hooks, plugin',
      'helper,agent',
      'mcps',
      'mcp,newkind',
      'MCP',
      'my_kind-2',
      'a',
    ],
    fail: ['mcp,', ',mcp', 'mcp;lsp', 'mcp,,lsp', 'two words', '1mcp', '-x', '_x'],
    expected: 'none, all-new, or a comma-separated list of kind names such as mcp, lsp or hooks',
  },
  {
    // "true, false, auto, auto:N where N is 0-100". The env vars reference says that a variable
    // that turns a behavior on or off takes "1, true, yes, or on" and "0, false, no, or off",
    // "in any casing".
    name: 'ENABLE_TOOL_SEARCH',
    pass: [
      'true',
      'false',
      'auto',
      'auto:0',
      'auto:5',
      'auto:100',
      '1',
      '0',
      'yes',
      'On',
      'TRUE',
      'AUTO',
      'Auto:50',
      'no',
      'off',
    ],
    fail: ['auto:101', 'auto:-1', 'auto:5.5', 'auto:', 'auto:x', 'maybe', 'enabled'],
    expected: 'a Boolean word such as true or false, auto, or auto:N with N from 0 to 100',
  },
  {
    // "v1 ... or v2".
    name: 'MCP_SDK_GENERATION',
    pass: ['v1', 'v2'],
    fail: ['1', 'v3', 'V2', 'latest'],
    expected: 'v1 or v2',
  },
  {
    // "Set auto ... or legacy".
    name: 'MCP_PROTOCOL_NEGOTIATION',
    pass: ['auto', 'legacy'],
    fail: ['on', 'off', 'Auto'],
    expected: 'auto or legacy',
  },
  {
    // "Accepts a positive whole number in plain digits. Anything else is ignored".
    name: 'CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH',
    pass: ['1', '2048', '10000'],
    fail: ['0', '-1', '2.5', '2k', '2e3', '1_000', 'long'],
    expected: 'a positive whole number in plain digits',
  },
  {
    // "Accepts a positive whole number, and anything else is ignored. Values below 100000 are
    // raised to 100000". The row does not say plain digits, so the text above the table lets
    // it take `2e5` and `200_000`.
    name: 'CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS',
    pass: ['1', '99999', '100000', '200000', '2e5', '200_000'],
    fail: ['0', '-1', '1.5', '2.5e-1', '200k', '0e5', 'many'],
    expected: 'a positive whole number',
  },
  {
    // "Accepts a positive whole number with no upper bound. Anything else is ignored".
    name: 'CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION',
    pass: ['1', '200', '1000000', '1e3', '1_000'],
    fail: ['0', '-5', '2.5', 'none'],
    expected: 'a positive whole number',
  },
  {
    // "Give a positive whole number in plain digits, such as 1800000".
    name: 'CLAUDE_CODE_RETRY_WATCHDOG_MAX_WAIT_MS',
    pass: ['1', '1800000'],
    fail: ['0', '-1', '1.5', '1.8e6', '1_800_000', '30m'],
    expected: 'a positive whole number in plain digits',
  },
  {
    // "Takes plain digits only; 0, negative values, and other spellings keep the default".
    name: 'CLAUDE_CODE_GATEWAY_MODEL_DISCOVERY_TIMEOUT_MS',
    pass: ['1', '3000'],
    fail: ['0', '-3000', '3e3', '3s'],
    expected: 'a positive whole number in plain digits',
  },
  {
    // "Give whole milliseconds from 500 to 32000 in plain digits; Claude Code treats any other
    // value as unset".
    name: 'CLAUDE_CODE_OVERLOADED_RETRY_BASE_DELAY_MS',
    pass: ['500', '1000', '32000'],
    fail: ['499', '32001', '0', '5e2', '1000.0', '1s'],
    expected: 'a whole number from 500 to 32000 in plain digits',
  },
  {
    // "Give whole milliseconds from 32000 to 300000 in plain digits". "Values above 64000
    // require v2.1.323 or later".
    name: 'CLAUDE_CODE_OVERLOADED_RETRY_MAX_DELAY_MS',
    pass: ['32000', '48000', '64000', '64001', '300000'],
    fail: ['31999', '300001', '4e4', '64_000'],
    expected: 'a whole number from 32000 to 300000 in plain digits',
  },
  {
    // "Set 0 to turn check-ins off. Give whole minutes in plain digits, at most 10080".
    name: 'CLAUDE_CODE_GOAL_CHECKIN_MINUTES',
    pass: ['0', '30', '10080'],
    fail: ['10081', '-1', '1.5', '3e1', '30m'],
    expected: 'a whole number from 0 to 10080 in plain digits',
  },
  {
    // "from 1 to 256 ... Takes plain digits only; out-of-range values and other spellings keep
    // the default".
    name: 'CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS',
    pass: ['1', '16', '256'],
    fail: ['0', '257', '1e1', '16.0'],
    expected: 'a whole number from 1 to 256 in plain digits',
  },
  {
    // "Set to 0 to remove the limit. Takes plain digits only; a decimal or any other spelling
    // keeps the default".
    name: 'CLAUDE_CODE_WEBFETCH_DEADLINE_MS',
    pass: ['0', '300000'],
    fail: ['-1', '1.5', '3e5', '300_000', '5m'],
    expected: 'a whole number in plain digits',
  },
  {
    // "the default is 0, which turns refill off. Takes plain digits only; any other spelling
    // reads as unset".
    name: 'CLAUDE_CODE_WEB_SEARCH_REFILLS_PER_HOUR',
    pass: ['0', '100'],
    fail: ['-1', '1e2', '1_00', 'ten'],
    expected: 'a whole number in plain digits',
  },
  {
    // "one or more comma-separated waits in whole seconds from 1 to 86400, such as 600 or
    // 600,1800,3600 ... Takes plain digits only; any other value or spelling reads as unset". A
    // space is not a plain digit.
    name: 'CLAUDE_CODE_WORKER_CHECKIN_SCHEDULE',
    pass: ['600', '600,1800,3600', '1', '86400'],
    fail: [
      '0',
      '86401',
      '600,',
      '600,,1800',
      '600;1800',
      '600,0',
      '1e3',
      '10m',
      '600, 1800',
      '600 ,1800',
      ' 600',
    ],
    expected: 'a comma-separated list of whole seconds from 1 to 86400 in plain digits',
  },
  {
    // "Set 5m or 1h, the only values Claude Code accepts".
    name: 'CLAUDE_CODE_PROMPT_CACHE_TTL',
    pass: ['5m', '1h'],
    fail: ['5', '1H', '60m', '1', 'true'],
    expected: '5m or 1h',
  },
  {
    name: 'CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL',
    pass: ['5m', '1h'],
    fail: ['5', '1H', '60m'],
    expected: '5m or 1h',
  },
  {
    // "low, medium, high, xhigh, or max", and "Set it to `auto` or `unset`". The persisted
    // setting and the variable do not accept `ultracode`.
    name: 'CLAUDE_CODE_EFFORT_LEVEL',
    pass: ['low', 'medium', 'high', 'xhigh', 'max', 'auto', 'unset'],
    fail: ['ultracode', 'Low', 'extreme', 'off', 'Unset'],
    expected: 'low, medium, high, xhigh, max, auto or unset',
  },
  {
    // "`low`, `medium`, `high`, `xhigh`, or `max`" (#1059). The row names no `auto` or `unset`.
    name: 'CLAUDE_CODE_SUBAGENT_EFFORT',
    pass: ['low', 'medium', 'high', 'xhigh', 'max'],
    fail: ['auto', 'unset', 'Low', 'ultracode'],
    expected: 'low, medium, high, xhigh or max',
  },
  {
    // "Accepts a path to a bash or zsh binary. Other shells such as fish are not supported".
    name: 'CLAUDE_CODE_SHELL',
    pass: ['/opt/homebrew/bin/bash', '/bin/zsh', 'bash', 'C:\\Program Files\\Git\\bin\\bash.exe'],
    fail: ['/usr/bin/fish', 'fish', '/bin/sh', '/opt/bash/bin/', 'bashrc', 'mybash', '/bin/notzsh'],
    expected: 'a path to a bash or zsh binary',
  },
  {
    // "effort, xhigh_effort, max_effort, thinking, adaptive_thinking, interleaved_thinking".
    name: 'ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES',
    pass: [
      'effort',
      'effort,thinking',
      'effort, xhigh_effort,max_effort,adaptive_thinking,interleaved_thinking',
    ],
    fail: ['reasoning', 'effort,', 'effort,,thinking', 'effort thinking', 'Effort', 'xhigh'],
    expected:
      'a comma-separated list of effort, xhigh_effort, max_effort, thinking, adaptive_thinking, interleaved_thinking',
  },
  ...['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].map((name) => ({
    // The network page gives `https://proxy.example.com:8080`, `http://proxy.example.com:8080`
    // and `http://username:password@proxy.example.com:8080`. The env vars row for
    // `CLAUDE_CODE_DISABLE_PROXY_SCHEME_REPAIR` names a plain `host:port`. Any scheme is valid.
    name,
    pass: [
      'http://proxy:8080',
      'https://proxy:8080',
      'http://user:pass@proxy:8080',
      'socks5://proxy:1080',
      'HTTP://proxy:8080',
      'http://proxy.example.com:8080',
      'git+ssh://proxy',
      'a.b-c://proxy',
    ],
    fail: [
      'proxy:8080',
      'proxy.example.com',
      'proxy.example.com:8080',
      '//proxy:8080',
      '://proxy:8080',
      '1x://proxy',
      'http:/x',
      'proxy http://x',
    ],
    expected: 'a proxy URL that starts with a scheme, such as http://proxy.example.com:8080',
  })),
]

// Every family member takes the capabilities form.
const CAPABILITY_VARIABLES = [
  'ANTHROPIC_DEFAULT_SONNET_MODEL_SUPPORTED_CAPABILITIES',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL_SUPPORTED_CAPABILITIES',
  'ANTHROPIC_DEFAULT_FABLE_MODEL_SUPPORTED_CAPABILITIES',
  'ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES',
  'ANTHROPIC_CUSTOM_MODEL_OPTION_SUPPORTED_CAPABILITIES',
]

jsonTester.run('settings-env-value-format (valid)', rule, {
  valid: [
    // A string value that is no known variable has no form.
    ...ALL.map((filename) => ({
      code: env({ FOO: 'anything at all', API_TIMEOUT_MS: '1200000', DISABLE_AUTO_COMPACT: '1' }),
      filename,
    })),
    // A variable of the heuristic rule has no form here, so a bad value passes.
    ...HEURISTIC_VARIABLES.flatMap((name) =>
      ['0', '30s', 'x', '1e-3'].map((value) => ({
        code: env({ [name]: value }),
        filename: project,
      })),
    ),
    // `""` is a valid value for each variable. It cancels a shell value.
    ...FORMS.map(({ name }) => ({ code: env({ [name]: '' }), filename: project })),
    ...CAPABILITY_VARIABLES.filter((name) => !FORMS.some((form) => form.name === name)).map(
      (name) => ({ code: env({ [name]: '' }), filename: project }),
    ),
    // The values that each form accepts, in each file.
    ...FORMS.flatMap(({ name, pass }) =>
      pass.flatMap((value) => ALL.map((filename) => ({ code: env({ [name]: value }), filename }))),
    ),
    // The suffix of a variable with a form is part of the name. A near name has no form.
    ...ALL.map((filename) => ({
      code: env({
        ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'my opus',
        ANTHROPIC_DEFAULT_MODEL_SUPPORTED_CAPABILITIES_X: 'a',
        MY_ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES: 'a',
        CLAUDE_CODE_SHELL_X: 'fish',
        NO_PROXY: 'localhost,.corp',
        ALL_PROXY: 'proxy:8080',
        HTTPS_PROXY_X: 'proxy:8080',
        Https_Proxy: 'proxy:8080',
      }),
      filename,
    })),
    // The variable name has letter case.
    { code: env({ enable_tool_search: 'yes' }), filename: project },
    // Variables outside `env` have no form.
    ...ALL.map((filename) => ({
      code: JSON.stringify({
        ENABLE_TOOL_SEARCH: 1,
        sandbox: { env: { A: 1 } },
        hooks: { env: 1 },
      }),
      filename,
    })),
    // A top-level value that is not an object has no `env`. So does an object without it.
    ...ALL.flatMap((filename) =>
      ['[1]', '"x"', 'null', '1', 'true', '{}'].map((code) => ({ code, filename })),
    ),
    // Claude Code ignores a hidden drop-in.
    { code: env({ FOO: 1 }), filename: 'managed-settings.d/.10-x.json' },
    { code: '{"env": 1}', filename: 'etc/managed-settings.d/.10-x.json' },
    // Two keys of one name. The rule reads the last, as `JSON.parse` does.
    { code: '{"env": {"FOO": 1, "FOO": "1"}}', filename: project },
    { code: '{"env": 1, "env": {"FOO": "1"}}', filename: project },
    {
      code: '{"env": {"ENABLE_TOOL_SEARCH": "maybe", "ENABLE_TOOL_SEARCH": "auto"}}',
      filename: project,
    },
  ],
  invalid: [],
})

jsonTester.run('settings-env-value-format (invalid)', rule, {
  valid: [],
  invalid: [
    // `env` is not an object, in each file. The report is on the value of `env`.
    ...ALL.flatMap((filename) =>
      [
        ['"x"', 'a string'],
        ['[1]', 'an array'],
        ['null', 'null'],
        ['1', 'a number'],
        ['true', 'a Boolean'],
      ].map(([value, type]) => ({
        code: `{"env": ${value}}`,
        filename,
        errors: [{ messageId: 'envNotObject' as const, data: { type }, line: 1, column: 9 }],
      })),
    ),
    // A value that is not a string, in each file. The report is on the value.
    ...ALL.flatMap((filename) =>
      [
        ['null', 'null'],
        ['1', 'a number'],
        ['1.5', 'a number'],
        ['true', 'a Boolean'],
        ['false', 'a Boolean'],
        ['{"a": "b"}', 'an object'],
        ['["1"]', 'an array'],
      ].map(([value, type]) => ({
        code: `{"env": {"FOO": ${value}}}`,
        filename,
        errors: [
          {
            messageId: 'notString' as const,
            data: { name: 'FOO', type },
            line: 1,
            column: 17,
          },
        ],
      })),
    ),
    // A known variable with a number is a value that is not a string, and not a bad form.
    {
      code: '{"env": {"CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS": 5}}',
      filename: project,
      errors: [{ messageId: 'notString' as const }],
    },
    // A drop-in with the name of a project file is a managed file.
    ...['managed-settings.d/settings.json', 'managed-settings.d/settings.local.json'].map(
      (filename) => ({
        code: '{"env": {"FOO": 1}}',
        filename,
        errors: [{ messageId: 'notString' as const }],
      }),
    ),
    // A hidden name outside the directory is no drop-in.
    {
      code: '{"env": {"FOO": 1}}',
      filename: '.claude/.settings.local.json',
      errors: [{ messageId: 'notString' as const }],
    },
    // A known variable whose value breaks its form, in each file. The report is on the value.
    ...FORMS.flatMap(({ name, fail, expected }) =>
      fail.flatMap((value) =>
        ALL.map((filename) => ({
          code: env({ [name]: value }),
          filename,
          errors: [{ messageId: 'badForm' as const, data: { name, expected }, line: 1 }],
        })),
      ),
    ),
    ...CAPABILITY_VARIABLES.map((name) => ({
      code: env({ [name]: 'effort,reasoning' }),
      filename: local,
      errors: [{ messageId: 'badForm' as const }],
    })),
    // The text of each message.
    {
      code: '{"model": "m", "env": "x"}',
      filename: local,
      errors: [
        {
          message:
            'Claude Code reads "env" as an object of variable names and string values, not a string.',
        },
      ],
    },
    {
      code: '{"model": "m", "env": {"FOO": 1}}',
      filename: local,
      errors: [{ message: 'The value of "FOO" must be a string, not a number.' }],
    },
    {
      code: '{"env": {"ENABLE_TOOL_SEARCH": "maybe"}}',
      filename: local,
      errors: [
        {
          message:
            'The value of "ENABLE_TOOL_SEARCH" must be a Boolean word such as true or false, auto, or auto:N with N from 0 to 100.',
        },
      ],
    },
    // One report for each fault.
    {
      code: '{"env": {"FOO": null, "ENABLE_TOOL_SEARCH": "maybe", "BAR": "ok", "MCP_SDK_GENERATION": "v3"}}',
      filename: project,
      errors: [
        { messageId: 'notString' as const },
        { messageId: 'badForm' as const },
        { messageId: 'badForm' as const },
      ],
    },
    // Two keys of one name. The rule reads the last.
    {
      code: '{"env": {"FOO": "1", "FOO": 1}}',
      filename: project,
      errors: [{ messageId: 'notString' as const, column: 29 }],
    },
    {
      code: '{"env": {"ENABLE_TOOL_SEARCH": "auto", "ENABLE_TOOL_SEARCH": "maybe"}}',
      filename: project,
      errors: [{ messageId: 'badForm' as const, column: 62 }],
    },
    {
      code: '{"env": {"FOO": "1"}, "env": []}',
      filename: project,
      errors: [{ messageId: 'envNotObject' as const, column: 30 }],
    },
  ],
})
