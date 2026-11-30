// A check of the plain values of a `sandbox` object against the types of `SANDBOX_SHAPES`. It
// reads the type of each known key, and the type of each array entry. It does not read an
// unknown key, a key set to `null`, or anything below `credentials`. A `null` array entry is
// invalid. Before v2.1.283, Claude Code drops every managed `sandbox` field except `credentials`
// when one such value is invalid
// (https://code.claude.com/docs/en/managed-settings#invalid-values-inside-sandbox).
// `sandbox-schema` checks AST nodes and reads a managed quoted Boolean as valid. This check does
// not: a quoted `"true"` has the wrong type here.
import { SANDBOX_SHAPES, type Shape } from './data/sandbox-keys.ts'
import { at, isObject } from './permission-source.ts'

const isStrings = (value: unknown): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/** True when `value` has the type that `shape` names. The check reads types only. */
function matches(value: unknown, shape: Shape): boolean {
  switch (shape.type) {
    case 'boolean':
      return typeof value === 'boolean'
    case 'port':
      return typeof value === 'number'
    case 'strings':
    case 'machNames':
      return isStrings(value)
    case 'violations':
      return isObject(value) && Object.values(value).every(isStrings)
    case 'object':
      return (
        isObject(value) &&
        Object.entries(shape.fields ?? {}).every(
          ([key, field]) =>
            value[key] === undefined || value[key] === null || matches(value[key], field),
        )
      )
    default:
      // Outside `credentials`, only string and absolutePath come here. The `list`, `enum` and
      // `envName` shapes are only below `credentials`, which this check does not read.
      // tests/sandbox-values.test.ts checks that no `list` shape is outside `credentials`.
      return typeof value === 'string'
  }
}

/** True when `sandbox` is an object with a known key, outside `credentials`, whose value has the
 *  wrong type. A value that is not an object has no key to read. */
export function hasInvalidSandboxValue(sandbox: unknown): boolean {
  return Object.entries(SANDBOX_SHAPES).some(([key, shape]) => {
    if (key === 'sandbox.credentials' || key.startsWith('sandbox.credentials.')) {
      return false
    }
    const value = at(sandbox, key.split('.').slice(1))
    return value !== undefined && value !== null && !matches(value, shape)
  })
}
