import { BookOutlined, ExportOutlined, GlobalOutlined } from '@ant-design/icons'
import { Card, Drawer, Empty, Space, Tag, Typography } from 'antd'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type { AgentCitationSourceItem } from './types'

export interface AgentCitationPanelProps {
  readonly open: boolean
  readonly citations: readonly AgentCitationSourceItem[]
  readonly activeCitationId?: string | null
  readonly searchEntryPointHtml?: string | null
  readonly onClose: () => void
}

export function AgentCitationPanel({
  open,
  citations,
  activeCitationId,
  searchEntryPointHtml,
  onClose,
}: AgentCitationPanelProps) {
  const { isEn } = usePlatformLocale()

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="default"
      title={isEn ? 'Sources & Citations' : '引用与来源依据'}
      destroyOnHidden
    >
      <div data-testid="se-agent-citation-panel">
        {searchEntryPointHtml ? (
          <Card
            size="small"
            style={{ marginBottom: 12 }}
            title={
              <Space size={6}>
                <GlobalOutlined />
                <span>{isEn ? 'Google Search Suggestions' : 'Google 搜索建议'}</span>
              </Space>
            }
          >
            <iframe
              title={isEn ? 'Google Search Entry Point' : 'Google 搜索建议'}
              data-testid="se-agent-search-entry-point"
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              srcDoc={searchEntryPointHtml}
              style={{ width: '100%', minHeight: 72, border: 'none', display: 'block' }}
            />
          </Card>
        ) : null}

        {!citations || citations.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={isEn ? 'No citations for this message' : '当前回复暂无引用片段'}
          />
        ) : (
          <Space orientation="vertical" size={10} style={{ width: '100%' }}>
            {citations.map((item, index) => {
              const isWeb = item.sourceType === 'WEB' || Boolean(item.uri)
              const isHighlighted = Boolean(activeCitationId && item.id === activeCitationId)
              return (
                <Card
                  key={item.id || `${index}`}
                  size="small"
                  style={
                    isHighlighted
                      ? { borderColor: '#1677ff', boxShadow: '0 0 0 2px rgba(22, 119, 255, 0.12)' }
                      : undefined
                  }
                  title={
                    <Space size={6} wrap>
                      <Tag color={isWeb ? 'geekblue' : 'blue'}>[{index + 1}]</Tag>
                      {isWeb ? <GlobalOutlined /> : <BookOutlined />}
                      <Typography.Text strong>{item.title || item.fileName || item.domain}</Typography.Text>
                    </Space>
                  }
                  extra={
                    isWeb && item.uri ? (
                      <Typography.Link href={item.uri} target="_blank" rel="noopener noreferrer">
                        {item.domain || (isEn ? 'Open' : '访问')} <ExportOutlined />
                      </Typography.Link>
                    ) : typeof item.score === 'number' ? (
                      <Tag>{item.score.toFixed(3)}</Tag>
                    ) : null
                  }
                >
                  <Space orientation="vertical" size={6} style={{ width: '100%' }}>
                    <Space size={[6, 4]} wrap>
                      {item.kbName ? <Tag color="processing">{item.kbName}</Tag> : null}
                      {item.domain ? <Tag color="geekblue">{item.domain}</Tag> : null}
                      {item.headingPath ? (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {item.headingPath}
                        </Typography.Text>
                      ) : null}
                    </Space>
                    {item.excerpt ? (
                      <Typography.Paragraph
                        style={{ marginBottom: 0, whiteSpace: 'pre-wrap', fontSize: 13 }}
                      >
                        {item.excerpt}
                      </Typography.Paragraph>
                    ) : null}
                  </Space>
                </Card>
              )
            })}
          </Space>
        )}
      </div>
    </Drawer>
  )
}
