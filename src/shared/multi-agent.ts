import { z } from 'zod';
import type { Artifact } from './contracts.ts';
import type { ModelSelection } from './models.ts';

export const maxChannelParallel = 4;
export const maxChannelTaskDepth = 2;
export const maxChannelReplies = 4;
export const maxChannelTransfers = 4;
export const maxChannelMembers = 12;
export const maxAgentHops = 3;

export const sandboxModes = ['daytona', 'boat', 'docker', 'local_desktop'] as const;
export type SandboxMode = (typeof sandboxModes)[number];

export const memoryScopes = ['shared_and_self', 'isolated'] as const;
export type MemoryScope = (typeof memoryScopes)[number];

export const senderKinds = ['owner', 'agent', 'system', 'schedule'] as const;
export type SenderKind = (typeof senderKinds)[number];

export const mailboxStatuses = ['queued', 'running', 'done', 'cancelled'] as const;
export type MailboxStatus = (typeof mailboxStatuses)[number];

export const channelTaskKinds = ['root', 'assign', 'transfer', 'reply'] as const;
export type ChannelTaskKind = (typeof channelTaskKinds)[number];

export const channelTaskStatuses = [
  'queued',
  'blocked',
  'running',
  'waiting',
  'done',
  'failed',
  'cancelled',
] as const;
export type ChannelTaskStatus = (typeof channelTaskStatuses)[number];

export const agentSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const agentAvatarSchema = z
  .object({
    species: z.string().trim().min(1).max(64).optional(),
    icon: z.string().trim().min(1).max(64).optional(),
    hue: z.number().int().min(0).max(360).optional(),
    imageUrl: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();

export type AgentAvatar = z.infer<typeof agentAvatarSchema>;

export const channelIconSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    hue: z.number().int().min(0).max(360).optional(),
    imageUrl: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();

export type ChannelIcon = z.infer<typeof channelIconSchema>;

export interface AgentProfile {
  id: string;
  slug: string;
  name: string;
  title: string;
  description?: string;
  instructions: string;
  avatar: AgentAvatar;
  defaultModel: ModelSelection | null;
  backupModels: ModelSelection[];
  sandboxMode: SandboxMode;
  browserProfileId: string | null;
  workspacePath: string | null;
  memoryScope: MemoryScope;
  allowedTools: string[] | null;
  skillsOff: string[];
  isDefault: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  latest?: { text: string; at: string; replies?: number; failed?: boolean };
}

export interface AgentChannel {
  id: string;
  name: string;
  title: string;
  instructions: string;
  leadAgentId: string | null;
  isolated: boolean;
  icon: ChannelIcon;
  memberAgentIds: string[];
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MailboxDelivery {
  id: string;
  recipientAgentId: string;
  threadId: string;
  senderKind: SenderKind;
  senderAgentId: string | null;
  channelTaskId: string | null;
  text: string;
  attachments: Artifact[];
  position: number;
  status: MailboxStatus;
  turnId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentHandoff {
  id: string;
  recipientAgentId: string;
  text: string;
  status: MailboxStatus;
  createdAt: string;
  updatedAt: string;
  needsOwner: boolean;
  reply: { messageId: string; text: string; at: string } | null;
}

export interface ChannelTask {
  id: string;
  channelId: string;
  rootTaskId: string;
  parentTaskId: string | null;
  ownerAgentId: string;
  assigneeAgentId: string;
  kind: ChannelTaskKind;
  depth: number;
  replyCount: number;
  task: string;
  expectedResult: string;
  resources: string[];
  dependencies: string[];
  status: ChannelTaskStatus;
  resultText: string | null;
  turnId: string | null;
  createdAt: string;
  finishedAt: string | null;
  dismissedAt: string | null;
}

export interface AttentionItem {
  kind: 'approval' | 'question' | 'credentials';
  id: string;
  threadId: string;
  turnId: string;
  agentId: string | null;
  channelId: string | null;
  title: string;
  createdAt: string;
}
