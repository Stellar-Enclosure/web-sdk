import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DashboardLoading } from './DashboardLoading'

describe('DashboardLoading', () => {
  afterEach(() => {
    cleanup()
    document.getElementById('se-dashboard-loading-global-style')?.remove()
  })

  it('renders a structured full-width skeleton and hides children while loading', () => {
    render(
      <DashboardLoading loading>
        <div>loaded report body</div>
      </DashboardLoading>,
    )

    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-busy', 'true')
    expect(status).toHaveAttribute('aria-label', '正在加载报表数据...')
    expect(screen.getAllByTestId('se-dashboard-loading-kpi-card')).toHaveLength(6)
    expect(screen.getAllByTestId('se-dashboard-loading-chart-card')).toHaveLength(2)
    expect(screen.getAllByTestId('se-dashboard-loading-table-card')).toHaveLength(2)
    expect(screen.queryByText('loaded report body')).not.toBeInTheDocument()
    expect(document.getElementById('se-dashboard-loading-global-style')).not.toBeNull()
  })

  it('renders children directly when loading is false', () => {
    render(
      <DashboardLoading loading={false}>
        <div>loaded report body</div>
      </DashboardLoading>,
    )

    expect(screen.getByText('loaded report body')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('wraps loaded children with a spinning overlay when refreshing', () => {
    render(
      <DashboardLoading loading={false} refreshing delay={0} description="正在刷新...">
        <div>loaded report body</div>
      </DashboardLoading>,
    )

    expect(screen.getByText('loaded report body')).toBeInTheDocument()
    expect(screen.getByText('正在刷新...')).toBeInTheDocument()
  })

  it('supports custom KPI rows, hidden chart row, and full-width table panel', () => {
    render(
      <DashboardLoading
        loading
        kpiCount={4}
        kpiRows={2}
        chartColumns={[]}
        tableColumns={[24]}
        tableRows={3}
        testId="custom-loading"
      />,
    )

    expect(screen.getAllByTestId('custom-loading-kpi-row')).toHaveLength(2)
    expect(screen.getAllByTestId('custom-loading-kpi-card')).toHaveLength(8)
    expect(screen.queryByTestId('custom-loading-chart-row')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('custom-loading-table-card')).toHaveLength(1)
  })

  it('injects styles into the host ShadowRoot when rendered inside Wujie', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const mount = document.createElement('div')
    shadow.appendChild(mount)

    try {
      render(<DashboardLoading loading />, { container: mount })
      expect(shadow.getElementById('se-dashboard-loading-global-style')).not.toBeNull()
      expect(document.getElementById('se-dashboard-loading-global-style')).toBeNull()
    } finally {
      host.remove()
    }
  })
})
