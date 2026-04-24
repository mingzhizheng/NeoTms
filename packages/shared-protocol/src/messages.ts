import { z } from 'zod';

/**
 * WebSocket protocol between NeoTMS (cloud) and NeoPrint Agent (on-prem).
 *
 * Both sides MUST validate incoming payloads with these Zod schemas; the TS
 * types below are derived from them, so runtime & static shapes can't drift.
 */

// ─────────────────────────── Error codes ────────────────────────────────

export const NeoPrintErrorCodeSchema = z.enum([
  'INVALID_MESSAGE',
  'UNKNOWN_PRINTER',
  'PAYLOAD_TOO_LARGE',
  'INVALID_BASE64',
  'CONNECT_TIMEOUT',
  'CONNECT_REFUSED',
  'WRITE_FAILED',
  'INTERNAL',
]);
export type NeoPrintErrorCode = z.infer<typeof NeoPrintErrorCodeSchema>;

// ─────────────────── Client → Server (TMS → Agent) ──────────────────────

export const PrintRequestSchema = z.object({
  type: z.literal('print'),
  requestId: z.string().min(1).max(128),
  printer: z.string().min(1).max(64),
  dataBase64: z.string().min(1),
});
export type PrintRequest = z.infer<typeof PrintRequestSchema>;

export const ListPrintersRequestSchema = z.object({
  type: z.literal('list_printers'),
  requestId: z.string().min(1).max(128),
});
export type ListPrintersRequest = z.infer<typeof ListPrintersRequestSchema>;

export const IncomingMessageSchema = z.discriminatedUnion('type', [
  PrintRequestSchema,
  ListPrintersRequestSchema,
]);
export type IncomingMessage = z.infer<typeof IncomingMessageSchema>;

// ─────────────────── Server → Client (Agent → TMS) ──────────────────────

export const PrintResultOkSchema = z.object({
  type: z.literal('result'),
  requestId: z.string(),
  ok: z.literal(true),
  bytesSent: z.number().int().nonnegative(),
});
export type PrintResultOk = z.infer<typeof PrintResultOkSchema>;

export const PrintResultErrorSchema = z.object({
  type: z.literal('result'),
  requestId: z.string(),
  ok: z.literal(false),
  error: z.string(),
  errorCode: NeoPrintErrorCodeSchema,
});
export type PrintResultError = z.infer<typeof PrintResultErrorSchema>;

export const PrinterEntrySchema = z.object({
  alias: z.string(),
  host: z.string(),
  port: z.number().int().min(1).max(65535),
});
export type PrinterEntry = z.infer<typeof PrinterEntrySchema>;

export const PrintersListSchema = z.object({
  type: z.literal('printers'),
  requestId: z.string(),
  printers: z.array(PrinterEntrySchema),
});
export type PrintersList = z.infer<typeof PrintersListSchema>;

// Split on `type` first, then narrow via `ok` inside the 'result' branch.
export const OutgoingMessageSchema = z.union([
  PrintResultOkSchema,
  PrintResultErrorSchema,
  PrintersListSchema,
]);
export type OutgoingMessage = z.infer<typeof OutgoingMessageSchema>;

// ─────────────────────────── Helpers ────────────────────────────────────

/**
 * Safe-parse a raw WebSocket payload (JSON string or Buffer) as an incoming
 * message. Returns the parsed message on success or an INVALID_MESSAGE error
 * with details on failure.
 */
export function parseIncoming(
  raw: string | Buffer,
): { ok: true; message: IncomingMessage } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch (e) {
    return { ok: false, error: 'not valid JSON' };
  }
  const result = IncomingMessageSchema.safeParse(json);
  if (!result.success) {
    return { ok: false, error: result.error.errors.map((e) => e.message).join('; ') };
  }
  return { ok: true, message: result.data };
}
