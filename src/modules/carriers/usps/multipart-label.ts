/**
 * Minimal multipart/form-data parser for USPS Labels v3 responses.
 *
 * USPS returns the label image as raw bytes (PDF/ZPL/TIFF/SVG/JPG) and the
 * metadata (tracking number, postage, etc.) as a JSON section. We only need
 * to extract two named parts (`labelImage` and `labelMetadata`); pulling in
 * a full multipart library (formidable/busboy) would be overkill.
 *
 * Important: the body is processed entirely as Buffer to avoid corrupting
 * binary label bytes (e.g. PDF) through string transcoding.
 */

export interface MultipartLabelResult {
  labelBytes: Buffer;
  metadata: Record<string, unknown>;
  labelContentType?: string;
}

const CRLF = Buffer.from('\r\n');
const DOUBLE_CRLF = Buffer.from('\r\n\r\n');

function parseBoundary(contentType: string): string | null {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) return null;
  return (m[1] ?? m[2] ?? '').trim();
}

interface PartHeaders {
  name?: string;
  contentType?: string;
  filename?: string;
}

function parsePartHeaders(headerBuf: Buffer): PartHeaders {
  const headers: PartHeaders = {};
  for (const line of headerBuf.toString('latin1').split('\r\n')) {
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'content-disposition') {
      const nameMatch = /name="([^"]+)"/i.exec(value);
      if (nameMatch) headers.name = nameMatch[1];
      const fileMatch = /filename="([^"]+)"/i.exec(value);
      if (fileMatch) headers.filename = fileMatch[1];
    } else if (key === 'content-type') {
      headers.contentType = value;
    }
  }
  return headers;
}

export function parseMultipartLabel(
  body: Buffer,
  contentType: string,
): MultipartLabelResult {
  const boundary = parseBoundary(contentType);
  if (!boundary) {
    throw new Error(
      `USPS multipart parse failed: no boundary in content-type "${contentType}"`,
    );
  }
  const delimiter = Buffer.from(`--${boundary}`);

  let labelBytes: Buffer | undefined;
  let metadata: Record<string, unknown> | undefined;
  let labelContentType: string | undefined;

  // Split on boundary delimiter
  let cursor = 0;
  const segments: Buffer[] = [];
  while (cursor < body.length) {
    const idx = body.indexOf(delimiter, cursor);
    if (idx === -1) break;
    if (cursor === idx) {
      cursor = idx + delimiter.length;
      continue;
    }
    segments.push(body.subarray(cursor, idx));
    cursor = idx + delimiter.length;
  }
  // Skip leading empty before first delimiter — already filtered by cursor logic above

  for (const segment of segments) {
    // Strip optional leading CRLF after the boundary
    let part = segment;
    if (part.subarray(0, CRLF.length).equals(CRLF)) {
      part = part.subarray(CRLF.length);
    }
    // Trailing CRLF before next boundary
    if (
      part.length >= CRLF.length &&
      part.subarray(part.length - CRLF.length).equals(CRLF)
    ) {
      part = part.subarray(0, part.length - CRLF.length);
    }
    if (part.length === 0) continue;

    const sep = part.indexOf(DOUBLE_CRLF);
    if (sep < 0) continue;

    const headers = parsePartHeaders(part.subarray(0, sep));
    const content = part.subarray(sep + DOUBLE_CRLF.length);

    if (headers.name === 'labelImage') {
      labelBytes = content;
      labelContentType = headers.contentType;
    } else if (headers.name === 'labelMetadata') {
      try {
        metadata = JSON.parse(content.toString('utf8'));
      } catch (err) {
        throw new Error(
          `USPS labelMetadata 不是合法 JSON: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  if (!labelBytes) {
    throw new Error('USPS multipart 响应缺 labelImage 段');
  }
  if (!metadata) {
    throw new Error('USPS multipart 响应缺 labelMetadata 段');
  }
  return { labelBytes, metadata, labelContentType };
}
