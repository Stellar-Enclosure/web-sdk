import {
  AppstoreOutlined,
  AudioMutedOutlined,
  AudioOutlined,
  BookOutlined,
  PaperClipOutlined,
  RobotOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import { Attachments, Sender, Suggestion, type SuggestionProps } from '@ant-design/x'
import { Badge, Button, Select, Space, Tag, Tooltip } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type {
  AgentAttachmentViewItem,
  AgentChatCommonStyleProps,
  AgentSelectOption,
  AgentSkillOptionItem,
} from './types'

export interface AgentComposerProps extends AgentChatCommonStyleProps {
  readonly value: string
  readonly onChange: (nextValue: string) => void
  readonly onSubmit: (message: string) => void
  readonly onCancel?: () => void
  readonly loading?: boolean
  readonly disabled?: boolean
  readonly placeholder?: string

  readonly agents?: readonly AgentSelectOption[]
  readonly selectedAgentKey?: string
  readonly onAgentChange?: (agentKey: string) => void

  readonly knowledgeBases?: readonly AgentSelectOption[]
  readonly selectedKbIds?: readonly string[]
  readonly onKbChange?: (kbIds: string[]) => void

  readonly skills?: readonly AgentSkillOptionItem[]
  readonly activeSkillKey?: string | null
  readonly onSelectSkill?: (skillKey: string | null) => void

  readonly attachments?: readonly AgentAttachmentViewItem[]
  readonly acceptMimeTypes?: string
  readonly onUploadFiles?: (files: File[]) => void
  readonly onRemoveAttachment?: (attachmentId: string) => void
  readonly onVoiceRecorded?: (audioFile: File) => void

  readonly onOpenExtensionsDrawer?: () => void
  readonly pendingApprovalCount?: number
}

const DEFAULT_ACCEPT_MIMES =
  'image/png,image/jpeg,image/webp,image/gif,application/pdf,.docx,.pptx,.xlsx,.csv,.md,.txt,audio/webm,audio/mpeg,audio/wav,audio/mp4,.m4a'

export function AgentComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  loading = false,
  disabled = false,
  placeholder,
  agents = [],
  selectedAgentKey,
  onAgentChange,
  knowledgeBases = [],
  selectedKbIds = [],
  onKbChange,
  skills = [],
  activeSkillKey,
  onSelectSkill,
  attachments = [],
  acceptMimeTypes = DEFAULT_ACCEPT_MIMES,
  onUploadFiles,
  onRemoveAttachment,
  onVoiceRecorded,
  onOpenExtensionsDrawer,
  pendingApprovalCount = 0,
  className,
  style,
  testId = 'se-agent-composer',
}: AgentComposerProps) {
  const { isEn } = usePlatformLocale()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const [recording, setRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [attachmentsOpen, setAttachmentsOpen] = useState(false)

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1)
    }, 1000)
    return () => {
      window.clearInterval(timer)
    }
  }, [recording])

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
    }
  }, [])

  const activeSkill = activeSkillKey ? skills.find((s) => s.skillKey === activeSkillKey) : undefined

  const suggestionItems: SuggestionProps['items'] = skills.map((skill) => ({
    value: skill.skillKey,
    label: (
      <Space size={6}>
        <span>{skill.name || skill.skillKey}</span>
        {skill.requiresSandbox ? <Tag color="orange">Sandbox</Tag> : null}
      </Space>
    ),
    icon: <ThunderboltOutlined />,
    extra: skill.description,
  }))

  const handleToggleRecording = async () => {
    if (!onVoiceRecorded) return
    if (recording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
      setRecording(false)
      return
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm'
      const recorder = new MediaRecorder(stream, { mimeType: preferredMime })
      audioChunksRef.current = []
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data)
        }
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' })
        if (blob.size > 0) {
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' })
          onVoiceRecorded(file)
        }
      }
      mediaRecorderRef.current = recorder
      setRecordingSeconds(0)
      setRecording(true)
      recorder.start()
    } catch {
      setRecording(false)
    }
  }

  const hasAttachments = attachments.length > 0
  const headerOpen = attachmentsOpen || hasAttachments

  const resolvedPlaceholder =
    placeholder ||
    (isEn
      ? 'Enter a question, paste MCP URL / GitHub Skill link, or type / to select a skill...'
      : '输入问题、粘贴 MCP 地址或 GitHub Skill 链接，输入 / 选择技能…')

  const senderHeader = (
    <Sender.Header
      title={isEn ? 'Attachments' : '已添加附件'}
      open={headerOpen}
      onOpenChange={setAttachmentsOpen}
    >
      <Attachments
        beforeUpload={(file) => {
          onUploadFiles?.([file])
          return false
        }}
        items={attachments.map((att) => ({
          uid: att.attachmentId,
          name: att.name,
          size: att.sizeBytes,
          status:
            att.status === 'uploading' ? 'uploading' : att.status === 'error' ? 'error' : 'done',
          url: att.previewUrl || att.downloadUrl || undefined,
          description: att.errorMessage || att.transcriptText || undefined,
        }))}
        onRemove={(item) => {
          if (item.uid && onRemoveAttachment) {
            onRemoveAttachment(String(item.uid))
          }
        }}
      />
    </Sender.Header>
  )

  return (
    <div
      className={`se-agent-composer${className ? ` ${className}` : ''}`}
      style={style}
      data-testid={testId}
    >
      <div className="se-agent-composer-toolbar">
        <Space size={[8, 8]} wrap style={{ flex: 1 }}>
          {agents.length > 0 ? (
            <Select
              size="small"
              style={{ minWidth: 190 }}
              value={selectedAgentKey}
              disabled={disabled || loading}
              suffixIcon={<RobotOutlined />}
              options={agents.map((a) => ({ label: a.label, value: a.value }))}
              onChange={(val) => onAgentChange?.(val)}
              aria-label={isEn ? 'Select Agent' : '选择智能体'}
            />
          ) : null}

          {knowledgeBases.length > 0 ? (
            <Select
              mode="multiple"
              allowClear
              maxTagCount="responsive"
              size="small"
              style={{ minWidth: 230, maxWidth: 420 }}
              value={[...selectedKbIds]}
              disabled={disabled || loading}
              suffixIcon={<BookOutlined />}
              placeholder={isEn ? 'Knowledge Bases (All accessible)' : '检索知识库（默认全部可见）'}
              options={knowledgeBases.map((kb) => ({ label: kb.label, value: kb.value }))}
              onChange={(vals) => onKbChange?.(vals)}
              aria-label={isEn ? 'Select Knowledge Bases' : '选择知识库'}
            />
          ) : null}

          {skills.length > 0 ? (
            <Select
              allowClear
              size="small"
              style={{ minWidth: 160 }}
              value={activeSkillKey ?? undefined}
              disabled={disabled || loading}
              suffixIcon={<ThunderboltOutlined />}
              placeholder={isEn ? 'Skill (/ trigger)' : '技能（可输入 /）'}
              options={skills.map((s) => ({
                label: s.name || s.skillKey,
                value: s.skillKey,
              }))}
              onChange={(val) => onSelectSkill?.(val ?? null)}
              aria-label={isEn ? 'Select Skill' : '选择技能'}
            />
          ) : null}
        </Space>

        {onOpenExtensionsDrawer ? (
          <Badge count={pendingApprovalCount} size="small">
            <Button
              size="small"
              icon={<AppstoreOutlined />}
              onClick={onOpenExtensionsDrawer}
              data-testid="se-agent-extensions-trigger"
            >
              {isEn ? 'My Skills & Tools' : '我的技能与工具'}
            </Button>
          </Badge>
        ) : null}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={acceptMimeTypes}
        style={{ display: 'none' }}
        data-testid="se-agent-file-input"
        onChange={(e) => {
          const list = e.target.files ? Array.from(e.target.files) : []
          if (list.length > 0 && onUploadFiles) {
            onUploadFiles(list)
          }
          e.target.value = ''
        }}
      />

      <Suggestion
        items={suggestionItems}
        onSelect={(skillValue) => {
          onSelectSkill?.(skillValue)
          if (value.endsWith('/')) {
            onChange(value.slice(0, -1))
          }
        }}
      >
        {({ onTrigger, onKeyDown }) => (
          <Sender
            value={value}
            loading={loading}
            disabled={disabled}
            placeholder={resolvedPlaceholder}
            header={senderHeader}
            skill={
              activeSkill
                ? {
                    value: activeSkill.skillKey,
                    title: `/${activeSkill.name || activeSkill.skillKey}`,
                    closable: {
                      onClose: () => onSelectSkill?.(null),
                    },
                  }
                : undefined
            }
            prefix={
              <Space size={4}>
                {onUploadFiles ? (
                  <Tooltip title={isEn ? 'Attach images, docs, or audio' : '上传图片、文档或音频'}>
                    <Button
                      type="text"
                      size="small"
                      disabled={disabled || loading}
                      icon={<PaperClipOutlined />}
                      aria-label={isEn ? 'Upload attachment' : '上传附件'}
                      onClick={() => fileInputRef.current?.click()}
                    />
                  </Tooltip>
                ) : null}
                {onVoiceRecorded ? (
                  <Tooltip
                    title={
                      recording
                        ? isEn
                          ? `Stop recording (${recordingSeconds}s)`
                          : `停止录音 (${recordingSeconds}s)`
                        : isEn
                          ? 'Voice input'
                          : '语音输入'
                    }
                  >
                    <Button
                      type={recording ? 'primary' : 'text'}
                      danger={recording}
                      size="small"
                      disabled={disabled || loading}
                      icon={recording ? <AudioMutedOutlined /> : <AudioOutlined />}
                      aria-label={recording ? (isEn ? 'Stop recording' : '停止录音') : isEn ? 'Voice input' : '语音输入'}
                      onClick={() => void handleToggleRecording()}
                    >
                      {recording ? `${recordingSeconds}s` : null}
                    </Button>
                  </Tooltip>
                ) : null}
              </Space>
            }
            onPasteFile={(files) => {
              if (files && files.length > 0 && onUploadFiles) {
                onUploadFiles(Array.from(files))
              }
            }}
            onChange={(nextVal) => {
              onChange(nextVal)
              if (skills.length > 0 && nextVal.endsWith('/')) {
                onTrigger()
              } else {
                onTrigger(false)
              }
            }}
            onKeyDown={onKeyDown}
            onSubmit={(msg) => {
              const trimmed = (msg || '').trim()
              if (!trimmed && attachments.length === 0) return
              onSubmit(trimmed)
            }}
            onCancel={onCancel}
          />
        )}
      </Suggestion>
    </div>
  )
}
