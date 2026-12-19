import {
  AudioOutlined,
  CheckOutlined,
  CopyOutlined,
  FileTextOutlined,
  GlobalOutlined,
  PictureOutlined,
  RedoOutlined,
  RobotOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { Bubble, Prompts, type PromptsItemType } from '@ant-design/x'
import XMarkdown from '@ant-design/x-markdown'
import { Avatar, Button, Image, Space, Tag, Tooltip, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import { AgentArtifactCard } from './AgentArtifactCard'
import { AgentInstallCard } from './AgentInstallCard'
import { AgentToolTrace } from './AgentToolTrace'
import type {
  AgentAttachmentViewItem,
  AgentChatCommonStyleProps,
  AgentChatMessageItem,
  AgentCitationSourceItem,
  AgentInstallProposalItem,
  AgentPromptSampleItem,
} from './types'

export interface AgentMessageListProps extends AgentChatCommonStyleProps {
  readonly messages: readonly AgentChatMessageItem[]
  readonly samplePrompts?: readonly AgentPromptSampleItem[]
  readonly streaming?: boolean
  readonly onSelectPrompt?: (prompt: string, skillKey?: string) => void
  readonly onRegenerate?: (assistantMessageId: string) => void
  readonly onOpenCitations?: (
    citations: readonly AgentCitationSourceItem[],
    activeCitationId?: string | null,
    searchEntryPointHtml?: string | null,
  ) => void
  readonly onConfirmInstall?: (proposal: AgentInstallProposalItem) => void
  readonly onOpenShareRequest?: (proposal: AgentInstallProposalItem) => void
}

function renderMessageAttachments(attachments: readonly AgentAttachmentViewItem[], isEn: boolean) {
  if (!attachments || attachments.length === 0) return null
  return (
    <div className="se-agent-msg-attachments">
      <Space size={[8, 8]} wrap>
        {attachments.map((att) => {
          if (att.kind === 'IMAGE' && (att.previewUrl || att.downloadUrl)) {
            return (
              <div key={att.attachmentId} className="se-agent-msg-image-item">
                <Image
                  src={att.previewUrl || att.downloadUrl || undefined}
                  alt={att.name}
                  width={120}
                  height={90}
                  style={{ objectFit: 'cover', borderRadius: 8 }}
                />
              </div>
            )
          }
          if (att.kind === 'AUDIO') {
            return (
              <div key={att.attachmentId} className="se-agent-msg-audio-item">
                <Space size={6} wrap>
                  <Tag icon={<AudioOutlined />} color="processing">
                    {att.name}
                  </Tag>
                  {att.previewUrl || att.downloadUrl ? (
                    <audio
                      controls
                      preload="metadata"
                      src={att.previewUrl || att.downloadUrl || undefined}
                      style={{ height: 28, maxWidth: 220 }}
                    />
                  ) : null}
                </Space>
                {att.transcriptText ? (
                  <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                    {isEn ? 'Transcript: ' : '语音转写：'}
                    {att.transcriptText}
                  </Typography.Text>
                ) : null}
              </div>
            )
          }
          return (
            <Tag
              key={att.attachmentId}
              icon={att.kind === 'IMAGE' ? <PictureOutlined /> : <FileTextOutlined />}
            >
              {att.name}
            </Tag>
          )
        })}
      </Space>
    </div>
  )
}

export function AgentMessageList({
  messages,
  samplePrompts = [],
  streaming = false,
  onSelectPrompt,
  onRegenerate,
  onOpenCitations,
  onConfirmInstall,
  onOpenShareRequest,
  className,
  style,
  testId = 'se-agent-message-list',
}: AgentMessageListProps) {
  const { isEn } = usePlatformLocale()
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const endAnchorRef = useRef<HTMLDivElement | null>(null)
  const lastContentLen = messages.length > 0 ? (messages[messages.length - 1]?.content?.length ?? 0) : 0

  useEffect(() => {
    if (messages.length === 0) return
    endAnchorRef.current?.scrollIntoView?.({ behavior: streaming ? 'auto' : 'smooth', block: 'end' })
  }, [messages.length, lastContentLen, streaming])

  const handleCopy = async (messageId: string, content: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content)
      }
      setCopiedId(messageId)
      setTimeout(() => {
        setCopiedId((prev) => (prev === messageId ? null : prev))
      }, 1500)
    } catch {
      // Clipboard API unavailable in non-secure test contexts
    }
  }

  if (!messages || messages.length === 0) {
    const promptItems: PromptsItemType[] = samplePrompts.map((sample) => ({
      key: sample.key,
      icon: sample.icon,
      description: sample.label,
    }))

    return (
      <div
        className={`se-agent-messages-empty${className ? ` ${className}` : ''}`}
        style={style}
        data-testid={testId}
      >
        {promptItems.length > 0 ? (
          <Prompts
            wrap
            items={promptItems}
            onItemClick={(info) => {
              const matched = samplePrompts.find((s) => s.key === String(info.data.key))
              if (matched && onSelectPrompt) {
                onSelectPrompt(matched.prompt, matched.skillKey)
              }
            }}
          />
        ) : (
          <Typography.Text type="secondary">
            {isEn
              ? 'Enter a question, attach files/audio, or type / to invoke a skill.'
              : '直接输入问题、上传文件/语音，或输入 / 唤起技能开始对话。'}
          </Typography.Text>
        )}
      </div>
    )
  }

  return (
    <div
      className={`se-agent-messages-container${className ? ` ${className}` : ''}`}
      style={style}
      data-testid={testId}
    >
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        {messages.map((msg) => {
          const isUser = msg.role === 'user'
          const isMsgStreaming = Boolean(!isUser && msg.streaming)
          return (
            <Bubble
              key={msg.messageId}
              placement={isUser ? 'end' : 'start'}
              variant={isUser ? 'filled' : 'outlined'}
              streaming={isMsgStreaming}
              loading={
                isMsgStreaming && !msg.content && (!msg.toolCalls || msg.toolCalls.length === 0)
              }
              avatar={
                <Avatar
                  size="small"
                  style={{ backgroundColor: isUser ? '#1677ff' : '#0958d9' }}
                  icon={isUser ? <UserOutlined /> : <RobotOutlined />}
                />
              }
              header={
                <Space size={6} wrap>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {isUser
                      ? isEn
                        ? 'You'
                        : '我'
                      : msg.agentDisplayName || msg.agentKey || 'Assistant'}
                  </Typography.Text>
                  {msg.activeSkillKey ? (
                    <Tag color="gold" icon={<ThunderboltOutlined />} style={{ marginInlineEnd: 0 }}>
                      /{msg.activeSkillKey}
                    </Tag>
                  ) : null}
                  {!isUser && msg.modelName ? (
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      {msg.modelName}
                    </Typography.Text>
                  ) : null}
                </Space>
              }
              content={
                <div
                  className={`se-agent-bubble-content ${isUser ? 'se-agent-bubble-user' : 'se-agent-bubble-assistant'}`}
                >
                  {msg.attachments && msg.attachments.length > 0
                    ? renderMessageAttachments(msg.attachments, isEn)
                    : null}

                  {!isUser && msg.toolCalls && msg.toolCalls.length > 0 ? (
                    <div style={{ marginBottom: 10 }}>
                      <AgentToolTrace traces={msg.toolCalls} />
                    </div>
                  ) : null}

                  {msg.content ? (
                    isUser ? (
                      <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                        {msg.content}
                      </div>
                    ) : (
                      <XMarkdown
                        content={msg.content}
                        streaming={Boolean(msg.streaming)}
                        escapeRawHtml
                        openLinksInNewTab
                      />
                    )
                  ) : null}

                  {!isUser && msg.installProposals && msg.installProposals.length > 0 ? (
                    <Space
                      orientation="vertical"
                      size={8}
                      style={{ width: '100%', marginTop: 10 }}
                    >
                      {msg.installProposals.map((proposal) => (
                        <AgentInstallCard
                          key={proposal.proposalId}
                          proposal={proposal}
                          onConfirmInstall={onConfirmInstall}
                          onOpenShareRequest={onOpenShareRequest}
                        />
                      ))}
                    </Space>
                  ) : null}

                  {!isUser && msg.artifacts && msg.artifacts.length > 0 ? (
                    <Space
                      orientation="vertical"
                      size={8}
                      style={{ width: '100%', marginTop: 10 }}
                    >
                      {msg.artifacts.map((artifact) => (
                        <AgentArtifactCard key={artifact.artifactId} artifact={artifact} />
                      ))}
                    </Space>
                  ) : null}

                  {!isUser &&
                  ((msg.citations && msg.citations.length > 0) ||
                    Boolean(msg.searchEntryPointHtml)) ? (
                    <div className="se-agent-citation-bar" style={{ marginTop: 10 }}>
                      <Space size={[6, 6]} wrap>
                        {msg.citations?.map((cit, idx) => (
                          <Button
                            key={cit.id || `${idx}`}
                            size="small"
                            type="dashed"
                            icon={
                              cit.sourceType === 'WEB' || cit.uri ? <GlobalOutlined /> : undefined
                            }
                            onClick={() =>
                              onOpenCitations?.(
                                msg.citations ?? [],
                                cit.id,
                                msg.searchEntryPointHtml,
                              )
                            }
                          >
                            [{idx + 1}] {cit.domain || cit.kbName || cit.title}
                          </Button>
                        ))}
                        {msg.searchEntryPointHtml &&
                        (!msg.citations || msg.citations.length === 0) ? (
                          <Button
                            size="small"
                            type="dashed"
                            icon={<GlobalOutlined />}
                            onClick={() =>
                              onOpenCitations?.([], null, msg.searchEntryPointHtml)
                            }
                          >
                            {isEn ? 'Search Suggestions' : '查看搜索建议'}
                          </Button>
                        ) : null}
                      </Space>
                    </div>
                  ) : null}
                </div>
              }
              footer={
                !isUser ? (
                  <Space size={4}>
                    {msg.content ? (
                      <Tooltip title={isEn ? 'Copy' : '复制'}>
                        <Button
                          type="text"
                          size="small"
                          aria-label={isEn ? 'Copy reply' : '复制回复'}
                          icon={
                            copiedId === msg.messageId ? <CheckOutlined /> : <CopyOutlined />
                          }
                          onClick={() => void handleCopy(msg.messageId, msg.content)}
                        />
                      </Tooltip>
                    ) : null}
                    {onRegenerate && !streaming ? (
                      <Tooltip title={isEn ? 'Regenerate' : '重新生成'}>
                        <Button
                          type="text"
                          size="small"
                          aria-label={isEn ? 'Regenerate reply' : '重新生成'}
                          icon={<RedoOutlined />}
                          onClick={() => onRegenerate(msg.messageId)}
                        />
                      </Tooltip>
                    ) : null}
                  </Space>
                ) : undefined
              }
            />
          )
        })}
        <div ref={endAnchorRef} style={{ height: 1 }} />
      </Space>
    </div>
  )
}
