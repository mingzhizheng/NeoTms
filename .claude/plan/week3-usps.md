## Batch 1 — Files + Public API + Test Matrix + LOC
- **Files**：改 `src/common/types/carrier-credentials.types.ts`；新建 `src/modules/carriers/usps/usps.types.ts`、`src/modules/carriers/usps/usps.constants.ts`
- **Public API**：`interface UspsCredentials { clientId:string; clientSecret:string; accountNumber?:string }`；`isUspsCredentials(v)`；`DEFAULT_MAIL_CLASSES`；`DEFAULT_PRICE_TYPE/DEFAULT_RATE_INDICATOR/DEFAULT_PROCESSING_CATEGORY/DEFAULT_DESTINATION_ENTRY_FACILITY_TYPE`
- **Test Matrix**：`isUspsCredentials` true/false；常量可被 adapter 引用；types 编译通过
- **LOC**：`+80~120`

## Batch 2 — Files + Public API + Test Matrix + LOC
- **Files**：新建 `src/modules/carriers/usps/usps.adapter.ts`
- **Public API**：`class UspsAdapter implements CarrierAdapter`；`rate(req)`；`getAccessToken(account)`；`requireCredentials(account)`；`resolveMailClasses(serviceCode?)`；`resolvePricingConfig(account)`；`buildBaseRatesBody(req, mailClass, cfg)`；构造器里 `errorMapper.register('usps', extractor)`
- **Test Matrix**：token 走 JSON body；默认 3 mailClass 并行；`serviceCode` 命中则单查；部分失败仍返回成功 rates；全失败抛错；无 `accountNumber` 自动 `RETAIL`；`metadata` override 生效；凭据缺失/非法；其余 3 方法 `NotImplemented`
- **LOC**：`+220~300`

## Batch 3 — Files + Public API + Test Matrix + LOC
- **Files**：改 `src/modules/carriers/carriers.module.ts`、`src/modules/carriers/carrier-registry.service.ts`
- **Public API**：providers 增 `UspsAdapter`；registry 构造器注入 `usps: this.usps`；`listImplemented()` 自动含 `usps`
- **Test Matrix**：`pnpm build`；`get('usps')` 返回真 adapter；`listImplemented()` 含 `usps`
- **LOC**：`+10~20`

## Batch 4 — Files + Public API + Test Matrix + LOC
- **Files**：新建 `src/modules/carriers/usps/usps.adapter.spec.ts`；改 `README.md`、`.env.example`
- **Public API**：无新增；README 补 USPS 申请/TEM/`POST /accounts` JSON/`POST /tms/rates` 示例；`.env.example` 增 `USPS_API_BASE`
- **Test Matrix**：token+3 mailClass 全成功；部分失败；全失败；`RETAIL` fallback；`serviceCode` 单查；override 请求体断言；extractor 映射 auth/invalid；不触网（`nock.disableNetConnect()`）
- **LOC**：`+180~260`

## Acceptance Gate per Batch
| Batch | Gate |
|---|---|
| 1 | `pnpm build` |
| 2 | `pnpm build` |
| 3 | `pnpm build` |
| 4 | `pnpm build && pnpm test -- --runInBand usps.adapter.spec.ts` |

## 关键设计细节（特别是 mailClass 推导 + account.metadata override 的具体 shape）
- **mailClass 推导**：`serviceCode` 命中 USPS mailClass 时只查该类；否则查 `['GROUND_ADVANTAGE','PRIORITY_MAIL','PRIORITY_MAIL_EXPRESS']`。建议在常量层做内部映射，避免把 API 字面量散落到 adapter。
- **pricing config**：先用默认值，再读 `account.metadata.usps` 覆盖；不要用顶层平铺 key，避免污染其他 carrier。
- **建议 shape**：
```ts
metadata: {
  usps?: {
    priceType?: 'COMMERCIAL' | 'RETAIL';
    rateIndicator?: string; // 默认 DR
    processingCategory?: string; // 默认 MACHINABLE
    destinationEntryFacilityType?: string; // 默认 NONE
    mailingDate?: string; // YYYY-MM-DD，默认 today
  }
}
```
- **fallback 规则**：若 `credentials.accountNumber` 缺失，则强制 `priceType='RETAIL'`，且请求体不发 `accountType/accountNumber`；若存在账号号，再按 `metadata.usps.priceType ?? 'COMMERCIAL'` 走。

---
SESSION_ID: 019db978-601e-77b2-b010-561d0f119336
