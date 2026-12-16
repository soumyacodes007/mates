import { EventEmitter } from 'node:events';
import type { Activity } from '../shared/contracts.ts';

type DeltaEvent = {
  type: 'delta';
  ownerId: string;
  channel: string;
  threadId: string;
  turnId: string;
  text: string;
  streamId?: string;
  done?: boolean;
};
type ActivityEvent = { type: 'activity'; ownerId: string; items: Activity[] };
type TraceEvent = { type: 'trace'; ownerId: string; turnId: string };
type QueueUpdatedEvent = { type: 'queue_updated'; ownerId: string; agentId: string };
type TaskUpdatedEvent = {
  type: 'task_updated';
  ownerId: string;
  channelId: string;
  taskId: string;
};
type AttentionChangedEvent = { type: 'attention_changed'; ownerId: string };
export type ServerEvent =
  | { type: 'refresh' }
  | { type: 'working' }
  | DeltaEvent
  | ActivityEvent
  | TraceEvent
  | QueueUpdatedEvent
  | TaskUpdatedEvent
  | AttentionChangedEvent;

export const events = new EventEmitter<{ event: [ServerEvent] }>();
events.setMaxListeners(50);
export function refresh() {
  events.emit('event', { type: 'refresh' });
}
export function working() {
  events.emit('event', { type: 'working' });
}
export function delta(event: Omit<DeltaEvent, 'type'>) {
  events.emit('event', { type: 'delta', ...event });
}
export function queueUpdated(ownerId: string, agentId: string) {
  events.emit('event', { type: 'queue_updated', ownerId, agentId });
}
export function taskUpdated(ownerId: string, channelId: string, taskId: string) {
  events.emit('event', { type: 'task_updated', ownerId, channelId, taskId });
}
export function attentionChanged(ownerId: string) {
  events.emit('event', { type: 'attention_changed', ownerId });
}
