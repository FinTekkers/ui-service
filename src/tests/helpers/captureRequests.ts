/**
 * US-420: records the requests a page's loader (or a code sample) sends
 * through a mocked search function, as plain objects that can be compared
 * or written to a file snapshot. Reusable by any /free page: it has no
 * page-specific imports. Each test keeps its own `vi.mock` (Vitest hoists
 * it, so a helper can't own it), passes the mocked function here, and
 * resets its own caches.
 */
import { vi, type Mock } from "vitest";

/** One recorded call: the request as a plain object, and the API key the
 * call was given as its second argument, when it was a string. */
export interface CapturedCall {
  request: unknown;
  apiKey: string | undefined;
}

interface ProtoLike {
  toObject(): unknown;
}

/** A wrapper request (with toProto()) or a proto (with toObject()). */
type RequestLike = ProtoLike | { toProto(): ProtoLike };

/** Bytes (packed Any values) as base64, so the object is JSON-stable. */
function plain(value: unknown): unknown {
  if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, plain(v)])
    );
  }
  return value;
}

/** A request as a plain, JSON-stable object. */
export function plainRequest(request: RequestLike): unknown {
  const proto = "toProto" in request ? request.toProto() : request;
  return plain(proto.toObject());
}

/**
 * Makes `search` record every call and answer it with `respond`. Returns
 * the live list of calls, in call order.
 */
export function captureRequests<Req extends RequestLike, Res>(
  search: Mock,
  respond: (request: Req) => Res | Promise<Res>
): CapturedCall[] {
  const calls: CapturedCall[] = [];
  search.mockImplementation(async (request: Req, apiKey?: unknown) => {
    calls.push({
      request: plainRequest(request),
      apiKey: typeof apiKey === "string" ? apiKey : undefined,
    });
    return respond(request);
  });
  return calls;
}

/** Fakes Date only (timers stay real) at `now`; returns the restore. */
export function fixClock(now: Date): () => void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  return () => vi.useRealTimers();
}

/** The calls in a fixed order, for comparing sets of concurrent calls. */
export function stableSort(calls: CapturedCall[]): CapturedCall[] {
  const key = (call: CapturedCall) => JSON.stringify(call);
  return [...calls].sort((a, b) => (key(a) < key(b) ? -1 : 1));
}
