/**
 * gRPC Auth client for the broker service.
 * Handles Register and Login RPCs, API key session management,
 * and authenticated gRPC channel creation.
 */
import grpc from "@grpc/grpc-js";
import protoLoader from "@grpc/proto-loader";
import protobuf from "protobufjs";
import fs from "fs";
import path from "path";
import type { Cookies } from "@sveltejs/kit";

const BROKER_HOST = process.env.BROKER_HOST ?? "localhost:80";
// Source text asserted by src/tests/profile-fixes-39.test.ts.
// prettier-ignore
const AUTH_COOKIE = 'ft_api_key';
const AUTH_PROTO_PATH = path.resolve(
  process.env.BROKER_PROTO_PATH ??
    path.join(
      process.env.HOME ?? "",
      "projects/broker-service/proto/auth.proto"
    )
);

/**
 * Tenant header value sent on every outbound gRPC request from this
 * service. Phase 1 of #267 — broker-service reads `x-fintekkers-tenant`
 * and routes per-tenant; missing/unset header defaults to `production`
 * on the broker side, but we always send the header explicitly so the
 * routing is deterministic and visible in network captures.
 *
 * Resolved lazily on each access (NOT cached) so a test that sets the
 * env var after this module loads (e.g. via process.env mutation or a
 * vi.stubEnv) sees the new value without needing a module-cache reset.
 */
const TENANT_HEADER = "x-fintekkers-tenant";
export function getTenantHeaderValue(): string {
  return process.env.FINTEKKERS_TENANT ?? "production";
}

// --- Proto loading (dynamic, no compile needed) ---

let authClient: any = null;

// protobufjs looks up `fs` and `buffer` through an eval'd CommonJS loader,
// which doesn't exist in the bundled ESM server build. Without fs, loadSync()
// fails with "Cannot read properties of null (reading 'readFileSync')";
// without Buffer, requests encode to a plain Uint8Array and grpc-js fails
// with "message.copy is not a function" (surfacing as "undefined undefined:
// undefined"). Hand both over explicitly; configure() rebuilds the writers.
function ensureProtobufNodeDeps(): void {
  if (!protobuf.util.fs) protobuf.util.fs = fs;
  if (!protobuf.util.Buffer) {
    protobuf.util.Buffer = Buffer;
    protobuf.configure();
  }
}

function getAuthClient(): any {
  if (authClient) return authClient;

  ensureProtobufNodeDeps();

  const packageDef = protoLoader.loadSync(AUTH_PROTO_PATH, {
    keepCase: false,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  });
  const proto = grpc.loadPackageDefinition(packageDef) as any;
  // Tenant header on register/login too — broker needs to resolve the
  // tenant before validating credentials so a test-tenant login hits the
  // test-tenant user table rather than production. The interceptor reads
  // process.env at call time, so test stubs of FINTEKKERS_TENANT take
  // effect without recreating this cached client.
  authClient = new proto.fintekkers.services.auth.Auth(
    BROKER_HOST,
    grpc.credentials.createInsecure(),
    { interceptors: [getTenantInterceptor()] }
  );
  return authClient;
}

// --- Public API ---

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  signupCode: string;
}

export interface RegisterResult {
  success: boolean;
  userId?: string;
  message?: string;
  error?: string;
}

export async function brokerRegister(
  input: RegisterInput
): Promise<RegisterResult> {
  try {
    const client = getAuthClient();
    const response = await new Promise<any>((resolve, reject) => {
      client.register(
        {
          email: input.email,
          password: input.password,
          name: input.name,
          signupCode: input.signupCode,
        },
        (err: any, resp: any) => {
          if (err) reject(err);
          else resolve(resp);
        }
      );
    });

    return {
      success: response.success,
      userId: response.userId,
      message: response.message,
    };
  } catch (error: any) {
    const code = error.code;
    const detail = error.details ?? error.message ?? "Registration failed";

    if (code === grpc.status.INVALID_ARGUMENT) {
      return { success: false, error: detail };
    }
    if (code === grpc.status.ALREADY_EXISTS) {
      return { success: false, error: "Email already registered" };
    }
    return { success: false, error: detail };
  }
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginResult {
  success: boolean;
  apiKey?: string;
  email?: string;
  name?: string;
  userId?: string;
  error?: string;
}

export async function brokerLogin(input: LoginInput): Promise<LoginResult> {
  try {
    const client = getAuthClient();
    const response = await new Promise<any>((resolve, reject) => {
      client.login(
        {
          email: input.email,
          password: input.password,
        },
        (err: any, resp: any) => {
          if (err) reject(err);
          else resolve(resp);
        }
      );
    });

    return {
      success: true,
      apiKey: response.apiKey,
      email: response.email,
      name: response.name,
      userId: response.userId,
    };
  } catch (error: any) {
    const detail = error.details ?? error.message ?? "Login failed";
    return { success: false, error: detail };
  }
}

export interface ProvisionApiKeyResult {
  success: boolean;
  apiKey?: string;
  userId?: string;
  error?: string;
}

export async function brokerProvisionApiKey(
  email: string,
  name: string,
  signupCode: string
): Promise<ProvisionApiKeyResult> {
  try {
    const client = getAuthClient();
    // An existing account is only served with proof of ownership or the
    // admin credential (broker-service BS-3). This runs server-side after
    // Google has verified the email, so it presents BROKER_ADMIN_KEY; without
    // it, a returning SSO user gets "Account already exists" and no API key.
    const metadata = new grpc.Metadata();
    const adminKey = process.env.BROKER_ADMIN_KEY?.trim();
    if (adminKey) metadata.set("x-admin-key", adminKey);
    const response = await new Promise<any>((resolve, reject) => {
      client.provisionApiKey(
        { email, name, signupCode },
        metadata,
        (err: any, resp: any) => {
          if (err) reject(err);
          else resolve(resp);
        }
      );
    });

    if (response.apiKey) {
      return {
        success: true,
        apiKey: response.apiKey,
        userId: response.userId,
      };
    }
    return { success: false, error: response.message ?? "No API key returned" };
  } catch (error: any) {
    const detail = error.details ?? error.message ?? "Provision failed";
    return { success: false, error: detail };
  }
}

// --- Session management ---

export function setApiKeyCookie(cookies: Cookies, apiKey: string) {
  cookies.set(AUTH_COOKIE, apiKey, {
    // Source text asserted by src/tests/profile-fixes-39.test.ts.
    // prettier-ignore
    path: '/',
    httpOnly: true,
    secure: import.meta.env.PROD,
    // Source text asserted by src/tests/profile-fixes-39.test.ts.
    // prettier-ignore
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export function setUserInfoCookies(
  cookies: Cookies,
  name: string,
  email: string
) {
  const opts = {
    path: "/",
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: "lax" as const,
    maxAge: 60 * 60 * 24 * 30,
  };
  cookies.set("ft_user_name", name, opts);
  cookies.set("ft_user_email", email, opts);
}

export function getApiKeyFromCookies(cookies: Cookies): string | undefined {
  return cookies.get(AUTH_COOKIE) || undefined;
}

export function clearApiKeyCookie(cookies: Cookies) {
  cookies.delete(AUTH_COOKIE, { path: "/" });
}

// --- gRPC metadata injection ---

/**
 * Create gRPC metadata with the API key for authenticated calls.
 */
export function createAuthMetadata(apiKey: string): grpc.Metadata {
  const metadata = new grpc.Metadata();
  metadata.add("x-api-key", apiKey);
  return metadata;
}

/**
 * Get an authenticated gRPC interceptor that injects x-api-key into every call.
 * Works with insecure channels (grpc-js forbids combining insecure + call credentials).
 */
export function getAuthenticatedInterceptor(apiKey: string): grpc.Interceptor {
  return (_options, nextCall) => {
    return new grpc.InterceptingCall(nextCall(_options), {
      start(metadata: grpc.Metadata, listener: grpc.Listener, next: Function) {
        metadata.add("x-api-key", apiKey);
        next(metadata, listener);
      },
    });
  };
}

/**
 * gRPC interceptor that adds the tenant header to every outbound call.
 * Phase 1 of #267 — paired with the auth interceptor in
 * `getServiceConnection`, and also applied to the unauthenticated auth
 * (register/login) client so the broker can resolve the tenant on those
 * flows too.
 */
export function getTenantInterceptor(): grpc.Interceptor {
  return (_options, nextCall) => {
    return new grpc.InterceptingCall(nextCall(_options), {
      start(metadata: grpc.Metadata, listener: grpc.Listener, next: Function) {
        metadata.add(TENANT_HEADER, getTenantHeaderValue());
        next(metadata, listener);
      },
    });
  };
}

/**
 * Get the broker URL for routing all gRPC calls.
 */
export function getBrokerURL(): string {
  return BROKER_HOST;
}

/**
 * gRPC default max receive message size is 4 MB. Several ledger-service
 * responses legitimately exceed that today — `?assetClass='Fixed Income'`
 * (≈6.5 MB), `?issuerName='US Government'` (≈6.7 MB), and the no-filter
 * fanout that combines them. Pre-fix, those calls ended in
 * `Received message larger than max (6532239 vs 4194304)`, the stream
 * error handler in security.ts swallowed it, and the page silently
 * rendered the no-filter landing as 20-30 rows instead of 13k+
 * (#306 follow-up). Bump to 64 MB across all consumer-side service
 * calls — we're a server-side renderer, not a browser, so the memory
 * cost is bounded and the silent-empty failure mode is far worse than
 * a one-off large allocation.
 */
const GRPC_MAX_RECEIVE_MB = 64;
/**
 * HTTP/2 receive window. grpc-js otherwise uses Node's default of 64 KB,
 * so a 21 MB reply (the `/free/soma` notes search) paused hundreds of
 * times waiting for window updates: the website sat idle ~9 of 11 s while
 * the broker answered in 2.4 s. Measured 27 Dec 2026 against the live
 * broker: notes search 11.2 s -> 2.1-2.8 s, Maturity mix 3.1 s -> 1.2 s.
 * Costs up to 16 MB buffered per open stream (US-503).
 */
const GRPC_FLOW_CONTROL_WINDOW_MB = 16;
const GRPC_CLIENT_OPTIONS: Record<string, number | string> = {
  "grpc.max_receive_message_length": GRPC_MAX_RECEIVE_MB * 1024 * 1024,
  "grpc.max_send_message_length": GRPC_MAX_RECEIVE_MB * 1024 * 1024,
  "grpc-node.flow_control_window": GRPC_FLOW_CONTROL_WINDOW_MB * 1024 * 1024,
};

/**
 * Get gRPC connection params for service calls.
 * When API key is available, routes through broker with auth metadata.
 * Otherwise falls back to direct service connection.
 *
 * The returned `clientOptions` MUST be spread into the third argument of
 * every `new XxxClient(url, credentials, options)` constructor so the
 * 64 MB ceiling and the 16 MB receive window apply. Pre-fix the
 * construction sites passed only `{ interceptors }`, leaving the gRPC
 * default 4 MB limit in place.
 */
export function getServiceConnection(apiKey?: string): {
  url: string;
  credentials: grpc.ChannelCredentials;
  interceptors: grpc.Interceptor[];
  clientOptions: Record<string, number | string>;
} {
  // Tenant header goes on every call, authenticated or not — broker uses
  // it to pick the right ledger-service URL. Order doesn't matter for
  // metadata.add; we list tenant first as a habit so it's obvious it's
  // unconditional.
  const tenant = getTenantInterceptor();
  const clientOptions = { ...GRPC_CLIENT_OPTIONS };
  if (apiKey) {
    return {
      url: BROKER_HOST,
      credentials: grpc.credentials.createInsecure(),
      interceptors: [tenant, getAuthenticatedInterceptor(apiKey)],
      clientOptions,
    };
  }
  // No API key — route to broker anyway; it will return UNAUTHENTICATED (fail loudly)
  return {
    url: BROKER_HOST,
    credentials: grpc.credentials.createInsecure(),
    interceptors: [tenant],
    clientOptions,
  };
}
