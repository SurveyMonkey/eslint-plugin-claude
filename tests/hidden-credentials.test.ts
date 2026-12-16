// The lists are literal copies of "Credentials hidden by default" of the Bash sandboxing
// reference. The test holds a second copy, so it catches an edit of one copy without the other.
import { describe, expect, it } from 'vitest'
import {
  HIDDEN_CREDENTIAL_PATHS,
  HIDDEN_SINCE,
  SSH_PUBLIC_KEY_SUFFIX,
  SSH_READABLE_FILES,
} from '../src/data/hidden-credentials.ts'

describe('hidden credentials', () => {
  it('holds the nine paths of the docs table, each once', () => {
    expect([...HIDDEN_CREDENTIAL_PATHS].sort()).toEqual(
      [
        '~/.ssh',
        '~/.aws',
        '~/.config/gcloud',
        '~/.azure',
        '~/.okta',
        '~/.vault-token',
        '~/.terraform.d/credentials.tfrc.json',
        '~/.terraformrc',
        '~/.gnupg',
      ].sort(),
    )
    expect(new Set(HIDDEN_CREDENTIAL_PATHS).size).toBe(9)
    for (const path of HIDDEN_CREDENTIAL_PATHS) {
      expect(path, path).toMatch(/^~\/\.[^/]+(?:\/[^/]+)*$/)
    }
  })

  it('holds the exceptions of ~/.ssh and the version that added the list', () => {
    expect(SSH_READABLE_FILES).toEqual(['known_hosts', 'allowed_signers'])
    expect(SSH_PUBLIC_KEY_SUFFIX).toBe('.pub')
    expect(HIDDEN_SINCE).toBe('2.1.341')
  })
})
