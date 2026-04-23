# NeoTMS — Phase 1 MVP

多承运商面单生成与追踪服务。对接 ycwus WMS（以及后续任何 WMS），通过 4 个统一 REST 接口屏蔽承运商差异。

## Phase 1 范围（已完成部分）

- ✅ NestJS + TypeORM + PostgreSQL 脚手架
- ✅ 5 张核心表（carrier_accounts, carrier_services, shipments, shipment_quotes, tracking_events）
- ✅ JWT Bearer 鉴权（与 ycwus 共享 `JWT_SECRET`）
- ✅ 4 个统一接口：`POST /api/tms/rate-shop`、`POST /api/tms/create-shipment`、`GET /api/tms/track/:trackingNo`、`POST /api/tms/void/:trackingNo`
- ✅ EasyPost 适配器（Phase 1 唯一生产就绪的承运商，test mode 免费）
- ✅ FedEx / UPS / USPS 占位适配器（接口签名已定，Week 2-3 替换真实实现）
- ✅ `/api/accounts` CRUD（API Key 以 AES-256-GCM 加密存储）
- ✅ 统一响应信封 `{ success, data, error }` + 全局异常过滤器
- ✅ `/health` 端点检查数据库连接

## Phase 1 未完成（计划内的剩余工作）

- ⏳ FedEx/UPS/USPS 真实适配器（Week 2-3）
- ⏳ NeoPrint Agent（WebSocket ZPL 直推打印机）（Week 2）
- ⏳ ycwus 端集成（returns 表扩展、UI 按钮、回调接口）（Week 3-4）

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

所有 `/api/*` 路由需 `Authorization: Bearer <JWT>`。JWT 必须由 ycwus 的 `JWT_SECRET` 签发（默认读 `process.env.JWT_SECRET`），payload 结构：

```json
{ "userId": 1, "role": "admin" }
```

健康检查 `/health` 无需鉴权。

## 快速验证

```bash
# 用与 ycwus 相同的 secret 生成临时 token
TOKEN=$(node -e "console.log(require('jsonwebtoken').sign({userId:1,role:'admin'},'wms-secret-key-change-in-production',{expiresIn:'1h'}))")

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
| W4 | ycwus schema 扩展 + /returns/:id/ship + ops.html UI |
