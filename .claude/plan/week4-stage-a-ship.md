## Batch 1：3 家 createShipment 骨架

```ts
// FedexAdapter.createShipment()
async createShipment(req: CreateShipmentRequest): Promise<CreateShipmentResult> {
  const creds = this.requireCredentials(req.account);
  const token = await this.getAccessToken(req.account);
  const body: FedexShipmentRequest = {
    labelResponseOptions: 'LABEL',
    accountNumber: { value: creds.accountNumber },
    requestedShipment: {
      serviceType: req.serviceCode,
      packagingType: 'YOUR_PACKAGING',
      shipper: this.mapParty(req.fromAddress),
      recipient: this.mapParty(req.toAddress),
      shippingChargesPayment: { paymentType: 'SENDER' },
      labelSpecification: {
        imageType: req.labelFormat ?? 'ZPL',
        labelStockType: 'STOCK_4X6',
      },
      requestedPackageLineItems: [this.mapPackage(req.parcel)],
    },
  };
  const res = await this.http.post<FedexShipmentResponse>('/ship/v1/shipments', body, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const tx = res.data.output.transactionShipments?.[0];
  const piece = tx?.pieceResponses?.[0];
  const doc = piece?.packageDocuments?.[0];
  return {
    trackingNo: piece?.trackingNumber ?? tx?.masterTrackingNumber,
    labelFormat: req.labelFormat ?? 'ZPL',
    labelData: Buffer.from(doc?.encodedLabel ?? '', 'base64'),
    labelUrl: doc?.url,
    raw: res.data as Record<string, unknown>,
  };
}
```

```ts
// UpsAdapter.createShipment()
async createShipment(req: CreateShipmentRequest): Promise<CreateShipmentResult> {
  const creds = this.requireCredentials(req.account);
  const token = await this.getAccessToken(req.account);
  const body: UpsShipmentRequest = {
    ShipmentRequest: {
      Request: { SubVersion: '2409' },
      Shipment: {
        Shipper: this.mapShipper(req.fromAddress, creds.accountNumber),
        ShipTo: this.mapRecipient(req.toAddress),
        PaymentInformation: { ShipmentCharge: { Type: '01', BillShipper: { AccountNumber: creds.accountNumber } } },
        Service: { Code: req.serviceCode },
        Package: this.mapPackage(req.parcel),
      },
      LabelSpecification: { LabelImageFormat: { Code: req.labelFormat === 'PDF' ? 'GIF' : 'ZPL' } },
    },
  };
  const res = await this.http.post<UpsShipmentResponse>('/api/shipments/v2409/ship', body, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const pkg = this.firstPackage(res.data);
  return {
    trackingNo: pkg.TrackingNumber ?? res.data.ShipmentResponse.ShipmentResults.ShipmentIdentificationNumber,
    labelFormat: req.labelFormat ?? 'ZPL',
    labelData: Buffer.from(pkg.ShippingLabel?.GraphicImage ?? '', 'base64'),
    raw: res.data as Record<string, unknown>,
  };
}
```

```ts
// UspsAdapter.createShipment()
async createShipment(req: CreateShipmentRequest): Promise<CreateShipmentResult> {
  const creds = this.requireCredentials(req.account);
  if (!creds.paymentAuthToken) throw new ServiceUnavailableException('USPS paymentAuthToken 缺失');
  const token = await this.getAccessToken(req.account);
  const body: UspsLabelRequest = {
    imageInfo: { imageType: req.labelFormat === 'PDF' ? 'PDF' : 'ZPL203DPI', labelType: '4X6LABEL' },
    toAddress: this.mapAddress(req.toAddress),
    fromAddress: this.mapAddress(req.fromAddress),
    packageDescription: this.buildPackageDescription(req, req.serviceCode),
  };
  const res = await this.http.post<ArrayBuffer>('/labels/v3/label', body, {
    responseType: 'arraybuffer',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Payment-Authorization-Token': creds.paymentAuthToken,
      'Content-Type': 'application/json',
    },
  });
  const parsed = this.parseMultipartLabel(Buffer.from(res.data), String(res.headers['content-type'] ?? ''));
  return {
    trackingNo: parsed.metadata.trackingNumber,
    labelFormat: req.labelFormat ?? 'ZPL',
    labelData: parsed.labelBytes,
    raw: parsed.metadata as Record<string, unknown>,
  };
}
```

## Multipart USPS 响应解析方案
推荐：**手写最小 `parseMultipartLabel(buffer, contentType)` helper，不引新库**。原因是只需两段：`labelImage` 二进制 + `labelMetadata` JSON；依赖面最小，测试可用固定 boundary 的 nock fixture 验证。实现要点：
- 从 `content-type` 提取 `boundary`
- 以 `Buffer.indexOf(boundary)` 切段，不做字符串全量转换
- 每段拆 header/body，按 `name="labelImage"` / `name="labelMetadata"` 识别
- `labelMetadata` 用 `JSON.parse`，`labelImage` 原样保留 `Buffer`

## AddressDto / CreateShipmentBodyDto 调整
- `AddressDto`：新增 `firstName?: string`、`lastName?: string`，保留 `name` 兼容 FedEx/UPS；USPS 映射优先 `firstName + lastName`，缺失再回退 `name`
- `CreateShipmentBodyDto`：`labelFormat` 收紧为 `@IsIn(['ZPL','PDF'])`
- `carrier.interface.ts`：注释明确 `CreateShipmentResult.labelData?: Buffer` 为原始标签字节，可直接落 `bytea`
- `UspsCredentials`：新增 `paymentAuthToken?: string`

## Adapter spec.ts test matrix

**FedEx**
- token 命中缓存 + ship 成功返回 tracking/base64 label
- `labelFormat=PDF` / `ZPL` 映射正确
- 凭据缺失或格式错
- ship API 4xx 映射 INVALID/AUTH
- `encodedLabel` 缺失时报错或空 Buffer 防御

**UPS**
- ship 成功返回 `GraphicImage` base64
- `labelFormat=ZPL/PDF` 映射 `ZPL/GIF`
- 凭据缺失
- token 401 / ship 5xx
- `PackageResults` 单对象/数组兼容

**USPS**
- `paymentAuthToken` 缺失直接 `ServiceUnavailableException`
- multipart 成功：提取 `labelImage` + `trackingNumber`
- `labelFormat=PDF/ZPL` 映射 `PDF/ZPL203DPI`
- token 成功但 label API 4xx/5xx
- multipart 缺 `labelMetadata`
- multipart 缺 `labelImage`
- `firstName/lastName` 与 `name` 回退

## 实施风险 Top 3
- **USPS multipart 解析损坏字节**：一旦用字符串切分，ZPL/PDF 容易损坏；必须全程按 `Buffer` 处理。
- **三家 label 响应不一致**：FedEx/UPS 是 base64，USPS 是 multipart；若统一映射层太早抽象，容易把 carrier-specific 错误吞掉。
- **地址/姓名字段分歧**：USPS 需要更细的名字结构，FedEx/UPS 更宽松；DTO 必须兼容旧调用方，同时在 adapter 内做最晚映射。

---
SESSION_ID: 019db978-601e-77b2-b010-561d0f119336
