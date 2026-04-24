import * as net from 'net';

export interface TcpSendResult {
  bytesSent: number;
}

export interface TcpSendOptions {
  host: string;
  port: number;
  data: Buffer;
  timeoutMs: number;
}

/**
 * Send a raw byte payload to a network printer over TCP (port 9100 / "raw" /
 * JetDirect mode is the standard Zebra ZPL transport).
 *
 * The connection is opened, the buffer is written in one chunk, and the socket
 * is closed cleanly. Caller errors are surfaced through rejected promises with
 * a stable Error.cause so the WebSocket layer can map them to NeoPrintErrorCode.
 */
export function sendToPrinter(opts: TcpSendOptions): Promise<TcpSendResult> {
  return new Promise<TcpSendResult>((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      try {
        fn();
      } finally {
        socket.destroy();
      }
    };

    const timer = setTimeout(() => {
      settle(() => {
        const err = new Error(`TCP connect/send timeout after ${opts.timeoutMs}ms`);
        (err as NodeJS.ErrnoException).code = 'ETIMEDOUT';
        reject(err);
      });
    }, opts.timeoutMs);

    socket.once('error', (err) => {
      clearTimeout(timer);
      settle(() => reject(err));
    });

    socket.connect(opts.port, opts.host, () => {
      socket.write(opts.data, (writeErr) => {
        if (writeErr) {
          clearTimeout(timer);
          settle(() => reject(writeErr));
          return;
        }
        // Give printer a brief moment to ACK before we close.
        socket.end(() => {
          clearTimeout(timer);
          settle(() => resolve({ bytesSent: opts.data.length }));
        });
      });
    });
  });
}
