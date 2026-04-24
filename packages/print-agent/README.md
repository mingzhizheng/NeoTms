# NeoPrint Agent

Local print proxy for **NeoTMS**. Runs at the warehouse / shop floor, listens on
WebSocket, and pushes raw ZPL bytes to network thermal printers (Zebra "raw" /
JetDirect mode, TCP port 9100).

## Why a separate process?

Browsers cannot talk directly to TCP sockets, and putting per-warehouse printer
IPs into the central NeoTMS service couples deployments to network topology.
NeoPrint runs locally next to the printers, so:

- The browser (or NeoTMS server) connects over WebSocket → NeoPrint → printer
- Printer IPs / aliases live in `.env` of the host that's actually on the LAN
- Authentication is a shared `NEOPRINT_TOKEN` query parameter

## Install

```bash
cd /home/user/neoprint
pnpm install      # or npm i
cp .env.example .env
# edit .env — set NEOPRINT_TOKEN and at least one PRINTERS entry
pnpm build
pnpm start        # production
# or:
pnpm start:dev    # ts-node-dev with auto-reload
```

## Configuration

| Var | Required | Default | Notes |
|-----|---------|---------|-------|
| `NEOPRINT_TOKEN` | yes | — | Shared secret for WS auth |
| `PORT` | no | `3940` | HTTP + WS listen port |
| `HOST` | no | `127.0.0.1` | Bind address (use `0.0.0.0` for LAN) |
| `PRINTERS` | no | empty | `alias=host:port,...` |
| `PRINTER_TIMEOUT_MS` | no | `5000` | Per-print TCP timeout |
| `MAX_PAYLOAD_BYTES` | no | `2097152` | Hard cap on decoded ZPL |

Example printer block:
```
PRINTERS=zd420=192.168.1.50:9100,zt411=192.168.1.51:9100
```

## WebSocket protocol

Connect to:
```
ws://127.0.0.1:3940/?token=YOUR_NEOPRINT_TOKEN
```

### List printers
```json
{"type":"list_printers","requestId":"r1"}
```
→
```json
{"type":"printers","requestId":"r1","printers":[{"alias":"zd420","host":"192.168.1.50","port":9100}]}
```

### Print
```json
{
  "type": "print",
  "requestId": "r2",
  "printer": "zd420",
  "dataBase64": "Xlh...XHo="
}
```
→ on success
```json
{"type":"result","requestId":"r2","ok":true,"bytesSent":1234}
```
→ on failure
```json
{"type":"result","requestId":"r2","ok":false,"errorCode":"CONNECT_REFUSED","error":"printer refused connection"}
```

### Error codes

| Code | Meaning |
|------|---------|
| `INVALID_MESSAGE` | Not JSON / unknown type / missing field |
| `UNKNOWN_PRINTER` | `printer` alias not in registry |
| `PAYLOAD_TOO_LARGE` | Decoded bytes exceed `MAX_PAYLOAD_BYTES` |
| `INVALID_BASE64` | Cannot decode `dataBase64` |
| `CONNECT_TIMEOUT` | Printer didn't accept connection within `PRINTER_TIMEOUT_MS` |
| `CONNECT_REFUSED` | Printer host reachable but port closed (printer offline?) |
| `WRITE_FAILED` | Connection dropped mid-send (`EPIPE` / `ECONNRESET`) |
| `INTERNAL` | Anything else |

## Health check

```
GET /health  →  {"ok":true,"printers":2}
```

## Test

```
pnpm test           # unit tests with embedded TCP server fixture
pnpm test:cov       # with coverage
```

## Integration with NeoTMS

After `POST /api/tms/create-shipment` returns `labelData` (Buffer of ZPL),
the caller (browser / WMS UI) should:

```js
const ws = new WebSocket('ws://neoprint.lan:3940/?token=...');
ws.onopen = () => {
  ws.send(JSON.stringify({
    type: 'print',
    requestId: crypto.randomUUID(),
    printer: 'zd420',
    dataBase64: btoa(String.fromCharCode(...labelBytes)),
  }));
};
ws.onmessage = (ev) => {
  const reply = JSON.parse(ev.data);
  if (!reply.ok) alert(`Print failed: ${reply.errorCode}`);
};
```
