<script lang="ts">
  // external imports
  import Icon from "@iconify/svelte";
  // internal imports
  import { booleanStore, customBooleanStoreUpdater } from "../../store/store";
  import { booleanKeys } from "$lib/Util";
  import { track } from "$lib/analytics";
  import type { formError } from "$lib/types";
  export let data: App.PageData;
  export let form: formError;
  // US-531: fixed sentence for a failed Google sign-in, from the login page.
  export let googleError: string | null = null;

  // Assuming formError is of type FormError
  const displayError = (fieldName: string) => {
    if (form?.formError) {
      console.log("there is an error", form);
      const errors: string[] =
        (form.formError as unknown as Record<string, string[]>)[fieldName] ||
        [];
      return errors.length > 0;
    }
    return false;
  };
</script>

<div class="sign_in_fields">
  <label for="email">
    <span class="email_span_text">Email address:</span>
    <input
      class="rounded-md {'border-red-900'} text-slate-400 block bg-white w-full py-2 focus:outline-none focus:border-cyan-900 focus:ring-cyan-900 focus:ring-1 sm:text-sm"
      type="text"
      name="email"
      value={form?.email ?? ""}
    />
    {#if displayError("email")}
      <div class="error_message">
        <p class="form_error">⚠️ Enter email</p>
      </div>
    {/if}
  </label>

  <label for="password" class="passwordField">
    <span class="password_span_text">Password:</span>
    <input
      class="rounded-md {'border-red-900'} text-slate-400 block bg-white w-full py-2 focus:outline-none focus:border-cyan-900 focus:ring-cyan-900 focus:ring-1 sm:text-sm"
      type={$booleanStore.IS_PASSWORD_VISIBLE ? "text" : "password"}
      name="password"
      value={form?.password ?? ""}
    />

    {#if $booleanStore.IS_PASSWORD_VISIBLE}
      <span
        class="togglePasswordDisplayIcon"
        on:keydown={() => "x"}
        on:click={() =>
          customBooleanStoreUpdater(booleanKeys.IS_PASSWORD_VISIBLE)}
      >
        <Icon icon="solar:eye-linear" style="width: 25px; height: 25px;" />
      </span>
    {:else}
      <span
        class="togglePasswordDisplayIcon"
        on:keydown={() => "x"}
        on:click={() =>
          customBooleanStoreUpdater(booleanKeys.IS_PASSWORD_VISIBLE)}
      >
        <Icon icon="clarity:eye-hide-line" style="width: 25px; height: 25px;" />
      </span>
    {/if}
    <div class="error_message">
      {#if displayError("password")}
        <div class="error_message">
          <p class="form_error">⚠️ Enter password</p>
        </div>
      {/if}
    </div>
  </label>

  {#if $booleanStore.IS_SIGN_IN_OR_SIGN_UP}
    <button
      type="submit"
      class="form_btn text-white font-bold py-2 px-4 rounded"
      >Sign Up →
    </button>
  {:else}
    <button
      type="submit"
      class="form_btn text-white font-bold py-2 px-4 rounded"
      >Sign In →
    </button>
  {/if}

  <div class="divider">
    <div class="one border-t border-gray-500" />
    <span>OR</span>
    <div class="two border-t border-gray-500" />
  </div>

  <div class="google_OAuth">
    <a
      href="/login/google"
      on:click={() =>
        track("login_start", { method: "google", transport_type: "beacon" })}
      class="font-bold py-2 px-4 rounded focus:outline-none focus:border-green-500 hover:border-green-500 focus:ring-green-500 focus:ring-1"
    >
      <Icon icon="flat-color-icons:google" style="width: 25px; height: 25px;" />
      Continue with Google
    </a>
  </div>

  {#if googleError}
    <p class="google_error" role="alert">{googleError}</p>
  {/if}
</div>

<style lang="scss">
  @import "../../styles/_shared.scss";

  .sign_in_fields {
    display: grid;
    grid-template-columns: 1fr;
    grid-template-rows: auto;
    grid-area: 2/1/6/-1;
    gap: 1em;

    label:nth-child(n) {
      grid-column: 1/-1;
      color: $legacy-grey;

      :is(button) {
        width: 100%;
      }

      .error_message {
        color: $legacy-error;
        font-size: 0.8rem;
        position: absolute;
        right: 0;
        width: 100%;
        @include flex(row, flex-end, null, 0);
      }
    }

    .passwordField {
      position: relative;
    }

    :is(label) {
      height: max-content;
      position: relative;
      margin-bottom: 1em;
      margin-top: 1em;

      :is(input) {
        width: 100%;
        height: 3em;
        color: $legacy-grey;
        padding-left: 1em;
        font-size: 1rem;
        background-color: none;
        border: solid 1px $legacy-grey;
      }

      .email_span_text,
      .password_span_text {
        position: absolute;
        left: 5%;
        top: -25%;
        background-color: white;
        border-radius: $bd-radius;
        padding: 0 0.3em;
        font-size: 0.8rem;
      }
    }

    .form_btn {
      background-color: $legacy-primary-color;
      height: 6vh;
    }

    .togglePasswordDisplayIcon {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      right: 5%;
      transition: all 0.5s ease-in-out;
      cursor: pointer;
      color: $legacy-grey;
    }

    .divider {
      grid-area: 6/1/6/-1;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      grid-template-rows: repeat(2, 10px);
      position: relative;
      justify-content: center;
      align-items: center;
      color: $legacy-grey;

      .one {
        grid-column: 1/1;
      }

      .two {
        grid-column: 3/3;
      }

      :is(span) {
        grid-column: 2/2;
        position: absolute;
        top: -50%;
        left: 50%;
        transform: translateX(-50%) translateY(0%);
      }
    }

    // US-531: the Google failure sentence. Last in the DOM, but the
    // divider and Google button hold fixed rows 6-7, so this auto-placed
    // row lands between "Sign In" and "OR". Scoped red wins over the
    // page's grey `!important` rule.
    .google_error {
      grid-column: 1 / -1;
      width: 100%;
      color: #b91c1c !important;
      font-size: 0.875rem;
      line-height: 1.4;
      margin: 0;
    }

    .google_OAuth {
      grid-area: 7/1/7/-1;

      :is(a) {
        border: solid 2px $legacy-primary-color;
        background-color: $legacy-white;
        color: $legacy-primary-color;
        text-decoration: none;
        display: flex;
        flex-direction: row;
        justify-content: center;
        align-items: center;
        gap: 1em;
        height: 6vh;
        width: 100%;
        transition: all 0.5s ease;
        border-radius: 4px;
        font-weight: bold;

        &:hover {
          color: $legacy-white;
          background-color: $legacy-primary-color;
          border: solid 1px $legacy-white;
        }
      }
    }
  }
</style>
