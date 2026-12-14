// A `*` inside or at the end of a name matches nothing:
// https://code.claude.com/docs/en/settings-reference#sandbox-network-alloweddomains
import { describe, expect, it } from 'vitest'
import { hasInertWildcard } from '../src/domain-wildcard.ts'

describe('hasInertWildcard', () => {
  it('is false for a host with no wildcard, a leading *. and a bare *', () => {
    for (const host of ['example.com', 'localhost', '*', '*.example.com', '*.a.b.com', '']) {
      expect(hasInertWildcard(host), host).toBe(false)
    }
  })

  it('is true for a * at the end, inside a name, or after a leading *.', () => {
    for (const host of [
      'example.*',
      'a.*.com',
      'ex*.com',
      '**',
      '*.*.com',
      '*.example.*',
      '*a.com',
    ]) {
      expect(hasInertWildcard(host), host).toBe(true)
    }
  })
})
