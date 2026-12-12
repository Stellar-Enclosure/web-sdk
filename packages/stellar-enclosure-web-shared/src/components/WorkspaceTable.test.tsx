import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Button } from 'antd'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminThemeProvider } from '../theme/ThemeProvider'
import {
  WorkspaceOverflowTags,
  WorkspaceTable,
  compareWorkspaceCellValues,
  type WorkspaceTableColumn,
} from './WorkspaceTable'

interface DemoRow {
  id: number
  name: string
  code: string
  status: string
  tags: string[]
}

const DEMO_ROWS: DemoRow[] = [
  { id: 1, name: '星辰科技', code: 'test2', status: 'DISABLED', tags: ['tianquan', 'tianshu', 'yuheng', 'yaoguang'] },
  { id: 2, name: '平台治理中心', code: 'control', status: 'ACTIVE', tags: ['tianquan'] },
]

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('WorkspaceTable unified global table contract', () => {
  it('supports single-line rendering, built-in sorting, search/select column filtering, and right-fixed horizontal action bars', () => {
    const columns: WorkspaceTableColumn<DemoRow>[] = [
      { title: '名称', dataIndex: 'name', strong: true },
      { title: '编码', dataIndex: 'code', code: true },
      {
        title: '状态',
        dataIndex: 'status',
        filterOptions: [
          { label: '已启用', value: 'ACTIVE' },
          { label: '已停用', value: 'DISABLED' },
        ],
      },
      {
        title: '已开通应用',
        dataIndex: 'tags',
        render: (tags: string[]) => (
          <WorkspaceOverflowTags
            maxVisible={2}
            items={tags.map((t) => ({ key: t, label: t }))}
          />
        ),
      },
      {
        title: '操作',
        key: 'actions',
        isAction: true,
        render: () => (
          <>
            <Button type="link" size="small">编辑</Button>
            <Button type="link" size="small" danger>删除</Button>
          </>
        ),
      },
    ]

    const { container } = render(
      <div data-workbench-overlay-root="true">
        <AdminThemeProvider>
          <WorkspaceTable<DemoRow> rowKey="id" dataSource={DEMO_ROWS} columns={columns} />
        </AdminThemeProvider>
      </div>,
    )

    expect(screen.getByText('星辰科技')).toBeInTheDocument()
    expect(screen.getByText('平台治理中心')).toBeInTheDocument()
    expect(screen.getByText('+2')).toBeInTheDocument()

    // Action bar renders horizontally without wrapping
    const actionBars = container.querySelectorAll('[data-table-actions="true"]')
    expect(actionBars.length).toBe(2)
    expect((actionBars[0] as HTMLElement).style.flexWrap).toBe('nowrap')
    expect((actionBars[0] as HTMLElement).style.whiteSpace).toBe('nowrap')

    // Column sorting works on '编码' ('control' before 'test2')
    const sorters = container.querySelectorAll('.ant-table-thead .ant-table-column-sorters')
    fireEvent.click(sorters[1]!)
    const bodyRowsAfterAsc = container.querySelectorAll('.ant-table-tbody tr.ant-table-row')
    expect(bodyRowsAfterAsc[0]?.textContent).toContain('control')
    expect(bodyRowsAfterAsc[1]?.textContent).toContain('test2')

    // Built-in search filter on '名称'
    const filterTriggers = container.querySelectorAll('.ant-table-filter-trigger')
    expect(filterTriggers.length).toBeGreaterThanOrEqual(3)
    fireEvent.click(filterTriggers[0]!)
    const searchInput = screen.getByLabelText('筛选名称')
    fireEvent.change(searchInput, { target: { value: '星辰' } })
    fireEvent.click(screen.getByRole('button', { name: /筛\s*选/ }))
    expect(screen.getByText('星辰科技')).toBeInTheDocument()
    expect(screen.queryByText('平台治理中心')).not.toBeInTheDocument()
  })

  it('compares numeric, string, and empty values predictably', () => {
    expect(compareWorkspaceCellValues(2, 10)).toBeLessThan(0)
    expect(compareWorkspaceCellValues('P2', 'P10')).toBeLessThan(0)
    expect(compareWorkspaceCellValues('', 'alpha')).toBeGreaterThan(0)
    expect(compareWorkspaceCellValues(null, undefined)).toBe(0)
  })
})
