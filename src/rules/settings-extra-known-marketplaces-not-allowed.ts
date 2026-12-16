// A managed `extraKnownMarketplaces` entry needs a match in the `strictKnownMarketplaces` list,
// or Claude Code refuses to register the marketplace
// (docs/rules/settings-extra-known-marketplaces-not-allowed.md). The managed settings page merges
// `managed-settings.json` and each `managed-settings.d/*.json` drop-in into one source, and
// combines the lists. The rule reads the text of the linted file, and the sibling files through
// `readManagedSource`. `allowlistVerdict` makes the match.
import type { JSONRuleDefinition } from '@eslint/json'
import { docsUrl } from '../docs-url.ts'
import { keyOf } from '../marketplace-json.ts'
import { allowlistVerdict } from '../marketplace-policy.ts'
import { marketplaceMember } from '../marketplace-settings.ts'
import { isHiddenDropIn, MANAGED_SETTINGS_FILES, readManagedSource } from '../settings-files.ts'
import { UNREADABLE } from '../skill-tree.ts'

const name = 'settings-extra-known-marketplaces-not-allowed' as const

type Fields = Record<string, unknown>

const isFields = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** The value of the marketplace key `key` of `fields`, or of its alias `alias`. With both
 *  spellings in one file, Claude Code uses the canonical key ("Marketplace key aliases"). */
const keyValue = (fields: Fields, key: string, alias: string) =>
  Object.hasOwn(fields, key) ? fields[key] : fields[alias]

const rule: JSONRuleDefinition<{ RuleOptions: []; MessageIds: 'notAllowed' }> = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Allow each managed extraKnownMarketplaces source in the strictKnownMarketplaces list',
      url: docsUrl(name),
    },
    schema: [],
    messages: {
      notAllowed:
        'No "strictKnownMarketplaces" entry of the managed settings matches the source of the marketplace "{{name}}". Claude Code refuses to register the marketplace. Add its source to that list.',
    },
  },
  create(context) {
    return {
      Document(node) {
        // Claude Code ignores a hidden drop-in, so it reads no key there.
        if (isHiddenDropIn(context.filename)) {
          return
        }
        const member = marketplaceMember(node.body, 'extraKnownMarketplaces')
        if (member?.value.type !== 'Object') {
          return
        }
        // The top level has the key, so it is an object. The rule cannot see text that `JSON.parse`
        // rejects, such as a comment in a JSONC file.
        let own: Fields
        try {
          own = JSON.parse(context.sourceCode.text) as Fields
        } catch {
          return
        }
        const siblings = readManagedSource(context.filename)
        // A part that the rule cannot see can hold an entry, or set "merge".
        if (siblings === UNREADABLE) {
          return
        }
        const source = [own, ...siblings]
        // The rule cannot tell which sources "merge" joins to this one. The repository does not
        // hold them.
        if (source.some((fields) => fields.managedSourcesBehavior === 'merge')) {
          return
        }
        const lists = source
          .map((fields) => keyValue(fields, 'strictKnownMarketplaces', 'allowedMarketplaces'))
          // A `null` removes the key (managed settings, "Keys that fail closed").
          .filter((list) => list !== undefined && list !== null)
        // With no list, Claude Code admits every source. A value that is not a list is the
        // concern of `settings-strict-known-marketplaces-skills-dir`.
        if (lists.length === 0 || !lists.every(Array.isArray)) {
          return
        }
        const entries = (lists as unknown[][]).flat()
        const registered = keyValue(
          own,
          'extraKnownMarketplaces',
          'additionalMarketplaces',
        ) as Fields
        // A later entry with the same name replaces the earlier one whole. The docs give the order
        // of the files, but `readManagedSource` does not keep the place of the linted file. So the
        // rule makes no report for a name that a sibling registers, also when this entry applies.
        const elsewhere = new Set(
          siblings.flatMap((fields) => {
            const block = keyValue(fields, 'extraKnownMarketplaces', 'additionalMarketplaces')
            return isFields(block) ? Object.keys(block) : []
          }),
        )
        const { members } = member.value
        for (const entry of members) {
          const market = keyOf(entry.name)
          // `JSON.parse` keeps the last of two members of one name.
          if (
            elsewhere.has(market) ||
            members.findLast((other) => keyOf(other.name) === market) !== entry
          ) {
            continue
          }
          const value = registered[market]
          const verdict = allowlistVerdict(
            value !== null && typeof value === 'object' ? (value as Fields).source : undefined,
            entries,
          )
          if (verdict === 'refused') {
            context.report({ node: entry.name, messageId: 'notAllowed', data: { name: market } })
          }
        }
      },
    }
  },
}

export const target = {
  name,
  language: 'json' as const,
  files: MANAGED_SETTINGS_FILES,
}

export default rule
