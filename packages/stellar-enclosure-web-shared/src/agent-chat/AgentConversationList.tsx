import { DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Conversations, type ConversationItemType } from '@ant-design/x'
import { Empty, Input, Modal } from 'antd'
import { useMemo, useState } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type { AgentChatCommonStyleProps, AgentConversationItem } from './types'

export interface AgentConversationListProps extends AgentChatCommonStyleProps {
  readonly conversations: readonly AgentConversationItem[]
  readonly activeChatId?: string | null
  readonly loading?: boolean
  readonly disabled?: boolean
  readonly onSelect: (chatId: string) => void
  readonly onCreate: () => void
  readonly onRename?: (chatId: string, nextTitle: string) => void | Promise<void>
  readonly onDelete?: (chatId: string) => void | Promise<void>
}

function computeDateGroup(isoString: string, isEn: boolean): string {
  const ts = Date.parse(isoString)
  if (!Number.isFinite(ts)) {
    return isEn ? 'Earlier' : '更早'
  }
  const now = new Date()
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (ts >= startOfToday) {
    return isEn ? 'Today' : '今天'
  }
  const sevenDaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000
  if (ts >= sevenDaysAgo) {
    return isEn ? 'Previous 7 Days' : '近 7 天'
  }
  return isEn ? 'Earlier' : '更早'
}

export function AgentConversationList({
  conversations,
  activeChatId,
  disabled = false,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  className,
  style,
  testId = 'se-agent-conversation-list',
}: AgentConversationListProps) {
  const { isEn } = usePlatformLocale()
  const [keyword, setKeyword] = useState('')
  const [renamingChat, setRenamingChat] = useState<{ chatId: string; title: string } | null>(null)
  const [renameDraft, setRenameDraft] = useState('')

  const filteredItems: ConversationItemType[] = useMemo(() => {
    const normalized = keyword.trim().toLowerCase()
    return conversations
      .filter((item) => {
        if (!normalized) return true
        return (
          item.title.toLowerCase().includes(normalized) ||
          (item.lastMessagePreview || '').toLowerCase().includes(normalized)
        )
      })
      .map((item) => ({
        key: item.chatId,
        label: item.title || (isEn ? 'Untitled Chat' : '新对话'),
        group: computeDateGroup(item.updatedAt, isEn),
        disabled,
      }))
  }, [conversations, disabled, isEn, keyword])

  return (
    <div
      className={`se-agent-conversation-panel${className ? ` ${className}` : ''}`}
      style={style}
      data-testid={testId}
    >
      <div className="se-agent-conversation-search">
        <Input
          allowClear
          size="small"
          prefix={<SearchOutlined />}
          value={keyword}
          disabled={disabled}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder={isEn ? 'Search chats' : '搜索会话'}
          aria-label={isEn ? 'Search chats' : '搜索会话'}
        />
      </div>

      <div className="se-agent-conversation-body">
        <Conversations
          activeKey={activeChatId ?? undefined}
          items={filteredItems}
          groupable
          creation={{
            label: isEn ? 'New Chat' : '新建对话',
            icon: <PlusOutlined />,
            disabled,
            onClick: onCreate,
          }}
          onActiveChange={(key) => {
            if (typeof key === 'string' && key) {
              onSelect(key)
            }
          }}
          menu={
            onRename || onDelete
              ? (conversation) => ({
                  items: [
                    ...(onRename
                      ? [
                          {
                            key: 'rename',
                            icon: <EditOutlined />,
                            label: isEn ? 'Rename' : '重命名',
                          },
                        ]
                      : []),
                    ...(onDelete
                      ? [
                          {
                            key: 'delete',
                            icon: <DeleteOutlined />,
                            label: isEn ? 'Delete' : '删除',
                            danger: true,
                          },
                        ]
                      : []),
                  ],
                  onClick: (menuInfo) => {
                    const chatKey = String(conversation.key)
                    if (menuInfo.key === 'rename' && onRename) {
                      const currentLabel =
                        typeof conversation.label === 'string' ? conversation.label : ''
                      setRenamingChat({ chatId: chatKey, title: currentLabel })
                      setRenameDraft(currentLabel)
                    } else if (menuInfo.key === 'delete' && onDelete) {
                      void onDelete(chatKey)
                    }
                  },
                })
              : undefined
          }
        />

        {filteredItems.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={isEn ? 'No conversations' : '暂无会话'}
          />
        ) : null}
      </div>

      <Modal
        open={Boolean(renamingChat)}
        title={isEn ? 'Rename Conversation' : '重命名会话'}
        okText={isEn ? 'Save' : '保存'}
        cancelText={isEn ? 'Cancel' : '取消'}
        okButtonProps={{ disabled: !renameDraft.trim() }}
        onCancel={() => setRenamingChat(null)}
        onOk={async () => {
          if (renamingChat && onRename && renameDraft.trim()) {
            await onRename(renamingChat.chatId, renameDraft.trim())
          }
          setRenamingChat(null)
        }}
      >
        <Input
          value={renameDraft}
          maxLength={80}
          onChange={(e) => setRenameDraft(e.target.value)}
          placeholder={isEn ? 'Enter conversation title' : '输入会话标题'}
        />
      </Modal>
    </div>
  )
}
