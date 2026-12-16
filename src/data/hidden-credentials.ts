// The credential locations that the sandbox hides from sandboxed commands by default. Source:
// "Credentials hidden by default" of the Bash sandboxing reference
// (https://code.claude.com/docs/en/sandbox-reference#credentials-hidden-by-default), checked
// on 2026-12-15. Review these lists on or before 2027-04-10, the `stale_after` date of
// docs/rules/sandbox-scope.md. The docs name the sign-in token files of
// Claude Code with no path, so the list does not hold them.

/** The first Claude Code version that hides the locations. */
export const HIDDEN_SINCE = '2.1.341'

/** The hidden locations, as paths in the home directory. */
export const HIDDEN_CREDENTIAL_PATHS: readonly string[] = [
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

/** The files directly in `~/.ssh` that the sandbox does not hide. The docs also except up to
 *  100 files that end in `SSH_PUBLIC_KEY_SUFFIX`. */
export const SSH_READABLE_FILES: readonly string[] = ['known_hosts', 'allowed_signers']

/** The end of the name of a public key file in `~/.ssh`. */
export const SSH_PUBLIC_KEY_SUFFIX = '.pub'
