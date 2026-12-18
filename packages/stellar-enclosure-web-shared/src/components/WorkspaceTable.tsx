import { FilterFilled, FilterOutlined } from '@ant-design/icons'
import { Button, Checkbox, Input, Popover, Space, Table, Tag, Tooltip, Typography } from 'antd'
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
import {
  getWorkspaceFieldTypeLabel,
  getWorkspaceFilterOperators,
  deserializeFilterRule,
  evaluateWorkspaceColumnFilter,
  inferColumnFieldType,
  isWorkspaceFilterRuleActive,
  serializeFilterRule,
  type TextFilterOp,
  type WorkspaceColumnFieldType,
  type WorkspaceColumnFilterRule,
  type WorkspaceFilterOperator,
} from './columnFilterRules'
import { useEmbeddedWorkbench } from '../workbench/EmbeddedWorkbench'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import { useWorkspaceListContext } from './workspaceListContext'

interface StoredScrollPosition {
  readonly scrollLeft: number
  readonly scrollTop: number
}

const MAX_SCROLL_CACHE_ENTRIES = 200
const workspaceTableScrollCache = new Map<string, StoredScrollPosition>()

export function clearWorkspaceTableScrollCache(): void {
  workspaceTableScrollCache.clear()
}

function saveTableScrollPosition(key: string, pos: StoredScrollPosition): void {
  if (workspaceTableScrollCache.has(key)) {
    workspaceTableScrollCache.delete(key)
  } else if (workspaceTableScrollCache.size >= MAX_SCROLL_CACHE_ENTRIES) {
    const oldest = workspaceTableScrollCache.keys().next().value
    if (oldest !== undefined) workspaceTableScrollCache.delete(oldest)
  }
  workspaceTableScrollCache.set(key, pos)
}

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null
  return (el.querySelector('.ant-table-body') ?? el.querySelector('.ant-table-content')) as HTMLElement | null
}

function isScrollElementVisible(el: HTMLElement): boolean {
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return true
  }
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

const WORKSPACE_TABLE_STYLE_ID = 'se-workspace-table-global-style'

const WORKSPACE_TABLE_CSS = `
:host {
  display: block;
  width: 100%;
  height: 100%;
}
.se-workspace-table-wrap {
  flex: 1 1 0%;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 180px;
  overflow: hidden;
  background: #FFFFFF;
}
.se-workspace-table-wrap .ant-table-wrapper,
.se-workspace-table-wrap .ant-spin-nested-loading,
.se-workspace-table-wrap .ant-spin-container,
.se-workspace-table-wrap .ant-table,
.se-workspace-table-wrap .ant-table-container {
  flex: 1 1 0%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
}
.se-workspace-table-wrap .ant-table-header {
  flex: 0 0 auto;
  overflow: hidden !important;
}
.se-workspace-table-wrap .ant-table-body {
  flex: 1 1 0%;
  min-height: var(--se-table-body-h, 200px) !important;
  height: var(--se-table-body-h, 100%) !important;
  max-height: var(--se-table-body-h, 100%) !important;
  overflow-x: auto !important;
  overflow-y: auto !important;
  background: #FFFFFF;
}
.se-workspace-table-wrap .ant-table-placeholder > td {
  border-bottom: none !important;
  height: calc(var(--se-table-body-h, 240px) - 8px);
  vertical-align: middle;
}
.se-workspace-table-wrap .ant-table-thead > tr > th {
  background: #F5F7FB !important;
  color: #334155;
  font-weight: 600;
  font-size: 12.5px;
  height: 38px;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
  white-space: nowrap;
  vertical-align: middle;
}
.se-workspace-table-wrap .ant-table-tbody > tr > td {
  height: 40px;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
  white-space: nowrap;
  vertical-align: middle;
}
.se-workspace-table-wrap .ant-table-tbody > tr:hover > td {
  background: #F5F8FF !important;
}
.se-workspace-table-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}
.se-workspace-table-wrap .ant-table-selection-column {
  text-align: center !important;
  padding-inline: 6px !important;
}
.se-workspace-table-wrap .se-workspace-table-rank-col {
  color: #64748B;
  text-align: center !important;
  padding-inline: 6px !important;
  user-select: none;
}
.se-col-filter-panel {
  width: 280px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #FFFFFF;
}
.se-col-filter-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid #EEF2F7;
}
.se-col-filter-title {
  font-size: 12.5px;
  font-weight: 600;
  color: #18253C;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.se-col-filter-badge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #EAF0FD;
  color: #315ACB;
  font-weight: 500;
  flex-shrink: 0;
}
.se-col-filter-select {
  width: 100%;
  height: 28px;
  border: 1px solid #D9E2EC;
  border-radius: 4px;
  padding: 0 8px;
  font-size: 12.5px;
  color: #18253C;
  background: #FFFFFF;
  outline: none;
}
.se-col-filter-select:focus {
  border-color: #315ACB;
}
.se-col-filter-date {
  width: 100%;
  height: 28px;
  border: 1px solid #D9E2EC;
  border-radius: 4px;
  padding: 0 8px;
  font-size: 12.5px;
  color: #18253C;
  background: #FFFFFF;
  outline: none;
}
.se-col-filter-date:focus {
  border-color: #315ACB;
}
.se-col-filter-enum-list {
  max-height: 164px;
  overflow-y: auto;
  border: 1px solid #EEF2F7;
  border-radius: 4px;
  padding: 4px 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.se-col-filter-enum-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}
.se-col-filter-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.se-col-filter-preset-btn {
  height: 22px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid #E3E8F1;
  background: #F8FAFD;
  color: #334155;
  font-size: 11.5px;
  cursor: pointer;
}
.se-col-filter-preset-btn:hover {
  border-color: #315ACB;
  color: #315ACB;
}
.se-col-filter-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 6px;
  border-top: 1px solid #EEF2F7;
}
`

function ensureWorkspaceTableStyle(targetNode?: Node | null): void {
  if (typeof document === 'undefined') return
  const root = targetNode?.getRootNode?.()
  if (root && typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    const existing = root.getElementById(WORKSPACE_TABLE_STYLE_ID)
    if (existing) {
      if (existing.textContent !== WORKSPACE_TABLE_CSS) existing.textContent = WORKSPACE_TABLE_CSS
      return
    }
    const styleEl = document.createElement('style')
    styleEl.id = WORKSPACE_TABLE_STYLE_ID
    styleEl.textContent = WORKSPACE_TABLE_CSS
    root.appendChild(styleEl)
    return
  }
  const existing = document.getElementById(WORKSPACE_TABLE_STYLE_ID)
  if (existing) {
    if (existing.textContent !== WORKSPACE_TABLE_CSS) existing.textContent = WORKSPACE_TABLE_CSS
    return
  }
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
  readonly fieldType?: WorkspaceColumnFieldType
  readonly columnFilter?: 'none' | 'search' | 'select' | 'rule'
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
  readonly scrollCacheKey?: string
  readonly selectable?: boolean
  readonly showRowNumber?: boolean
  readonly rowNumberOffset?: number
  readonly rowNumberTitle?: ReactNode
}

function resolveWorkspaceRowKey<RecordType extends object>(
  record: RecordType,
  index: number,
  rowKey: TableProps<RecordType>['rowKey'],
): Key {
  if (typeof rowKey === 'function') {
    return rowKey(record, index)
  }
  if (typeof rowKey === 'string') {
    const val = (record as Record<string, unknown>)[rowKey]
    if (typeof val === 'string' || typeof val === 'number') return val
  }
  const fallback = (record as Record<string, unknown>).key ?? (record as Record<string, unknown>).id
  if (typeof fallback === 'string' || typeof fallback === 'number') return fallback
  return index
}

function extractByDataIndex(record: unknown, dataIndex: TableColumnType<Record<string, unknown>>['dataIndex']): unknown {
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

function formatUtcDateOffset(daysOffset: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + daysOffset)
  return d.toISOString().slice(0, 10)
}

interface RuleFilterDropdownProps {
  readonly titleLabel: string
  readonly fieldType: WorkspaceColumnFieldType
  readonly selectedKeys: readonly Key[]
  readonly setSelectedKeys: (keys: Key[]) => void
  readonly confirm: () => void
  readonly clearFilters?: () => void
  readonly filterOptions?: readonly WorkspaceColumnFilterOption[]
  readonly sampleValues: readonly unknown[]
}

function RuleFilterDropdown({
  titleLabel,
  fieldType,
  selectedKeys,
  setSelectedKeys,
  confirm,
  clearFilters,
  filterOptions,
  sampleValues,
}: RuleFilterDropdownProps) {
  const { isEn } = usePlatformLocale()
  const ops = getWorkspaceFilterOperators(fieldType, isEn)
  const textOps = getWorkspaceFilterOperators('text', isEn)
  const parsedExisting = deserializeFilterRule(selectedKeys[0])

  const defaultRule: WorkspaceColumnFilterRule = {
    type: fieldType,
    op: ops[0]!.value,
    val: '',
    val2: '',
    logic: 'AND',
    op2: '',
    valB: '',
    selectedValues: [],
  }

  const rule: WorkspaceColumnFilterRule =
    parsedExisting && parsedExisting.type === fieldType ? parsedExisting : defaultRule

  const updateRule = (patch: Partial<WorkspaceColumnFilterRule>) => {
    const next: WorkspaceColumnFilterRule = { ...rule, ...patch, type: fieldType }
    if (isWorkspaceFilterRuleActive(next) || next.op !== ops[0]!.value || next.op2) {
      setSelectedKeys([serializeFilterRule(next)])
    } else {
      setSelectedKeys([])
    }
  }

  const applyAndConfirm = () => {
    if (isWorkspaceFilterRuleActive(rule)) {
      setSelectedKeys([serializeFilterRule(rule)])
    } else {
      clearFilters?.()
      setSelectedKeys([])
    }
    confirm()
  }

  const opMeta = ops.find((o) => o.value === rule.op) ?? ops[0]!

  const numericBounds = useMemo(() => {
    if (fieldType !== 'number') return null
    const nums = sampleValues
      .map((v) => Number(Array.isArray(v) ? v.length : v))
      .filter((n) => !Number.isNaN(n))
    if (nums.length === 0) return null
    return { min: Math.min(...nums), max: Math.max(...nums) }
  }, [fieldType, sampleValues])

  const enumCounts = useMemo(() => {
    if (fieldType !== 'enum') return new Map<string, number>()
    const counts = new Map<string, number>()
    for (const raw of sampleValues) {
      const items = Array.isArray(raw) ? raw : [raw]
      for (const item of items) {
        const key = String(item ?? '')
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    return counts
  }, [fieldType, sampleValues])

  const resolvedEnumOptions = useMemo<readonly WorkspaceColumnFilterOption[]>(() => {
    if (filterOptions && filterOptions.length > 0) return filterOptions
    const seen = new Set<string>()
    const out: WorkspaceColumnFilterOption[] = []
    for (const raw of sampleValues) {
      const items = Array.isArray(raw) ? raw : [raw]
      for (const item of items) {
        const str = String(item ?? '').trim()
        if (str && !seen.has(str)) {
          seen.add(str)
          out.push({ label: str, value: str })
        }
      }
    }
    return out
  }, [filterOptions, sampleValues])

  const op2Meta =
    fieldType === 'text' && rule.op2
      ? textOps.find((o) => o.value === rule.op2)
      : undefined

  return (
    <div className="se-col-filter-panel" onKeyDown={(e) => e.stopPropagation()}>
      <div className="se-col-filter-head">
        <span className="se-col-filter-title">{titleLabel}</span>
        <span className="se-col-filter-badge">{getWorkspaceFieldTypeLabel(fieldType, isEn)}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5, color: '#64748B' }}>
        <span>{isEn ? 'Filter Rule' : '筛选规则'}</span>
        {numericBounds && (
          <span className="se-workspace-table-mono">
            {numericBounds.min} ~ {numericBounds.max}
          </span>
        )}
        {fieldType === 'enum' && !opMeta.unary && (
          <Space size={4}>
            <Button
              type="link"
              size="small"
              style={{ padding: 0, height: 'auto', fontSize: 11.5 }}
              onClick={() => updateRule({ selectedValues: resolvedEnumOptions.map((o) => String(o.value)) })}
            >
              {isEn ? 'Select all' : '全选'}
            </Button>
            <Button
              type="link"
              size="small"
              style={{ padding: 0, height: 'auto', fontSize: 11.5 }}
              onClick={() => updateRule({ selectedValues: [] })}
            >
              {isEn ? 'Clear' : '清空'}
            </Button>
          </Space>
        )}
      </div>

      <select
        aria-label={isEn ? `${titleLabel} filter rule` : `${titleLabel}筛选规则`}
        className="se-col-filter-select"
        value={rule.op}
        onChange={(e) => updateRule({ op: e.target.value as WorkspaceFilterOperator })}
      >
        {ops.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {fieldType === 'text' && !opMeta.unary && (
        <Input
          size="small"
          aria-label={isEn ? `Filter ${titleLabel}` : `筛选${titleLabel}`}
          placeholder={isEn ? `Enter ${titleLabel}` : `输入 ${titleLabel}`}
          value={rule.val ?? ''}
          onChange={(e) => updateRule({ val: e.target.value })}
          onPressEnter={applyAndConfirm}
          allowClear
        />
      )}

      {fieldType === 'text' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#64748B' }}>
            <span>{isEn ? 'Combine:' : '组合条件：'}</span>
            <Button
              size="small"
              type={(rule.logic ?? 'AND') === 'AND' ? 'primary' : 'default'}
              style={{ height: 22, padding: '0 8px', fontSize: 11.5 }}
              onClick={() => updateRule({ logic: 'AND' })}
            >
              {isEn ? 'AND' : '且'}
            </Button>
            <Button
              size="small"
              type={rule.logic === 'OR' ? 'primary' : 'default'}
              style={{ height: 22, padding: '0 8px', fontSize: 11.5 }}
              onClick={() => updateRule({ logic: 'OR' })}
            >
              {isEn ? 'OR' : '或'}
            </Button>
          </div>
          <select
            aria-label={isEn ? `${titleLabel} second rule` : `${titleLabel}第二规则`}
            className="se-col-filter-select"
            value={rule.op2 ?? ''}
            onChange={(e) => updateRule({ op2: e.target.value as TextFilterOp | '' })}
          >
            <option value="">{isEn ? '— No second condition —' : '— 无第二条件 —'}</option>
            {textOps.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {rule.op2 && !op2Meta?.unary && (
            <Input
              size="small"
              aria-label={isEn ? `Filter ${titleLabel} second condition` : `筛选${titleLabel}第二条件`}
              placeholder={isEn ? 'Enter second condition' : '输入第二条件内容'}
              value={rule.valB ?? ''}
              onChange={(e) => updateRule({ valB: e.target.value })}
              onPressEnter={applyAndConfirm}
              allowClear
            />
          )}
        </>
      )}

      {fieldType === 'number' && !opMeta.unary && (
        opMeta.range ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 6 }}>
            <Input
              size="small"
              type="number"
              aria-label={isEn ? `Filter ${titleLabel} min` : `筛选${titleLabel}最小值`}
              placeholder={isEn ? 'Min' : '最小值'}
              value={rule.val ?? ''}
              onChange={(e) => updateRule({ val: e.target.value })}
              onPressEnter={applyAndConfirm}
            />
            <span style={{ color: '#94A3B8' }}>~</span>
            <Input
              size="small"
              type="number"
              aria-label={isEn ? `Filter ${titleLabel} max` : `筛选${titleLabel}最大值`}
              placeholder={isEn ? 'Max' : '最大值'}
              value={rule.val2 ?? ''}
              onChange={(e) => updateRule({ val2: e.target.value })}
              onPressEnter={applyAndConfirm}
            />
          </div>
        ) : (
          <Input
            size="small"
            type="number"
            aria-label={isEn ? `Filter ${titleLabel}` : `筛选${titleLabel}`}
            placeholder={isEn ? `Enter ${titleLabel}` : `输入 ${titleLabel} 数值`}
            value={rule.val ?? ''}
            onChange={(e) => updateRule({ val: e.target.value })}
            onPressEnter={applyAndConfirm}
          />
        )
      )}

      {fieldType === 'enum' && !opMeta.unary && (
        <div className="se-col-filter-enum-list">
          {resolvedEnumOptions.map((opt) => {
            const valStr = String(opt.value)
            const checked = (rule.selectedValues ?? []).includes(valStr)
            return (
              <div key={valStr} className="se-col-filter-enum-row">
                <Checkbox
                  checked={checked}
                  onChange={(e) => {
                    const nextSet = new Set(rule.selectedValues ?? [])
                    if (e.target.checked) nextSet.add(valStr)
                    else nextSet.delete(valStr)
                    updateRule({ selectedValues: [...nextSet] })
                  }}
                >
                  {opt.label}
                </Checkbox>
                <span className="se-workspace-table-mono" style={{ color: '#94A3B8' }}>
                  {enumCounts.get(valStr) ?? 0}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {fieldType === 'datetime' && !opMeta.unary && (
        <>
          <div className="se-col-filter-presets">
            <button
              type="button"
              className="se-col-filter-preset-btn"
              onClick={() => {
                const today = formatUtcDateOffset(0)
                updateRule({ op: 'between', val: today, val2: today })
              }}
            >
              {isEn ? 'Today' : '今天'}
            </button>
            <button
              type="button"
              className="se-col-filter-preset-btn"
              onClick={() => updateRule({ op: 'between', val: formatUtcDateOffset(-2), val2: formatUtcDateOffset(0) })}
            >
              {isEn ? 'Last 3d' : '近 3 天'}
            </button>
            <button
              type="button"
              className="se-col-filter-preset-btn"
              onClick={() => updateRule({ op: 'between', val: formatUtcDateOffset(-6), val2: formatUtcDateOffset(0) })}
            >
              {isEn ? 'Last 7d' : '近 7 天'}
            </button>
          </div>
          {opMeta.range ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                type="date"
                aria-label={isEn ? `Filter ${titleLabel} start date` : `筛选${titleLabel}起始日期`}
                className="se-col-filter-date"
                value={rule.val ?? ''}
                onChange={(e) => updateRule({ val: e.target.value })}
              />
              <input
                type="date"
                aria-label={isEn ? `Filter ${titleLabel} end date` : `筛选${titleLabel}结束日期`}
                className="se-col-filter-date"
                value={rule.val2 ?? ''}
                onChange={(e) => updateRule({ val2: e.target.value })}
              />
            </div>
          ) : (
            <input
              type="date"
              aria-label={isEn ? `Filter ${titleLabel}` : `筛选${titleLabel}`}
              className="se-col-filter-date"
              value={rule.val ?? ''}
              onChange={(e) => updateRule({ val: e.target.value })}
            />
          )}
        </>
      )}

      <div className="se-col-filter-foot">
        <Button
          size="small"
          onClick={() => {
            clearFilters?.()
            setSelectedKeys([])
            confirm()
          }}
        >
          {isEn ? 'Reset' : '重置'}
        </Button>
        <Button type="primary" size="small" onClick={applyAndConfirm}>
          {isEn ? 'Filter' : '筛选'}
        </Button>
      </div>
    </div>
  )
}

export function WorkspaceTable<RecordType extends object>({
  columns,
  minScrollX = 'max-content',
  scrollCacheKey,
  selectable = true,
  showRowNumber = true,
  rowNumberOffset,
  rowNumberTitle = '#',
  rowSelection,
  scroll,
  size = 'small',
  ...restProps
}: WorkspaceTableProps<RecordType>) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [measuredBodyHeight, setMeasuredBodyHeight] = useState<number | undefined>(undefined)
  const { activeTabKey } = useEmbeddedWorkbench()
  const listCtx = useWorkspaceListContext()
  const restoringRef = useRef(false)
  const userScrolledKeyRef = useRef<string | null>(null)
  const lastVisibleWidthRef = useRef(0)
  const [internalSelectedKeys, setInternalSelectedKeys] = useState<Key[]>([])
  const [externalSelectedCount, setExternalSelectedCount] = useState(0)

  const dataSource = restProps.dataSource
  const rowCount = dataSource?.length ?? 0

  const currentPageRowKeys = useMemo(() => {
    const keys = new Set<Key>()
    const rows = dataSource ?? []
    for (let i = 0; i < rows.length; i += 1) {
      keys.add(resolveWorkspaceRowKey(rows[i]!, i, restProps.rowKey))
    }
    return keys
  }, [dataSource, restProps.rowKey])

  const effectiveSelectedKeys = useMemo(
    () => internalSelectedKeys.filter((k) => currentPageRowKeys.has(k)),
    [internalSelectedKeys, currentPageRowKeys],
  )

  const resolvedRowSelection = useMemo<TableProps<RecordType>['rowSelection']>(() => {
    if (rowSelection !== undefined) {
      const callerOnChange = rowSelection.onChange
      return {
        fixed: 'left',
        columnWidth: 42,
        ...rowSelection,
        onChange: (selectedRowKeys, selectedRows, info) => {
          if (rowSelection.selectedRowKeys === undefined) {
            setExternalSelectedCount(selectedRowKeys.length)
          }
          callerOnChange?.(selectedRowKeys, selectedRows, info)
        },
      }
    }
    if (!selectable) return undefined
    return {
      fixed: 'left',
      columnWidth: 42,
      preserveSelectedRowKeys: false,
      selectedRowKeys: effectiveSelectedKeys,
      onChange: (selectedRowKeys) => {
        setInternalSelectedKeys(selectedRowKeys)
      },
    }
  }, [rowSelection, selectable, effectiveSelectedKeys])

  const reportedSelectedCount =
    rowSelection !== undefined
      ? (rowSelection.selectedRowKeys?.length ?? externalSelectedCount)
      : selectable
        ? effectiveSelectedKeys.length
        : 0

  const onSelectedCountChange = listCtx?.onSelectedCountChange
  useEffect(() => {
    onSelectedCountChange?.(reportedSelectedCount)
  }, [onSelectedCountChange, reportedSelectedCount])

  useEffect(() => {
    return () => {
      onSelectedCountChange?.(0)
    }
  }, [onSelectedCountChange])

  const rankOffset =
    rowNumberOffset ??
    (listCtx ? Math.max(0, listCtx.pageCurrent - 1) * Math.max(1, listCtx.pageSize) : 0)

  const columnSignature = useMemo(
    () =>
      columns
        .map((c, idx) => {
          const di = Array.isArray(c.dataIndex) ? c.dataIndex.join('.') : c.dataIndex
          return String(c.key ?? di ?? idx)
        })
        .join('|'),
    [columns],
  )

  const pageScope =
    activeTabKey ??
    (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : 'default')
  const resolvedScrollKey = scrollCacheKey ?? `${pageScope}::${columnSignature}`

  const applySavedScroll = useCallback((key: string, el: HTMLElement | null): boolean => {
    if (!el || !isScrollElementVisible(el)) return false
    const body = findScrollContainer(el)
    if (!body) return false
    const header = el.querySelector('.ant-table-header') as HTMLElement | null
    const saved = workspaceTableScrollCache.get(key) ?? { scrollLeft: 0, scrollTop: 0 }
    if (body.scrollLeft === saved.scrollLeft && body.scrollTop === saved.scrollTop) {
      if (header && header.scrollLeft !== saved.scrollLeft) {
        header.scrollLeft = saved.scrollLeft
      }
      return true
    }
    restoringRef.current = true
    try {
      body.scrollLeft = saved.scrollLeft
      body.scrollTop = saved.scrollTop
      if (header) {
        header.scrollLeft = saved.scrollLeft
      }
    } finally {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          restoringRef.current = false
        })
      } else {
        restoringRef.current = false
      }
    }
    return (
      Math.abs(body.scrollLeft - saved.scrollLeft) <= 2 &&
      Math.abs(body.scrollTop - saved.scrollTop) <= 2
    )
  }, [])

  useEffect(() => {
    const el = wrapRef.current
    ensureWorkspaceTableStyle(el)
    if (!el) return

    const updateHeight = () => {
      const totalWidth = el.clientWidth
      const totalHeight = el.clientHeight
      const wasHidden = lastVisibleWidthRef.current === 0
      lastVisibleWidthRef.current = totalWidth
      if (totalHeight <= 80) return
      const thead = el.querySelector('.ant-table-thead') as HTMLElement | null
      const headerHeight = thead?.offsetHeight || 39
      const nextBodyHeight = Math.max(160, Math.floor(totalHeight - headerHeight - 1))
      setMeasuredBodyHeight((prev) => (prev === nextBodyHeight ? prev : nextBodyHeight))
      if (wasHidden && totalWidth > 0 && workspaceTableScrollCache.has(resolvedScrollKey)) {
        applySavedScroll(resolvedScrollKey, el)
      }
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
  }, [columns.length, rowCount, resolvedScrollKey, applySavedScroll])

  // Record scroll position per isolated table key (ignoring hidden/programmatic resets)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const body = findScrollContainer(el)
    if (!body) return

    const onScroll = () => {
      if (restoringRef.current) return
      if (!isScrollElementVisible(el)) return
      userScrolledKeyRef.current = resolvedScrollKey
      saveTableScrollPosition(resolvedScrollKey, {
        scrollLeft: body.scrollLeft,
        scrollTop: body.scrollTop,
      })
    }

    body.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      body.removeEventListener('scroll', onScroll)
    }
  }, [resolvedScrollKey, measuredBodyHeight, rowCount])

  // Restore saved scroll position on mount / route switch / async data load
  useEffect(() => {
    userScrolledKeyRef.current = null
    const el = wrapRef.current
    if (!el) return
    applySavedScroll(resolvedScrollKey, el)
  }, [resolvedScrollKey, applySavedScroll])

  useEffect(() => {
    if (userScrolledKeyRef.current === resolvedScrollKey) return
    if (!workspaceTableScrollCache.has(resolvedScrollKey)) return
    const el = wrapRef.current
    if (!el) return
    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            if (userScrolledKeyRef.current !== resolvedScrollKey) {
              applySavedScroll(resolvedScrollKey, el)
            }
          })
        : 0
    if (!rafId) {
      applySavedScroll(resolvedScrollKey, el)
    }
    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
    }
  }, [resolvedScrollKey, measuredBodyHeight, rowCount, applySavedScroll])

  const normalizedColumns = useMemo<TableColumnType<RecordType>[]>(() => {
    const rows = dataSource ?? []
    const mapped = columns.map((col, colIdx) => {
      const {
        isAction,
        sortable,
        sortValue,
        fieldType,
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

      const extractCell = (record: RecordType): unknown =>
        filterValue ? filterValue(record) : extractByDataIndex(record, restCol.dataIndex as TableColumnType<Record<string, unknown>>['dataIndex'])

      // 1. Built-in frontend sorting on every data column
      if (sorter !== undefined) {
        nextCol.sorter = sorter
      } else if (!actionCol && sortable !== false && (sortValue !== undefined || restCol.dataIndex !== undefined)) {
        nextCol.sorter = (a: RecordType, b: RecordType) => {
          const av = sortValue
            ? sortValue(a)
            : extractByDataIndex(a, restCol.dataIndex as TableColumnType<Record<string, unknown>>['dataIndex'])
          const bv = sortValue
            ? sortValue(b)
            : extractByDataIndex(b, restCol.dataIndex as TableColumnType<Record<string, unknown>>['dataIndex'])
          return compareWorkspaceCellValues(
            Array.isArray(av) ? av.length : av,
            Array.isArray(bv) ? bv.length : bv,
          )
        }
      }

      // 2. Built-in field-type-aware frontend column filtering
      if (filters !== undefined || filterDropdown !== undefined) {
        nextCol.filters = filters
        nextCol.filterDropdown = filterDropdown
        nextCol.onFilter = onFilter
      } else if (
        !actionCol &&
        columnFilter !== 'none' &&
        (filterOptions?.length || filterValue !== undefined || restCol.dataIndex !== undefined)
      ) {
        const sampleValues = rows.map((r) => extractCell(r))
        const resolvedFieldType: WorkspaceColumnFieldType =
          fieldType ??
          (columnFilter === 'select'
            ? 'enum'
            : inferColumnFieldType(restCol.title, restCol.dataIndex, Boolean(filterOptions && filterOptions.length > 0), sampleValues))

        const titleLabel = typeof restCol.title === 'string' ? restCol.title : '当前列'

        nextCol.filterDropdown = ({ setSelectedKeys, selectedKeys, confirm, clearFilters }) => (
          <RuleFilterDropdown
            titleLabel={titleLabel}
            fieldType={resolvedFieldType}
            selectedKeys={selectedKeys}
            setSelectedKeys={setSelectedKeys}
            confirm={() => confirm()}
            clearFilters={clearFilters}
            filterOptions={filterOptions}
            sampleValues={sampleValues}
          />
        )
        nextCol.filterIcon = (filtered: boolean) =>
          filtered ? (
            <FilterFilled style={{ color: '#315ACB' }} />
          ) : (
            <FilterOutlined style={{ color: '#94A3B8' }} />
          )
        nextCol.onFilter =
          onFilter ??
          ((val, record) => {
            const rule = deserializeFilterRule(val)
            const raw = extractCell(record)
            if (rule) {
              return evaluateWorkspaceColumnFilter(raw, rule)
            }
            const needle = String(val ?? '').trim().toLowerCase()
            if (!needle) return true
            if (Array.isArray(raw)) {
              return raw.some((item) => String(item ?? '').toLowerCase().includes(needle))
            }
            return String(raw ?? '').toLowerCase().includes(needle)
          })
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

    const hasExistingRank = columns.some((c) => {
      const k = String(c.key ?? '').toLowerCase()
      const t = typeof c.title === 'string' ? c.title.trim().toLowerCase() : ''
      return (
        k === '__se_rank__' ||
        k === 'rank' ||
        k === 'rownumber' ||
        k === 'row_number' ||
        t === '#' ||
        t === '序号' ||
        t === 'rank'
      )
    })

    if (!showRowNumber || hasExistingRank) {
      return mapped
    }

    const rankColumn: TableColumnType<RecordType> = {
      key: '__se_rank__',
      title: rowNumberTitle,
      width: 56,
      align: 'center',
      fixed: 'left',
      className: 'se-workspace-table-rank-col',
      render: (_value: unknown, _record: RecordType, index: number) => (
        <span className="se-workspace-table-mono" data-workspace-rank={rankOffset + index + 1}>
          {rankOffset + index + 1}
        </span>
      ),
    }

    return [rankColumn, ...mapped]
  }, [columns, dataSource, showRowNumber, rowNumberTitle, rankOffset])

  const resolvedScroll = useMemo<TableProps<RecordType>['scroll']>(() => {
    const x = scroll?.x ?? minScrollX
    const y = scroll?.y ?? measuredBodyHeight
    return y !== undefined ? { ...scroll, x, y } : { ...scroll, x }
  }, [minScrollX, measuredBodyHeight, scroll])

  const wrapStyle = useMemo<CSSProperties>(() => {
    if (measuredBodyHeight === undefined) return {}
    return { ['--se-table-body-h' as string]: `${measuredBodyHeight}px` }
  }, [measuredBodyHeight])

  return (
    <div ref={wrapRef} className="se-workspace-table-wrap" style={wrapStyle} data-workspace-table="true">
      <Table<RecordType>
        {...restProps}
        size={size}
        pagination={false}
        rowSelection={resolvedRowSelection}
        columns={normalizedColumns}
        scroll={resolvedScroll}
      />
    </div>
  )
}
