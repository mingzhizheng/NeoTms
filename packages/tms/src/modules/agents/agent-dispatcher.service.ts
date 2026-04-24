import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  OutgoingMessage,
  PrintRequest,
  ListPrintersRequest,
  PrintersList,
  PrintResultError,
  PrintResultOk,
} from '@neotms/shared-protocol';
import { AgentConnectionRegistry } from './agent-connection-registry';

export interface DispatchPrintArgs {
  agentId: string;
  printerAlias: string;
  dataBase64: string;
  timeoutMs?: number;
}

export interface DispatchListPrintersArgs {
  agentId: string;
  timeoutMs?: number;
}

/**
 * High-level, HTTP-safe interface the rest of the app uses to talk to agents.
 * Wraps the raw WebSocket registry with request/response semantics + friendly
 * error surface (throws HTTP exceptions instead of low-level WS errors).
 */
@Injectable()
export class AgentDispatcher {
  private readonly logger = new Logger(AgentDispatcher.name);

  constructor(private readonly registry: AgentConnectionRegistry) {}

  async dispatchPrint(args: DispatchPrintArgs): Promise<PrintResultOk> {
    const rec = this.registry.get(args.agentId);
    if (!rec) throw new ServiceUnavailableException(`Agent ${args.agentId} is not connected`);

    const requestId = crypto.randomUUID();
    const req: PrintRequest = {
      type: 'print',
      requestId,
      printer: args.printerAlias,
      dataBase64: args.dataBase64,
    };

    // Send then wait for the matching ack.
    const ackPromise = this.registry.waitForAck(
      args.agentId,
      requestId,
      args.timeoutMs ?? 15_000,
    );
    rec.socket.send(JSON.stringify(req));

    const ack = await ackPromise;
    return this.toOkOrThrow(ack);
  }

  async dispatchListPrinters(args: DispatchListPrintersArgs): Promise<PrintersList> {
    const rec = this.registry.get(args.agentId);
    if (!rec) throw new ServiceUnavailableException(`Agent ${args.agentId} is not connected`);

    const requestId = crypto.randomUUID();
    const req: ListPrintersRequest = { type: 'list_printers', requestId };

    const ackPromise = this.registry.waitForAck(
      args.agentId,
      requestId,
      args.timeoutMs ?? 5_000,
    );
    rec.socket.send(JSON.stringify(req));

    const ack = await ackPromise;
    if (ack.type !== 'printers') {
      // The agent replied with a result.ok:false for our list_printers? weird.
      const err = ack as PrintResultError;
      throw new BadRequestException(`agent error: ${err.error} (${err.errorCode})`);
    }
    return ack;
  }

  private toOkOrThrow(ack: OutgoingMessage): PrintResultOk {
    if (ack.type !== 'result') {
      throw new BadRequestException(`unexpected agent reply type: ${ack.type}`);
    }
    if (ack.ok) return ack;
    const err = ack as PrintResultError;
    this.logger.warn(`agent print failed: ${err.errorCode} ${err.error}`);
    throw new BadRequestException(`print failed: ${err.error} (${err.errorCode})`);
  }

  listConnected(): Array<{ agentId: string; warehouseId: string; connectedAt: Date }> {
    return this.registry.list();
  }
}
