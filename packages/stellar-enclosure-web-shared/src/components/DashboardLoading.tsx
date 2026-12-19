import { Card, Col, Row, Skeleton, Spin } from 'antd'
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'

export interface DashboardLoadingProps {
  /** Initial load state: renders the full-width structured dashboard skeleton instead of children. */
  readonly loading: boolean
  /** Background refresh state when content is already rendered: overlays an Ant Design Spin. */
  readonly refreshing?: boolean
  /** Accessible status text (also shown during refreshing). Defaults to localized loading text. */
  readonly description?: ReactNode
  /** Delay in milliseconds before showing the refreshing Spin indicator to avoid flicker. */
  readonly delay?: number
  /** Number of KPI placeholder cards per row. Pass 0 to hide the KPI row. */
  readonly kpiCount?: number
  /** Number of KPI placeholder rows. Defaults to 1. */
  readonly kpiRows?: number
  /** 24-grid column spans for the chart row (e.g. [14, 10]). Pass [] to hide the chart row. */
  readonly chartColumns?: readonly number[]
  /** Height in pixels of each chart placeholder block. Defaults to 220. */
  readonly chartHeight?: number
  /** 24-grid column spans for the table row (e.g. [12, 12] or [24]). Pass [] to hide the table row. */
  readonly tableColumns?: readonly number[]
  /** Number of skeleton lines in each table placeholder card. Defaults to 4. */
  readonly tableRows?: number
  readonly className?: string
  readonly style?: CSSProperties
  readonly testId?: string
  readonly children?: ReactNode
}

const DEFAULT_CHART_COLUMNS: readonly number[] = [14, 10]
const DEFAULT_TABLE_COLUMNS: readonly number[] = [12, 12]
const TABLE_WIDTH_PATTERN: readonly string[] = ['100%', '100%', '92%', '76%']
const DASHBOARD_LOADING_STYLE_ID = 'se-dashboard-loading-global-style'

const DASHBOARD_LOADING_CSS = `
.se-dashboard-loading {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  box-sizing: border-box;
}
.se-dashboard-loading-block .ant-skeleton,
.se-dashboard-loading-block.ant-skeleton,
.se-dashboard-loading-node .ant-skeleton-node {
  display: block;
  width: 100%;
}
.se-dashboard-loading-card {
  height: 100%;
}
`

function ensureDashboardLoadingStyle(targetNode?: Node | null): void {
  if (typeof document === 'undefined') return
  const root = targetNode?.getRootNode?.()
  if (root && typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    const existing = root.getElementById(DASHBOARD_LOADING_STYLE_ID)
    if (existing) {
      if (existing.textContent !== DASHBOARD_LOADING_CSS) existing.textContent = DASHBOARD_LOADING_CSS
      return
    }
    const styleEl = document.createElement('style')
    styleEl.id = DASHBOARD_LOADING_STYLE_ID
    styleEl.textContent = DASHBOARD_LOADING_CSS
    root.appendChild(styleEl)
    return
  }
  const existing = document.getElementById(DASHBOARD_LOADING_STYLE_ID)
  if (existing) {
    if (existing.textContent !== DASHBOARD_LOADING_CSS) existing.textContent = DASHBOARD_LOADING_CSS
    return
  }
  const styleEl = document.createElement('style')
  styleEl.id = DASHBOARD_LOADING_STYLE_ID
  styleEl.textContent = DASHBOARD_LOADING_CSS
  document.head.appendChild(styleEl)
}

function resolveKpiColSpan(kpiCount: number): { xs: number; sm: number; lg: number } {
  switch (kpiCount) {
    case 1:
      return { xs: 24, sm: 24, lg: 24 }
    case 2:
      return { xs: 24, sm: 12, lg: 12 }
    case 3:
      return { xs: 24, sm: 8, lg: 8 }
    case 4:
      return { xs: 12, sm: 12, lg: 6 }
    case 6:
      return { xs: 12, sm: 8, lg: 4 }
    default:
      return { xs: 12, sm: 8, lg: 4 }
  }
}

function buildTableParagraphWidths(rows: number): string[] {
  const safeRows = Math.max(1, Math.floor(rows))
  return Array.from({ length: safeRows }, (_, index) => TABLE_WIDTH_PATTERN[index % TABLE_WIDTH_PATTERN.length]!)
}

export function DashboardLoading({
  loading,
  refreshing = false,
  description,
  delay = 150,
  kpiCount = 6,
  kpiRows = 1,
  chartColumns = DEFAULT_CHART_COLUMNS,
  chartHeight = 220,
  tableColumns = DEFAULT_TABLE_COLUMNS,
  tableRows = 4,
  className,
  style,
  testId = 'se-dashboard-loading',
  children,
}: DashboardLoadingProps) {
  const { isEn } = usePlatformLocale()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const defaultLabel = isEn ? 'Loading report data...' : '正在加载报表数据...'
  const resolvedDescription = description ?? defaultLabel
  const ariaLabel = typeof resolvedDescription === 'string' && resolvedDescription.trim().length > 0
    ? resolvedDescription
    : defaultLabel

  useEffect(() => {
    ensureDashboardLoadingStyle(rootRef.current)
  }, [loading])

  if (loading) {
    const safeKpiCount = Math.max(0, Math.floor(kpiCount))
    const safeKpiRows = safeKpiCount > 0 ? Math.max(1, Math.floor(kpiRows)) : 0
    const kpiColSpan = resolveKpiColSpan(safeKpiCount)
    const tableWidths = buildTableParagraphWidths(tableRows)
    const mergedClassName = className ? `se-dashboard-loading ${className}` : 'se-dashboard-loading'

    return (
      <div
        ref={rootRef}
        className={mergedClassName}
        style={style}
        role="status"
        aria-busy="true"
        aria-live="polite"
        aria-label={ariaLabel}
        data-testid={testId}
      >
        {safeKpiRows > 0 && Array.from({ length: safeKpiRows }, (_, rowIndex) => (
          <Row key={`kpi-row-${rowIndex}`} gutter={[12, 12]} data-testid={`${testId}-kpi-row`}>
            {Array.from({ length: safeKpiCount }, (_, colIndex) => (
              <Col key={`kpi-${rowIndex}-${colIndex}`} xs={kpiColSpan.xs} sm={kpiColSpan.sm} lg={kpiColSpan.lg}>
                <Card
                  size="small"
                  className="se-dashboard-loading-card"
                  styles={{ body: { padding: '14px 16px' } }}
                  data-testid={`${testId}-kpi-card`}
                >
                  <Skeleton.Input
                    active
                    size="small"
                    className="se-dashboard-loading-block"
                    style={{ width: '58%', height: 14, minWidth: 56 }}
                    styles={{ root: { display: 'block', width: '100%' } }}
                  />
                  <Skeleton.Input
                    active
                    className="se-dashboard-loading-block"
                    style={{ width: '44%', height: 26, minWidth: 48, marginTop: 10 }}
                    styles={{ root: { display: 'block', width: '100%' } }}
                  />
                </Card>
              </Col>
            ))}
          </Row>
        ))}

        {chartColumns.length > 0 && (
          <Row gutter={[12, 12]} data-testid={`${testId}-chart-row`}>
            {chartColumns.map((span, index) => (
              <Col key={`chart-${index}-${span}`} xs={24} lg={span}>
                <Card
                  size="small"
                  className="se-dashboard-loading-card"
                  title={(
                    <Skeleton.Input
                      active
                      size="small"
                      style={{ width: 140, height: 16, minWidth: 80 }}
                    />
                  )}
                  data-testid={`${testId}-chart-card`}
                >
                  <Skeleton.Node
                    active
                    className="se-dashboard-loading-block se-dashboard-loading-node"
                    styles={{
                      root: { display: 'block', width: '100%' },
                      content: { display: 'block', width: '100%', height: chartHeight, borderRadius: 6 },
                    }}
                  />
                </Card>
              </Col>
            ))}
          </Row>
        )}

        {tableColumns.length > 0 && (
          <Row gutter={[12, 12]} data-testid={`${testId}-table-row`}>
            {tableColumns.map((span, index) => (
              <Col key={`table-${index}-${span}`} xs={24} lg={span}>
                <Card
                  size="small"
                  className="se-dashboard-loading-card"
                  title={(
                    <Skeleton.Input
                      active
                      size="small"
                      style={{ width: 140, height: 16, minWidth: 80 }}
                    />
                  )}
                  data-testid={`${testId}-table-card`}
                >
                  <Skeleton
                    active
                    title={false}
                    paragraph={{ rows: Math.max(1, Math.floor(tableRows)), width: tableWidths }}
                  />
                </Card>
              </Col>
            ))}
          </Row>
        )}
      </div>
    )
  }

  return (
    <div ref={rootRef} className={className} style={{ width: '100%', ...style }}>
      <Spin
        spinning={Boolean(refreshing)}
        delay={delay}
        description={resolvedDescription}
        styles={{ root: { width: '100%' } }}
      >
        {children}
      </Spin>
    </div>
  )
}
