// The wildcard check of a host that two places share. The sandbox honors two wildcard forms: a
// leading `*.` and a bare `*`. A `*` inside or at the end of a name, as in `example.*`, matches
// nothing (https://code.claude.com/docs/en/settings-reference#sandbox-network-alloweddomains).
// A `WebFetch(domain:<host>)` rule and an entry of `sandbox.network.allowedDomains` or
// `deniedDomains` use the same check.

/** True when `host` has a `*` that the sandbox does not honor: any `*` after a leading `*.`, and
 *  any `*` in a host that does not start with `*.` unless the host is `*`. */
export function hasInertWildcard(host: string): boolean {
  return host !== '*' && (host.startsWith('*.') ? host.slice(2) : host).includes('*')
}
