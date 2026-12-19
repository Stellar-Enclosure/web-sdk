import { MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePlatformLocale } from '../i18n/tianshuI18nRuntime'
import type { AgentChatCommonStyleProps } from './types'

export interface AgentChatLayoutProps extends AgentChatCommonStyleProps {
  readonly sidebar: ReactNode
  readonly messages: ReactNode
  readonly composer: ReactNode
  readonly banner?: ReactNode
  readonly defaultSidebarCollapsed?: boolean
}

const AGENT_CHAT_STYLE_ID = 'se-agent-chat-global-style'

const AGENT_CHAT_CSS = `
.se-agent-chat-layout {
  display: flex;
  width: 100%;
  height: calc(100vh - 116px);
  min-height: 540px;
  background: var(--ant-color-bg-container, #ffffff);
  border: 1px solid var(--ant-color-border-secondary, #f0f0f0);
  border-radius: 12px;
  overflow: hidden;
  box-sizing: border-box;
}
.se-agent-chat-sidebar {
  width: 272px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-inline-end: 1px solid var(--ant-color-border-secondary, #f0f0f0);
  background: var(--ant-color-fill-quaternary, #fafafa);
  transition: width 0.2s ease;
  overflow: hidden;
}
.se-agent-chat-sidebar-collapsed {
  width: 0;
  border-inline-end: none;
}
.se-agent-chat-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;
}
.se-agent-chat-topbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px 0 12px;
}
.se-agent-chat-messages-slot {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 20px;
}
.se-agent-chat-composer-slot {
  flex-shrink: 0;
  padding: 10px 20px 16px;
  border-top: 1px solid var(--ant-color-border-secondary, #f0f0f0);
  background: var(--ant-color-bg-container, #ffffff);
}
.se-agent-conversation-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 12px 10px;
  gap: 10px;
  box-sizing: border-box;
}
.se-agent-conversation-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.se-agent-messages-container {
  height: 100%;
}
.se-agent-messages-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.se-agent-composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.se-agent-composer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.se-agent-trace-pre {
  margin: 4px 0 0;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
  background: var(--ant-color-fill-quaternary, #f7f8fa);
  border-radius: 6px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.se-agent-trace-children {
  margin-top: 8px;
  padding-inline-start: 12px;
  border-inline-start: 2px solid var(--ant-color-border, #d9d9d9);
}
.se-agent-msg-attachments {
  margin-bottom: 8px;
}
@media (max-width: 860px) {
  .se-agent-chat-sidebar {
    width: 220px;
  }
}
`

function ensureAgentChatStyle(targetNode?: Node | null): void {
  if (typeof document === 'undefined') return
  const root = targetNode?.getRootNode?.()
  if (root && typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    const existing = root.getElementById(AGENT_CHAT_STYLE_ID)
    if (existing) {
      if (existing.textContent !== AGENT_CHAT_CSS) existing.textContent = AGENT_CHAT_CSS
      return
    }
    const styleEl = document.createElement('style')
    styleEl.id = AGENT_CHAT_STYLE_ID
    styleEl.textContent = AGENT_CHAT_CSS
    root.appendChild(styleEl)
    return
  }
  const existing = document.getElementById(AGENT_CHAT_STYLE_ID)
  if (existing) {
    if (existing.textContent !== AGENT_CHAT_CSS) existing.textContent = AGENT_CHAT_CSS
    return
  }
  const styleEl = document.createElement('style')
  styleEl.id = AGENT_CHAT_STYLE_ID
  styleEl.textContent = AGENT_CHAT_CSS
  document.head.appendChild(styleEl)
}

export function AgentChatLayout({
  sidebar,
  messages,
  composer,
  banner,
  defaultSidebarCollapsed = false,
  className,
  style,
  testId = 'se-agent-chat-layout',
}: AgentChatLayoutProps) {
  const { isEn } = usePlatformLocale()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [collapsed, setCollapsed] = useState(defaultSidebarCollapsed)

  useEffect(() => {
    ensureAgentChatStyle(rootRef.current)
  }, [])

  return (
    <div
      ref={rootRef}
      className={`se-agent-chat-layout${className ? ` ${className}` : ''}`}
      style={style}
      data-testid={testId}
    >
      <aside
        className={`se-agent-chat-sidebar${collapsed ? ' se-agent-chat-sidebar-collapsed' : ''}`}
        aria-hidden={collapsed}
      >
        {!collapsed ? sidebar : null}
      </aside>
      <section className="se-agent-chat-main">
        <div className="se-agent-chat-topbar">
          <Button
            type="text"
            size="small"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            aria-label={collapsed ? (isEn ? 'Expand conversations' : '展开会话栏') : isEn ? 'Collapse conversations' : '收起会话栏'}
            onClick={() => setCollapsed((prev) => !prev)}
          />
          {banner ? <div style={{ flex: 1, minWidth: 0 }}>{banner}</div> : null}
        </div>
        <div className="se-agent-chat-messages-slot">{messages}</div>
        <div className="se-agent-chat-composer-slot">{composer}</div>
      </section>
    </div>
  )
}
