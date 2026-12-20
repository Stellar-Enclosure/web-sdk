import { DownOutlined, ReloadOutlined, SearchOutlined, UpOutlined } from '@ant-design/icons'
import { QueryClientContext } from '@tanstack/react-query'
import { Button, Select, Space } from 'antd'
import {
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { PageState, type PageStateProps } from './PageState'
import { WorkspaceListContext } from './workspaceListContext'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'

const WORKSPACE_LIST_STYLE_ID = 'se-workspace-list-global-style'

export const DEFAULT_WORKSPACE_PAGE_SIZE = 50
export const DEFAULT_WORKSPACE_PAGE_SIZE_OPTIONS: readonly number[] = [50, 100, 500, 1000, 5000, 10000]
const MIN_PAGE_SIZE_OPTION = 50
const MAX_PAGE_SIZE = 10000

const WORKSPACE_LIST_CSS = `
.se-tl-page {
  flex: 1 1 0%;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #FFFFFF;
  border: 1px solid #E3E8F1;
  border-radius: 6px;
}
.se-tl-query-row {
  flex: 0 0 auto;
  padding: 10px 14px;
  border-bottom: 1px solid #EEF2F7;
  background: #FFFFFF;
}
.se-tl-search-layout {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.se-tl-search-grid {
  flex: 1 1 0%;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(220px, 1fr));
  gap: 8px 14px;
  align-items: center;
}
@media (max-width: 1360px) {
  .se-tl-search-grid {
    grid-template-columns: repeat(3, minmax(210px, 1fr));
  }
}
@media (max-width: 1020px) {
  .se-tl-search-grid {
    grid-template-columns: repeat(2, minmax(190px, 1fr));
  }
}
.se-tl-search-field {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  width: 100%;
}
.se-tl-search-label {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  font-size: 12.5px;
  font-weight: 500;
  color: #334155;
  line-height: 1.4;
  white-space: nowrap;
}
.se-tl-search-label-text {
  white-space: nowrap;
}
.se-tl-search-colon {
  color: #64748B;
}
.se-tl-search-control {
  flex: 1 1 0%;
  min-width: 0;
}
.se-tl-search-control > .ant-input,
.se-tl-search-control > .ant-input-affix-wrapper,
.se-tl-search-control > .ant-select,
.se-tl-search-control > .ant-picker,
.se-tl-search-control > .ant-input-number,
.se-tl-search-control > .ant-cascader-picker,
.se-tl-search-control > .ant-tree-select {
  width: 100%;
}
.se-tl-search-actions {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.se-tl-toolbar-row {
  flex: 0 0 auto;
  padding: 7px 14px;
  border-bottom: 1px solid #E3E8F1;
  background: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.se-tl-toolbar-left {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}
.se-tl-pagination-bar {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 5px 14px;
  background: #FAFBFD;
  border-bottom: 1px solid #E3E8F1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 12.5px;
  color: #64748B;
}
.se-tl-pag-summary {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.se-tl-pag-summary strong {
  color: #18253C;
  font-weight: 600;
}
.se-tl-pag-selected {
  padding: 1px 8px;
  border-radius: 4px;
  background: #EAF0FD;
  color: #315ACB;
  font-size: 12px;
  font-weight: 500;
}
.se-tl-pag-controls {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.se-tl-pag-btn {
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid #DCE3EE;
  background: #FFFFFF;
  color: #334155;
  font-size: 12px;
  line-height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: border-color 0.14s, color 0.14s, background 0.14s;
}
.se-tl-pag-btn:hover:not(:disabled) {
  border-color: #315ACB;
  color: #315ACB;
}
.se-tl-pag-btn.active {
  background: #315ACB;
  border-color: #315ACB;
  color: #FFFFFF;
  font-weight: 600;
}
.se-tl-pag-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  background: #F8FAFD;
}
.se-tl-pag-ellipsis {
  min-width: 24px;
  height: 24px;
  padding: 0 4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #64748B;
  font-size: 12px;
  letter-spacing: 1px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.se-tl-pag-ellipsis:hover {
  color: #315ACB;
  background: #EAF0FD;
}
.se-tl-pag-jump {
  width: 48px;
  height: 24px;
  border: 1px solid #DCE3EE;
  border-radius: 4px;
  text-align: center;
  font-size: 12px;
  color: #18253C;
  background: #FFFFFF;
  outline: none;
  transition: border-color 0.14s, box-shadow 0.14s;
  -moz-appearance: textfield;
}
.se-tl-pag-jump::-webkit-outer-spin-button,
.se-tl-pag-jump::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.se-tl-pag-jump:hover {
  border-color: #315ACB;
}
.se-tl-pag-jump:focus {
  border-color: #315ACB;
  box-shadow: 0 0 0 2px rgba(49, 90, 203, 0.12);
}
.se-tl-pag-size-select.ant-select-sm {
  height: 24px !important;
  font-size: 12px;
}
.se-tl-pag-size-select.ant-select-sm .ant-select-selector {
  height: 24px !important;
  min-height: 24px !important;
  border-radius: 4px !important;
  border-color: #DCE3EE !important;
  padding: 0 8px !important;
  align-items: center;
}
.se-tl-pag-size-select.ant-select-sm:hover .ant-select-selector,
.se-tl-pag-size-select.ant-select-sm.ant-select-focused .ant-select-selector {
  border-color: #315ACB !important;
}
.se-tl-pag-size-select.ant-select-sm .ant-select-selection-item {
  line-height: 22px !important;
  font-size: 12px !important;
  color: #334155;
}
.se-tl-table-region {
  flex: 1 1 0%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: #FFFFFF;
}
.se-tl-collapse-badge {
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: #315ACB;
  color: #FFFFFF;
  font-size: 11px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
`

function ensureWorkspaceListStyle(targetNode?: Node | null): void {
  if (typeof document === 'undefined') return
  const root = targetNode?.getRootNode?.()
  if (root && typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    const existing = root.getElementById(WORKSPACE_LIST_STYLE_ID)
    if (existing) {
      if (existing.textContent !== WORKSPACE_LIST_CSS) existing.textContent = WORKSPACE_LIST_CSS
      return
    }
    const styleEl = document.createElement('style')
    styleEl.id = WORKSPACE_LIST_STYLE_ID
    styleEl.textContent = WORKSPACE_LIST_CSS
    root.appendChild(styleEl)
    return
  }
  const existing = document.getElementById(WORKSPACE_LIST_STYLE_ID)
  if (existing) {
    if (existing.textContent !== WORKSPACE_LIST_CSS) existing.textContent = WORKSPACE_LIST_CSS
    return
  }
  const styleEl = document.createElement('style')
  styleEl.id = WORKSPACE_LIST_STYLE_ID
  styleEl.textContent = WORKSPACE_LIST_CSS
  document.head.appendChild(styleEl)
}

const REFRESH_LABEL_PATTERN = /刷新|refresh/i

function containsRefreshAction(node: ReactNode): boolean {
  if (node === null || node === undefined || typeof node === 'boolean') return false
  if (typeof node === 'string') return REFRESH_LABEL_PATTERN.test(node)
  if (typeof node === 'number') return false
  if (Array.isArray(node)) return node.some((item) => containsRefreshAction(item))
  if (isValidElement(node)) {
    const props = node.props as {
      readonly 'aria-label'?: unknown
      readonly title?: unknown
      readonly children?: ReactNode
    }
    if (typeof props['aria-label'] === 'string' && REFRESH_LABEL_PATTERN.test(props['aria-label'])) {
      return true
    }
    if (typeof props.title === 'string' && REFRESH_LABEL_PATTERN.test(props.title)) {
      return true
    }
    return containsRefreshAction(props.children)
  }
  return false
}

export type WorkspaceListPagination =
  | {
      readonly mode: 'page'
      readonly current: number
      readonly pageSize: number
      readonly total: number
      readonly onChange: (page: number, pageSize: number) => void
      readonly showSizeChanger?: boolean
      readonly showQuickJumper?: boolean
      readonly pageSizeOptions?: readonly number[]
    }
  | {
      readonly mode: 'cursor'
      readonly hasMore: boolean
      readonly hasPrevious?: boolean
      readonly loadingMore?: boolean
      readonly pageSize?: number
      readonly onNext: () => void
      readonly onPrevious?: () => void
      readonly onFirst?: () => void
    }

export interface WorkspaceSearchFieldProps {
  readonly label: ReactNode
  readonly children: ReactNode
  readonly htmlFor?: string
  readonly labelWidth?: number | string
  readonly colon?: boolean
  readonly className?: string
}

export interface WorkspaceSearchFieldConfig {
  readonly key: string
  readonly label: ReactNode
  readonly control: ReactNode
  readonly htmlFor?: string
  readonly labelWidth?: number | string
  readonly colon?: boolean
}

export interface WorkspaceListSearchConfig {
  readonly items?: readonly ReactNode[]
  readonly fields?: readonly WorkspaceSearchFieldConfig[]
  readonly defaultVisibleCount?: number
  readonly onSearch?: () => void
  readonly onReset?: () => void
  readonly loading?: boolean
  readonly searchLabel?: string
  readonly resetLabel?: string
  readonly hiddenActiveCount?: number
}

export interface WorkspaceListProps {
  readonly ariaLabel?: string
  readonly search?: WorkspaceListSearchConfig
  readonly filters?: ReactNode
  readonly actions?: ReactNode
  readonly toolbar?: ReactNode
  readonly onRefresh?: () => void | Promise<unknown>
  readonly showRefresh?: boolean
  readonly refreshLabel?: string
  readonly table: ReactNode
  readonly pageState: Omit<PageStateProps, 'children'>
  readonly pagination?: WorkspaceListPagination
  readonly footer?: ReactNode
  readonly flushTable?: boolean
  readonly preserveTableOnEmpty?: boolean
}

export type PureDateValidationResult =
  | { readonly valid: true; readonly dateFrom?: string; readonly dateTo?: string }
  | { readonly valid: false; readonly reason: 'INVALID_FORMAT' | 'RANGE_REVERSED' }

const PURE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

const isValidPureCalendarDate = (value: string): boolean => {
  const match = PURE_DATE_PATTERN.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const utc = new Date(Date.UTC(year, month - 1, day))
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  )
}

export function validatePureDateRange(dateFrom?: string, dateTo?: string): PureDateValidationResult {
  const normalizedFrom = dateFrom?.trim() || undefined
  const normalizedTo = dateTo?.trim() || undefined
  if (normalizedFrom !== undefined && !isValidPureCalendarDate(normalizedFrom)) {
    return { valid: false, reason: 'INVALID_FORMAT' }
  }
  if (normalizedTo !== undefined && !isValidPureCalendarDate(normalizedTo)) {
    return { valid: false, reason: 'INVALID_FORMAT' }
  }
  if (normalizedFrom !== undefined && normalizedTo !== undefined && normalizedFrom > normalizedTo) {
    return { valid: false, reason: 'RANGE_REVERSED' }
  }
  return { valid: true, dateFrom: normalizedFrom, dateTo: normalizedTo }
}

type PageNumberToken =
  | { readonly type: 'page'; readonly page: number }
  | { readonly type: 'ellipsis'; readonly target: number; readonly title: string }

export function buildWorkspacePageItems(
  current: number,
  totalPages: number,
  isEn = false,
): readonly PageNumberToken[] {
  const items: PageNumberToken[] = []
  const nextFiveLabel = isEn ? 'Next 5 pages' : '向后 5 页'
  const prevFiveLabel = isEn ? 'Previous 5 pages' : '向前 5 页'
  const pushPage = (page: number) => items.push({ type: 'page', page })
  const pushEllipsis = (target: number, title: string) =>
    items.push({ type: 'ellipsis', target: Math.min(totalPages, Math.max(1, target)), title })

  if (totalPages <= 6) {
    for (let p = 1; p <= totalPages; p += 1) pushPage(p)
    return items
  }
  if (current <= 2) {
    pushPage(1)
    pushPage(2)
    pushPage(3)
    pushEllipsis(current + 5, nextFiveLabel)
    pushPage(totalPages)
    return items
  }
  if (current === 3) {
    pushPage(1)
    pushPage(2)
    pushPage(3)
    pushPage(4)
    pushEllipsis(current + 5, nextFiveLabel)
    pushPage(totalPages)
    return items
  }
  if (current >= totalPages - 1) {
    pushPage(1)
    pushEllipsis(current - 5, prevFiveLabel)
    pushPage(totalPages - 2)
    pushPage(totalPages - 1)
    pushPage(totalPages)
    return items
  }
  if (current === totalPages - 2) {
    pushPage(1)
    pushEllipsis(current - 5, prevFiveLabel)
    pushPage(totalPages - 3)
    pushPage(totalPages - 2)
    pushPage(totalPages - 1)
    pushPage(totalPages)
    return items
  }
  pushPage(1)
  pushEllipsis(current - 5, prevFiveLabel)
  pushPage(current - 1)
  pushPage(current)
  pushPage(current + 1)
  pushEllipsis(current + 5, nextFiveLabel)
  pushPage(totalPages)
  return items
}

export function WorkspaceSearchField({
  label,
  children,
  htmlFor,
  labelWidth,
  colon = true,
  className,
}: WorkspaceSearchFieldProps) {
  const { isEn } = usePlatformLocale()
  const rootClassName = className ? `se-tl-search-field ${className}` : 'se-tl-search-field'
  return (
    <div className={rootClassName}>
      <label
        className="se-tl-search-label"
        htmlFor={htmlFor}
        style={labelWidth !== undefined ? { width: labelWidth } : undefined}
      >
        <span className="se-tl-search-label-text">{label}</span>
        {colon && <span className="se-tl-search-colon">{isEn ? ':' : '：'}</span>}
      </label>
      <div className="se-tl-search-control">{children}</div>
    </div>
  )
}

export function WorkspaceSearchBar({
  items,
  fields,
  defaultVisibleCount = 4,
  onSearch,
  onReset,
  loading = false,
  searchLabel,
  resetLabel,
  hiddenActiveCount = 0,
}: WorkspaceListSearchConfig) {
  const { isEn } = usePlatformLocale()
  const [expanded, setExpanded] = useState(false)
  const resolvedItems = useMemo<readonly ReactNode[]>(() => {
    if (fields && fields.length > 0) {
      return fields.map((field) => (
        <WorkspaceSearchField
          key={field.key}
          label={field.label}
          htmlFor={field.htmlFor}
          labelWidth={field.labelWidth}
          colon={field.colon}
        >
          {field.control}
        </WorkspaceSearchField>
      ))
    }
    return items ?? []
  }, [fields, items])
  const hasCollapsible = resolvedItems.length > defaultVisibleCount
  const visibleItems = !hasCollapsible || expanded ? resolvedItems : resolvedItems.slice(0, defaultVisibleCount)
  const hiddenCount = Math.max(0, resolvedItems.length - defaultVisibleCount)
  const resolvedSearchLabel = searchLabel ?? (isEn ? 'Search' : '查询')
  const resolvedResetLabel = resetLabel ?? (isEn ? 'Reset' : '重置')

  return (
    <div
      className="se-tl-search-layout"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && onSearch && (e.target as HTMLElement)?.tagName === 'INPUT') {
          onSearch()
        }
      }}
    >
      <div className="se-tl-search-grid">
        {visibleItems.map((item, idx) => (
          <div key={idx} style={{ minWidth: 0 }}>
            {item}
          </div>
        ))}
      </div>
      <div className="se-tl-search-actions">
        {onSearch && (
          <Button
            type="primary"
            icon={<SearchOutlined />}
            loading={loading}
            onClick={onSearch}
          >
            {resolvedSearchLabel}
          </Button>
        )}
        {onReset && <Button onClick={onReset}>{resolvedResetLabel}</Button>}
        {hasCollapsible && (
          <Button
            type="link"
            style={{ paddingInline: 6 }}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span>
                {expanded
                  ? (isEn ? 'Collapse' : '收起')
                  : (isEn ? `Expand (${hiddenCount})` : `展开 (${hiddenCount})`)}
              </span>
              {!expanded && hiddenActiveCount > 0 && (
                <span className="se-tl-collapse-badge">{hiddenActiveCount}</span>
              )}
              {expanded ? <UpOutlined style={{ fontSize: 11 }} /> : <DownOutlined style={{ fontSize: 11 }} />}
            </span>
          </Button>
        )}
      </div>
    </div>
  )
}

function resolvePageSizeOptions(
  customOptions: readonly number[] | undefined,
  currentPageSize: number,
): readonly number[] {
  const merged = new Set<number>(DEFAULT_WORKSPACE_PAGE_SIZE_OPTIONS)
  if (customOptions) {
    for (const sz of customOptions) {
      if (Number.isFinite(sz) && sz >= MIN_PAGE_SIZE_OPTION && sz <= MAX_PAGE_SIZE) {
        merged.add(Math.floor(sz))
      }
    }
  }
  if (Number.isFinite(currentPageSize) && currentPageSize >= MIN_PAGE_SIZE_OPTION && currentPageSize <= MAX_PAGE_SIZE) {
    merged.add(Math.floor(currentPageSize))
  }
  return [...merged].sort((a, b) => a - b)
}

function TopPaginationBar({
  pagination,
  footer,
  selectedCount,
}: {
  readonly pagination?: WorkspaceListPagination
  readonly footer?: ReactNode
  readonly selectedCount: number
}) {
  const { isEn } = usePlatformLocale()
  const isPage = pagination?.mode === 'page'
  const safeTotal = isPage ? Math.max(pagination.total, 0) : 0
  const safePageSize = isPage ? Math.min(MAX_PAGE_SIZE, Math.max(pagination.pageSize, 1)) : DEFAULT_WORKSPACE_PAGE_SIZE
  const totalPages = isPage ? Math.max(1, Math.ceil(safeTotal / safePageSize)) : 1
  const current = isPage ? Math.min(totalPages, Math.max(1, pagination.current)) : 1

  const [jumpDraft, setJumpDraft] = useState<string | null>(null)
  const displayedJump = jumpDraft ?? String(current)

  const commitJump = () => {
    if (!isPage) return
    const raw = jumpDraft
    setJumpDraft(null)
    if (raw === null) return
    const parsed = Number(raw)
    if (!Number.isNaN(parsed) && parsed >= 1) {
      const target = Math.min(totalPages, Math.max(1, Math.floor(parsed)))
      if (target !== current) {
        pagination.onChange(target, safePageSize)
      }
    }
  }

  const pageItems = isPage ? buildWorkspacePageItems(current, totalPages, isEn) : []
  const sizeOptions = isPage
    ? resolvePageSizeOptions(pagination.pageSizeOptions, safePageSize)
    : DEFAULT_WORKSPACE_PAGE_SIZE_OPTIONS

  return (
    <div data-region="pagination" className="se-tl-pagination-bar">
      <div className="se-tl-pag-summary">
        {footer !== undefined && footer !== null ? (
          footer
        ) : isPage ? (
          <span>
            {isEn ? (
              <>
                Total <strong>{safeTotal.toLocaleString('en-US')}</strong> items
              </>
            ) : (
              <>
                共 <strong>{safeTotal.toLocaleString('zh-CN')}</strong> 条
              </>
            )}
          </span>
        ) : null}
        {selectedCount > 0 && (
          <span className="se-tl-pag-selected" data-testid="workspace-list-selected-count">
            {isEn ? `${selectedCount} selected` : `已选 ${selectedCount} 条`}
          </span>
        )}
      </div>

      {isPage && (
        <div className="se-tl-pag-controls">
          <span style={{ marginRight: 4 }}>
            {isEn ? `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}` : `共 ${totalPages} 页`}
          </span>
          <button
            type="button"
            className="se-tl-pag-btn"
            disabled={current <= 1}
            title={isEn ? 'Previous page' : '上一页'}
            aria-label={isEn ? 'Previous page' : '上一页'}
            onClick={() => pagination.onChange(Math.max(1, current - 1), safePageSize)}
          >
            &lt;
          </button>
          {pageItems.map((item, idx) =>
            item.type === 'ellipsis' ? (
              <button
                key={`ellipsis-${idx}`}
                type="button"
                className="se-tl-pag-ellipsis"
                title={item.title}
                aria-label={item.title}
                onClick={() => pagination.onChange(item.target, safePageSize)}
              >
                ...
              </button>
            ) : (
              <button
                key={item.page}
                type="button"
                className={`se-tl-pag-btn${item.page === current ? ' active' : ''}`}
                title={String(item.page)}
                aria-label={isEn ? `Page ${item.page}` : `第 ${item.page} 页`}
                aria-current={item.page === current ? 'page' : undefined}
                onClick={() => {
                  if (item.page !== current) pagination.onChange(item.page, safePageSize)
                }}
              >
                {item.page}
              </button>
            ),
          )}
          <button
            type="button"
            className="se-tl-pag-btn"
            disabled={current >= totalPages}
            title={isEn ? 'Next page' : '下一页'}
            aria-label={isEn ? 'Next page' : '下一页'}
            onClick={() => pagination.onChange(Math.min(totalPages, current + 1), safePageSize)}
          >
            &gt;
          </button>

          {(pagination.showQuickJumper ?? true) && (
            <>
              <span style={{ marginLeft: 4 }}>{isEn ? 'Go to' : '第'}</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                className="se-tl-pag-jump"
                aria-label={isEn ? 'Jump to page' : '跳转页码'}
                value={displayedJump}
                onChange={(e) => setJumpDraft(e.target.value)}
                onBlur={commitJump}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitJump()
                }}
              />
              {!isEn && <span>页</span>}
            </>
          )}

          {(pagination.showSizeChanger ?? true) && (
            <Select<number>
              size="small"
              className="se-tl-pag-size-select"
              aria-label={isEn ? 'Items per page' : '每页条数'}
              popupMatchSelectWidth={false}
              style={{ minWidth: 104, marginLeft: 4 }}
              value={safePageSize}
              options={sizeOptions.map((sz) => ({
                value: sz,
                label: isEn ? `${sz} / page` : `${sz} 条/页`,
              }))}
              onChange={(nextSize) => pagination.onChange(1, nextSize)}
            />
          )}
        </div>
      )}

      {pagination?.mode === 'cursor' && (
        <Space size="small">
          {pagination.onFirst && (
            <Button size="small" onClick={pagination.onFirst} disabled={pagination.loadingMore}>
              {isEn ? 'First' : '返回首批'}
            </Button>
          )}
          {pagination.onPrevious && (
            <Button
              size="small"
              onClick={pagination.onPrevious}
              disabled={!pagination.hasPrevious || pagination.loadingMore}
            >
              {isEn ? 'Previous' : '上一页'}
            </Button>
          )}
          <Button
            size="small"
            type="primary"
            onClick={pagination.onNext}
            disabled={!pagination.hasMore}
            loading={pagination.loadingMore}
          >
            {isEn ? 'Next' : '下一页'}
          </Button>
        </Space>
      )}
    </div>
  )
}

export function WorkspaceList({
  ariaLabel,
  search,
  filters,
  actions,
  toolbar,
  onRefresh,
  showRefresh = true,
  refreshLabel,
  table,
  pageState,
  pagination,
  footer,
  preserveTableOnEmpty = false,
}: WorkspaceListProps) {
  const { isEn } = usePlatformLocale()
  const resolvedRefreshLabel = refreshLabel ?? (isEn ? 'Refresh' : '刷新')
  const sectionRef = useRef<HTMLElement | null>(null)
  const queryClient = useContext(QueryClientContext)
  const [refreshing, setRefreshing] = useState(false)
  const [selectedCount, setSelectedCount] = useState(0)

  useEffect(() => {
    ensureWorkspaceListStyle(sectionRef.current)
  }, [])

  const resolvedToolbar = actions ?? toolbar
  const hasCustomToolbar =
    resolvedToolbar !== undefined && resolvedToolbar !== null && resolvedToolbar !== false
  const toolbarAlreadyHasRefresh = useMemo(
    () => hasCustomToolbar && containsRefreshAction(resolvedToolbar),
    [hasCustomToolbar, resolvedToolbar],
  )

  const canDefaultRefresh =
    showRefresh &&
    !toolbarAlreadyHasRefresh &&
    (onRefresh !== undefined ||
      pageState.onRetry !== undefined ||
      queryClient !== undefined ||
      search?.onSearch !== undefined)

  const handleDefaultRefresh = useCallback(() => {
    const run = async () => {
      setRefreshing(true)
      try {
        if (onRefresh) {
          await onRefresh()
        } else if (pageState.onRetry) {
          await Promise.resolve(pageState.onRetry())
        } else if (queryClient && queryClient.getQueryCache().findAll({ type: 'active' }).length > 0) {
          await queryClient.refetchQueries({ type: 'active' })
        } else if (search?.onSearch) {
          search.onSearch()
        } else if (queryClient) {
          await queryClient.refetchQueries({ type: 'active' })
        }
      } finally {
        setRefreshing(false)
      }
    }
    void run()
  }, [onRefresh, pageState, queryClient, search])

  const hasQuery = search !== undefined || (filters !== undefined && filters !== null)
  const hasToolbar = hasCustomToolbar || canDefaultRefresh
  const hasPagination =
    pagination !== undefined || (footer !== undefined && footer !== null) || selectedCount > 0
  const effectivePageState = preserveTableOnEmpty
    ? { ...pageState, empty: false }
    : pageState

  const listContextValue = useMemo(
    () => ({
      pageCurrent: pagination?.mode === 'page' ? Math.max(1, pagination.current) : 1,
      pageSize: pagination?.mode === 'page' ? Math.max(1, pagination.pageSize) : DEFAULT_WORKSPACE_PAGE_SIZE,
      onSelectedCountChange: setSelectedCount,
    }),
    [pagination],
  )

  return (
    <WorkspaceListContext.Provider value={listContextValue}>
      <section
        ref={sectionRef}
        aria-label={ariaLabel}
        className="se-tl-page"
      >
        {hasQuery && (
          <div data-region="query" className="se-tl-query-row">
            {search ? <WorkspaceSearchBar {...search} /> : filters}
          </div>
        )}

        {hasToolbar && (
          <div data-region="toolbar" className="se-tl-toolbar-row">
            <div className="se-tl-toolbar-left">
              {canDefaultRefresh && (
                <Button
                  icon={<ReloadOutlined />}
                  loading={refreshing || pageState.loading}
                  onClick={handleDefaultRefresh}
                >
                  {resolvedRefreshLabel}
                </Button>
              )}
              {hasCustomToolbar ? resolvedToolbar : null}
            </div>
          </div>
        )}

        {hasPagination && (
          <TopPaginationBar
            pagination={pagination}
            footer={footer}
            selectedCount={selectedCount}
          />
        )}

        <div
          data-region="table"
          className="se-tl-table-region"
          style={{
            overflowX: 'auto',
            overflowY: 'auto',
          }}
        >
          <PageState {...effectivePageState}>{table}</PageState>
        </div>
      </section>
    </WorkspaceListContext.Provider>
  )
}
