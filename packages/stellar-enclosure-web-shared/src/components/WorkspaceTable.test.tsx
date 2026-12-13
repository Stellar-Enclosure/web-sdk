import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Button } from 'antd'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminThemeProvider } from '../theme/ThemeProvider'
import { evaluateWorkspaceColumnFilter, inferColumnFieldType } from './columnFilterRules'
import { WorkspaceList } from './WorkspaceList'
import {
  WorkspaceOverflowTags,
  WorkspaceTable,
  clearWorkspaceTableScrollCache,
  compareWorkspaceCellValues,
  type WorkspaceTableColumn,
} from './WorkspaceTable'

interface DemoRow {
  id: number
  name: string
  code: string
  status: string
  latencyMs: number
  createdAt: string
  tags: string[]
}

const DEMO_ROWS: DemoRow[] = [
  {
    id: 1,
    name: '星辰科技',
    code: 'test2',
    status: 'DISABLED',
    latencyMs: 1280,
    createdAt: '2026-12-10 10:00:00',
    tags: ['tianquan', 'tianshu', 'yuheng', 'yaoguang'],
  },
  {
    id: 2,
    name: '平台治理中心',
    code: 'control',
    status: 'ACTIVE',
    latencyMs: 145,
    createdAt: '2026-12-13 18:30:00',
    tags: ['tianquan'],
  },
]

afterEach(() => {
  cleanup()
  clearWorkspaceTableScrollCache()
  vi.restoreAllMocks()
})

describe('WorkspaceTable unified global table contract', () => {
  it('supports single-line rendering, built-in sorting, field-type rule filtering, and right-fixed horizontal action bars', () => {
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
      { title: '耗时(ms)', dataIndex: 'latencyMs', fieldType: 'number', align: 'right' },
      { title: '创建时间', dataIndex: 'createdAt', fieldType: 'datetime' },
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

    // Built-in rule filter on '名称' (text rule)
    const filterTriggers = container.querySelectorAll('.ant-table-filter-trigger')
    expect(filterTriggers.length).toBeGreaterThanOrEqual(5)
    fireEvent.click(filterTriggers[0]!)
    const searchInput = screen.getByLabelText('筛选名称')
    fireEvent.change(searchInput, { target: { value: '星辰' } })
    fireEvent.click(screen.getByRole('button', { name: /筛\s*选/ }))
    expect(screen.getByText('星辰科技')).toBeInTheDocument()
    expect(screen.queryByText('平台治理中心')).not.toBeInTheDocument()
  })

  it('evaluates text, number, enum, and datetime filter rules accurately', () => {
    expect(evaluateWorkspaceColumnFilter('batchAudit', { type: 'text', op: 'starts_with', val: 'batch' })).toBe(true)
    expect(evaluateWorkspaceColumnFilter('batchAudit', { type: 'text', op: 'ends_with', val: 'Submit' })).toBe(false)
    expect(evaluateWorkspaceColumnFilter('', { type: 'text', op: 'is_empty' })).toBe(true)
    expect(
      evaluateWorkspaceColumnFilter('batchAudit', {
        type: 'text',
        op: 'contains',
        val: 'batch',
        logic: 'AND',
        op2: 'not_contains',
        valB: 'Submit',
      }),
    ).toBe(true)

    expect(evaluateWorkspaceColumnFilter(500, { type: 'number', op: 'between', val: '200', val2: '800' })).toBe(true)
    expect(evaluateWorkspaceColumnFilter(1200, { type: 'number', op: 'between', val: '200', val2: '800' })).toBe(false)
    expect(evaluateWorkspaceColumnFilter(500, { type: 'number', op: 'gt', val: '499' })).toBe(true)

    expect(
      evaluateWorkspaceColumnFilter('ACTIVE', { type: 'enum', op: 'in', selectedValues: ['ACTIVE', 'DRAFT'] }),
    ).toBe(true)
    expect(
      evaluateWorkspaceColumnFilter('ACTIVE', { type: 'enum', op: 'not_in', selectedValues: ['ACTIVE'] }),
    ).toBe(false)

    expect(
      evaluateWorkspaceColumnFilter('2026-12-13 14:20:00', {
        type: 'datetime',
        op: 'between',
        val: '2026-12-11',
        val2: '2026-12-13',
      }),
    ).toBe(true)
    expect(
      evaluateWorkspaceColumnFilter('2026-12-09 14:20:00', {
        type: 'datetime',
        op: 'date_eq',
        val: '2026-12-13',
      }),
    ).toBe(false)

    expect(inferColumnFieldType('状态', 'status', true, ['ACTIVE'])).toBe('enum')
    expect(inferColumnFieldType('耗时(ms)', 'latencyMs', false, [120, 450])).toBe('number')
    expect(inferColumnFieldType('更新时间', 'updatedAt', false, ['2026-12-13 10:00:00'])).toBe('datetime')
    expect(inferColumnFieldType('名称', 'name', false, ['星垣'])).toBe('text')
  })

  it('persists horizontal and vertical scroll positions independently per table/route without cross-table interference', () => {
    const columns: WorkspaceTableColumn<DemoRow>[] = [
      { title: '名称', dataIndex: 'name', width: 200 },
      { title: '编码', dataIndex: 'code', width: 200 },
    ]

    // 1. Mount Page A table and scroll to the far right (scrollLeft=240, scrollTop=80)
    const viewA = render(
      <AdminThemeProvider>
        <WorkspaceTable<DemoRow>
          rowKey="id"
          scrollCacheKey="/iam/users::table"
          scroll={{ x: 800, y: 300 }}
          dataSource={DEMO_ROWS}
          columns={columns}
        />
      </AdminThemeProvider>,
    )
    const bodyA = viewA.container.querySelector('.ant-table-body') as HTMLElement
    expect(bodyA).not.toBeNull()
    bodyA.scrollLeft = 240
    bodyA.scrollTop = 80
    fireEvent.scroll(bodyA)
    viewA.unmount()

    // 2. Mount Page B table (different route key) and scroll it to the far left (0, 0)
    const viewB = render(
      <AdminThemeProvider>
        <WorkspaceTable<DemoRow>
          rowKey="id"
          scrollCacheKey="/iam/staffs::table"
          scroll={{ x: 800, y: 300 }}
          dataSource={DEMO_ROWS}
          columns={columns}
        />
      </AdminThemeProvider>,
    )
    const bodyB = viewB.container.querySelector('.ant-table-body') as HTMLElement
    expect(bodyB.scrollLeft).toBe(0)
    expect(bodyB.scrollTop).toBe(0)
    bodyB.scrollLeft = 0
    bodyB.scrollTop = 0
    fireEvent.scroll(bodyB)
    viewB.unmount()

    // 3. Remount Page A table -> must restore Page A's own scroll position (240, 80), unaffected by Page B
    const viewA2 = render(
      <AdminThemeProvider>
        <WorkspaceTable<DemoRow>
          rowKey="id"
          scrollCacheKey="/iam/users::table"
          scroll={{ x: 800, y: 300 }}
          dataSource={DEMO_ROWS}
          columns={columns}
        />
      </AdminThemeProvider>,
    )
    const bodyA2 = viewA2.container.querySelector('.ant-table-body') as HTMLElement
    const headerA2 = viewA2.container.querySelector('.ant-table-header') as HTMLElement | null
    expect(bodyA2.scrollLeft).toBe(240)
    expect(bodyA2.scrollTop).toBe(80)
    if (headerA2) {
      expect(headerA2.scrollLeft).toBe(240)
    }
  })

  it('compares numeric, string, and empty values predictably', () => {
    expect(compareWorkspaceCellValues(2, 10)).toBeLessThan(0)
    expect(compareWorkspaceCellValues('P2', 'P10')).toBeLessThan(0)
    expect(compareWorkspaceCellValues('', 'alpha')).toBeGreaterThan(0)
    expect(compareWorkspaceCellValues(null, undefined)).toBe(0)
  })

  it('renders leftmost row selection, current-page select-all, and continuous rank numbers across pages', () => {
    const columns: WorkspaceTableColumn<DemoRow>[] = [
      { title: '名称', dataIndex: 'name', width: 160 },
      { title: '编码', dataIndex: 'code', width: 120 },
    ]
    const page2Rows: DemoRow[] = [
      { ...DEMO_ROWS[0]!, id: 21, name: '第三行', code: 'row-21' },
      { ...DEMO_ROWS[1]!, id: 22, name: '第四行', code: 'row-22' },
    ]

    const { container, rerender } = render(
      <AdminThemeProvider>
        <WorkspaceList
          ariaLabel="选择与序号列表"
          pageState={{ loading: false, error: null, empty: false }}
          pagination={{
            mode: 'page',
            current: 1,
            pageSize: 20,
            total: 42,
            onChange: vi.fn(),
          }}
          table={<WorkspaceTable<DemoRow> rowKey="id" dataSource={DEMO_ROWS} columns={columns} />}
        />
      </AdminThemeProvider>,
    )

    // Leftmost column is selection checkbox, second column is '#' rank
    const headerCells = Array.from(container.querySelectorAll('.ant-table-thead th'))
    expect(headerCells[0]?.className).toContain('ant-table-selection-column')
    expect(headerCells[1]?.textContent?.trim()).toBe('#')

    // Page 1 ranks are 1, 2
    const page1Ranks = Array.from(container.querySelectorAll('[data-workspace-rank]')).map((el) =>
      el.getAttribute('data-workspace-rank'),
    )
    expect(page1Ranks).toEqual(['1', '2'])

    // Click select-all checkbox in header -> selects both rows on current page and displays count
    const checkboxes = container.querySelectorAll<HTMLInputElement>(
      '.ant-table-selection-column input[type="checkbox"]',
    )
    expect(checkboxes.length).toBe(3) // 1 header select-all + 2 body rows
    fireEvent.click(checkboxes[0]!)
    expect(screen.getByTestId('workspace-list-selected-count')).toHaveTextContent('已选 2 条')

    // Switch to page 2 -> ranks continue at 21, 22 and previous page selection is cleared
    rerender(
      <AdminThemeProvider>
        <WorkspaceList
          ariaLabel="选择与序号列表"
          pageState={{ loading: false, error: null, empty: false }}
          pagination={{
            mode: 'page',
            current: 2,
            pageSize: 20,
            total: 42,
            onChange: vi.fn(),
          }}
          table={<WorkspaceTable<DemoRow> rowKey="id" dataSource={page2Rows} columns={columns} />}
        />
      </AdminThemeProvider>,
    )

    const page2Ranks = Array.from(container.querySelectorAll('[data-workspace-rank]')).map((el) =>
      el.getAttribute('data-workspace-rank'),
    )
    expect(page2Ranks).toEqual(['21', '22'])
    expect(screen.queryByTestId('workspace-list-selected-count')).toBeNull()
  })
})
