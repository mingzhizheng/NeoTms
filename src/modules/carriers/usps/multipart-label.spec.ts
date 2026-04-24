import { parseMultipartLabel } from './multipart-label';

function buildBody(parts: Array<{ name: string; contentType?: string; body: Buffer }>, boundary: string): Buffer {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n`));
    if (part.contentType) {
      chunks.push(Buffer.from(`Content-Type: ${part.contentType}\r\n`));
    }
    chunks.push(Buffer.from('\r\n'));
    chunks.push(part.body);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(chunks);
}

describe('parseMultipartLabel', () => {
  const boundary = 'TestBoundary12345';

  it('extracts labelImage bytes and labelMetadata JSON', () => {
    const body = buildBody(
      [
        { name: 'labelImage', contentType: 'application/pdf', body: Buffer.from('PDF-BYTES') },
        { name: 'labelMetadata', contentType: 'application/json', body: Buffer.from('{"trackingNumber":"9400111"}') },
      ],
      boundary,
    );
    const result = parseMultipartLabel(body, `multipart/form-data; boundary=${boundary}`);
    expect(result.labelBytes.toString()).toBe('PDF-BYTES');
    expect(result.metadata.trackingNumber).toBe('9400111');
    expect(result.labelContentType).toBe('application/pdf');
  });

  it('handles quoted boundary in content-type', () => {
    const body = buildBody(
      [
        { name: 'labelImage', body: Buffer.from('X') },
        { name: 'labelMetadata', body: Buffer.from('{}') },
      ],
      boundary,
    );
    const result = parseMultipartLabel(body, `multipart/form-data; boundary="${boundary}"`);
    expect(result.labelBytes.toString()).toBe('X');
  });

  it('preserves binary integrity (no string transcoding for label bytes)', () => {
    const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); // PNG header
    const body = buildBody(
      [
        { name: 'labelImage', body: binary },
        { name: 'labelMetadata', body: Buffer.from('{"trackingNumber":"X"}') },
      ],
      boundary,
    );
    const result = parseMultipartLabel(body, `multipart/form-data; boundary=${boundary}`);
    expect(result.labelBytes.equals(binary)).toBe(true);
  });

  it('throws when boundary is missing from content-type', () => {
    expect(() =>
      parseMultipartLabel(Buffer.from('xxx'), 'multipart/form-data'),
    ).toThrow(/no boundary/i);
  });

  it('throws when labelImage segment is missing', () => {
    const body = buildBody(
      [{ name: 'labelMetadata', body: Buffer.from('{"trackingNumber":"X"}') }],
      boundary,
    );
    expect(() =>
      parseMultipartLabel(body, `multipart/form-data; boundary=${boundary}`),
    ).toThrow(/labelImage/);
  });

  it('throws when labelMetadata segment is missing', () => {
    const body = buildBody([{ name: 'labelImage', body: Buffer.from('X') }], boundary);
    expect(() =>
      parseMultipartLabel(body, `multipart/form-data; boundary=${boundary}`),
    ).toThrow(/labelMetadata/);
  });

  it('throws when labelMetadata is not valid JSON', () => {
    const body = buildBody(
      [
        { name: 'labelImage', body: Buffer.from('X') },
        { name: 'labelMetadata', body: Buffer.from('not json{') },
      ],
      boundary,
    );
    expect(() =>
      parseMultipartLabel(body, `multipart/form-data; boundary=${boundary}`),
    ).toThrow(/labelMetadata.*JSON/);
  });
});
