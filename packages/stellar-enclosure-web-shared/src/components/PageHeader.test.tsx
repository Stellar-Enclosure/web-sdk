import { render, screen } from '@testing-library/react'
import { Button } from 'antd'
import { describe, expect, it } from 'vitest'
import { PageHeader } from './PageHeader'
import { PageTemplate } from './PageTemplate'

describe('PageHeader', () => {
  it('renders breadcrumbs, title and actions without legacy subtitles', () => {
    const legacyHeader = { title: '配置资源', subtitle: '旧版页头说明' }
    render(
      <PageHeader
        {...legacyHeader}
        breadcrumbs={[{ title: '配置中心' }, { title: '配置资源' }]}
        extra={<Button>新建配置</Button>}
      />,
    )

    expect(screen.getByRole('heading', { name: '配置资源' })).toBeInTheDocument()
    expect(screen.getByText('配置中心')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新建配置' })).toBeInTheDocument()
    expect(screen.queryByText(legacyHeader.subtitle)).not.toBeInTheDocument()
  })
})

describe('PageTemplate', () => {
  it('keeps the page title, action and content when older callers send a subtitle', () => {
    const legacyPage = { title: '审计', subtitle: '旧版页面说明' }
    render(
      <PageTemplate
        {...legacyPage}
        extra={<Button aria-label="刷新审计">刷新</Button>}
        pageState={{ loading: false, empty: false, error: null }}
      >
        审计记录
      </PageTemplate>,
    )

    expect(screen.getByRole('heading', { name: '审计' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '刷新审计' })).toBeInTheDocument()
    expect(screen.getByText('审计记录')).toBeInTheDocument()
    expect(screen.queryByText(legacyPage.subtitle)).not.toBeInTheDocument()
  })
})
