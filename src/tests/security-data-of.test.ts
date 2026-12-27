/**
 * US-417: securityDataOf reads product class and issue date from
 * ledger-models (no UI mapping, default or catch), and a missing date or
 * outstanding amount stays missing: never the 1970 epoch or "0". The
 * issuance filter in FetchSecurity still keeps a bond with no quantity and
 * no maturity, as the epoch sentinel did.
 *
 * @vitest-environment node
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { US417_SECURITIES } from "./fixtures/securities-us417";
import { us417Proto, us417Row, type Us417Key } from "./helpers/us417Securities";

// Protos the mocked security search streams back, set per test.
let searchProtos: () => any[] = () => [];

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  async () => {
    const { EventEmitter } = await import("events");
    return {
      SecurityClient: vi.fn().mockImplementation(() => ({
        search: () => {
          const stream = new EventEmitter();
          setTimeout(() => {
            stream.emit("data", {
              getSecurityResponseList: () => searchProtos(),
            });
            stream.emit("end");
          }, 0);
          return stream;
        },
      })),
    };
  }
);

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: vi
    .fn()
    .mockReturnValue({ url: "localhost:80", credentials: {} }),
}));

import { FetchSecurity, securityDataOf } from "$lib/security";

const ALL_KEYS = Object.keys(US417_SECURITIES) as Us417Key[];

describe("US-417: product class and issue date from ledger-models", () => {
  test("an equity with first_trade_date: EquitySecurity, issued on that date", () => {
    const row = us417Row("equity");
    expect(row.productClass).toBe("EquitySecurity");
    expect(row.issueDate).toBe("1980/12/12");
  });

  test("an equity without first_trade_date: EquitySecurity, issue date missing", () => {
    const row = us417Row("equityNoDate");
    expect(row.productClass).toBe("EquitySecurity");
    expect(row.issueDate).toBe("");
  });

  test.each([
    ["bond", "BondSecurity"],
    ["tips", "TIPSBond"],
    ["frn", "FloatingRateNote"],
    ["mbs", "MortgageBackedSecurity"],
    ["tbill", "BondSecurity"],
    ["cash", "CashSecurity"],
  ] as [Us417Key, string][])("%s has product class %s", (key, productClass) => {
    expect(us417Row(key).productClass).toBe(productClass);
  });

  test("cash reads its issue date from the field getIssueDate() reads (bond_details.issue_date)", () => {
    expect(us417Row("cash").issueDate).toBe("1792/04/02");
  });

  test("a product type with no product class throws, never a default label", () => {
    const proto = us417Proto("bond").setProductType(
      ProductTypeProto.PRODUCT_TYPE_UNKNOWN
    );
    expect(() => securityDataOf(Security.create(proto))).toThrow();
  });

  test("security.ts does not catch getProductClass()", () => {
    const source = readFileSync(
      resolve(__dirname, "../lib/security.ts"),
      "utf8"
    );
    expect(source).toContain("productClass: security.getProductClass(),");
    expect(source).not.toMatch(/catch[^]{0,200}getProductClass/);
    expect(source).not.toMatch(/getProductClass\(\)[^]{0,80}\bcatch\b/);
  });

  test("per-type cards come from the wrapper's isBond / isEquity / isCash", () => {
    for (const key of ["bond", "tips", "frn", "mbs", "tbill"] as Us417Key[]) {
      expect(us417Row(key).cards, key).toEqual({
        fixedIncome: true,
        equity: false,
        cash: false,
      });
    }
    expect(us417Row("equity").cards).toEqual({
      fixedIncome: false,
      equity: true,
      cash: false,
    });
    expect(us417Row("cash").cards).toEqual({
      fixedIncome: false,
      equity: false,
      cash: true,
    });
  });
});

describe("US-417: missing data stays missing", () => {
  test('no field of any fixture is the 1970 epoch or a "0" default', () => {
    for (const key of ALL_KEYS) {
      const row = us417Row(key) as unknown as Record<string, unknown>;
      for (const [field, value] of Object.entries(row)) {
        expect(value, `${key}.${field}`).not.toBe("1970/01/01");
        expect(value, `${key}.${field}`).not.toBe("0");
      }
    }
  });

  test("a bond with no issuance quantity has outstandingAmount undefined", () => {
    expect(us417Row("bondNoQtyNoMaturity").outstandingAmount).toBeUndefined();
    expect(us417Row("bond").outstandingAmount).toBe("72416000000");
  });

  test('no maturity is ""; equity and cash have no maturity either', () => {
    expect(us417Row("bondNoQtyNoMaturity").maturityDate).toBe("");
    expect(us417Row("equity").maturityDate).toBe("");
    expect(us417Row("cash").maturityDate).toBe("");
    expect(us417Row("bond").maturityDate).toBe("2030/11/30");
  });
});

describe("US-417: FetchSecurity's issuance filter without the epoch sentinel", () => {
  beforeEach(() => {
    searchProtos = () => [];
  });

  test("keeps a bond with no quantity and no maturity, as before", async () => {
    searchProtos = () => [
      us417Proto("bondNoQtyNoMaturity"),
      us417Proto("bond"),
    ];
    const rows = await FetchSecurity(
      null,
      "US Government",
      undefined,
      undefined,
      undefined,
      undefined,
      "test-api-key"
    );
    const kept = rows.find(
      (r) => r.uuidStr === US417_SECURITIES.bondNoQtyNoMaturity.uuid
    );
    expect(kept).toBeDefined();
    expect(kept!.maturityDate).toBe("");
    expect(rows.map((r) => r.uuidStr)).toContain(US417_SECURITIES.bond.uuid);
  });

  test("still drops a bond with no quantity and a post-2009 maturity", async () => {
    const proto = us417Proto("bondNoQtyNoMaturity");
    proto
      .getBondDetails()!
      .setMaturityDate(
        new LocalDateProto().setYear(2054).setMonth(2).setDay(15)
      );
    searchProtos = () => [proto];
    const rows = await FetchSecurity(
      null,
      "US Government",
      undefined,
      undefined,
      undefined,
      undefined,
      "test-api-key"
    );
    expect(rows).toEqual([]);
  });

  test("keeps equity and cash rows, which have no issuance", async () => {
    searchProtos = () => [us417Proto("equity"), us417Proto("cash")];
    const rows = await FetchSecurity(
      null,
      "US Government",
      undefined,
      undefined,
      undefined,
      undefined,
      "test-api-key"
    );
    expect(rows.map((r) => r.identifier).sort()).toEqual(["AAPL", "USD"]);
  });
});

describe("US-417: ledger-models minimum", () => {
  // US-424 and US-421 raised the minimum from 1.1.126 (LM-634) to 1.1.127
  // (LM-636), US-428 to 1.1.135 (LM-654), US-423 to 1.1.137 (LM-661),
  // US-453 to 1.1.143 (LM-676), US-475 to 1.1.152 (LM-699), US-471
  // (LS-332's release) and US-473 (LM-690) to 1.1.155, and US-472 to
  // 1.1.156 (LM-704), US-488 to 1.1.157 (LM-707), and US-495 to 1.1.159
  // (LM-712); all still have both.
  test("package.json declares a release with first_trade_date and product class as its minimum", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(__dirname, "../../package.json"), "utf8")
    );
    expect(pkg.dependencies["@fintekkers/ledger-models"]).toBe(">=1.1.159");
  });
});
