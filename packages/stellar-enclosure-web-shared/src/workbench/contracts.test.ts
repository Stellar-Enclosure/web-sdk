import { describe, expect, it } from 'vitest'

import { validateRouteRequest } from './contracts'

const request = {
  requestId: 1,
  mode: 'push',
  target: { path: '/iam/users/42/roles' },
}

describe('validateRouteRequest title', () => {
  it('keeps untitled workbench-1 requests valid', () => {
    expect(validateRouteRequest(request)).toBe(true)
  })

  it.each(['角', '角'.repeat(120), '角色绑定 · 林晓'])('accepts valid plain text %j', (title) => {
    expect(validateRouteRequest({ ...request, title })).toBe(true)
  })

  it.each(['', '　 ', '角'.repeat(121), '标题\n第二行', '标题\u007f', '标题\u0085', null, 42])(
    'rejects malformed title %j',
    (title) => {
      expect(validateRouteRequest({ ...request, title })).toBe(false)
    },
  )

  it('still rejects invalid targets with a valid title', () => {
    expect(validateRouteRequest({ ...request, target: { path: '//example.com' }, title: '成员' })).toBe(false)
  })
})
