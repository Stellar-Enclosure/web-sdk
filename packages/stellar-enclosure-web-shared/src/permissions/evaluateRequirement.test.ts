// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { evaluateRequirement, isPermissionRequirement } from './evaluateRequirement'

const fixtures: { name: string; requirement: unknown; effective: string[]; allow: boolean }[] = [
  { name: 'all-complete', requirement: { mode: 'ALL', codes: ['order:read', 'order:write'] }, effective: ['order:read', 'order:write'], allow: true },
  { name: 'all-missing', requirement: { mode: 'ALL', codes: ['order:read', 'order:write'] }, effective: ['order:read'], allow: false },
  { name: 'any-one', requirement: { mode: 'ANY', codes: ['order:read', 'order:write'] }, effective: ['order:write'], allow: true },
  { name: 'unknown-code', requirement: { mode: 'ANY', codes: ['order:unknown'] }, effective: ['order:read'], allow: false },
  {
    name: 'outer-and',
    requirement: { allOf: [{ mode: 'ALL', codes: ['order:read'] }, { mode: 'ANY', codes: ['order:write', 'order:approve'] }] },
    effective: ['order:read', 'order:approve'],
    allow: true,
  },
  {
    name: 'outer-and-denies',
    requirement: { allOf: [{ mode: 'ALL', codes: ['order:read'] }, { mode: 'ANY', codes: ['order:write', 'order:approve'] }] },
    effective: ['order:approve'],
    allow: false,
  },
  { name: 'explicit-public', requirement: { access: 'PUBLIC' }, effective: [], allow: true },
  {
    name: 'public-does-not-remove-type',
    requirement: { allOf: [{ mode: 'ALL', codes: ['order:read'] }, { access: 'PUBLIC' }] },
    effective: [],
    allow: false,
  },
]

describe('Permission requirement truth contract', () => {
  it.each(fixtures)('$name', fixture => {
    expect(evaluateRequirement(fixture.requirement, new Set(fixture.effective))).toBe(fixture.allow)
  })
  it('denies empty, unknown, nested and case-colliding rules', () => {
    for (const rule of [undefined, {}, { mode: 'ALL', codes: [] }, { mode: 'UNKNOWN', codes: ['read'] },
      { mode: 'ANY', codes: ['read', 'READ'] }, { allOf: [] }, { allOf: [{ allOf: [{ access: 'PUBLIC' }] }] },
      { access: 'PUBLIC', codes: ['read'] }, { access: 'INTERNAL' }]) {
      expect(isPermissionRequirement(rule)).toBe(false)
      expect(evaluateRequirement(rule, new Set(['read']))).toBe(false)
    }
  })
})
