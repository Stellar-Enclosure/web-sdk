import { DownloadOutlined, EyeOutlined, FileTextOutlined, PictureOutlined } from '@ant-design/icons'
import { Button, Card, Image, Modal, Space, Tag, Typography } from 'antd'
import { useState } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type { AgentArtifactViewItem, AgentChatCommonStyleProps } from './types'

export interface AgentArtifactCardProps extends AgentChatCommonStyleProps {
  readonly artifact: AgentArtifactViewItem
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function AgentArtifactCard({
  artifact,
  className,
  style,
  testId = 'se-agent-artifact-card',
}: AgentArtifactCardProps) {
  const { isEn } = usePlatformLocale()
  const [textModalOpen, setTextModalOpen] = useState(false)
  const isImage = (artifact.mimeType || '').toLowerCase().startsWith('image/')
  const imageSrc = artifact.previewUrl || artifact.downloadUrl || undefined

  return (
    <Card
      size="small"
      className={`se-agent-artifact-card${className ? ` ${className}` : ''}`}
      style={style}
      data-testid={testId}
      title={
        <Space size={8}>
          {isImage ? <PictureOutlined /> : <FileTextOutlined />}
          <Typography.Text strong>{artifact.fileName}</Typography.Text>
          <Tag>{formatByteSize(artifact.sizeBytes)}</Tag>
        </Space>
      }
      extra={
        <Space size={6}>
          {artifact.previewText ? (
            <Button size="small" icon={<EyeOutlined />} onClick={() => setTextModalOpen(true)}>
              {isEn ? 'Preview' : '预览'}
            </Button>
          ) : null}
          {artifact.downloadUrl ? (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<DownloadOutlined />}
              href={artifact.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={artifact.fileName}
            >
              {isEn ? 'Download' : '下载'}
            </Button>
          ) : null}
        </Space>
      }
    >
      {isImage && imageSrc ? (
        <div className="se-agent-artifact-image">
          <Image
            src={imageSrc}
            alt={artifact.fileName}
            style={{ maxHeight: 280, objectFit: 'contain', borderRadius: 6 }}
          />
        </div>
      ) : artifact.previewText ? (
        <pre className="se-agent-trace-pre" style={{ maxHeight: 160 }}>
          {artifact.previewText}
        </pre>
      ) : (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {artifact.mimeType || 'application/octet-stream'}
        </Typography.Text>
      )}

      {artifact.previewText ? (
        <Modal
          open={textModalOpen}
          title={artifact.fileName}
          footer={null}
          width={720}
          onCancel={() => setTextModalOpen(false)}
        >
          <pre className="se-agent-trace-pre" style={{ maxHeight: 480 }}>
            {artifact.previewText}
          </pre>
        </Modal>
      ) : null}
    </Card>
  )
}
