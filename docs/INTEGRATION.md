# NeoTMS Integration Guide

NeoTMS is a **standalone, carrier-agnostic shipping API**. Any WMS / ERP / OMS
can integrate by hitting a handful of REST endpoints. This guide shows how.

## 1 — Authentication

Pick the auth mode that fits your integration:

| Mode | Header | Use case |
|------|--------|----------|
| JWT | `Authorization: Bearer <jwt>` | Internal services that already share your IAM's JWT secret |
| API Key | `X-Api-Key: ntms_...` | 3rd-party WMS / partner integrations |

### Mint an API Key (once, via an admin JWT)

```bash
# Sign a short-lived admin JWT with the same NEOTMS JWT_SECRET
ADMIN_JWT=$(node -e "console.log(require('jsonwebtoken').sign({userId:'admin',role:'admin'},process.env.JWT_SECRET,{expiresIn:'1h'}))")

curl -X POST https://neotms.example.com/api/api-keys \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "acme-wms-prod",
    "scopes": ["rates:read","shipments:write","tracking:read"]
  }'
```

Response (the raw `key` field is shown **once only**):

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "name": "acme-wms-prod",
    "keyPrefix": "ntms_abcxyz1",
    "key": "ntms_abcxyz1...",
    "scopes": ["rates:read","shipments:write","tracking:read"],
    "isActive": true,
    "createdAt": "2026-04-23T00:00:00Z"
  }
}
```

Store `key` in your WMS's secret manager. Subsequent calls use:

```bash
curl -H "X-Api-Key: ntms_abcxyz1..." https://neotms.example.com/api/tms/rates ...
```

## 2 — Onboard a carrier account

Credentials for FedEx / UPS / USPS / EasyPost go into NeoTMS's encrypted store.
You only do this once per carrier:

```bash
# FedEx
curl -X POST https://neotms.example.com/api/accounts \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{
    "carrier":"fedex",
    "displayName":"FedEx Prod",
    "apiKey":"{\"clientId\":\"...\",\"clientSecret\":\"...\",\"accountNumber\":\"...\"}",
    "providerType":"direct"
  }'

# UPS
... same shape ...

# USPS
curl -X POST https://neotms.example.com/api/accounts \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{
    "carrier":"usps",
    "displayName":"USPS TEM",
    "apiKey":"{\"clientId\":\"...\",\"clientSecret\":\"...\",\"accountNumber\":\"...\",\"paymentAuthToken\":\"...\"}",
    "providerType":"direct",
    "metadata":{ "usps": { "priceType": "COMMERCIAL", "rateIndicator": "DR" } }
  }'
```

## 3 — Rate shopping

Get cheapest rate across every active carrier, or a specific subset:

```bash
curl -X POST https://neotms.example.com/api/tms/rates \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{
    "carriers": ["fedex","ups","usps"],
    "parcel": {"weightLb":5,"lengthIn":10,"widthIn":8,"heightIn":6},
    "fromAddress": {"name":"Warehouse","street1":"...","city":"Memphis","state":"TN","postalCode":"38116","country":"US"},
    "toAddress":   {"name":"Customer","street1":"...","city":"Dallas","state":"TX","postalCode":"75201","country":"US"}
  }'
```

Response always `HTTP 200`; partial failures are in `errors[]`:

```json
{
  "success": true,
  "data": {
    "rates": [
      { "carrier":"ups","serviceCode":"03","rateAmount":"12.34","currency":"USD","deliveryDays":3 },
      { "carrier":"fedex","serviceCode":"FEDEX_GROUND","rateAmount":"14.20","currency":"USD","deliveryDays":4 }
    ],
    "errors": [
      { "carrier":"usps","carrierAccountId":"...","errorCode":"AUTH","errorMessage":"Invalid credentials" }
    ]
  }
}
```

## 4 — Purchase a label

```bash
curl -X POST https://neotms.example.com/api/tms/create-shipment \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{
    "carrier":"ups",
    "serviceCode":"03",
    "externalOrderId":"WMS-ORDER-42",
    "labelFormat":"ZPL",
    "parcel": {"weightLb":5,"lengthIn":10,"widthIn":8,"heightIn":6},
    "fromAddress": {...},
    "toAddress": {...}
  }'
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "shipment-uuid",
    "trackingNo": "1Z999...",
    "carrier": "ups",
    "serviceCode": "03",
    "labelFormat": "ZPL",
    "rateAmount": "15.75",
    "currency": "USD",
    "status": "created",
    "createdAt": "2026-04-23T00:00:00Z"
  }
}
```

The label bytes are stored in NeoTMS (`shipments.label_data`). Fetch them via
a future endpoint `GET /shipments/:id/label` *(Phase 2)* or push directly to a
printer via **NeoPrint Agent** (separate service, see below).

## 5 — Tracking

```bash
curl -H "X-Api-Key: $KEY" https://neotms.example.com/api/tms/track/1Z999...
```

Returns current events. For proactive updates, subscribe to webhooks (§6).

## 6 — Webhook subscriptions

Receive push notifications when shipments/tracking change:

```bash
curl -X POST https://neotms.example.com/api/webhooks \
  -H "Authorization: Bearer $ADMIN_JWT" -H "Content-Type: application/json" -d '{
    "url": "https://your-wms.example.com/hooks/neotms",
    "eventTypes": ["shipment.created","tracking.updated","shipment.voided"]
  }'
```

Response includes a `secret` — **save it** to verify signatures.

### Delivery format

Each delivery is an HTTP POST with:

| Header | Value |
|--------|-------|
| `Content-Type` | `application/json` |
| `X-NeoTMS-Event` | e.g. `tracking.updated` |
| `X-NeoTMS-Delivery` | Delivery UUID (idempotency key) |
| `X-NeoTMS-Signature` | `sha256=<hex HMAC of body using your secret>` |

Body:
```json
{
  "id": "delivery-uuid",
  "eventType": "tracking.updated",
  "createdAt": "2026-04-23T00:00:00Z",
  "payload": { ... event-specific fields ... }
}
```

### Verify the signature (Node.js example)

```js
const crypto = require('crypto');
function verify(req, secret) {
  const sig = req.headers['x-neotms-signature'] ?? '';
  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody, 'utf8').digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

### Retry policy

Non-2xx responses cause retries with backoff: 10s, 60s, 5min, 15min, 1h. After
5 failed attempts the delivery is marked `failed` (inspect in `webhook_deliveries`
table). Subscription keeps `failureCount`; once too high, ops can inactivate
the subscription via `PATCH /webhooks/:id`.

## 7 — OpenAPI / Swagger UI

```
GET  /api/docs           → interactive Swagger UI
GET  /api/docs-json      → OpenAPI 3 JSON spec (feed to Postman / codegen)
```

## 8 — Error envelope

All responses follow:

```json
{ "success": true,  "data": {...}, "error": null }
{ "success": false, "data": null,  "error": { "message":"...", "code":"..." } }
```

Carrier-level errors inside a success response are in `data.errors[]`, not the
top-level `error` field. The top-level `error` is for infra-level failures
(auth, rate-limit, internal).

## 9 — Minimal Node client

```js
const axios = require('axios');
const tms = axios.create({
  baseURL: 'https://neotms.example.com/api',
  headers: { 'X-Api-Key': process.env.NEOTMS_API_KEY },
});

async function cheapest(req) {
  const { data } = await tms.post('/tms/rates', req);
  return data.data.rates[0];
}

async function purchase(req, serviceCode) {
  const { data } = await tms.post('/tms/create-shipment', {
    ...req,
    serviceCode,
    labelFormat: 'ZPL',
  });
  return data.data;
}

(async () => {
  const rateReq = { carriers: ['fedex','ups'], parcel: {...}, fromAddress: {...}, toAddress: {...} };
  const best = await cheapest(rateReq);
  const shipment = await purchase(rateReq, best.serviceCode);
  console.log('tracking:', shipment.trackingNo);
})();
```

## 10 — Python client

```python
import requests
TMS = "https://neotms.example.com/api"
HEAD = {"X-Api-Key": "ntms_..."}

def cheapest(req):
    r = requests.post(f"{TMS}/tms/rates", json=req, headers=HEAD).json()
    return r["data"]["rates"][0]

def purchase(req, service_code):
    body = {**req, "serviceCode": service_code, "labelFormat": "ZPL"}
    r = requests.post(f"{TMS}/tms/create-shipment", json=body, headers=HEAD).json()
    return r["data"]
```

## 11 — PHP client

```php
<?php
$base = 'https://neotms.example.com/api';
$headers = ['X-Api-Key: ntms_...', 'Content-Type: application/json'];

function neotms_post($path, $body) {
  global $base, $headers;
  $ch = curl_init("$base$path");
  curl_setopt_array($ch, [
    CURLOPT_POST => 1,
    CURLOPT_POSTFIELDS => json_encode($body),
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => 1,
  ]);
  return json_decode(curl_exec($ch), true);
}

$req = ['carriers'=>['fedex','ups'], 'parcel'=>..., 'fromAddress'=>..., 'toAddress'=>...];
$rates = neotms_post('/tms/rates', $req)['data']['rates'];
$best = $rates[0];
$shipment = neotms_post('/tms/create-shipment', array_merge($req, [
  'serviceCode' => $best['serviceCode'],
  'labelFormat' => 'ZPL',
]))['data'];
echo "Tracking: {$shipment['trackingNo']}\n";
```

## 12 — NeoPrint Agent (thermal printer bridge)

NeoPrint is a **separate** on-prem agent that accepts ZPL bytes over WebSocket
and forwards to Zebra thermal printers (TCP/9100). Install alongside the
warehouse's LAN; NeoTMS itself never needs to talk to printers.

See [NeoPrint README](https://github.com/YOUR-ORG/neoprint) for details.

## 13 — Reference endpoints

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/api/accounts` | JWT | Register carrier credentials |
| GET  | `/api/accounts` | JWT \| X-Api-Key | List carrier accounts |
| POST | `/api/api-keys` | JWT | Mint 3rd-party API key |
| GET  | `/api/api-keys` | JWT | List API keys |
| POST | `/api/webhooks` | JWT | Subscribe to events |
| POST | `/api/webhooks/deliver-pending` | JWT | Kick the delivery worker |
| POST | `/api/tms/rates` | JWT \| X-Api-Key | Multi-carrier rate shopping |
| POST | `/api/tms/rate-shop` | JWT \| X-Api-Key | Single-carrier rate quote |
| POST | `/api/tms/create-shipment` | JWT \| X-Api-Key | Purchase label |
| GET  | `/api/tms/track/:trackingNo` | JWT \| X-Api-Key | Current tracking events |
| POST | `/api/tms/void/:trackingNo` | JWT \| X-Api-Key | Void a shipment |
| GET  | `/api/docs` | public | Swagger UI |
| GET  | `/health` | public | Liveness + DB check |
