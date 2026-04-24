import * as net from 'net';
import { sendToPrinter } from './tcp-printer';

function startEchoServer(): Promise<{
  server: net.Server;
  port: number;
  /** Promise that resolves with the received bytes once the client closes the connection. */
  received: Promise<Buffer>;
}> {
  return new Promise((resolve) => {
    let resolveReceived!: (b: Buffer) => void;
    const received = new Promise<Buffer>((r) => (resolveReceived = r));

    const server = net.createServer((socket) => {
      const chunks: Buffer[] = [];
      socket.on('data', (data) => chunks.push(data));
      socket.on('end', () => {
        resolveReceived(Buffer.concat(chunks));
        socket.end();
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve({ server, port: addr.port, received });
    });
  });
}

describe('sendToPrinter', () => {
  it('sends data to the listening printer and resolves with bytesSent', async () => {
    const { server, port, received } = await startEchoServer();

    const data = Buffer.from('^XA^FO50,50^FDhello^FS^XZ');
    const result = await sendToPrinter({ host: '127.0.0.1', port, data, timeoutMs: 1000 });
    expect(result.bytesSent).toBe(data.length);

    const echoed = await received;
    expect(echoed.toString()).toBe(data.toString());

    await new Promise<void>((r) => server.close(() => r()));
  });

  it('rejects with ECONNREFUSED when no printer listens', async () => {
    // Pick a random unused port by binding a server then closing it
    const tmp = await new Promise<{ port: number }>((resolve) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const port = (s.address() as net.AddressInfo).port;
        s.close(() => resolve({ port }));
      });
    });
    await expect(
      sendToPrinter({ host: '127.0.0.1', port: tmp.port, data: Buffer.from('x'), timeoutMs: 500 }),
    ).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  // NOTE: A live ETIMEDOUT scenario (connect to 192.0.2.0/24 documentation block)
  // is unreliable in containerized / sandboxed test environments because the kernel
  // socket cleanup may outlive jest's process exit window. The CONNECT_TIMEOUT
  // classification is covered by ws-server.spec.ts via a mocked SendFn that
  // throws an `ETIMEDOUT` error, which is the layer that actually maps the code.
});
