# NeoTMS

**独立的多承运商运输 API 服务**。任何 WMS / ERP / OMS 都能通过 REST + Webhook
对接，屏蔽 FedEx / UPS / USPS / EasyPost 之间的 API 差异。

> 📖 **[完整集成指南 → docs/INTEGRATION.md](docs/INTEGRATION.md)**
> （Node / Python / PHP 客户端示例、webhook 签名验证、API Key 申请流程）
>
> 📑 **交互式 OpenAPI**：服务启动后访问 `/api/docs`

## Phase 1 特性

### 承运商适配（4 家）

| Carrier | Rate | Ship | Track | 说明 |
|---------|------|------|-------|------|
| FedEx | ✅ Rates v1 | ✅ Ship v1 | ✅ Track v1 | OAuth2 bearer |
| UPS | ✅ Rating v2409 | ✅ Shipping v2409 | ✅ Tracking v1 | Basic Auth token |
| USPS | ✅ Prices v3 | ✅ Labels v3 (multipart) | ✅ Tracking v3 | JSON body token + 需 paymentAuthToken 给 labels |
| EasyPost | ✅ 聚合 | ✅ 聚合 | ✅ 聚合 | test mode 免费 |

### 基础设施
- `OAuth2TokenCache` — in-flight 去重 + 60s 提前续签
- `CarrierErrorMapper` — 统一 AUTH / INVALID_REQUEST / TIMEOUT / RATE_LIMIT / SERVICE_UNAVAILABLE / UNKNOWN
- `POST /api/tms/rates` — 多承运商并行比价，按价格升序，partial success 返回 200
- AES-256-GCM 加密存储 carrier credentials

### 集成开放层（Week 4 Stage D 新增）
- 🔑 **API Key 鉴权**（`X-Api-Key` header），与现有 JWT 并行
- 🪝 **Webhook 订阅**（`POST /api/webhooks`），shipment / tracking 事件 HMAC-SHA256 签名主动回调
- 📖 **Swagger UI** at `/api/docs`（OpenAPI 3 spec at `/api/docs-json`）
- 🌐 **CORS 通用配置**（`CORS_ORIGINS` env var）

## 启动

```bash
# 1. 配置环境
cp .env.example .env  # 如需修改密钥/API Key 改 .env

# 2. 建库（一次性，用 postgres 超级用户执行）
su - postgres -c "psql -c \"CREATE USER neotms WITH PASSWORD 'neotms_dev'; CREATE DATABASE neotms_db OWNER neotms;\""

# 3. 迁移
pnpm migration:run

# 4. 启动
pnpm build && pnpm start:prod
# 或开发模式
pnpm start:dev
```

服务默认监听 `3939`。

## 鉴权

两种模式并行（见 [INTEGRATION.md](docs/INTEGRATION.md) 详解）：

- **JWT**：`Authorization: Bearer <jwt>` — 与共享 `JWT_SECRET` 的调用方对接
- **API Key**：`X-Api-Key: ntms_...` — 3rd-party WMS，由 admin 通过 `POST /api/api-keys` 颁发

JWT payload 最小要求：
```json
{ "userId": "string-or-number", "role": "admin" }
```

`/health` + `/api/docs` 无需鉴权。

## 快速验证

```bash
TOKEN=$(node -e "console.log(require('jsonwebtoken').sign({userId:1,role:'admin'},process.env.JWT_SECRET || 'change-me-in-production',{expiresIn:'1h'}))")

curl http://127.0.0.1:3939/health

curl -H "Authorization: Bearer $TOKEN" \
  http://127.0.0.1:3939/api/accounts

curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://127.0.0.1:3939/api/accounts -d '{
    "carrier":"easypost",
    "displayName":"EasyPost Test",
    "apiKey":"EZTK_YOUR_TEST_KEY",
    "providerType":"easypost"
  }'
```

## Carrier Integration Setup (Week 2)

Week 2 新增了 FedEx Rates v1 和 UPS Rating v2 的直连适配器。两家都走 OAuth2
`client_credentials` grant，凭据以 JSON 形式存入 `carrier_accounts.credentials_encrypted`。

### 1. 申请 sandbox 凭据

| 承运商 | 门户 | 需要填写 | 审批时效 |
|--------|------|----------|----------|
| FedEx | <https://developer.fedex.com/> → Project → "Rates and Transit Times" | 公司名 + 账户号（freight/shipping account） | 1-2 个工作日 |
| UPS | <https://developer.ups.com/> → App → "Rating API" | 已有 UPS 账号 + 应用名 | 通常即时，最多 1 小时 |
| USPS | <https://developers.usps.com/> → Apps → "Prices API v3" | Consumer Key + Consumer Secret；可选 EPS account number | 通常即时；生产需要额外审批 |

### 2. 把凭据录入 NeoTMS

```bash
# FedEx
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://127.0.0.1:3939/api/accounts -d '{
    "carrier":"fedex",
    "displayName":"FedEx Sandbox",
    "apiKey":"{\"clientId\":\"YOUR_CID\",\"clientSecret\":\"YOUR_SECRET\",\"accountNumber\":\"740561073\"}",
    "providerType":"direct"
  }'

# UPS
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://127.0.0.1:3939/api/accounts -d '{
    "carrier":"ups",
    "displayName":"UPS Sandbox",
    "apiKey":"{\"clientId\":\"YOUR_CID\",\"clientSecret\":\"YOUR_SECRET\",\"accountNumber\":\"A1B2C3\"}",
    "providerType":"direct"
  }'

# USPS — accountNumber 可选。没传会自动 fallback 到 RETAIL priceType（无需 EPS）
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://127.0.0.1:3939/api/accounts -d '{
    "carrier":"usps",
    "displayName":"USPS TEM",
    "apiKey":"{\"clientId\":\"YOUR_CID\",\"clientSecret\":\"YOUR_SECRET\",\"accountNumber\":\"900000000\"}",
    "providerType":"direct",
    "metadata": { "usps": { "priceType": "COMMERCIAL", "rateIndicator": "DR", "processingCategory": "MACHINABLE" } }
  }'
```

> USPS 业务参数（`priceType` / `rateIndicator` / `processingCategory` /
> `destinationEntryFacilityType` / `mailingDate`）可通过 `account.metadata.usps` 覆盖默认值。
> 默认：`COMMERCIAL / DR / MACHINABLE / NONE / today`。
> `rate()` 内部针对 `GROUND_ADVANTAGE` / `PRIORITY_MAIL` / `PRIORITY_MAIL_EXPRESS` 并行调用
> `/prices/v3/base-rates/search`；如果 `rate-shop` 的 `serviceCode` 传了上述 mailClass 则仅调用一次。

> `apiKey` 字段收到的字符串会直接加密存入 `credentials_encrypted`，之后
> 适配器通过 `AccountsService.decryptCredentials<T>()` 反序列化为
> `{clientId, clientSecret, accountNumber?}`。

### 3. 并行比价

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://127.0.0.1:3939/api/tms/rates -d '{
    "carriers": ["fedex","ups","usps"],
    "parcel": {"weightLb":5,"lengthIn":10,"widthIn":8,"heightIn":6},
    "fromAddress": {"street1":"123 Main","city":"Memphis","state":"TN","postalCode":"38116","country":"US"},
    "toAddress":   {"street1":"500 Oak","city":"Dallas","state":"TX","postalCode":"75201","country":"US"}
  }'
```

返回示例：

```json
{
  "success": true,
  "data": {
    "rates": [
      { "carrier":"ups","carrierAccountId":"...","serviceCode":"03","rateAmount":"12.34","currency":"USD","deliveryDays":3 },
      { "carrier":"fedex","carrierAccountId":"...","serviceCode":"FEDEX_GROUND","rateAmount":"14.20","currency":"USD","deliveryDays":4 }
    ],
    "errors": []
  }
}
```

- `carriers` 字段可省略 — 省略时 NeoTMS 会查询 registry 里所有已实现的承运商。
- 单个 carrier 失败不阻塞其他 carrier，失败信息放在 `errors[]`，HTTP 状态始终为 200。
- 结果按 `rateAmount` 升序排序。

### 4. 本地测试（不调真实 API）

```bash
pnpm test                # 38 个单测，用 nock mock 所有 FedEx/UPS HTTP
pnpm test:cov            # 带覆盖率（Week 2 新增模块 ≥92%）
```

单测文件：
- `src/modules/carriers/oauth2-token-cache.service.spec.ts` — 缓存命中 / 过期刷新 / in-flight 去重 / 异常回退
- `src/modules/carriers/carrier-error.mapper.spec.ts` — 通用 HTTP 状态映射 + 自定义 extractor
- `src/modules/carriers/fedex/fedex.adapter.spec.ts` — token + rates + FedEx 错误码
- `src/modules/carriers/ups/ups.adapter.spec.ts` — Basic Auth + rates + UPS 错误码
- `src/modules/carriers/usps/usps.adapter.spec.ts` — JSON token + 3-mailClass 并行 + RETAIL fallback + metadata override
- `src/modules/shipments/shipments.service.spec.ts` — ratesMulti 并行、排序、partial success

## 目录结构

```
src/
├── main.ts                  # bootstrap + 全局 pipe/filter/interceptor
├── app.module.ts            # 顶层模块
├── config/configuration.ts  # 环境变量加载
├── common/
│   ├── auth/                # JwtStrategy + JwtAuthGuard + CurrentUser
│   ├── crypto/              # AES-256-GCM api_key 加密
│   ├── filters/             # 统一异常过滤器
│   └── interceptors/        # 响应信封
├── database/
│   ├── data-source.ts       # TypeORM CLI 数据源
│   └── migrations/
└── modules/
    ├── health/              # /health
    ├── accounts/            # /api/accounts CRUD
    ├── carriers/            # 承运商适配器（easypost + stubs）
    ├── shipments/           # /api/tms/* 4 个统一接口
    └── tracking/            # tracking_events entity
```

## 后续里程碑

参见 `/root/.claude/plans/import-usestate-smooth-eclipse.md`

| Week | 交付 |
|------|------|
| W1 | ✅ 脚手架 + accounts CRUD + EasyPost 适配器 |
| W2 | FedEx + UPS 直连适配器 + NeoPrint Agent |
| W3 | USPS 适配器 + tracking 事件聚合 |
| W4 | createShipment + tracking + NeoPrint + 独立系统 API 开放层 |
