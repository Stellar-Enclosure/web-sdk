import { DownOutlined, SearchOutlined, UpOutlined } from '@ant-design/icons'
import { Button, Space } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PageState, type PageStateProps } from './PageState'

const WORKSPACE_LIST_STYLE_ID = 'se-workspace-list-global-style'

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
  grid-template-columns: repeat(4, minmax(170px, 1fr));
  gap: 8px 10px;
}
@media (max-width: 1200px) {
  .se-tl-search-grid {
    grid-template-columns: repeat(3, minmax(160px, 1fr));
  }
}
@media (max-width: 900px) {
  .se-tl-search-grid {
    grid-template-columns: repeat(2, minmax(150px, 1fr));
  }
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
.se-tl-pagination-bar {
  flex: 0 0 auto;
  min-height: 34px;
  padding: 4px 14px;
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
  border: 1px solid #E3E8F1;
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
  width: 44px;
  height: 24px;
  border: 1px solid #E3E8F1;
  border-radius: 4px;
  text-align: center;
  font-size: 12px;
  color: #18253C;
  background: #FFFFFF;
  outline: none;
}
.se-tl-pag-jump:focus {
  border-color: #315ACB;
}
.se-tl-pag-size {
  height: 24px;
  border: 1px solid #E3E8F1;
  border-radius: 4px;
  background: #FFFFFF;
  color: #334155;
  padding: 0 6px;
  font-size: 12px;
  outline: none;
  cursor: pointer;
}
.se-tl-pag-size:focus {
  border-color: #315ACB;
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
    if (root.getElementById(WORKSPACE_LIST_STYLE_ID)) return
    const styleEl = document.createElement('style')
    styleEl.id = WORKSPACE_LIST_STYLE_ID
    styleEl.textContent = WORKSPACE_LIST_CSS
    root.appendChild(styleEl)
    return
  }
  if (document.getElementById(WORKSPACE_LIST_STYLE_ID)) return
  const styleEl = document.createElement('style')
  styleEl.id = WORKSPACE_LIST_STYLE_ID
  styleEl.textContent = WORKSPACE_LIST_CSS
  document.head.appendChild(styleEl)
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

export interface WorkspaceListSearchConfig {
  readonly items: readonly ReactNode[]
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

export function buildWorkspacePageItems(current: number, totalPages: number): readonly PageNumberToken[] {
  const items: PageNumberToken[] = []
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
    pushEllipsis(current + 5, '向后 5 页')
    pushPage(totalPages)
    return items
  }
  if (current === 3) {
    pushPage(1)
    pushPage(2)
    pushPage(3)
    pushPage(4)
    pushEllipsis(current + 5, '向后 5 页')
    pushPage(totalPages)
    return items
  }
  if (current >= totalPages - 1) {
    pushPage(1)
    pushEllipsis(current - 5, '向前 5 页')
    pushPage(totalPages - 2)
    pushPage(totalPages - 1)
    pushPage(totalPages)
    return items
  }
  if (current === totalPages - 2) {
    pushPage(1)
    pushEllipsis(current - 5, '向前 5 页')
    pushPage(totalPages - 3)
    pushPage(totalPages - 2)
    pushPage(totalPages - 1)
    pushPage(totalPages)
    return items
  }
  pushPage(1)
  pushEllipsis(current - 5, '向前 5 页')
  pushPage(current - 1)
  pushPage(current)
  pushPage(current + 1)
  pushEllipsis(current + 5, '向后 5 页')
  pushPage(totalPages)
  return items
}

export function WorkspaceSearchBar({
  items,
  defaultVisibleCount = 4,
  onSearch,
  onReset,
  loading = false,
  searchLabel = '查询',
  resetLabel = '重置',
  hiddenActiveCount = 0,
}: WorkspaceListSearchConfig) {
  const [expanded, setExpanded] = useState(false)
  const hasCollapsible = items.length > defaultVisibleCount
  const visibleItems = !hasCollapsible || expanded ? items : items.slice(0, defaultVisibleCount)
  const hiddenCount = Math.max(0, items.length - defaultVisibleCount)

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
            {searchLabel}
          </Button>
        )}
        {onReset && <Button onClick={onReset}>{resetLabel}</Button>}
        {hasCollapsible && (
          <Button
            type="link"
            style={{ paddingInline: 6 }}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span>{expanded ? '收起' : `展开 (${hiddenCount})`}</span>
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

function TopPaginationBar({
  pagination,
  footer,
}: {
  readonly pagination?: WorkspaceListPagination
  readonly footer?: ReactNode
}) {
  const isPage = pagination?.mode === 'page'
  const safeTotal = isPage ? Math.max(pagination.total, 0) : 0
  const safePageSize = isPage ? Math.max(pagination.pageSize, 1) : 20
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

  const pageItems = isPage ? buildWorkspacePageItems(current, totalPages) : []
  const sizeOptions = isPage && pagination.pageSizeOptions && pagination.pageSizeOptions.length > 0
    ? [...pagination.pageSizeOptions]
    : [10, 20, 50, 100]
  if (isPage && !sizeOptions.includes(safePageSize)) {
    sizeOptions.push(safePageSize)
    sizeOptions.sort((a, b) => a - b)
  }

  return (
    <div data-region="pagination" className="se-tl-pagination-bar">
      <div className="se-tl-pag-summary">
        {footer !== undefined && footer !== null ? (
          footer
        ) : isPage ? (
          <span>
            共 <strong>{safeTotal.toLocaleString('zh-CN')}</strong> 条
          </span>
        ) : null}
      </div>

      {isPage && (
        <div className="se-tl-pag-controls">
          <span style={{ marginRight: 4 }}>共 {totalPages} 页</span>
          <button
            type="button"
            className="se-tl-pag-btn"
            disabled={current <= 1}
            title="上一页"
            aria-label="上一页"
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
                aria-label={`第 ${item.page} 页`}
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
            title="下一页"
            aria-label="下一页"
            onClick={() => pagination.onChange(Math.min(totalPages, current + 1), safePageSize)}
          >
            &gt;
          </button>

          {(pagination.showQuickJumper ?? true) && (
            <>
              <span style={{ marginLeft: 4 }}>第</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                className="se-tl-pag-jump"
                aria-label="跳转页码"
                value={displayedJump}
                onChange={(e) => setJumpDraft(e.target.value)}
                onBlur={commitJump}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitJump()
                }}
              />
              <span>页</span>
            </>
          )}

          {(pagination.showSizeChanger ?? true) && (
            <select
              className="se-tl-pag-size"
              aria-label="每页条数"
              value={safePageSize}
              onChange={(e) => pagination.onChange(1, Number(e.target.value))}
              style={{ marginLeft: 2 }}
            >
              {sizeOptions.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}条/页
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {pagination?.mode === 'cursor' && (
        <Space size="small">
          {pagination.onFirst && (
            <Button size="small" onClick={pagination.onFirst} disabled={pagination.loadingMore}>
              返回首批
            </Button>
          )}
          {pagination.onPrevious && (
            <Button
              size="small"
              onClick={pagination.onPrevious}
              disabled={!pagination.hasPrevious || pagination.loadingMore}
            >
              上一页
            </Button>
          )}
          <Button
            size="small"
            type="primary"
            onClick={pagination.onNext}
            disabled={!pagination.hasMore}
            loading={pagination.loadingMore}
          >
            下一页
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
  table,
  pageState,
  pagination,
  footer,
  preserveTableOnEmpty = false,
}: WorkspaceListProps) {
  const sectionRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    ensureWorkspaceListStyle(sectionRef.current)
  }, [])

  const resolvedToolbar = actions ?? toolbar
  const hasQuery = search !== undefined || (filters !== undefined && filters !== null)
  const hasToolbar = resolvedToolbar !== undefined && resolvedToolbar !== null && resolvedToolbar !== false
  const hasPagination = pagination !== undefined || (footer !== undefined && footer !== null)
  const effectivePageState = preserveTableOnEmpty
    ? { ...pageState, empty: false }
    : pageState

  return (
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
          {resolvedToolbar}
        </div>
      )}

      {hasPagination && <TopPaginationBar pagination={pagination} footer={footer} />}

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
  )
}
