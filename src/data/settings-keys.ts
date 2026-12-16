// The scope of each settings key: the files that Claude Code reads the key
// from. Source: the Scope column of the settings index in the settings
// reference (https://code.claude.com/docs/en/settings-reference#settings-index),
// checked on Claude Code 2.1.323 on 2026-11-13, and again on 2026-12-07.
// Review these lists on or before 2027-04-08, the `stale_after` date of
// docs/rules/settings-key-scope.md. A nested key is dotted, as in the index.
//
// The index has three keys that Appendix A.1 of docs/rules-inventory.md lacks:
// `allowClaudeInChromeWithManagedMcp`, `allowedProviders` and
// `enforceAnthropicSignIn` (Managed).

/** Where Claude Code reads a key. "user-or-managed" means user and managed
 *  settings, and a `--settings` file. "user" means the user file
 *  `~/.claude/settings.json`. */
type Scope = 'managed' | 'user' | 'user-or-managed' | 'user-local-or-managed' | 'global' | 'any'

/** What a rule needs to know about a key. */
export interface KeyScope {
  scope: Scope
  /** The one Boolean value that Claude Code ignores in a repository file. The
   *  rule reports only this value. The settings reference says that a `false`
   *  in `bashEditDiffEnabled` in a project file still counts. */
  flaggedValue?: boolean
  /** The rule that reports this key in a repository file, when it is not the
   *  scope rule. The scope rule makes no report on the key. */
  reportedBy?: string
}

/** Scope "Managed": Claude Code reads the key from managed settings only. */
const MANAGED_ONLY: readonly string[] = [
  'allowAllClaudeAiMcps',
  'allowClaudeInChromeWithManagedMcp',
  'allowedAdminConsoleOrgUUIDs',
  'allowedChannelPlugins',
  'allowedProviders',
  'allowManagedHooksOnly',
  'allowManagedMcpServersOnly',
  'allowManagedPermissionRulesOnly',
  'allowNestedModelAccessUnderForceLogin',
  'attributionProjectPolicy',
  'availableModelsMatch',
  'blockedMarketplaces',
  'browserExternalPageTools',
  'channelsEnabled',
  'claudeMd',
  'deniedModels',
  'desktopMcpServersListScope',
  'disableBrowserExternalNavigation',
  'disableCommandPluginSources',
  'disableDesktopLocalSessions',
  'disableDirectMcpSkills',
  'disableMobileSimulatorTools',
  'disableRemotePreviewScripts',
  'disableSideloadFlags',
  'disableWindowsBashCommandSplit',
  'enforceAnthropicSignIn',
  'forceRemoteSettingsRefresh',
  'gatewayInternalNetworks',
  'inferenceIdpOidc',
  'managedMcpServers',
  'managedSourcesBehavior',
  'modelPricing',
  'parentSettingsBehavior',
  'pluginSuggestionMarketplaces',
  'pluginTrustMessage',
  'policyHelper',
  'policyHelper.path',
  'policyHelper.refreshIntervalMs',
  'policyHelper.timeoutMs',
  'requiredMaximumVersion',
  'requiredMinimumVersion',
  'sandbox.bwrapPath',
  'sandbox.filesystem.allowManagedReadPathsOnly',
  'sandbox.network.allowManagedDomainsOnly',
  'sandbox.socatPath',
  'sshHostAllowlist',
  'strictKnownMarketplaces',
  'strictPluginOnlyCustomization',
  'strictPluginOnlyCustomization.agents',
  'strictPluginOnlyCustomization.hooks',
  'strictPluginOnlyCustomization.mcp',
  'strictPluginOnlyCustomization.skills',
  'wslInheritsWindowsSettings',
]

/** Scope "User": the index lists the user file `~/.claude/settings.json` only. Claude Code
 *  ignores the key in project and local settings. The rule treats the key as it treats a
 *  "User or managed" key, and makes no report in a managed file. */
const USER_ONLY: readonly string[] = ['worktree.location']

/** Scope "User or managed": Claude Code ignores the key in project and local settings, apart
 *  from the keys in `REPORTED_BY` and `FLAGGED_VALUE`. */
const USER_OR_MANAGED: readonly string[] = [
  'askUserQuestionTimeout',
  'appendPlugins',
  'autoContinueAtUsageLimit',
  'autoMode',
  'autoMode.classifyAllShell',
  'axScreenReader',
  'bashEditDiffEnabled',
  'customHeadersHelper',
  'desktopSessionCleanupPeriodDays',
  'dialogExpiry',
  'feedbackDrafts',
  'footerLinksRegexes',
  'forceLoginGatewayUrl',
  'modelPicker',
  'permissions.denyInsteadOfPrompting',
  'pluginConfigs',
  'prependPlugins',
  'processWrapper',
  'sandbox.allowAppleEvents',
  'sandbox.allowNestedUserNamespaces',
  'sandbox.allowNewRepositories',
  'sandbox.credentials.allowPlaintextInject',
  'sandbox.credentials.awsPairs',
  'sandbox.credentials.preset',
  'sandbox.credentials.sigv4',
  'sandbox.filesystem.disabled',
  'sandbox.network.strictAllowlist',
  'sandbox.network.tlsTerminate',
  'sandbox.ripgrep',
  'skipAutoPermissionPrompt',
  'spellcheck',
  'sshConfigs',
  'sshHostCommands',
  'vimInsertModeRemaps',
]

/** Scope "User, local, or managed": Claude Code ignores the key in `.claude/settings.json`. */
const USER_LOCAL_OR_MANAGED: readonly string[] = [
  'skipDangerousModePermissionPrompt',
  'syncClaudeAiPlugins',
  'syncClaudeAiSkills',
  'useAutoModeDuringPlan',
]

/** Scope "Global config": Claude Code reads the key from `~/.claude.json` only. */
const GLOBAL_CONFIG: readonly string[] = [
  'autoConnectIde',
  'autoInstallIdeExtension',
  'claudeInChromeDefaultEnabled',
  'copyFullResponse',
  'copyOnSelect',
  'defaultToAgentsView',
  'diffTool',
  'externalEditorContext',
  'leftArrowOpensAgents',
  'permissionExplainerEnabled',
  'prStatusFooterEnabled',
  'teammateDefaultModel',
]

/** Scope "Any file": Claude Code reads the key from every settings file. */
const ANY_FILE: readonly string[] = [
  'advisorModel',
  'agent',
  'agentPushNotifEnabled',
  'allowedHttpHookUrls',
  'allowedMcpServers',
  'alwaysThinkingEnabled',
  'apiKeyHelper',
  'attribution',
  'attribution.commit',
  'attribution.pr',
  'attribution.sessionUrl',
  'attributionProject',
  'autoCompactEnabled',
  'autoCompactWindow',
  'autoMemoryDirectory',
  'autoMemoryEnabled',
  'autoScrollEnabled',
  'autoUpdatesChannel',
  'availableModels',
  'awaySummaryEnabled',
  'awsAuthRefresh',
  'awsCredentialExport',
  'bashOutputMaxChars',
  'claudeMdExcludes',
  'cleanupPeriodDays',
  'companyAnnouncements',
  'crossSessionInbound',
  'defaultShell',
  'deniedMcpServers',
  'disableAgentView',
  'disableAllHooks',
  'disableArtifact',
  'disableAutoMode',
  'disableBundledSkills',
  'disableClaudeAiConnectors',
  'disableDeepLinkRegistration',
  'disabledMcpjsonServers',
  'disableRemoteControl',
  'disableSkillShellExecution',
  'disableWorkflows',
  'editorMode',
  'effortLevel',
  'emojiCompletionEnabled',
  'enableAllProjectMcpServers',
  'enableArtifact',
  'enabledMcpjsonServers',
  'enabledPlugins',
  'enableWorkflows',
  'enforceAvailableModels',
  'env',
  'extraKnownMarketplaces',
  'fallbackModel',
  'fastMode',
  'fastModePerSessionOptIn',
  'feedbackSurveyRate',
  'fileCheckpointingEnabled',
  'fileSuggestion',
  'forceLoginMethod',
  'forceLoginOrgUUID',
  'gcpAuthRefresh',
  'hooks',
  'httpHookAllowedEnvVars',
  'idleCompaction',
  'includeCoAuthoredBy',
  'includeGitInstructions',
  'inputNeededNotifEnabled',
  'isolatePeerMachines',
  'keybindingFlavor',
  'language',
  'maxEffortLevel',
  'maxProseWidth',
  'minimumVersion',
  'model',
  'modelOverrides',
  'modelSettings',
  'otelHeadersHelper',
  'outputStyle',
  'permissions',
  'permissions.additionalDirectories',
  'permissions.allow',
  'permissions.ask',
  'permissions.blockReadsOutsideWorkingDirectories',
  'permissions.blockWritesOutsideWorkingDirectories',
  'permissions.defaultMode',
  'permissions.deny',
  'permissions.disableBypassPermissionsMode',
  'plansDirectory',
  'precomputeCompactionEnabled',
  'preferredNotifChannel',
  'prefersReducedMotion',
  'promptCacheTtl',
  'promptSuggestionEnabled',
  'prUrlTemplate',
  'remote.defaultEnvironmentId',
  'remoteControlAtStartup',
  'respectGitignore',
  'respondToBashCommands',
  'sandbox',
  'sandbox.allowUnsandboxedCommands',
  'sandbox.autoAllowBashIfSandboxed',
  'sandbox.credentials',
  'sandbox.credentials.envVars',
  'sandbox.credentials.files',
  'sandbox.enabled',
  'sandbox.enableWeakerNestedSandbox',
  'sandbox.enableWeakerNetworkIsolation',
  'sandbox.excludedCommands',
  'sandbox.failIfUnavailable',
  'sandbox.filesystem',
  'sandbox.filesystem.allowRead',
  'sandbox.filesystem.allowWrite',
  'sandbox.filesystem.denyRead',
  'sandbox.filesystem.denyWrite',
  'sandbox.ignoreViolations',
  'sandbox.network',
  'sandbox.network.allowAllUnixSockets',
  'sandbox.network.allowedDomains',
  'sandbox.network.allowLocalBinding',
  'sandbox.network.allowMachLookup',
  'sandbox.network.allowUnixSockets',
  'sandbox.network.deniedDomains',
  'sandbox.network.httpProxyPort',
  'sandbox.network.socksProxyPort',
  'showClearContextOnPlanAccept',
  'showThinkingSummaries',
  'showTurnDuration',
  'skillListingBudgetFraction',
  'skillListingMaxDescChars',
  'skillOverrides',
  'skipWebFetchPreflight',
  'spinnerTipsEnabled',
  'spinnerTipsOverride',
  'spinnerVerbs',
  'statusLine',
  'subagentPromptCacheTtl',
  'switchModelsOnFlag',
  'syntaxHighlightingDisabled',
  'taskOutputMaxChars',
  'teammateMode',
  'terminalProgressBarEnabled',
  'terminalTitleFromRename',
  'theme',
  'timeFormat',
  'timeZone',
  'tui',
  'ultracode',
  'verbose',
  'viewMode',
  'voice',
  'voiceEnabled',
  'wheelScrollAccelerationEnabled',
  'workflowKeywordTriggerEnabled',
  'workflowSizeGuideline',
  'worktree',
  'worktree.baseRef',
  'worktree.bgIsolation',
  'worktree.sparsePaths',
  'worktree.symlinkDirectories',
]

/** The two control keys of the managed settings. They are not policy keys. A
 *  managed settings file or MDM policy that holds only these keys does not count
 *  as a source (https://code.claude.com/docs/en/managed-settings#how-claude-code-combines-managed-sources). */
export const MANAGED_CONTROL_KEYS: readonly string[] = [
  'wslInheritsWindowsSettings',
  'managedSourcesBehavior',
]

/** The keys with a rule of their own, and the rule. The
 *  settings reference gives the scope of `syncClaudeAiPlugins` as "User,
 *  local, or managed", and `settings-sync-claude-ai-plugins` already reports
 *  it in `.claude/settings.json`. A project value of
 *  `autoContinueAtUsageLimit` turns the feature off, and is not ignored, so
 *  `settings-project-autocontinue-off` owns it. Claude Code removed
 *  `permissionExplainerEnabled` and `teammateDefaultModel`, which are Global
 *  config keys. `settings-removed-key` reports them in any file, so one fault
 *  gets one report. */
const REPORTED_BY: Record<string, string> = {
  syncClaudeAiPlugins: 'settings-sync-claude-ai-plugins',
  autoContinueAtUsageLimit: 'settings-project-autocontinue-off',
  permissionExplainerEnabled: 'settings-removed-key',
  teammateDefaultModel: 'settings-removed-key',
}

/** The Boolean value that Claude Code ignores in a repository file, for a key
 *  that it reads there for the other value. */
const FLAGGED_VALUE: Record<string, boolean> = { bashEditDiffEnabled: true }

/** The two marketplace keys that have an alias, as alias to canonical key. Claude Code reads an
 *  alias from v2.1.232 on, in each file that accepts the canonical key
 *  (https://code.claude.com/docs/en/settings-reference#marketplace-key-aliases). With both
 *  spellings in one file, it uses the canonical key. */
export const MARKETPLACE_KEY_ALIASES = {
  additionalMarketplaces: 'extraKnownMarketplaces',
  allowedMarketplaces: 'strictKnownMarketplaces',
} as const

/** An alias and the key it stands for. Claude Code reads an alias in each file
 *  that accepts the canonical key, as it reads the canonical key
 *  (https://code.claude.com/docs/en/settings-reference#marketplace-key-aliases
 *  and the entry for `disableAutoMode`). */
const ALIASES: Record<string, string> = {
  ...MARKETPLACE_KEY_ALIASES,
  'permissions.disableAutoMode': 'disableAutoMode',
}

// A path becomes one string with `JSON.stringify`, so a top-level key
// "sandbox.bwrapPath" or a key with a space is not the nested key
// `sandbox.bwrapPath`.
const idOf = (path: readonly string[]) => JSON.stringify(path)
const idOfDotted = (dotted: string) => idOf(dotted.split('.'))

const SCOPES = new Map<string, KeyScope>()
const PARENTS = new Set<string>()
const CHILDREN = new Map<string, string[]>()
for (const [scope, keys] of [
  ['managed', MANAGED_ONLY],
  ['user', USER_ONLY],
  ['user-or-managed', USER_OR_MANAGED],
  ['user-local-or-managed', USER_LOCAL_OR_MANAGED],
  ['global', GLOBAL_CONFIG],
  ['any', ANY_FILE],
] as const) {
  for (const key of keys) {
    const parts = key.split('.')
    SCOPES.set(idOf(parts), {
      scope,
      ...(key in FLAGGED_VALUE && { flaggedValue: FLAGGED_VALUE[key] }),
      ...(key in REPORTED_BY && { reportedBy: REPORTED_BY[key] }),
    })
    for (let end = 1; end < parts.length; end++) {
      PARENTS.add(idOf(parts.slice(0, end)))
    }
    const parent = idOf(parts.slice(0, -1))
    CHILDREN.set(parent, [...(CHILDREN.get(parent) ?? []), parts.at(-1) as string])
  }
}

const ALIAS_IDS = new Map(
  Object.entries(ALIASES).map(([alias, key]) => [idOfDotted(alias), idOfDotted(key)]),
)

/** The scope of the key at `path`, from the top level down. It is undefined for
 *  a key that the settings reference does not list. */
export function settingsKeyScope(path: readonly string[]): KeyScope | undefined {
  const id = idOf(path)
  return SCOPES.get(ALIAS_IDS.get(id) ?? id)
}

/** True when Claude Code ignores the key at `path` in a project or local file, because it reads
 *  the key from managed settings, or from user and managed settings. `settings-key-scope` reports
 *  the key there, so a rule that checks the value leaves that file alone. No key of `sandbox` or
 *  `autoMode` is in `REPORTED_BY` or `FLAGGED_VALUE`, which `settings-key-scope` does not report. */
export function isIgnoredInRepoFile(path: readonly string[]): boolean {
  const scope = settingsKeyScope(path)?.scope
  return scope === 'managed' || scope === 'user-or-managed'
}

/** True when a listed key lies below `path`, so a rule has to read the object
 *  at `path`. */
export function hasListedChildren(path: readonly string[]): boolean {
  return PARENTS.has(idOf(path))
}

/** The keys that the index lists directly below `path`, in index order. It is empty for a key that
 *  has no listed child. The top level is the path `[]`. */
export function listedChildren(path: readonly string[]): readonly string[] {
  return CHILDREN.get(idOf(path)) ?? []
}

/** The four arrays of prose rules in `autoMode`. Source: the entry for `autoMode` in the settings
 *  reference (https://code.claude.com/docs/en/settings-reference#automode), checked on Claude Code
 *  2.1.296 on 2026-10-10. The index lists `autoMode` and `autoMode.classifyAllShell` only, so these
 *  four keys are not in the lists above. Review this list with the lists above, on or before the
 *  `stale_after` date of `docs/rules/permissions-auto-mode-schema.md`. */
export const AUTO_MODE_LISTS: readonly string[] = ['environment', 'allow', 'soft_deny', 'hard_deny']

// Keys that Claude Code reads and does not act on. Source: the entries of the
// settings reference (https://code.claude.com/docs/en/settings-reference), checked on Claude
// Code 2.1.295 on 2026-10-08. Review these lists with the lists above.

/** A key that has no effect in any settings file. Each value is the Claude Code
 *  version of the entry for that key, from which the key has no effect. Claude
 *  Code removed `taskOutputMaxChars`, `teammateDefaultModel` and
 *  `permissionExplainerEnabled`. It deprecated `keybindingFlavor`, still accepts
 *  the key, and ignores its value. */
export const NO_EFFECT_KEYS: Readonly<Record<string, string>> = {
  taskOutputMaxChars: '2.1.277',
  keybindingFlavor: '2.1.261',
  permissionExplainerEnabled: '2.1.257',
  teammateDefaultModel: '2.1.234',
}

/** A key whose value `false` Claude Code ignores. It honors `true`. */
export const IGNORED_FALSE_KEYS: readonly string[] = ['disableArtifact']

/** A deprecated key that Claude Code ignores once a key that replaces it is
 *  set, and the paths of the keys that replace it. The key still works when
 *  none of them is set. */
export const SUPERSEDED_KEYS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  includeCoAuthoredBy: [
    ['attribution', 'commit'],
    ['attribution', 'pr'],
  ],
  voiceEnabled: [['voice', 'enabled']],
}

/** A deprecated key that Claude Code still honors, with the text that names its replacement. The
 *  settings reference marks `includeCoAuthoredBy` (since v2.0.62), `voiceEnabled` (since v2.1.92)
 *  and `disableArtifact`. Only `disableArtifact: true` still works. The value `false` is in
 *  `IGNORED_FALSE_KEYS`. `ignorePatterns` is also deprecated, and the permissions group owns it
 *  (`permissions-ignore-patterns`). */
export const DEPRECATED_KEYS: Readonly<Record<string, string>> = {
  includeCoAuthoredBy: '"attribution"',
  voiceEnabled: '"voice.enabled"',
  disableArtifact: '"enableArtifact": false',
}

/** Each alias of a bundled skill, with the skill that it names. Source: the rows of the commands reference that
 *  it marks as a bundled skill (https://code.claude.com/docs/en/commands#all-commands), checked on
 *  Claude Code 2.1.296 on 2026-10-09. Review this list with the lists above, on or before the `stale_after` date of
 *  `docs/rules/settings-skilloverrides-key.md`. No docs footnote cites the page, so the docs watch
 *  does not report a change to it. In managed settings
 *  and in a `--settings` file, a `skillOverrides` entry under an alias applies to the skill. In
 *  user, project and local settings, Claude Code matches names only
 *  (https://code.claude.com/docs/en/skills#override-skill-visibility-from-settings). */
export const BUNDLED_SKILL_ALIASES: ReadonlyMap<string, string> = new Map([
  ['review', 'code-review'],
  ['checkup', 'doctor'],
  ['proactive', 'loop'],
])

/** The keys that run a shell command from a settings file. Source: the entries of the settings
 *  reference (https://code.claude.com/docs/en/settings-reference). The server-managed settings page
 *  names three of them as settings that run shell commands
 *  (https://code.claude.com/docs/en/server-managed-settings#security-approval-dialogs). Checked on
 *  Claude Code 2.1.296 on 2026-10-10. A key of the first kind holds a command line. A key of the
 *  second kind holds an object with a `command` field. Claude Code 2.1.323 removed the
 *  subagent status line key, which held an object. Checked on 2026-11-13. */
export const COMMAND_STRING_KEYS: readonly string[] = [
  'apiKeyHelper',
  'awsAuthRefresh',
  'awsCredentialExport',
  'gcpAuthRefresh',
  'otelHeadersHelper',
]
/** The keys of the second kind above: each holds an object with a `command` field. Three rules
 *  read this list: `settings-committed-helper-command`, `settings-conflicting-keys` and
 *  `statusline-script-exists`. */
export const COMMAND_OBJECT_KEYS: readonly string[] = ['statusLine', 'fileSuggestion']
/** The values of `permissions.defaultMode`. Source: the entry for `permissions.defaultMode` in
 *  the settings reference
 *  (https://code.claude.com/docs/en/settings-reference#permissions-defaultmode), checked on Claude
 *  Code 2.1.296 on 2026-10-10. `manual` is an alias for `default`. Review this list with the
 *  lists above, on or before the `stale_after` date of
 *  `docs/rules/permissions-default-mode-value.md`. */
export const PERMISSION_MODES: readonly string[] = [
  'default',
  'acceptEdits',
  'plan',
  'auto',
  'dontAsk',
  'bypassPermissions',
  'manual',
]

/** True when Claude Code reads `key` inside `permissions`. The lists above hold the keys, so
 *  this is not a second list. It includes `disableAutoMode`, which Claude Code also accepts
 *  under `permissions`. */
export function isPermissionsKey(key: string): boolean {
  return settingsKeyScope(['permissions', key]) !== undefined
}
