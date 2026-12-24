import { describe, expect, it } from 'vitest'
import { permissionSnapshot } from '../test/permissionFixtures'
import {
  FrontendResourceRegistry,
  snapshotContext,
  type BackendFieldCatalog,
  type ResourceDefinition,
  type ResourceReference,
} from './index'

const current = permissionSnapshot()
const binding = snapshotContext(current, 0)

const resources: readonly ResourceDefinition[] = [
  {
    key: 'order.menu',
    type: 'MENU',
    target: { order: '1' },
    access: 'PUBLIC',
    i18n: { pageCode: 'order', labelKey: 'menu' },
  },
  {
    key: 'order.page.list',
    type: 'PAGE',
    target: { parentKey: 'order.menu', route: '/orders', componentKey: 'orders' },
    requirement: { mode: 'ALL', codes: ['order:read'] },
    i18n: { pageCode: 'order', labelKey: 'title' },
  },
  {
    key: 'order.button.write',
    type: 'BUTTON',
    target: { pageKey: 'order.page.list', actionKey: 'write' },
    requirement: { mode: 'ALL', codes: ['order:write'] },
    i18n: { pageCode: 'order', labelKey: 'write' },
  },
]

const references: readonly ResourceReference[] = [
  { key: 'order.field.accountNo', usage: 'DETAIL_FIELD' },
]

const fields: BackendFieldCatalog = {
  catalogScope: current.catalogScope,
  catalogVersion: '7',
  fields: {
    'order.field.accountNo': {
      access: 'PROTECTED',
      fieldPolicy: {
        valueType: 'STRING',
        plainRead: { mode: 'ALL', codes: ['order:account:plain'] },
        maskedRead: { mode: 'ALL', codes: ['order:read'] },
        masker: 'BANK_ACCOUNT',
        write: { mode: 'ALL', codes: ['order:write'] },
      },
    },
  },
}

describe('FrontendResourceRegistry in web-shared/permissions', () => {
  it('evaluates declared requirements for navigation, routes, and backend fields', () => {
    const registry = new FrontendResourceRegistry(resources, references)
    expect(registry.navigation(current, binding)[0]?.children[0]?.key).toBe('order.page.list')
    expect(registry.canAccessRoute('order.page.list', current, binding)).toBe(true)
    expect(registry.canAccessResource('order.button.write', current, binding)).toBe(false)
    expect(registry.getField('order.field.accountNo', fields, current, binding)).toEqual({
      read: 'MASKED',
      writable: false,
    })
  })

  it('rejects duplicate keys, missing parents, cycles, and frontend FIELD policies', () => {
    expect(() => new FrontendResourceRegistry([resources[0]!, resources[0]!])).toThrow(/duplicate/)
    expect(
      () => new FrontendResourceRegistry([{ ...resources[0]!, target: { parentKey: 'missing' } }]),
    ).toThrow(/missing/)
    expect(
      () =>
        new FrontendResourceRegistry([
          { ...resources[0]!, target: { parentKey: resources[0]!.key } },
        ]),
    ).toThrow(/Cyclic/)
    expect(
      () => new FrontendResourceRegistry([{ ...resources[0]!, type: 'FIELD' } as never]),
    ).toThrow(/FIELD/)
  })
})
