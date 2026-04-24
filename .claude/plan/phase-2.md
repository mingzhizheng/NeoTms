# Phase 2 — Product Hardening

**Start**: 2026-04-24
**Scope lock**: 4 weeks (W5–W8), budget approved by user to top up as needed
**Priority framing**: feature breadth > ops hardening (real warehouse exists but not time-critical)

## Week 5 — Close the Print Loop (Pillar A)

Phase 1 created labels in the DB and wrote an agent that can print — but they're
not wired together. W5 makes it end-to-end.

### Architectural pivot: reverse-connection
- Phase 1 agent: WebSocket SERVER at `ws://127.0.0.1:7080` (LOCAL mode, kept)
- Phase 2 agent: adds WebSocket CLIENT mode → outbound connect to
  `wss://tms.example.com/api/agent-ws` (CLOUD mode, new)
- Rationale: warehouse LAN has no public IP; TMS cannot originate connections
  into NAT'd environments. Reverse-tunnel is the industry norm (same model as
  Cloudflared, ngrok, Tailscale Funnel).

### Deliverables
1. `agent_registrations` table: id / warehouse_id / name / key_prefix / key_hash
   / last_connected_at / last_heartbeat_at / is_active
2. AgentsModule (TMS side): CRUD + mint agent key (like api-keys)
3. WebSocket gateway `/api/agent-ws`: validates `X-Agent-Key`, upgrades, stores
   connection in AgentConnectionRegistry
4. DispatcherService: `async dispatch(agentId, payload): Promise<result>` with
   timeout + pending-request map keyed by requestId
5. `POST /api/shipments/:id/print { agentId, printerAlias }` — JWT or API Key
6. `GET /api/shipments/:id/label` — returns stored ZPL/PDF bytes
7. Agent CLOUD mode: reconnect with exponential backoff, heartbeat every 30s
8. Integration test: spin up TMS + mock agent (real WS client), create shipment,
   call /print, assert bytes arrived at mock

### Non-goals (defer to later weeks)
- Agent auto-update
- Multi-region routing
- HA (one agent per warehouse is fine)
- TLS pinning (CLOUD mode over vanilla wss)

## Week 6 — Rate Shopping Intelligence (Pillar B)

### Deliverables
1. `rate_cache` table: hash(carrier + origin + dest + parcel + service_class)
   → response + expires_at (default 15min)
2. Strategy engine: `cheapest` / `fastest` / `weighted({ price, days, reliability })`
   / `preferred_carrier` (customer override)
3. Per-rate surcharge breakdown (residential, DAS, fuel) surfaced in response
4. `POST /api/tms/rates` extends: `strategy`, `maxTransitDays`, `excludeServices`,
   `customerId` (for preferred_carrier lookup)
5. `carrier_service_preferences` table: per-customer service allow/deny list
6. Reliability score: rolling % of shipments delivered on-time per carrier×service
   (computed nightly or on-demand from tracking_events)

## Week 7 — Ops Hardening (Pillar C)

### Deliverables
1. `POST /api/tms/batch-ship` — parallel N shipments, partial success, 5–50 per
   batch
2. Tracking poller: NestJS cron every 15min, picks shipments with status
   ∈ {created, in_transit}, fetches fresh events, fires `tracking.updated`
   webhook on delta
3. `POST /api/tms/validate-address` — calls carrier CASS (USPS first, then UPS)
4. Structured logging: pino + requestId middleware, JSON output
5. End-of-day manifest: `POST /api/tms/manifest/close { carrier, date }`
   (FedEx Close, UPS EndOfDay, USPS SCAN)

## Week 8 — Admin UI lite

Stack: **Next.js 15 + shadcn/ui + tanstack/query**, API-Key-auth to TMS.

### Pages
1. `/login` — enter admin JWT (MVP; replace with OIDC later)
2. `/carriers` — list + add/edit carrier accounts (credentials behind password field)
3. `/api-keys` — mint / revoke API keys; show raw key once in a modal
4. `/webhooks` — subscribe + view delivery history
5. `/shipments` — table with filter (carrier, status, date), row action "reprint"
6. `/rate-calculator` — web form for quick ad-hoc rate quotes (internal use)
7. `/agents` — list registered agents, connection status, heartbeat time

Out of scope for W8: multi-user RBAC, theming, i18n, mobile. Single admin, single theme, English.

## Risk / Watchlist
- **pnpm workspace + NestJS build** — already validated in monorepo merge ✓
- **WebSocket at Phase 1 + 2**: NeoPrint keeps LOCAL (port 7080); TMS gateway
  is separate path (`/api/agent-ws`). No conflict.
- **Rate cache correctness**: be conservative — invalidate on any carrier
  credential change. Surface `cached: true/false` + `cachedAt` in rate response
  so callers can debug.
- **Reliability score backfill**: only starts accumulating data once we have
  tracking events. Show N/A for new carriers.

## Budget checkpoints
- End of W5: status report
- End of W6: ditto
- End of W7: decide if W8 UI scope needs trimming
