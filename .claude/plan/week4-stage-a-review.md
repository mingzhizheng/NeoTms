## 🔴 Critical
- 未发现阻塞级安全问题。

## 🟠 High
- [src/modules/carriers/usps/usps.adapter.ts:343-349](/home/user/neotms/src/modules/carriers/usps/usps.adapter.ts:343) `createShipment()` 直接用 `request.serviceCode` 当 `mailClass`，未复用 `rate()` 的 normalize；`priority_mail` 会被 USPS 拒绝。
- [src/modules/carriers/usps/usps.adapter.ts:393-403](/home/user/neotms/src/modules/carriers/usps/usps.adapter.ts:393) USPS multipart parser 抛普通 `Error`，会直冒到 controller，统一错误语义丢失；建议包成 `ServiceUnavailableException`/`BadGatewayException`。
- [src/modules/carriers/fedex/fedex.adapter.ts:299-300](/home/user/neotms/src/modules/carriers/fedex/fedex.adapter.ts:299) 对 `encodedLabel` 直接 `Buffer.from(..., 'base64')`，无长度上限。若上游异常返回超大 payload，会放大内存压力。

## 🟡 Medium
- [src/modules/carriers/usps/multipart-label.ts:73-82](/home/user/neotms/src/modules/carriers/usps/multipart-label.ts:73) boundary 扫描不会死循环，但会构造完整 `segments[]`；超大 multipart 会额外占内存。可改单遍流式/边扫边解析。
- [src/modules/carriers/usps/multipart-label.ts:85-98](/home/user/neotms/src/modules/carriers/usps/multipart-label.ts:85) 末尾 `--BOUNDARY--` 会留下尾段，但当前逻辑会在去 CRLF/找不到 header-body 分隔后自然跳过，行为正确。
- [src/modules/carriers/fedex/fedex.adapter.ts:239-242](/home/user/neotms/src/modules/carriers/fedex/fedex.adapter.ts:239) `mapImageType()` 仍处理 `PNG`，但 Week 4 锁定的 `labelFormat` 只有 `ZPL|PDF`；建议删掉分支，避免接口漂移。
- [src/modules/carriers/ups/ups.adapter.ts:216-223](/home/user/neotms/src/modules/carriers/ups/ups.adapter.ts:216) UPS `rate()` 允许无 `accountNumber`，`createShipment()` 强制要求。这个不对称在业务上合理，但应在 README/账号录入说明里明确。
- [src/modules/shipments/entities/shipment.entity.ts:24-37](/home/user/neotms/src/modules/shipments/entities/shipment.entity.ts:24) `firstName/lastName` 加进 `jsonb` 地址对象对老数据兼容，读到 `undefined` 是预期，不是问题。

## 🟢 Low
- [src/modules/carriers/fedex/fedex.adapter.ts:48-69](/home/user/neotms/src/modules/carriers/fedex/fedex.adapter.ts:48) FedEx extractor 在构造器注册，`rate()` 和 `createShipment()` 共用，错误映射路径是对的。
- [src/modules/carriers/usps/multipart-label.spec.ts:19-95](/home/user/neotms/src/modules/carriers/usps/multipart-label.spec.ts:19) 缺 `content-disposition` 小写和缺双 `CRLF` 的边界测试，建议补。
- [src/modules/carriers/fedex/fedex.adapter.spec.ts:256-260](/home/user/neotms/src/modules/carriers/fedex/fedex.adapter.spec.ts:256) 未覆盖 FedEx 仅返回 `url`、无 `encodedLabel` 的路径。

## 总体评价（0-10 分 5 维度）
- 正确性：7/10
- 安全性：7.5/10
- 代码质量：8/10
- 可测试性：8/10
- 可维护性：7.5/10

## 是否可合并？
**No**。USPS `createShipment()` 未做 `serviceCode -> mailClass` 规范化，且 multipart 解析异常未包装成统一上游故障，会直接影响生产可用性和排障质量。

---
SESSION_ID: 019db978-601e-77b2-b010-561d0f119336
