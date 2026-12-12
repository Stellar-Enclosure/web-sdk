import { SearchOutlined } from '@ant-design/icons'
import { Button, Input, Popover, Space, Table, Tag, Tooltip, Typography } from 'antd'
import type { TableColumnType, TableProps } from 'antd'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Key,
  type MouseEvent,
  type ReactNode,
} from 'react'

const WORKSPACE_TABLE_STYLE_ID = 'se-workspace-table-global-style'

const WORKSPACE_TABLE_CSS = `
:host {
  display: block;
  width: 100%;
  height: 100%;
}
.se-workspace-table-wrap {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 180px;
  overflow: hidden;
}
.se-workspace-table-wrap .ant-table-wrapper,
.se-workspace-table-wrap .ant-spin-nested-loading,
.se-workspace-table-wrap .ant-spin-container,
.se-workspace-table-wrap .ant-table,
.se-workspace-table-wrap .ant-table-container {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.se-workspace-table-wrap .ant-table-header {
  flex: 0 0 auto;
  overflow: hidden !important;
}
.se-workspace-table-wrap .ant-table-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: auto !important;
  overflow-y: auto !important;
}
.se-workspace-table-wrap .ant-table-thead > tr > th,
.se-workspace-table-wrap .ant-table-tbody > tr > td {
  white-space: nowrap;
  vertical-align: middle;
}
.se-workspace-table-wrap .ant-table-tbody > tr > td {
  height: 46px;
  padding-top: 8px !important;
  padding-bottom: 8px !important;
}
.se-workspace-table-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}
`

function ensureWorkspaceTableStyle(targetNode?: Node | null): void {
  if (typeof document === 'undefined') return
  const root = targetNode?.getRootNode?.()
  if (root && typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    if (root.getElementById(WORKSPACE_TABLE_STYLE_ID)) return
    const styleEl = document.createElement('style')
    styleEl.id = WORKSPACE_TABLE_STYLE_ID
    styleEl.textContent = WORKSPACE_TABLE_CSS
    root.appendChild(styleEl)
    return
  }
  if (document.getElementById(WORKSPACE_TABLE_STYLE_ID)) return
  const styleEl = document.createElement('style')
  styleEl.id = WORKSPACE_TABLE_STYLE_ID
  styleEl.textContent = WORKSPACE_TABLE_CSS
  document.head.appendChild(styleEl)
}

export interface WorkspaceEllipsisTextProps {
  readonly value?: ReactNode
  readonly tooltip?: ReactNode
  readonly placeholder?: ReactNode
  readonly mono?: boolean
  readonly code?: boolean
  readonly strong?: boolean
  readonly maxWidth?: number | string
  readonly style?: CSSProperties
}

export function WorkspaceEllipsisText({
  value,
  tooltip,
  placeholder = '—',
  mono = false,
  code = false,
  strong = false,
  maxWidth = '100%',
  style,
}: WorkspaceEllipsisTextProps) {
  const [overflowed, setOverflowed] = useState(false)

  const handleMouseEnter = useCallback((e: MouseEvent<HTMLSpanElement>) => {
    const el = e.currentTarget
    setOverflowed(el.scrollWidth > el.clientWidth + 1)
  }, [])

  if (value === null || value === undefined || value === '') {
    return <Typography.Text type="secondary">{placeholder}</Typography.Text>
  }

  const resolvedTooltip = tooltip !== undefined ? tooltip : overflowed ? value : undefined

  const content = code ? (
    <Typography.Text code strong={strong} style={{ margin: 0 }}>
      {value}
    </Typography.Text>
  ) : (
    <span className={mono ? 'se-workspace-table-mono' : undefined} style={{ fontWeight: strong ? 600 : undefined }}>
      {value}
    </span>
  )

  const inner = (
    <span
      onMouseEnter={handleMouseEnter}
      style={{
        display: 'inline-block',
        maxWidth,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        verticalAlign: 'middle',
        ...style,
      }}
    >
      {content}
    </span>
  )

  if (!resolvedTooltip) {
    return inner
  }

  return (
    <Tooltip title={resolvedTooltip} placement="topLeft">
      {inner}
    </Tooltip>
  )
}

export interface WorkspaceOverflowTagItem {
  readonly key: Key
  readonly label: ReactNode
  readonly color?: string
  readonly detail?: ReactNode
}

export interface WorkspaceOverflowTagsProps {
  readonly items: readonly WorkspaceOverflowTagItem[]
  readonly maxVisible?: number
  readonly tagMaxWidth?: number
  readonly emptyText?: ReactNode
  readonly popoverTitle?: ReactNode
  readonly renderPopoverContent?: () => ReactNode
  readonly extraInline?: ReactNode
  readonly alwaysShowPopover?: boolean
}

export function WorkspaceOverflowTags({
  items,
  maxVisible = 2,
  tagMaxWidth = 136,
  emptyText = '—',
  popoverTitle,
  renderPopoverContent,
  extraInline,
  alwaysShowPopover = false,
}: WorkspaceOverflowTagsProps) {
  if (items.length === 0 && !extraInline) {
    return <Typography.Text type="secondary">{emptyText}</Typography.Text>
  }

  const visibleItems = items.slice(0, Math.max(1, maxVisible))
  const hiddenCount = Math.max(0, items.length - visibleItems.length)
  const shouldWrapPopover =
    items.length > 0 && (hiddenCount > 0 || alwaysShowPopover || renderPopoverContent !== undefined)

  const pillRow = (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'nowrap',
        gap: 4,
        maxWidth: '100%',
        whiteSpace: 'nowrap',
        cursor: shouldWrapPopover ? 'pointer' : undefined,
      }}
    >
      {items.length === 0 ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {emptyText}
        </Typography.Text>
      ) : (
        visibleItems.map((item) => (
          <Tag
            key={item.key}
            color={item.color}
            style={{
              margin: 0,
              maxWidth: tagMaxWidth,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              display: 'inline-block',
              verticalAlign: 'middle',
            }}
          >
            {item.label}
          </Tag>
        ))
      )}
      {hiddenCount > 0 && (
        <Tag color="processing" style={{ margin: 0, fontWeight: 600 }}>
          +{hiddenCount}
        </Tag>
      )}
    </span>
  )

  const defaultPopoverBody = (
    <div style={{ maxWidth: 420, maxHeight: 280, overflowY: 'auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {items.map((item) => (
          <Tag key={item.key} color={item.color} style={{ margin: 0 }}>
            <span>{item.label}</span>
            {item.detail ? <span style={{ marginLeft: 4, opacity: 0.8 }}>{item.detail}</span> : null}
          </Tag>
        ))}
      </div>
    </div>
  )

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'nowrap',
        gap: 6,
        whiteSpace: 'nowrap',
      }}
    >
      {shouldWrapPopover ? (
        <Popover
          trigger="hover"
          placement="topLeft"
          title={popoverTitle}
          content={renderPopoverContent ? renderPopoverContent() : defaultPopoverBody}
        >
          {pillRow}
        </Popover>
      ) : (
        pillRow
      )}
      {extraInline}
    </span>
  )
}

export interface WorkspaceActionBarProps {
  readonly children: ReactNode
  readonly gap?: number
}

export function WorkspaceActionBar({ children, gap = 4 }: WorkspaceActionBarProps) {
  return (
    <span
      data-table-actions="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'nowrap',
        whiteSpace: 'nowrap',
        gap,
      }}
    >
      {children}
    </span>
  )
}

export interface WorkspaceColumnFilterOption {
  readonly label: string
  readonly value: string | number | boolean
}

export interface WorkspaceTableColumn<RecordType extends object> extends TableColumnType<RecordType> {
  readonly isAction?: boolean
  readonly sortable?: boolean
  readonly sortValue?: (record: RecordType) => string | number | boolean | null | undefined
  readonly columnFilter?: 'none' | 'search' | 'select'
  readonly filterOptions?: readonly WorkspaceColumnFilterOption[]
  readonly filterValue?: (
    record: RecordType,
  ) => string | number | boolean | readonly (string | number | boolean)[] | null | undefined
  readonly ellipsisTooltip?: boolean
  readonly mono?: boolean
  readonly code?: boolean
  readonly strong?: boolean
}

export interface WorkspaceTableProps<RecordType extends object>
  extends Omit<TableProps<RecordType>, 'columns' | 'pagination'> {
  readonly columns: readonly WorkspaceTableColumn<RecordType>[]
  readonly minScrollX?: number | string
}

function extractByDataIndex(record: unknown, dataIndex: TableColumnType<any>['dataIndex']): unknown {
  if (!record || typeof record !== 'object' || dataIndex === undefined || dataIndex === null) {
    return undefined
  }
  if (Array.isArray(dataIndex)) {
    let cur: unknown = record
    for (const seg of dataIndex) {
      if (cur === null || cur === undefined || typeof cur !== 'object') return undefined
      cur = (cur as Record<string | number, unknown>)[seg]
    }
    return cur
  }
  return (record as Record<string | number, unknown>)[dataIndex as string | number]
}

export function compareWorkspaceCellValues(aRaw: unknown, bRaw: unknown): number {
  const aEmpty = aRaw === null || aRaw === undefined || aRaw === ''
  const bEmpty = bRaw === null || bRaw === undefined || bRaw === ''
  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1
  if (bEmpty) return -1
  if (typeof aRaw === 'number' && typeof bRaw === 'number') {
    return aRaw - bRaw
  }
  if (typeof aRaw === 'boolean' && typeof bRaw === 'boolean') {
    return Number(aRaw) - Number(bRaw)
  }
  return String(aRaw).localeCompare(String(bRaw), 'zh-CN', { numeric: true, sensitivity: 'base' })
}

export function WorkspaceTable<RecordType extends object>({
  columns,
  minScrollX = 'max-content',
  scroll,
  size = 'middle',
  ...restProps
}: WorkspaceTableProps<RecordType>) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [measuredBodyHeight, setMeasuredBodyHeight] = useState<number | undefined>(undefined)

  const rowCount = restProps.dataSource?.length ?? 0

  useEffect(() => {
    const el = wrapRef.current
    ensureWorkspaceTableStyle(el)
    if (!el) return

    const updateHeight = () => {
      const totalHeight = el.clientHeight
      if (totalHeight <= 80) return
      const thead = el.querySelector('.ant-table-thead') as HTMLElement | null
      const headerHeight = thead?.offsetHeight || 46
      const nextBodyHeight = Math.max(140, Math.floor(totalHeight - headerHeight - 2))
      setMeasuredBodyHeight((prev) => (prev === nextBodyHeight ? prev : nextBodyHeight))
    }

    const rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(updateHeight) : 0
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
      }
    }

    const observer = new ResizeObserver(() => {
      updateHeight()
    })
    observer.observe(el)
    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [columns.length, rowCount])

  const normalizedColumns = useMemo<TableColumnType<RecordType>[]>(() => {
    return columns.map((col, colIdx) => {
      const {
        isAction,
        sortable,
        sortValue,
        columnFilter,
        filterOptions,
        filterValue,
        ellipsisTooltip = true,
        mono,
        code,
        strong,
        render,
        sorter,
        filters,
        filterDropdown,
        onFilter,
        fixed,
        ...restCol
      } = col

      const actionCol = Boolean(isAction || restCol.key === 'actions')
      const nextCol: TableColumnType<RecordType> = {
        ...restCol,
        key: restCol.key ?? (typeof restCol.dataIndex === 'string' ? restCol.dataIndex : `col-${colIdx}`),
        fixed: actionCol ? (fixed ?? 'right') : fixed,
      }

      // 1. Built-in column sorting
      if (sorter !== undefined) {
        nextCol.sorter = sorter
      } else if (!actionCol && sortable !== false && (sortValue !== undefined || restCol.dataIndex !== undefined)) {
        nextCol.sorter = (a: RecordType, b: RecordType) => {
          const av = sortValue ? sortValue(a) : extractByDataIndex(a, restCol.dataIndex)
          const bv = sortValue ? sortValue(b) : extractByDataIndex(b, restCol.dataIndex)
          return compareWorkspaceCellValues(
            Array.isArray(av) ? av.length : av,
            Array.isArray(bv) ? bv.length : bv,
          )
        }
      }

      // 2. Built-in column filtering (select options or keyword search)
      if (filters !== undefined || filterDropdown !== undefined) {
        nextCol.filters = filters
        nextCol.filterDropdown = filterDropdown
        nextCol.onFilter = onFilter
      } else if (!actionCol && columnFilter !== 'none') {
        const resolvedMode =
          columnFilter ??
          (filterOptions && filterOptions.length > 0
            ? 'select'
            : filterValue !== undefined || restCol.dataIndex !== undefined
              ? 'search'
              : 'none')

        if (resolvedMode === 'select' && filterOptions && filterOptions.length > 0) {
          nextCol.filters = filterOptions.map((opt) => ({ text: opt.label, value: opt.value }))
          nextCol.onFilter =
            onFilter ??
            ((val, record) => {
              const raw = filterValue ? filterValue(record) : extractByDataIndex(record, restCol.dataIndex)
              if (Array.isArray(raw)) {
                return raw.some((item) => String(item) === String(val))
              }
              return String(raw ?? '') === String(val)
            })
        } else if (resolvedMode === 'search' && (filterValue !== undefined || restCol.dataIndex !== undefined)) {
          const titleLabel = typeof restCol.title === 'string' ? restCol.title : '当前列'
          nextCol.filterDropdown = ({ setSelectedKeys, selectedKeys, confirm, clearFilters }) => (
            <div style={{ padding: 8, width: 220 }} onKeyDown={(e) => e.stopPropagation()}>
              <Input
                aria-label={`筛选${titleLabel}`}
                placeholder={`筛选 ${titleLabel}`}
                value={String(selectedKeys[0] ?? '')}
                onChange={(e) => setSelectedKeys(e.target.value ? [e.target.value] : [])}
                onPressEnter={() => confirm()}
                allowClear
                style={{ marginBottom: 8, display: 'block' }}
              />
              <Space size={6} style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button
                  size="small"
                  onClick={() => {
                    clearFilters?.()
                    confirm()
                  }}
                >
                  重置
                </Button>
                <Button type="primary" size="small" icon={<SearchOutlined />} onClick={() => confirm()}>
                  筛选
                </Button>
              </Space>
            </div>
          )
          nextCol.filterIcon = (filtered: boolean) => (
            <SearchOutlined style={{ color: filtered ? '#315ACB' : undefined }} />
          )
          nextCol.onFilter =
            onFilter ??
            ((val, record) => {
              const needle = String(val ?? '').trim().toLowerCase()
              if (!needle) return true
              const raw = filterValue ? filterValue(record) : extractByDataIndex(record, restCol.dataIndex)
              if (Array.isArray(raw)) {
                return raw.some((item) => String(item ?? '').toLowerCase().includes(needle))
              }
              return String(raw ?? '').toLowerCase().includes(needle)
            })
        }
      }

      // 3. Unified single-line cell rendering
      if (actionCol) {
        nextCol.render = render
          ? (value, record, index) => {
              const out = render(value, record, index)
              if (out && typeof out === 'object' && !('$$typeof' in out) && ('children' in out || 'props' in out)) {
                const cell = out as { children?: ReactNode; props?: Record<string, unknown> }
                return { ...cell, children: <WorkspaceActionBar>{cell.children}</WorkspaceActionBar> }
              }
              return <WorkspaceActionBar>{out as ReactNode}</WorkspaceActionBar>
            }
          : undefined
      } else if (render) {
        nextCol.render = render
      } else if (ellipsisTooltip) {
        nextCol.render = (value: unknown) => (
          <WorkspaceEllipsisText
            value={value === null || value === undefined ? undefined : (value as ReactNode)}
            mono={mono}
            code={code}
            strong={strong}
          />
        )
      }

      return nextCol
    })
  }, [columns])

  const resolvedScroll = useMemo<TableProps<RecordType>['scroll']>(() => {
    const x = scroll?.x ?? minScrollX
    const y = scroll?.y ?? measuredBodyHeight
    return y !== undefined ? { ...scroll, x, y } : { ...scroll, x }
  }, [minScrollX, measuredBodyHeight, scroll])

  return (
    <div ref={wrapRef} className="se-workspace-table-wrap" data-workspace-table="true">
      <Table<RecordType>
        {...restProps}
        size={size}
        pagination={false}
        columns={normalizedColumns}
        scroll={resolvedScroll}
      />
    </div>
  )
}
