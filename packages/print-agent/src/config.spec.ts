import { loadConfig } from './config';

describe('loadConfig', () => {
  it('parses PRINTERS env into a registry', () => {
    const cfg = loadConfig({
      NEOPRINT_TOKEN: 't',
      PRINTERS: 'zd420=192.168.1.50:9100,zt411=10.0.0.5:9100',
    } as NodeJS.ProcessEnv);
    expect(Object.keys(cfg.printers)).toEqual(['zd420', 'zt411']);
    expect(cfg.printers.zd420).toEqual({ alias: 'zd420', host: '192.168.1.50', port: 9100 });
  });

  it('throws when NEOPRINT_TOKEN is missing', () => {
    expect(() => loadConfig({} as NodeJS.ProcessEnv)).toThrow(/NEOPRINT_TOKEN/);
  });

  it('skips malformed PRINTERS entries silently (one bad apple does not block startup)', () => {
    const cfg = loadConfig({
      NEOPRINT_TOKEN: 't',
      PRINTERS: 'good=10.0.0.1:9100,broken=no-port,empty=',
    } as NodeJS.ProcessEnv);
    expect(Object.keys(cfg.printers)).toEqual(['good']);
  });

  it('uses defaults for port/host/timeout when env not set', () => {
    const cfg = loadConfig({ NEOPRINT_TOKEN: 't' } as NodeJS.ProcessEnv);
    expect(cfg.port).toBe(3940);
    expect(cfg.host).toBe('127.0.0.1');
    expect(cfg.printerTimeoutMs).toBe(5000);
    expect(cfg.maxPayloadBytes).toBe(2_097_152);
  });
});
