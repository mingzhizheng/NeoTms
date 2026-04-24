# NeoTMS Platform

Carrier-agnostic shipping platform. Any WMS / ERP / OMS can integrate through
REST + Webhooks (cloud API), and physical thermal printing is bridged through
an on-prem WebSocket agent.

```
┌─────────────┐   REST / Webhook    ┌──────────────┐   WebSocket   ┌──────────────┐
│  Your WMS   │ ──────────────────▶ │   NeoTMS     │ ───────────▶  │  NeoPrint    │
│             │ ◀───────────────── │ (cloud/IDC)  │               │  Agent (LAN) │
└─────────────┘                    └──────────────┘               └──────┬───────┘
                                                                         │ TCP:9100
                                                                         ▼
                                                                   Zebra printers
```

## Packages

| Package | Purpose | Docs |
|---------|---------|------|
| [`@neotms/tms`](packages/tms/) | NestJS cloud API — rate / ship / track / void across FedEx, UPS, USPS, EasyPost; API Key & JWT auth; webhook subscriptions. | [docs/INTEGRATION.md](docs/INTEGRATION.md) |
| [`@neotms/print-agent`](packages/print-agent/) | On-prem Node agent — WebSocket server accepting base64-encoded ZPL and pushing to Zebra printers via TCP/9100. | [packages/print-agent/README.md](packages/print-agent/README.md) |
| [`@neotms/shared-protocol`](packages/shared-protocol/) | Zod schemas for the TMS↔Agent WebSocket protocol (`print`, `list_printers`, result, printers-list). Runtime-validated, source of truth for both sides. | — |

## Quickstart

```bash
# Prereqs: Node 20+, pnpm 10+, PostgreSQL 16 (for TMS)
pnpm install
pnpm build                     # builds all 3 packages in dependency order

# Run the TMS (cloud API) in dev
pnpm tms:dev                   # → http://127.0.0.1:3939  (/api/docs for Swagger)

# Run the Print Agent (warehouse-side) in dev
pnpm agent:dev                 # → ws://127.0.0.1:7080

# Tests
pnpm test                      # runs tests in every package
pnpm tms:test                  # or just TMS:   92 tests
pnpm agent:test                # or just agent: 16 tests
```

## Why a monorepo

- **Protocol source-of-truth**: `@neotms/shared-protocol` defines every
  WebSocket message in Zod; both TMS and Agent import the same schema. A
  field change is one PR, atomically tested on both sides.
- **Independent deployment**: Cloud API and edge agent still ship as separate
  artifacts (two Dockerfiles, two release cadences).
- **One install**: `pnpm install` at root wires all workspaces.

## Phase 1 — done

- ✅ Rate / Ship / Track / Void — FedEx v1, UPS v2409, USPS v3, EasyPost
- ✅ `POST /api/tms/rates` multi-carrier parallel rate shopping
- ✅ AES-256-GCM encrypted credential storage
- ✅ OAuth2TokenCache with 60s refresh + in-flight dedupe
- ✅ API Key auth (+JWT)
- ✅ Webhook subscriptions with HMAC-SHA256 signatures + exponential-backoff retry
- ✅ Swagger UI at `/api/docs`
- ✅ NeoPrint Agent (WebSocket → TCP/9100)
- ✅ Shared-protocol Zod schemas
- ✅ **108 / 108** unit tests green

## Layout

```
neotms-platform/
├── docs/
│   └── INTEGRATION.md           # Full WMS integration guide
├── packages/
│   ├── tms/                     # @neotms/tms (NestJS)
│   ├── print-agent/             # @neotms/print-agent (WebSocket + TCP)
│   └── shared-protocol/         # @neotms/shared-protocol (Zod schemas)
├── package.json                 # workspace root
├── pnpm-workspace.yaml
└── README.md                    # (this file)
```

## License

UNLICENSED — internal project.
