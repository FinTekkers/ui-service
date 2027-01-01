<!-- US-524: rebuilt on the shared ProList. Columns: Identifier (a link
     to the security's page), Name, Asset class, Product type (the friendly
     label, so COMMON_STOCK reads "Common Stock"), Issue date, and a quiet
     Delete. Gone, as the outcome allows: the Product Class column (where
     EquitySecurity showed) and the As Of column. A click anywhere on a
     row still opens its page; selecting text still doesn't navigate. -->
<script lang="ts">
  import ProList from "../pro/ProList.svelte";
  import { labelOf } from "$lib/securityFilterTypes";
  import type { ProColumn } from "$lib/pro/rowWindow";
  import { createEventDispatcher } from "svelte";

  type SecurityData = {
    identifier: string;
    identifierType: string;
    settlementCurrency: string;
    cusip: string; // deprecated alias kept for compatibility
    uuidHex?: string;
    uuidStr?: string;
    issueDate: string;
    maturityDate: string;
    outstandingAmount?: string;
    issuerName: string;
    assetClass: string;
    // M5 / #260: numeric proto enum value (ProductTypeProto). Kept
    // optional for legacy rows. Prefer the productType name field
    // below for display.
    productTypeEnum?: number;
    productType: string;
    productClass: string;
    tenor?: string;
    couponRate?: string;
    couponType?: string;
    couponFrequency?: string;
    faceValue?: string;
    datedDate?: string;
    asOf: string;
  };

  export let rows: Array<SecurityData>;

  const dispatch = createEventDispatcher();

  function detailHref(row: SecurityData): string | undefined {
    return row.uuidStr ? `/data/securities/${row.uuidStr}` : undefined;
  }

  // US-417: Name is the issuer: toSecurityData has no other name field.
  const columns: ProColumn<SecurityData>[] = [
    {
      key: "identifier",
      label: "Identifier",
      text: (row) => row.identifier,
      href: (row) => detailHref(row),
    },
    {
      key: "issuerName",
      label: "Name",
      text: (row) => row.issuerName,
    },
    {
      key: "assetClass",
      label: "Asset class",
      text: (row) => row.assetClass,
    },
    {
      key: "productType",
      label: "Product type",
      text: (row) => labelOf(row.productType) ?? row.productType,
      sortValue: (row) => row.productType,
    },
    {
      key: "issueDate",
      label: "Issue date",
      text: (row) => row.issueDate,
    },
  ];

  function deleteTitle(row: SecurityData): string {
    return `Delete ${row.identifier || row.cusip}`;
  }

  function rowHref(row: SecurityData): string | undefined {
    return detailHref(row);
  }

  function handleRequestDelete(e: CustomEvent<unknown>) {
    const row = e.detail as SecurityData;
    dispatch("requestDelete", {
      identifier: row.identifier || row.cusip,
      cusip: row.identifier || row.cusip,
      uuidHex: row.uuidHex,
      issuerName: row.issuerName,
    });
  }
</script>

<ProList
  {rows}
  {columns}
  noun={{ one: "security", many: "securities" }}
  label="Securities"
  {deleteTitle}
  {rowHref}
  on:requestDelete={handleRequestDelete}
/>
