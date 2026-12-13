import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Button } from 'antd'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminThemeProvider } from '../theme/ThemeProvider'
import { evaluateWorkspaceColumnFilter, inferColumnFieldType } from './columnFilterRules'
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

  it('compares numeric, string, and empty values predictably', () => {
    expect(compareWorkspaceCellValues(2, 10)).toBeLessThan(0)
    expect(compareWorkspaceCellValues('P2', 'P10')).toBeLessThan(0)
    expect(compareWorkspaceCellValues('', 'alpha')).toBeGreaterThan(0)
    expect(compareWorkspaceCellValues(null, undefined)).toBe(0)
  })
})
