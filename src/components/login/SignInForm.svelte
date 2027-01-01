<script lang="ts">
  // US-526: the sign-in fields in the Free form look (ft-form.css), as on
  // /contactus. Every name, button label, error text, the password toggle
  // and the Google button keep their meaning; only the styling moved.
  import Icon from "@iconify/svelte";
  import { onMount } from "svelte";
  import { booleanStore, customBooleanStoreUpdater } from "../../store/store";
  import { booleanKeys } from "$lib/Util";
  import { track } from "$lib/analytics";
  import { restorePrehydratedValues } from "$lib/prehydrate";
  import type { formError } from "$lib/types";
  export let data: App.PageData;
  export let form: formError;
  // US-531: fixed sentence for a failed Google sign-in, from the login page.
  export let googleError: string | null = null;

  // Text typed before hydration is restored here (see $lib/prehydrate).
  let root: HTMLElement;
  onMount(() => restorePrehydratedValues(root));

  // Assuming formError is of type FormError
  const displayError = (fieldName: string) => {
    if (form?.formError) {
      const errors: string[] =
        (form.formError as unknown as Record<string, string[]>)[fieldName] ||
        [];
      return errors.length > 0;
    }
    return false;
  };
</script>

<div class="signin-fields" bind:this={root}>
  <div class="field">
    <label for="login-email">Email address</label>
    <input
      id="login-email"
      type="text"
      name="email"
      autocomplete="email"
      value={form?.email ?? ""}
      aria-invalid={displayError("email") ? "true" : undefined}
      aria-describedby={displayError("email")
        ? "login-email-error"
        : undefined}
    />
    {#if displayError("email")}
      <p class="error" id="login-email-error">⚠️ Enter email</p>
    {/if}
  </div>

  <div class="field">
    <label for="login-password">Password</label>
    <div class="password-wrap">
      <input
        id="login-password"
        type={$booleanStore.IS_PASSWORD_VISIBLE ? "text" : "password"}
        name="password"
        autocomplete="current-password"
        value={form?.password ?? ""}
        aria-invalid={displayError("password") ? "true" : undefined}
        aria-describedby={displayError("password")
          ? "login-password-error"
          : undefined}
      />
      <button
        type="button"
        class="toggle"
        aria-label={$booleanStore.IS_PASSWORD_VISIBLE
          ? "Hide password"
          : "Show password"}
        on:click={() =>
          customBooleanStoreUpdater(booleanKeys.IS_PASSWORD_VISIBLE)}
      >
        {#if $booleanStore.IS_PASSWORD_VISIBLE}
          <Icon icon="solar:eye-linear" style="width: 25px; height: 25px;" />
        {:else}
          <Icon
            icon="clarity:eye-hide-line"
            style="width: 25px; height: 25px;"
          />
        {/if}
      </button>
    </div>
    {#if displayError("password")}
      <p class="error" id="login-password-error">⚠️ Enter password</p>
    {/if}
  </div>

  <div class="actions">
    {#if $booleanStore.IS_SIGN_IN_OR_SIGN_UP}
      <button type="submit" class="button primary">Sign Up →</button>
    {:else}
      <button type="submit" class="button primary">Sign In →</button>
    {/if}
  </div>

  <div class="divider" aria-hidden="true"><span>OR</span></div>

  <a
    href="/login/google"
    on:click={() =>
      track("login_start", { method: "google", transport_type: "beacon" })}
    class="button secondary google"
  >
    <Icon icon="flat-color-icons:google" style="width: 25px; height: 25px;" />
    Continue with Google
  </a>

  {#if googleError}
    <p class="error google-error" role="alert">{googleError}</p>
  {/if}
</div>

<style>
  .signin-fields {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .password-wrap {
    position: relative;
  }

  /* The toggle sits inside the password box, clear of the typed text. */
  .password-wrap input {
    padding-right: 52px;
  }

  .toggle {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 6px;
    background: transparent;
    border: none;
    cursor: pointer;
    color: var(--muted);
  }

  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    border-radius: 4px;
  }

  .signin-fields .button {
    width: 100%;
  }

  .divider {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--muted);
    font-size: 14px;
  }

  .divider::before,
  .divider::after {
    content: "";
    flex: 1;
    border-top: 1px solid var(--line);
  }

  .google {
    gap: 12px;
  }

  .google-error {
    margin: 0;
  }
</style>
