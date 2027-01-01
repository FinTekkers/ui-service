<script lang="ts">
  import { enhance } from "$app/forms";
  import ProPageHeader from "../../../../../components/pro/ProPageHeader.svelte";
  import {
    EXERCISE_STYLES,
    OPTION_PRODUCT_TYPES,
    OPTION_TYPES,
    SETTLEMENT_TYPES,
    enumLabel,
    osiSymbolOf,
    type OptionFormInput,
  } from "$lib/optionForm";
  import {
    EXPIRY_DATE,
    MULTIPLIER,
    OPTION_DETAILS,
    OPTION_TYPE,
    PRODUCT_TYPE,
    ROOT_SYMBOL,
    STRIKE,
    UNDERLIER,
    UNDERLIER_PRODUCT_TYPE,
  } from "@fintekkers/ledger-models/node/wrappers/models/security/option_rules";

  export let form: import("./$types").ActionData;

  // US-471: the values go to the ledger as typed. The form checks no rule:
  // there are no required, min, max, step or pattern attributes.
  let values: OptionFormInput = {
    productType: OPTION_PRODUCT_TYPES[0] ?? "",
    underlier: "",
    root: "",
    expiry: "",
    putCall: "",
    strike: "",
    exerciseStyle: EXERCISE_STYLES[0] ?? "",
    multiplier: "100",
    settlementType: SETTLEMENT_TYPES[0] ?? "",
    ...(form?.values ?? {}),
  };
  let submitting = false;

  // ledger-models' OSI helper only; never built here.
  $: osi = osiSymbolOf(values);

  $: violations = (form && "violations" in form ? form.violations : []) ?? [];
  $: failure = form && "error" in form ? form.error : null;

  // Which input a ledger violation is about, by ledger-models' field path,
  // so that input is marked and shows the ledger's message.
  const INPUT_OF_FIELD: Record<string, keyof OptionFormInput> = {
    [PRODUCT_TYPE]: "productType",
    [OPTION_DETAILS]: "productType",
    [UNDERLIER]: "underlier",
    [UNDERLIER_PRODUCT_TYPE]: "underlier",
    [ROOT_SYMBOL]: "root",
    [EXPIRY_DATE]: "expiry",
    [OPTION_TYPE]: "putCall",
    [STRIKE]: "strike",
    [MULTIPLIER]: "multiplier",
  };

  function messagesFor(
    list: { field: string; message: string }[],
    key: keyof OptionFormInput
  ): string[] {
    return list
      .filter(
        (v) =>
          Object.prototype.hasOwnProperty.call(INPUT_OF_FIELD, v.field) &&
          INPUT_OF_FIELD[v.field] === key
      )
      .map((v) => v.message);
  }

  $: bad = {
    productType: messagesFor(violations, "productType"),
    underlier: messagesFor(violations, "underlier"),
    root: messagesFor(violations, "root"),
    expiry: messagesFor(violations, "expiry"),
    putCall: messagesFor(violations, "putCall"),
    strike: messagesFor(violations, "strike"),
    multiplier: messagesFor(violations, "multiplier"),
  };
</script>

<svelte:head>
  <title>New security</title>
</svelte:head>

<ProPageHeader
  group="Securities"
  title="New security"
  backHref="/data/securities"
  backLabel="Securities"
/>

<div class="new-security">
  <form
    method="POST"
    action="?/create"
    class="card"
    use:enhance={() => {
      submitting = true;
      return async ({ update }) => {
        await update({ reset: false });
        submitting = false;
      };
    }}
  >
    {#if violations.length > 0}
      <div class="refusal" role="alert" id="violations">
        <h3>
          The ledger refused this option ({violations.length}
          {violations.length === 1 ? "violation" : "violations"})
        </h3>
        <ul>
          {#each violations as violation}
            <li>
              {#if violation.field}<code>{violation.field}</code>:
              {/if}{violation.message}
            </li>
          {/each}
        </ul>
      </div>
    {:else if failure}
      <div class="refusal" role="alert">
        <h3>The option was not created</h3>
        <p>{failure}</p>
      </div>
    {/if}

    <div class="fields">
      <div class="field" class:bad={bad.productType.length}>
        <label for="option-product-type">Product type</label>
        <select
          id="option-product-type"
          name="productType"
          bind:value={values.productType}
          aria-invalid={bad.productType.length > 0 || undefined}
        >
          {#each OPTION_PRODUCT_TYPES as type}
            <option value={type}>{type}</option>
          {/each}
        </select>
        {#each bad.productType as message}<p class="hint">{message}</p>{/each}
      </div>

      <div class="field" class:bad={bad.underlier.length}>
        <label for="option-underlier">Underlier</label>
        <input
          id="option-underlier"
          name="underlier"
          class="mono"
          autocomplete="off"
          bind:value={values.underlier}
          aria-describedby="option-underlier-hint"
          aria-invalid={bad.underlier.length > 0 || undefined}
        />
        <p class="hint" id="option-underlier-hint">
          Exchange ticker of an existing security
        </p>
        {#each bad.underlier as message}<p class="hint">{message}</p>{/each}
      </div>

      <div class="field" class:bad={bad.root.length}>
        <label for="option-root">OSI root</label>
        <input
          id="option-root"
          name="root"
          class="mono"
          autocomplete="off"
          bind:value={values.root}
          aria-invalid={bad.root.length > 0 || undefined}
        />
        {#each bad.root as message}<p class="hint">{message}</p>{/each}
      </div>

      <div class="field" class:bad={bad.expiry.length}>
        <label for="option-expiry">Expiry</label>
        <input
          id="option-expiry"
          name="expiry"
          type="date"
          bind:value={values.expiry}
          aria-invalid={bad.expiry.length > 0 || undefined}
        />
        {#each bad.expiry as message}<p class="hint">{message}</p>{/each}
      </div>

      <fieldset class="field" class:bad={bad.putCall.length}>
        <legend>Call or put</legend>
        <div class="radio-row">
          {#each OPTION_TYPES as type}
            <label
              ><input
                type="radio"
                name="putCall"
                value={type}
                bind:group={values.putCall}
              />
              {enumLabel(type)}</label
            >
          {/each}
        </div>
        {#each bad.putCall as message}<p class="hint">{message}</p>{/each}
      </fieldset>

      <div class="field" class:bad={bad.strike.length}>
        <label for="option-strike">Strike</label>
        <input
          id="option-strike"
          name="strike"
          class="mono"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.strike}
          aria-invalid={bad.strike.length > 0 || undefined}
        />
        {#each bad.strike as message}<p class="hint">{message}</p>{/each}
      </div>

      <div class="field">
        <label for="option-exercise-style">Exercise style</label>
        <select
          id="option-exercise-style"
          name="exerciseStyle"
          bind:value={values.exerciseStyle}
        >
          {#each EXERCISE_STYLES as style}
            <option value={style}>{enumLabel(style)}</option>
          {/each}
        </select>
      </div>

      <div class="field" class:bad={bad.multiplier.length}>
        <label for="option-multiplier">Multiplier</label>
        <input
          id="option-multiplier"
          name="multiplier"
          class="mono"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.multiplier}
          aria-describedby="option-multiplier-hint"
          aria-invalid={bad.multiplier.length > 0 || undefined}
        />
        <p class="hint" id="option-multiplier-hint">Shares per contract</p>
        {#each bad.multiplier as message}<p class="hint">{message}</p>{/each}
      </div>

      <div class="field">
        <label for="option-settlement">Settlement</label>
        <select
          id="option-settlement"
          name="settlementType"
          bind:value={values.settlementType}
        >
          {#each SETTLEMENT_TYPES as type}
            <option value={type}>{enumLabel(type)}</option>
          {/each}
        </select>
      </div>
    </div>

    <div class="osi">
      <p class="osi-label" id="osi-label">OSI symbol (built from the fields)</p>
      <output class="osi-value" aria-labelledby="osi-label" data-testid="osi"
        >{osi ?? "—"}</output
      >
    </div>

    <div class="actions">
      <button class="ft-btn" type="submit" disabled={submitting}>Create</button>
      <a class="ft-btn--secondary" href="/data/securities">Cancel</a>
    </div>
  </form>
</div>

<style lang="scss">
  // US-524: item 3's header above; the form in the shared white card.
  // Control fill, border, height and text come from ft-form.css; buttons
  // are .ft-btn / .ft-btn--secondary. Field names, the Create action and
  // the ledger messages are unchanged.
  .new-security {
    color: var(--body);
    max-width: 960px;
    min-width: 0;
  }

  .card {
    padding: 20px;
    background-color: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    margin: 0 0 24px;
    min-width: 0;
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 14px 18px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    border: none;
    padding: 0;
    margin: 0;
  }

  label,
  legend {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--ink);
  }

  input:not([type="radio"]),
  select {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  .mono,
  .osi-value,
  code {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
  }

  .radio-row {
    display: flex;
    gap: 16px;
    min-height: 44px;
    align-items: center;

    label {
      font-weight: 400;
      display: inline-flex;
      gap: 6px;
      align-items: center;
    }
  }

  .hint {
    font-size: 0.8rem;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .bad {
    input:not([type="radio"]),
    select {
      border: 2px solid var(--error);
    }

    .hint {
      // US-521: full error red — the old lightened red fails 4.5:1 on white.
      color: var(--error);
    }
  }

  .osi {
    margin-top: 18px;
    padding: 12px 14px;
    border: 1px dashed var(--line);
    border-radius: 8px;
  }

  .osi-label {
    font-size: 0.8rem;
    color: var(--muted);
  }

  .osi-value {
    display: block;
    font-size: 1.15rem;
    // OSI pads the root with spaces: keep every one visible.
    white-space: pre;
    overflow-x: auto;
  }

  .refusal {
    margin: 0 0 14px;
    padding: 12px 14px;
    border: 1px solid var(--error);
    border-radius: 8px;
    background-color: var(--error-bg);
    overflow-wrap: anywhere;

    h3 {
      font-weight: 700;
      margin: 0 0 6px;
    }

    ul {
      list-style: disc;
      padding-left: 20px;
      margin: 0;
    }
  }

  .actions {
    margin-top: 18px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
</style>
