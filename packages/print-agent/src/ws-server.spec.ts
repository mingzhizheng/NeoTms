import { handleMessage, SendFn } from './ws-server';
import { NeoPrintConfig } from './config';

function cfg(overrides: Partial<NeoPrintConfig> = {}): NeoPrintConfig {
  return {
    mode: 'local',
    port: 0,
    host: '127.0.0.1',
    token: 't',
    printers: {
      zd420: { alias: 'zd420', host: '127.0.0.1', port: 9100 },
      zt411: { alias: 'zt411', host: '10.0.0.5', port: 9100 },
    },
    printerTimeoutMs: 1000,
    maxPayloadBytes: 1024,
    cloud: null,
    ...overrides,
  };
}

describe('handleMessage', () => {
  const okSend: SendFn = jest.fn(async ({ data }) => ({ bytesSent: data.length }));

  beforeEach(() => {
    (okSend as jest.Mock).mockClear();
  });

  it('rejects malformed JSON', async () => {
    const reply = await handleMessage(Buffer.from('not json'), cfg(), okSend);
    expect(reply).toMatchObject({ ok: false, errorCode: 'INVALID_MESSAGE' });
  });

  it('rejects unknown message type', async () => {
    const reply = await handleMessage(
      Buffer.from(JSON.stringify({ type: 'reboot', requestId: 'r1' })),
      cfg(),
      okSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'INVALID_MESSAGE' });
  });

  it('list_printers returns configured aliases without exposing token', async () => {
    const reply = await handleMessage(
      Buffer.from(JSON.stringify({ type: 'list_printers', requestId: 'r2' })),
      cfg(),
      okSend,
    );
    expect(reply).toMatchObject({ type: 'printers', requestId: 'r2' });
    expect((reply as { printers: unknown[] }).printers).toHaveLength(2);
  });

  it('rejects unknown printer alias', async () => {
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r3',
          printer: 'mystery',
          dataBase64: Buffer.from('x').toString('base64'),
        }),
      ),
      cfg(),
      okSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'UNKNOWN_PRINTER' });
  });

  it('rejects oversize payload before allocating Buffer', async () => {
    const huge = 'A'.repeat(2000); // ~1500B decoded > maxPayloadBytes(1024)
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r4',
          printer: 'zd420',
          dataBase64: huge,
        }),
      ),
      cfg(),
      okSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'PAYLOAD_TOO_LARGE' });
    expect(okSend).not.toHaveBeenCalled();
  });

  it('rejects empty dataBase64', async () => {
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r5',
          printer: 'zd420',
          dataBase64: '',
        }),
      ),
      cfg(),
      okSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'INVALID_MESSAGE' });
  });

  it('successful print returns bytesSent', async () => {
    const zpl = Buffer.from('^XA^FO50,50^FDhi^FS^XZ');
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r6',
          printer: 'zd420',
          dataBase64: zpl.toString('base64'),
        }),
      ),
      cfg(),
      okSend,
    );
    expect(reply).toMatchObject({ ok: true, bytesSent: zpl.length });
    expect(okSend).toHaveBeenCalledTimes(1);
  });

  it('classifies ECONNREFUSED to CONNECT_REFUSED', async () => {
    const failingSend: SendFn = jest.fn(async () => {
      const err = new Error('refused') as NodeJS.ErrnoException;
      err.code = 'ECONNREFUSED';
      throw err;
    });
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r7',
          printer: 'zd420',
          dataBase64: Buffer.from('x').toString('base64'),
        }),
      ),
      cfg(),
      failingSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'CONNECT_REFUSED' });
  });

  it('classifies ETIMEDOUT to CONNECT_TIMEOUT', async () => {
    const failingSend: SendFn = jest.fn(async () => {
      const err = new Error('timeout') as NodeJS.ErrnoException;
      err.code = 'ETIMEDOUT';
      throw err;
    });
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r8',
          printer: 'zd420',
          dataBase64: Buffer.from('x').toString('base64'),
        }),
      ),
      cfg(),
      failingSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'CONNECT_TIMEOUT' });
  });

  it('classifies write failures (EPIPE / ECONNRESET) to WRITE_FAILED', async () => {
    const failingSend: SendFn = jest.fn(async () => {
      const err = new Error('reset') as NodeJS.ErrnoException;
      err.code = 'ECONNRESET';
      throw err;
    });
    const reply = await handleMessage(
      Buffer.from(
        JSON.stringify({
          type: 'print',
          requestId: 'r9',
          printer: 'zd420',
          dataBase64: Buffer.from('x').toString('base64'),
        }),
      ),
      cfg(),
      failingSend,
    );
    expect(reply).toMatchObject({ ok: false, errorCode: 'WRITE_FAILED' });
  });
});
