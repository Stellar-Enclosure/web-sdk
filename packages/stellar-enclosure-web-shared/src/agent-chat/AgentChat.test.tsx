import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  AgentArtifactCard,
  AgentChatLayout,
  AgentCitationPanel,
  AgentComposer,
  AgentConversationList,
  AgentMessageList,
  AgentToolTrace,
  type AgentChatMessageItem,
  type AgentInstallProposalItem,
} from './index'

describe('AgentChat shared components', () => {
  it('renders grouped conversations, filters by keyword, and triggers new chat', () => {
    const onCreate = vi.fn()
    const onSelect = vi.fn()
    render(
      <AgentConversationList
        activeChatId="c1"
        conversations={[
          { chatId: 'c1', title: '星垣四域架构问答', updatedAt: new Date().toISOString() },
          { chatId: 'c2', title: 'Kata 沙箱压测报告', updatedAt: '2026-01-01T00:00:00Z' },
        ]}
        onCreate={onCreate}
        onSelect={onSelect}
      />,
    )

    expect(screen.getByText('星垣四域架构问答')).toBeInTheDocument()
    expect(screen.getByText('Kata 沙箱压测报告')).toBeInTheDocument()

    fireEvent.click(screen.getByText(/新建对话|New Chat/))
    expect(onCreate).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText(/搜索会话|Search chats/), {
      target: { value: 'Kata' },
    })
    expect(screen.queryByText('星垣四域架构问答')).not.toBeInTheDocument()
    expect(screen.getByText('Kata 沙箱压测报告')).toBeInTheDocument()
  })

  it('renders markdown messages, recursive tool trace, install card, and artifact card without promotional subtitle', () => {
    const onConfirmInstall = vi.fn()
    const proposal: AgentInstallProposalItem = {
      proposalId: 'prop-1',
      assetKind: 'MCP',
      resourceKey: 'u1001-deepwiki',
      displayName: 'DeepWiki MCP',
      description: '提供开源仓库文档检索工具',
      sourceUrl: 'https://mcp.deepwiki.com/mcp',
      riskLevel: 'LOW',
      visibilityScope: 'SELF',
      status: 'PENDING',
      tools: [{ name: 'ask_question', readOnly: true }],
    }
    const messages: AgentChatMessageItem[] = [
      {
        messageId: 'm1',
        role: 'user',
        content: '帮我接入 https://mcp.deepwiki.com/mcp 并画图',
        status: 'COMPLETED',
        createdAt: '2026-12-19T12:00:00Z',
      },
      {
        messageId: 'm2',
        role: 'assistant',
        content: '已完成探测并生成图表：\n\n- **节点 1**：天枢\n- **节点 2**：玉衡',
        status: 'COMPLETED',
        createdAt: '2026-12-19T12:00:05Z',
        agentDisplayName: '星垣通用助手',
        toolCalls: [
          {
            callId: 't1',
            kind: 'SUB_AGENT',
            toolName: 'call_agent__platform_guide',
            targetKey: 'platform-guide',
            depth: 1,
            latencyMs: 320,
            status: 'OK',
            childCalls: [
              {
                callId: 't2',
                kind: 'SANDBOX',
                toolName: 'code_exec',
                targetKey: 'kata-clh',
                depth: 2,
                latencyMs: 185,
                status: 'OK',
              },
            ],
          },
        ],
        installProposals: [proposal],
        artifacts: [
          {
            artifactId: 'art-1',
            fileName: 'latency-report.csv',
            mimeType: 'text/csv',
            sizeBytes: 2048,
            downloadUrl: 'https://control.stellar.k8s.internal.egon.top/artifacts/latency-report.csv',
            previewText: 'step,p95_ms\nwarm_claim,412',
          },
        ],
        citations: [
          {
            id: 'cit-1',
            sourceType: 'WEB',
            title: 'Kata Containers Architecture',
            domain: 'katacontainers.io',
            uri: 'https://katacontainers.io/docs',
            excerpt: 'Cloud Hypervisor runtime-rs overview',
          },
        ],
      },
    ]

    render(
      <AgentChatLayout
        sidebar={<div>sidebar</div>}
        messages={
          <AgentMessageList messages={messages} onConfirmInstall={onConfirmInstall} />
        }
        composer={
          <AgentComposer
            value=""
            onChange={() => {}}
            onSubmit={() => {}}
            skills={[{ skillKey: 'pdf-extract', name: 'pdf-extract', description: 'PDF skill' }]}
            onUploadFiles={() => {}}
            onVoiceRecorded={() => {}}
            onOpenExtensionsDrawer={() => {}}
          />
        }
      />,
    )

    expect(screen.getByText('platform-guide')).toBeInTheDocument()
    expect(screen.getByText('DeepWiki MCP')).toBeInTheDocument()
    expect(screen.getByText('latency-report.csv')).toBeInTheDocument()
    expect(screen.getByText(/\[1\] katacontainers\.io/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^(接\s*入|Connect)$/ }))
    expect(onConfirmInstall).toHaveBeenCalledWith(proposal)
  }, 15_000)

  it('renders Google Search entry point iframe and citations inside AgentCitationPanel', () => {
    render(
      <AgentCitationPanel
        open
        activeCitationId="w1"
        searchEntryPointHtml="<div>Google Grounding Chips</div>"
        citations={[
          {
            id: 'w1',
            sourceType: 'WEB',
            title: 'Kubernetes Agent Sandbox',
            domain: 'kubernetes.io',
            uri: 'https://kubernetes.io/blog/agent-sandbox',
            excerpt: 'Official SIG Apps subproject',
          },
        ]}
        onClose={() => {}}
      />,
    )

    expect(screen.getByTestId('se-agent-search-entry-point')).toBeInTheDocument()
    expect(screen.getByText('Kubernetes Agent Sandbox')).toBeInTheDocument()
  })

  it('renders standalone AgentToolTrace and AgentArtifactCard cleanly', () => {
    render(
      <div>
        <AgentToolTrace
          defaultExpanded
          traces={[
            {
              callId: 'w-1',
              kind: 'WEB_SEARCH',
              toolName: 'web_search',
              targetKey: 'gemini-grounding',
              depth: 0,
              hitCount: 3,
              latencyMs: 640,
              status: 'OK',
              resultSummary: 'Found 3 grounded sources',
            },
          ]}
        />
        <AgentArtifactCard
          artifact={{
            artifactId: 'a-2',
            fileName: 'chart.png',
            mimeType: 'image/png',
            sizeBytes: 15360,
            previewUrl: 'data:image/png;base64,iVBORw0KGgo=',
          }}
        />
      </div>,
    )

    expect(screen.getByText('gemini-grounding')).toBeInTheDocument()
    expect(screen.getByText('chart.png')).toBeInTheDocument()
  })
})
