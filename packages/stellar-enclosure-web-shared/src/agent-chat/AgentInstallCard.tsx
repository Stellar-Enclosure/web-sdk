import {
  ApiOutlined,
  CheckCircleOutlined,
  CodeOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import { Alert, Button, Card, Space, Tag, Typography } from 'antd'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type { AgentChatCommonStyleProps, AgentInstallProposalItem } from './types'

export interface AgentInstallCardProps extends AgentChatCommonStyleProps {
  readonly proposal: AgentInstallProposalItem
  readonly onConfirmInstall?: (proposal: AgentInstallProposalItem) => void
  readonly onOpenShareRequest?: (proposal: AgentInstallProposalItem) => void
}

function resolveRiskColor(riskLevel: string): string {
  const upper = (riskLevel || '').toUpperCase()
  if (upper === 'HIGH') return 'red'
  if (upper === 'MEDIUM') return 'orange'
  return 'green'
}

export function AgentInstallCard({
  proposal,
  onConfirmInstall,
  onOpenShareRequest,
  className,
  style,
  testId = 'se-agent-install-card',
}: AgentInstallCardProps) {
  const { isEn } = usePlatformLocale()
  const isInstalling = proposal.status === 'INSTALLING'
  const isInstalled = proposal.status === 'INSTALLED'
  const scopeLabel =
    proposal.visibilityScope && proposal.visibilityScope !== 'SELF'
      ? proposal.visibilityScope
      : isEn
        ? 'Private (SELF)'
        : '仅本人可见 (SELF)'

  return (
    <Card
      size="small"
      className={`se-agent-install-card${className ? ` ${className}` : ''}`}
      style={style}
      data-testid={testId}
      title={
        <Space size={8} wrap>
          {proposal.assetKind === 'MCP' ? <ApiOutlined /> : <ThunderboltOutlined />}
          <Typography.Text strong>{proposal.displayName || proposal.resourceKey}</Typography.Text>
          <Tag color={proposal.assetKind === 'MCP' ? 'cyan' : 'gold'}>{proposal.assetKind}</Tag>
          <Tag color={resolveRiskColor(proposal.riskLevel)}>
            <SafetyCertificateOutlined /> {proposal.riskLevel}
          </Tag>
          <Tag icon={<LockOutlined />}>{scopeLabel}</Tag>
        </Space>
      }
      extra={
        <Space size={8}>
          {isInstalled && onOpenShareRequest ? (
            <Button size="small" onClick={() => onOpenShareRequest(proposal)}>
              {isEn ? 'Share Scope' : '申请共享范围'}
            </Button>
          ) : null}
          <Button
            type={isInstalled ? 'default' : 'primary'}
            size="small"
            loading={isInstalling}
            disabled={isInstalled || !onConfirmInstall}
            icon={isInstalled ? <CheckCircleOutlined /> : undefined}
            onClick={() => onConfirmInstall?.(proposal)}
          >
            {isInstalled
              ? isEn
                ? 'Installed'
                : '已接入'
              : isInstalling
                ? isEn
                  ? 'Installing'
                  : '接入中'
                : isEn
                  ? 'Connect'
                  : '接入'}
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        {proposal.description ? (
          <Typography.Paragraph style={{ marginBottom: 0 }}>{proposal.description}</Typography.Paragraph>
        ) : null}

        <div className="se-agent-install-source">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {isEn ? 'Source: ' : '来源：'}
          </Typography.Text>
          <Typography.Text code style={{ fontSize: 12 }}>
            {proposal.sourceUrl}
          </Typography.Text>
          {proposal.pinnedCommitSha ? (
            <Tag style={{ marginInlineStart: 6 }}>commit: {proposal.pinnedCommitSha.slice(0, 12)}</Tag>
          ) : null}
        </div>

        <Space size={[6, 6]} wrap>
          {proposal.requiresSandbox ? (
            <Tag color="orange" icon={<CodeOutlined />}>
              {isEn ? 'Kata Sandbox Required' : '需 Kata 沙箱隔离执行'}
            </Tag>
          ) : null}
          {typeof proposal.filesCount === 'number' && proposal.filesCount > 0 ? (
            <Tag>{isEn ? `${proposal.filesCount} files` : `${proposal.filesCount} 个文件`}</Tag>
          ) : null}
          {proposal.egressDomains?.map((domain) => (
            <Tag key={domain} color="geekblue">
              egress: {domain}
            </Tag>
          ))}
        </Space>

        {proposal.tools && proposal.tools.length > 0 ? (
          <div className="se-agent-install-tools">
            <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              {isEn
                ? `Discovered Tools (${proposal.tools.length})`
                : `探测到的工具清单（${proposal.tools.length} 项）`}
            </Typography.Text>
            <Space size={[6, 6]} wrap>
              {proposal.tools.map((tool) => (
                <Tag key={tool.name} color={tool.readOnly ? 'blue' : 'volcano'}>
                  {tool.name} ({tool.readOnly ? (isEn ? 'RO' : '只读') : isEn ? 'RW' : '读写'})
                </Tag>
              ))}
            </Space>
          </div>
        ) : null}

        {proposal.status === 'FAILED' && proposal.errorMessage ? (
          <Alert type="error" showIcon title={proposal.errorMessage} />
        ) : null}
      </Space>
    </Card>
  )
}
