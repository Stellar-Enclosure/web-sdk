import {
  ApartmentOutlined,
  ApiOutlined,
  BookOutlined,
  CodeOutlined,
  GlobalOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { ThoughtChain, type ThoughtChainItemType } from '@ant-design/x'
import { Tag, Typography } from 'antd'
import { useState, type ReactNode } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type { AgentChatCommonStyleProps, AgentToolTraceNode } from './types'

export interface AgentToolTraceProps extends AgentChatCommonStyleProps {
  readonly traces: readonly AgentToolTraceNode[]
  readonly defaultExpanded?: boolean
}

function mapTraceStatus(rawStatus: string): 'loading' | 'success' | 'error' | 'abort' {
  const upper = (rawStatus || '').toUpperCase()
  if (upper === 'RUNNING' || upper === 'PENDING' || upper === 'STARTED' || upper === 'IN_PROGRESS') {
    return 'loading'
  }
  if (upper === 'CANCELLED' || upper === 'CANCELED' || upper === 'ABORTED') {
    return 'abort'
  }
  if (upper === 'OK' || upper === 'SUCCESS' || upper === 'COMPLETED') {
    return 'success'
  }
  return 'error'
}

function resolveTraceIcon(kind: string): ReactNode {
  const upper = (kind || '').toUpperCase()
  switch (upper) {
    case 'RAG':
      return <BookOutlined />
    case 'MCP':
      return <ApiOutlined />
    case 'SUB_AGENT':
      return <ApartmentOutlined />
    case 'WEB_SEARCH':
    case 'WEB_READ':
      return <GlobalOutlined />
    case 'SANDBOX':
      return <CodeOutlined />
    case 'SKILL':
      return <ThunderboltOutlined />
    case 'INSPECT':
      return <SearchOutlined />
    default:
      return <ToolOutlined />
  }
}

function resolveKindColor(kind: string): string {
  const upper = (kind || '').toUpperCase()
  switch (upper) {
    case 'RAG':
      return 'blue'
    case 'MCP':
      return 'cyan'
    case 'SUB_AGENT':
      return 'purple'
    case 'WEB_SEARCH':
    case 'WEB_READ':
      return 'geekblue'
    case 'SANDBOX':
      return 'orange'
    case 'SKILL':
      return 'gold'
    case 'INSPECT':
      return 'magenta'
    default:
      return 'default'
  }
}

export function AgentToolTrace({
  traces,
  defaultExpanded = false,
  className,
  style,
  testId = 'se-agent-tool-trace',
}: AgentToolTraceProps) {
  const { isEn } = usePlatformLocale()
  const [expandedKeys, setExpandedKeys] = useState<string[]>(() =>
    defaultExpanded ? traces.map((t) => t.callId) : [],
  )

  if (!traces || traces.length === 0) {
    return null
  }

  const items: ThoughtChainItemType[] = traces.map((trace) => {
    const status = mapTraceStatus(trace.status)
    const latencyLabel =
      typeof trace.latencyMs === 'number' && trace.latencyMs >= 0 ? `${trace.latencyMs} ms` : undefined
    const hitLabel =
      typeof trace.hitCount === 'number' && trace.hitCount > 0
        ? isEn
          ? `${trace.hitCount} hits`
          : `命中 ${trace.hitCount}`
        : undefined
    const hasDetails = Boolean(
      trace.argumentsJson || trace.resultSummary || (trace.childCalls && trace.childCalls.length > 0),
    )

    return {
      key: trace.callId,
      icon: resolveTraceIcon(trace.kind),
      status,
      blink: status === 'loading',
      collapsible: hasDetails,
      title: (
        <span className="se-agent-trace-title">
          <Tag color={resolveKindColor(trace.kind)} style={{ marginInlineEnd: 6 }}>
            {trace.kind}
          </Tag>
          <Typography.Text strong>{trace.targetKey || trace.toolName}</Typography.Text>
        </span>
      ),
      description: (
        <span className="se-agent-trace-meta">
          {hitLabel ? <Tag variant="filled">{hitLabel}</Tag> : null}
          {latencyLabel ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {latencyLabel}
            </Typography.Text>
          ) : null}
        </span>
      ),
      content: hasDetails ? (
        <div className="se-agent-trace-detail">
          {trace.argumentsJson ? (
            <div className="se-agent-trace-code-block">
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {isEn ? 'Arguments' : '调用参数'}
              </Typography.Text>
              <pre className="se-agent-trace-pre">{trace.argumentsJson}</pre>
            </div>
          ) : null}
          {trace.resultSummary ? (
            <div className="se-agent-trace-code-block">
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {isEn ? 'Result' : '返回摘要'}
              </Typography.Text>
              <pre className="se-agent-trace-pre">{trace.resultSummary}</pre>
            </div>
          ) : null}
          {trace.childCalls && trace.childCalls.length > 0 ? (
            <div className="se-agent-trace-children">
              <AgentToolTrace
                traces={trace.childCalls}
                defaultExpanded={defaultExpanded}
                testId={`${testId}-child`}
              />
            </div>
          ) : null}
        </div>
      ) : undefined,
    }
  })

  return (
    <div className={`se-agent-trace-wrap${className ? ` ${className}` : ''}`} style={style} data-testid={testId}>
      <ThoughtChain items={items} expandedKeys={expandedKeys} onExpand={(keys) => setExpandedKeys(keys)} />
    </div>
  )
}
