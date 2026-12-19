import type { CSSProperties, ReactNode } from 'react'

export type AgentToolTraceKind =
  | 'RAG'
  | 'MCP'
  | 'SUB_AGENT'
  | 'WEB_SEARCH'
  | 'WEB_READ'
  | 'SANDBOX'
  | 'SKILL'
  | 'INSPECT'
  | (string & {})

export interface AgentToolTraceNode {
  readonly callId: string
  readonly kind: AgentToolTraceKind
  readonly toolName: string
  readonly targetKey?: string | null
  readonly runId?: string | null
  readonly parentRunId?: string | null
  readonly depth: number
  readonly argumentsJson?: string | null
  readonly resultSummary?: string | null
  readonly hitCount?: number
  readonly latencyMs?: number
  readonly status: string
  readonly childCalls?: readonly AgentToolTraceNode[]
}

export type AgentAttachmentKind = 'IMAGE' | 'AUDIO' | 'DOCUMENT'

export interface AgentAttachmentViewItem {
  readonly attachmentId: string
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly kind: AgentAttachmentKind
  readonly status: 'uploading' | 'ready' | 'error'
  readonly previewUrl?: string | null
  readonly downloadUrl?: string | null
  readonly transcriptText?: string | null
  readonly extractedPreview?: string | null
  readonly errorMessage?: string | null
}

export interface AgentCitationSourceItem {
  readonly id: string
  readonly sourceType?: 'KB' | 'WEB'
  readonly title: string
  readonly excerpt?: string
  readonly kbId?: string
  readonly kbName?: string
  readonly kbScope?: string
  readonly chunkId?: string
  readonly documentId?: string
  readonly fileName?: string
  readonly headingPath?: string
  readonly score?: number
  readonly uri?: string
  readonly domain?: string
}

export interface AgentInspectedToolSummary {
  readonly name: string
  readonly description?: string
  readonly readOnly?: boolean
}

export interface AgentInstallProposalItem {
  readonly proposalId: string
  readonly assetKind: 'MCP' | 'SKILL'
  readonly resourceKey: string
  readonly displayName: string
  readonly description?: string
  readonly sourceUrl: string
  readonly pinnedCommitSha?: string | null
  readonly riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | (string & {})
  readonly requiresSandbox?: boolean
  readonly egressDomains?: readonly string[]
  readonly tools?: readonly AgentInspectedToolSummary[]
  readonly filesCount?: number
  readonly visibilityScope?: string
  readonly status: 'PENDING' | 'INSTALLING' | 'INSTALLED' | 'FAILED'
  readonly installedResourceId?: string | null
  readonly errorMessage?: string | null
}

export interface AgentArtifactViewItem {
  readonly artifactId: string
  readonly fileName: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly downloadUrl?: string | null
  readonly previewUrl?: string | null
  readonly previewText?: string | null
  readonly createdAt?: string
}

export interface AgentMessageTokenUsage {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
}

export interface AgentChatMessageItem {
  readonly messageId: string
  readonly role: 'user' | 'assistant' | (string & {})
  readonly content: string
  readonly status: string
  readonly createdAt: string
  readonly streaming?: boolean
  readonly runId?: string | null
  readonly agentKey?: string | null
  readonly agentDisplayName?: string | null
  readonly agentVersion?: number | null
  readonly modelName?: string | null
  readonly activeSkillKey?: string | null
  readonly attachments?: readonly AgentAttachmentViewItem[]
  readonly toolCalls?: readonly AgentToolTraceNode[]
  readonly citations?: readonly AgentCitationSourceItem[]
  readonly searchEntryPointHtml?: string | null
  readonly installProposals?: readonly AgentInstallProposalItem[]
  readonly artifacts?: readonly AgentArtifactViewItem[]
  readonly usage?: AgentMessageTokenUsage | null
}

export interface AgentConversationItem {
  readonly chatId: string
  readonly title: string
  readonly agentKey?: string
  readonly messageCount?: number
  readonly lastMessagePreview?: string
  readonly updatedAt: string
  readonly createdAt?: string
}

export interface AgentSkillOptionItem {
  readonly skillKey: string
  readonly name: string
  readonly description?: string
  readonly requiresSandbox?: boolean
  readonly visibilityScope?: string
  readonly origin?: string
}

export interface AgentPromptSampleItem {
  readonly key: string
  readonly label: string
  readonly prompt: string
  readonly skillKey?: string
  readonly icon?: ReactNode
}

export interface AgentSelectOption {
  readonly value: string
  readonly label: string
  readonly description?: string
}

export interface AgentChatCommonStyleProps {
  readonly className?: string
  readonly style?: CSSProperties
  readonly testId?: string
}
