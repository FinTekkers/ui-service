<script lang="ts">
  // US-526: the sign-up fields in the Free form look (ft-form.css), as on
  // /contactus. Every name, button label, error text, the password toggle
  // and the Google button keep their meaning; only the styling moved.
  import Icon from "@iconify/svelte";
  import { onMount } from "svelte";
  import { customBooleanStoreUpdater, booleanStore } from "../../store/store";
  import { booleanKeys } from "$lib/Util";
  import type { formError } from "$lib/types";
  import { track } from "$lib/analytics";
  import { restorePrehydratedValues } from "$lib/prehydrate";

  export let form: formError;
  export let data: App.PageData;

  // Text typed before hydration is restored here (see $lib/prehydrate).
  let root: HTMLElement;
  onMount(() => restorePrehydratedValues(root));

  $: isPasswordVisible = $booleanStore[booleanKeys.IS_PASSWORD_VISIBLE];

  const displayError = (fieldName: string) => {
    if (form?.formError) {
      const errors = Array.from(form.formError);
      return errors.includes(fieldName);
    }
    return false;
  };
</script>

<div class="signup-fields" bind:this={root}>
  <div class="names">
    <div class="field">
      <label for="firstname">First name</label>
      <input
        id="firstname"
        type="text"
        name="firstname"
        autocomplete="given-name"
        value={form?.firstname ?? ""}
        aria-invalid={displayError("firstname") ? "true" : undefined}
        aria-describedby={displayError("firstname")
          ? "firstname-error"
          : undefined}
      />
      {#if displayError("firstname")}
        <p class="error" id="firstname-error">⚠️ Enter firstname</p>
      {/if}
    </div>

    <div class="field">
      <label for="lastname">Last name</label>
      <input
        id="lastname"
        type="text"
        name="lastname"
        autocomplete="family-name"
        value={form?.lastname ?? ""}
        aria-invalid={displayError("lastname") ? "true" : undefined}
        aria-describedby={displayError("lastname")
          ? "lastname-error"
          : undefined}
      />
      {#if displayError("lastname")}
        <p class="error" id="lastname-error">⚠️ Enter lastname</p>
      {/if}
    </div>
  </div>

  <div class="field">
    <label for="email">Email</label>
    <input
      id="email"
      type="email"
      name="email"
      autocomplete="email"
      value={form?.email ?? ""}
      aria-invalid={displayError("email") ? "true" : undefined}
      aria-describedby={displayError("email") ? "email-error" : undefined}
    />
    {#if displayError("email")}
      <p class="error" id="email-error">⚠️ Enter email</p>
    {/if}
  </div>

  <div class="field">
    <label for="password">Password</label>
    <div class="password-wrap">
      <input
        id="password"
        type={isPasswordVisible ? "text" : "password"}
        name="password"
        autocomplete="new-password"
        value={form?.password ?? ""}
        aria-invalid={displayError("password") ? "true" : undefined}
        aria-describedby={displayError("password")
          ? "password-error"
          : undefined}
      />
      <button
        type="button"
        class="toggle"
        aria-label={isPasswordVisible ? "Hide password" : "Show password"}
        on:click={() =>
          customBooleanStoreUpdater(booleanKeys.IS_PASSWORD_VISIBLE)}
      >
        {#if isPasswordVisible}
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
      <p class="error" id="password-error">⚠️ Enter password</p>
    {/if}
  </div>

  <div class="field">
    <label for="confirmpassword">Confirm password</label>
    <input
      id="confirmpassword"
      type={isPasswordVisible ? "text" : "password"}
      name="confirmpassword"
      autocomplete="new-password"
      value={form?.confirmpassword ?? ""}
      aria-invalid={displayError("confirmpassword") ? "true" : undefined}
      aria-describedby={displayError("confirmpassword")
        ? "confirmpassword-error"
        : undefined}
    />
    {#if displayError("confirmpassword")}
      <p class="error" id="confirmpassword-error">⚠️ Password must match</p>
    {/if}
  </div>

  <div class="field">
    <label for="signupcode">Sign-up code</label>
    <input
      id="signupcode"
      type="text"
      name="signupcode"
      placeholder="Enter your sign-up code"
      value=""
      aria-invalid={displayError("signupcode") ? "true" : undefined}
      aria-describedby={displayError("signupcode")
        ? "signupcode-error"
        : undefined}
    />
    {#if displayError("signupcode")}
      <p class="error" id="signupcode-error">Sign-up code is required</p>
    {/if}
  </div>

  <div class="actions">
    <button type="submit" class="button primary">Sign Up →</button>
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
</div>

<style>
  .signup-fields {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .names {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }

  @media (max-width: 560px) {
    .names {
      grid-template-columns: minmax(0, 1fr);
    }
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

  .signup-fields .button {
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
</style>
