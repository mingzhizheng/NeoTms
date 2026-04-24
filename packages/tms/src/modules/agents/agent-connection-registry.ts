import { Injectable, Logger } from '@nestjs/common';
import type { WebSocket } from 'ws';
import type { OutgoingMessage } from '@neotms/shared-protocol';

interface PendingRequest {
  resolve: (result: OutgoingMessage) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface ConnectionRecord {
  agentId: string;
  warehouseId: string;
  socket: WebSocket;
  connectedAt: Date;
  pending: Map<string, PendingRequest>;
}

/**
 * In-memory registry of live agent WebSocket connections.
 *
 * Single-process for now (Phase 2 W5); switching to multi-process requires
 * either a Redis pub/sub fanout or sticky-session routing — out of scope.
 */
@Injectable()
export class AgentConnectionRegistry {
  private readonly logger = new Logger(AgentConnectionRegistry.name);
  private readonly byAgentId = new Map<string, ConnectionRecord>();

  register(agentId: string, warehouseId: string, socket: WebSocket): void {
    // If an older connection exists for the same agent, close it first.
    const existing = this.byAgentId.get(agentId);
    if (existing) {
      this.logger.warn(`Agent ${agentId} reconnected; closing stale connection`);
      this.rejectAllPending(existing, new Error('replaced by newer connection'));
      try {
        existing.socket.close(1000, 'replaced');
      } catch {
        /* ignore */
      }
    }
    this.byAgentId.set(agentId, {
      agentId,
      warehouseId,
      socket,
      connectedAt: new Date(),
      pending: new Map(),
    });
  }

  unregister(agentId: string): void {
    const rec = this.byAgentId.get(agentId);
    if (!rec) return;
    this.rejectAllPending(rec, new Error('connection closed'));
    this.byAgentId.delete(agentId);
  }

  get(agentId: string): ConnectionRecord | null {
    return this.byAgentId.get(agentId) ?? null;
  }

  list(): Array<{ agentId: string; warehouseId: string; connectedAt: Date }> {
    return Array.from(this.byAgentId.values()).map((r) => ({
      agentId: r.agentId,
      warehouseId: r.warehouseId,
      connectedAt: r.connectedAt,
    }));
  }

  /**
   * Register a pending request awaiting an ack from the agent. The ack must
   * arrive with matching `requestId` within `timeoutMs`, else the promise
   * rejects with TIMEOUT.
   */
  waitForAck(
    agentId: string,
    requestId: string,
    timeoutMs: number,
  ): Promise<OutgoingMessage> {
    const rec = this.byAgentId.get(agentId);
    if (!rec) return Promise.reject(new Error('agent not connected'));

    return new Promise<OutgoingMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        rec.pending.delete(requestId);
        reject(new Error(`agent ack timeout after ${timeoutMs}ms`));
      }, timeoutMs);

      rec.pending.set(requestId, { resolve, reject, timer });
    });
  }

  /**
   * Route an incoming message from an agent back to the pending request, if
   * its requestId matches. Messages with no pending match are dropped with a
   * warn log (out-of-band messages would go here in future).
   */
  routeAck(agentId: string, message: OutgoingMessage): boolean {
    const rec = this.byAgentId.get(agentId);
    if (!rec) return false;
    const pending = rec.pending.get(message.requestId);
    if (!pending) {
      this.logger.warn(
        `Agent ${agentId} sent message with unknown requestId=${message.requestId}`,
      );
      return false;
    }
    clearTimeout(pending.timer);
    rec.pending.delete(message.requestId);
    pending.resolve(message);
    return true;
  }

  private rejectAllPending(rec: ConnectionRecord, err: Error): void {
    for (const p of rec.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    rec.pending.clear();
  }
}
