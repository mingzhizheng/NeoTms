无 `.context/`；以下按“每批结束可 `pnpm build`”组织。

## Batch 1
- Files touched：新建 `src/common/types/carrier-credentials.types.ts`、`src/common/types/carrier-error.types.ts`、`src/modules/carriers/oauth2-token-cache.service.ts`、`src/modules/carriers/carrier-error.mapper.ts`；修改 `src/modules/carriers/carrier.interface.ts`
- Public API：`type CarrierCredentials = string | FedexCredentials | UpsCredentials`；`class OAuth2TokenCache { getOrLoad(key, loader, skewMs=60000): Promise<string> }`；`class CarrierErrorMapper { map(carrier, input): { errorCode; errorMessage } }`；`interface RateResult { errorCode?; errorMessage? }`
- Test matrix：cache hit / TTL 提前刷新 / in-flight 去重；mapper 命中 / fallback `UNKNOWN`
- LOC：`+150~190 / ~5`
- Depends：无

## Batch 2
- Files touched：修改 `src/modules/accounts/accounts.service.ts`、`src/modules/shipments/shipments.service.ts`
- Public API：`decryptCredentials<T>(account: CarrierAccount): T`；`findActiveByCarrier(carrier, carrierAccountId?)` 或新增 `findActiveAccount(...)`；`resolveAccount()` 改为只返回指定账号或明确默认账号
- Test matrix：JSON parse 成功/空密文/非法 JSON；指定 `carrierAccountId` 命中/不存在/跨 carrier；默认回退仅在未传 id 时触发
- LOC：`+40~70 / -10~20`
- Depends：Batch 1

## Batch 3
- Files touched：新建 `src/modules/carriers/fedex/fedex.adapter.ts`、`src/modules/carriers/fedex/fedex.types.ts`
- Public API：`class FedexAdapter implements CarrierAdapter`；`rate(req): Promise<RateResult[]>`；`private getAccessToken(account)`；`private buildRequestedShipment(req)`；其余方法 `throw new NotImplementedException()`
- Test matrix：token 成功；rate 成功多服务；`INVALID.INPUT.EXCEPTION`→`INVALID_REQUEST`；`AUTH.ERROR`→`AUTH`；`SERVICE.UNAVAILABLE.ERROR`/timeout→`SERVICE_UNAVAILABLE`
- LOC：`+180~240`
- Depends：Batch 1-2

## Batch 4
- Files touched：新建 `src/modules/carriers/ups/ups.adapter.ts`、`src/modules/carriers/ups/ups.types.ts`
- Public API：`class UpsAdapter implements CarrierAdapter`；`rate(req)`；`private getAccessToken(account)`；`private mapRatedShipment(...)`
- Test matrix：token Basic Auth；rate 成功；header errors；4xx/5xx；timeout；空报价
- LOC：`+170~230`
- Depends：Batch 1-2

## Batch 5
- Files touched：修改 `src/modules/carriers/carriers.module.ts`、`src/modules/carriers/carrier-registry.service.ts`
- Public API：providers 注入 `FedexAdapter`、`UpsAdapter`、`OAuth2TokenCache`、`CarrierErrorMapper`；`CarrierRegistry.get/listImplemented`
- Test matrix：registry 返回真实 `fedex/ups`、`usps` 仍 stub、`listImplemented()` 含 `easypost/fedex/ups`
- LOC：`+25~45 / -10`
- Depends：Batch 1,3,4

## Batch 6
- Files touched：新建 `src/modules/shipments/dto/rates.dto.ts`；修改 `src/modules/shipments/shipments.controller.ts`、`src/modules/shipments/shipments.service.ts`
- Public API：`class RatesDto { carriers?: CarrierCode[]; fromAddress; toAddress; parcel }`；`parcel` 外部字段统一 `weight/length/width/height`，服务层转 `weightLb/lengthIn/...`；`@Post('rates')`；`ratesMulti(dto): Promise<{ rates: RateResult[]; errors: Array<{ carrier; carrierAccountId; errorCode; errorMessage }> }>`
- Test matrix：`carriers` 缺省=所有 active 已实现 carrier；指定 carriers 过滤；部分成功 200；全失败返回 `{rates:[],errors:[...]}`；按 `rateAmount` 升序
- LOC：`+110~160 / -10`
- Depends：Batch 2,5

## Batch 7
- Files touched：新建 5 个 `*.spec.ts`；修改 `README.md`、`.env.example`、`package.json`、`pnpm-lock.yaml`
- Public API：无新增；补 `nock` devDependency；README 增 FedEx/UPS 申请步骤、`POST /tms/rates` 示例、凭据 JSON 示例
- Test matrix：`fedex.adapter.spec.ts` 覆盖 token+rate+错误；`ups.adapter.spec.ts` 同；`oauth2-token-cache.service.spec.ts` 覆盖 hit/refresh/dedupe；`carrier-error.mapper.spec.ts` 覆盖映射表；`shipments.service.spec.ts` 覆盖 `ratesMulti`
- LOC：`+320~430`
- Depends：Batch 1-6

## Implementation Order & Acceptance Gate

| Batch | Gate |
|---|---|
| 1 | `pnpm build` |
| 2 | `pnpm build` |
| 3 | `pnpm build` |
| 4 | `pnpm build` |
| 5 | `pnpm build` |
| 6 | `pnpm build` |
| 7 | `pnpm build && pnpm test -- oauth2-token-cache.service.spec.ts carrier-error.mapper.spec.ts fedex.adapter.spec.ts ups.adapter.spec.ts shipments.service.spec.ts` |

关键取舍：token/cache 与 error mapper 先落基础设施，再做适配器；`/tms/rates` 放在 registry 接线之后，避免中途引入不可用依赖；多账号 bug 在 Batch 2 先修，否则 Batch 6 的 partial success 会把错误账号放大。

---
SESSION_ID: 019db978-601e-77b2-b010-561d0f119336
