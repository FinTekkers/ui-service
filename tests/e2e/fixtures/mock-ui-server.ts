/**
 * US-472: `node build/index.js` pointed at an in-process mock broker, on a
 * free port (never 4203), with a browser context that carries a fixture
 * ft_api_key cookie and aborts third-party requests. The same start-up as
 * securities-detail-page.spec.ts. Needs a fresh `npm run build`.
 */
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
} from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import { createServer } from "net";

export interface MockUiServer {
  baseURL: string;
  /** US-488: `options` adds to the context's, e.g. a timezoneId. */
  context(
    browser: Browser,
    options?: BrowserContextOptions
  ): Promise<BrowserContext>;
  close(): void;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      srv.close(() =>
        typeof address === "object" && address
          ? resolve(address.port)
          : reject(new Error("no port"))
      );
    });
  });
}

export async function startMockUiServer(
  brokerAddress: string,
  // US-500: /free/treasury-book-yield's public rate series point at a closed local
  // port unless overridden here, so no mock spec reaches the outside sites.
  extraEnv: Record<string, string> = {}
): Promise<MockUiServer> {
  if (!existsSync("build/index.js")) {
    throw new Error(
      "build/index.js is missing: run `npm run build` before this spec"
    );
  }
  const port = await freePort();
  const ratesPort = await freePort();
  const baseURL = `http://127.0.0.1:${port}`;
  let log = "";
  const server: ChildProcess = spawn(process.execPath, ["build/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      ORIGIN: baseURL,
      // The mock, never the host broker e2e.sh exports.
      BROKER_HOST: brokerAddress,
      FREE_RATES_NYFED_URL: `http://127.0.0.1:${ratesPort}/nyfed`,
      FREE_RATES_FISCAL_URL: `http://127.0.0.1:${ratesPort}/fiscal`,
      FREE_RATES_TREASURY_URL: `http://127.0.0.1:${ratesPort}/treasury`,
      FREE_RATES_FRED_URL: `http://127.0.0.1:${ratesPort}/fred`,
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (d) => (log += d));
  server.stderr?.on("data", (d) => (log += d));

  // Readiness poll, not a fixed sleep.
  const deadline = Date.now() + 90_000;
  for (;;) {
    if (server.exitCode !== null) {
      throw new Error(`UI server exited before it was ready:\n${log}`);
    }
    try {
      if ((await fetch(`${baseURL}/login`)).ok) break;
    } catch {
      /* not listening yet */
    }
    if (Date.now() > deadline) {
      server.kill();
      throw new Error(`UI server not ready at ${baseURL}:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  return {
    baseURL,
    async context(browser, options = {}) {
      const context = await browser.newContext({ ...options, baseURL });
      await context.addCookies([
        { name: "ft_api_key", value: "e2e-fixture", url: baseURL },
      ]);
      // Same-origin only: third-party requests (fonts, analytics) abort.
      const origin = new URL(baseURL).origin;
      await context.route(
        (url) => url.origin !== origin,
        (route) => route.abort()
      );
      return context;
    },
    close: () => server.kill(),
  };
}
