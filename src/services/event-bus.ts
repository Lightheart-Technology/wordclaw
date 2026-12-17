import { EventEmitter } from 'node:events';

export type { AuditEventPayload } from '@lightheart/audit';

export const auditEventBus = new EventEmitter();
