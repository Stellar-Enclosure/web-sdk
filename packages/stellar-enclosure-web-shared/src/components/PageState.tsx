import { Alert, Button, Empty, Skeleton, Space } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { ApiError, classifyApiError } from '../api/errors'
import { useT } from '../i18n'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'

export interface PageStateProps {
  readonly loading: boolean
  readonly error: unknown
  readonly empty: boolean
  readonly emptyDescription?: string
  readonly skeleton?: ReactNode
  readonly showPartial?: boolean
  readonly onRetry?: () => void
  readonly children: ReactNode
}

const CENTER_FILL_STYLE: CSSProperties = {
  flex: '1 1 0%',
  width: '100%',
  height: '100%',
  minHeight: 180,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
}

export const PageState = ({
  loading,
  error,
  empty,
  emptyDescription,
  skeleton,
  showPartial = false,
  onRetry,
  children,
}: PageStateProps) => {
  const t = useT()
  const { isEn } = usePlatformLocale()

  if (loading) {
    return (
      <div style={CENTER_FILL_STYLE}>
        <div style={{ width: '100%', maxWidth: 720 }}>
          {skeleton ?? <Skeleton active paragraph={{ rows: 5 }} />}
        </div>
      </div>
    )
  }

  if (error !== null && error !== undefined) {
    const classified = classifyApiError(error)
    const errorTitle = classified.type === 'permission'
      ? t('page.permission', classified.title)
      : classified.title
    const banner = (
      <Alert
        type={classified.type === 'permission' ? 'warning' : 'error'}
        showIcon
        message={showPartial ? `${t('page.partial', isEn ? 'Partially failed to load' : '部分数据加载失败')}: ${errorTitle}` : errorTitle}
        description={error instanceof ApiError && error.decisionId ? `${t('page.decisionId', isEn ? 'Decision ID' : '决策编号')}: ${error.decisionId}` : undefined}
        action={onRetry ? <Button size="small" onClick={onRetry}>{t('retry', isEn ? 'Retry' : '重试')}</Button> : undefined}
        style={{ marginBottom: showPartial ? 12 : 0 }}
      />
    )
    if (showPartial) {
      return (
        <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', minHeight: 0, width: '100%' }}>
          <div style={{ flex: '0 0 auto', padding: '8px 12px 0' }}>
            <Space direction="vertical" style={{ width: '100%' }}>{banner}</Space>
          </div>
          <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', minHeight: 0, width: '100%' }}>
            {children}
          </div>
        </div>
      )
    }
    return (
      <div style={CENTER_FILL_STYLE}>
        <div style={{ width: '100%', maxWidth: 640 }}>{banner}</div>
      </div>
    )
  }

  if (empty) {
    return (
      <div style={CENTER_FILL_STYLE}>
        <Empty description={emptyDescription ?? t('empty', isEn ? 'No data' : '暂无数据')} />
      </div>
    )
  }

  return children
}
