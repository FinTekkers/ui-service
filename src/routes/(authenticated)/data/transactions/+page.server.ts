import {
  FetchTransaction,
  FetchTransactionByPortfolio,
} from "$lib/transactions";
import { deleteEntity } from "$lib/entity-delete";
import { fail } from "@sveltejs/kit";
import {
  parseOptionEventForm,
  previewOptionEvent,
  recordOptionEvent,
  type OptionEventMode,
  type OptionEventResult,
} from "$lib/server/optionEvents";
import {
  businessDateFilter,
  resolveBusinessDate,
  todayUtc,
} from "$lib/filters/businessDate";
import {
  FetchPortfolioUniverse,
  type PortfolioUniverseEntry,
} from "$lib/portfolios";

/** @type {import('../../../../../.svelte-kit/types/src/routes').PageServerLoad} */
export async function load({ locals, url }) {
  // When the user clicks "Txns" on a portfolio row in /data/portfolios, the
  // link includes ?portfolioId=<uuid>. Route through FetchTransactionByPortfolio
  // so the gRPC search adds a PORTFOLIO_ID PositionFilter and returns only
  // that portfolio's transactions. Without scoping, the portfolio click would
  // dump every transaction across every portfolio onto the page.
  const portfolioId = url.searchParams.get("portfolioId");
  const apiKey = locals.user?.apiKey;

  // Phase 3 of #226 (PR-B): PortfolioFilter primitive needs the
  // (id, name) universe + the resolved display name for the inbound
  // portfolioId. Mirrors the /data/positions wiring shipped in PR #146.
  // The universe is cached for 5 min in $lib/portfolios so the
  // per-load cost is bounded. Empty universe (e.g. portfolio service
  // unavailable) leaves the autocomplete empty but doesn't break the
  // page.
  const portfolioUniverse: PortfolioUniverseEntry[] =
    await FetchPortfolioUniverse(apiKey).catch(() => []);
  const portfolioName =
    (portfolioId &&
      portfolioUniverse.find((p) => p.portfolioId === portfolioId)
        ?.portfolioName) ||
    "";

  // US-291: the Business date control, resolved once per request with
  // "today" fixed here, so the query and the rendered control show one
  // date. Old ?tradeDate=…&tradeDateOperator=… links (Phase 3 PR-B of
  // #226) still apply as before; the wrapper's fromName (in
  // $lib/transactions) is the only operator validator (#229 review).
  const businessDate = resolveBusinessDate(url.searchParams, todayUtc());
  const { tradeDate, tradeDateOperator } = businessDateFilter(businessDate);

  const transactions = portfolioId
    ? await FetchTransactionByPortfolio(
        portfolioId,
        apiKey,
        tradeDate,
        tradeDateOperator
      )
    : await FetchTransaction(apiKey, tradeDate, tradeDateOperator);
  return {
    transactions,
    portfolioId: portfolioId || null,
    portfolioName,
    portfolioUniverse,
    businessDate,
    user: locals.user,
  };
}

export const actions = {
  dryRun: async ({ request, locals }) => {
    const formData = await request.formData();
    const uuidHex = formData.get("uuidHex") as string;
    if (!uuidHex)
      return {
        deleteResult: {
          success: false,
          totalCount: 0,
          affectedEntities: [],
          warnings: [],
          error: "Missing UUID",
        },
      };
    return {
      deleteResult: await deleteEntity(
        "TRANSACTION",
        uuidHex,
        true,
        false,
        false,
        locals.user?.apiKey
      ),
      uuidHex,
    };
  },
  confirmDelete: async ({ request, locals }) => {
    const formData = await request.formData();
    const uuidHex = formData.get("uuidHex") as string;
    const force = formData.get("force") === "true";
    if (!uuidHex)
      return {
        deleteResult: {
          success: false,
          totalCount: 0,
          affectedEntities: [],
          warnings: [],
          error: "Missing UUID",
        },
      };
    return {
      deleteResult: await deleteEntity(
        "TRANSACTION",
        uuidHex,
        false,
        force,
        false,
        locals.user?.apiKey
      ),
    };
  },
  // US-473: option events. Preview asks the broker to validate the built
  // transaction and books nothing; Record books it. A failure is a fail()
  // with the server's message as sent (source "server") or the form's own
  // check (source "input").
  previewOptionEvent: ({ request, locals }) =>
    optionEventAction("preview", request, locals),
  recordOptionEvent: ({ request, locals }) =>
    optionEventAction("record", request, locals),
};

async function optionEventAction(
  mode: OptionEventMode,
  request: Request,
  locals: App.Locals
) {
  const apiKey = locals.user?.apiKey;
  if (!apiKey) {
    return fail(401, {
      optionEvent: {
        mode,
        ok: false,
        source: "input",
        refusal: "Sign in to record option events",
        status: 401,
      } satisfies OptionEventResult,
    });
  }
  const parsed = parseOptionEventForm(await request.formData());
  if ("error" in parsed) {
    return fail(400, {
      optionEvent: {
        mode,
        ok: false,
        source: "input",
        refusal: parsed.error,
        status: 400,
      } satisfies OptionEventResult,
    });
  }
  const result =
    mode === "preview"
      ? await previewOptionEvent(parsed.input, apiKey)
      : await recordOptionEvent(parsed.input, apiKey);
  return result.ok
    ? { optionEvent: result }
    : fail(result.status, { optionEvent: result });
}
