<!-- US-526: sign-in in the Free shell, as on /contactus: PublicShell
     around one white card. The POST action, messages, register link,
     Google button and US-531 analytics are exactly as before. The card
     stacks in normal flow, so "Don't have an account?" no longer sits
     squeezed beside the heading. -->
<script lang="ts">
  import PublicShell from "../../components/free/PublicShell.svelte";
  import PrehydrateCapture from "../../components/login/PrehydrateCapture.svelte";
  import SignInForm from "../../components/login/SignInForm.svelte";
  import { enhance } from "$app/forms";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import {
    googleFailureSentence,
    track,
    type LoginFailReason,
  } from "$lib/analytics";
  import "$lib/styles/ft-form.css";
  export let data: App.PageData;
  export let form: App.Error;

  $: registered = $page.url.searchParams.get("registered") === "true";
  $: redirectTo = $page.url.searchParams.get("redirectTo") ?? "";
  $: registerHref = redirectTo
    ? `/register?redirectTo=${encodeURIComponent(redirectTo)}`
    : "/register";

  // US-531: a failed Google sign-in lands here with `?error=<reason>`.
  // Read once, show the fixed sentence, send one event, strip the param.
  let googleError: string | null = null;
  onMount(() => {
    const reason = $page.url.searchParams.get("error");
    const sentence = googleFailureSentence(reason);
    if (sentence === null || reason === null) return;
    googleError = sentence;
    track("login_failed", {
      method: "google",
      reason: reason as LoginFailReason,
    });
    const url = new URL(window.location.href);
    url.searchParams.delete("error");
    history.replaceState(history.state, "", url);
  });
</script>

<PublicShell current="home">
  <PrehydrateCapture />
  <div class="signin ft-form">
    <section class="card form-card" aria-labelledby="signin-title">
      <h1 id="signin-title" class="section-title">Sign In</h1>
      {#if registered}
        <p class="registered" role="status">
          Account created successfully! Please sign in.
        </p>
      {/if}
      {#if form?.formError}
        <p class="form-error" role="alert">{form.formError.message}</p>
      {/if}
      <form
        method="POST"
        action="?/login"
        use:enhance={() => {
          track("login_start", { method: "password" });
          return async ({ result, update }) => {
            if (
              result.type === "success" &&
              result.data?.loginFailed === "wrong_details"
            ) {
              track("login_failed", {
                method: "password",
                reason: "wrong_details",
              });
            }
            await update();
          };
        }}
      >
        <SignInForm {data} {form} {googleError} />
      </form>
      <p class="switch">
        Don't have an account?
        <a href={registerHref}>Sign up</a>
      </p>
    </section>
  </div>
</PublicShell>

<style>
  /* One narrow card under the nav, as on /contactus. */
  .signin {
    max-width: 560px;
    padding-top: 48px;
  }

  .registered {
    margin: 0;
    padding: 12px 14px;
    border-radius: 8px;
    background: #f0fdf4;
    color: var(--gain);
    font-size: 14px;
    font-weight: 600;
  }

  .switch {
    margin: 0;
    font-size: 15px;
    color: var(--muted);
  }

  .switch a {
    color: var(--accent);
    font-weight: 600;
  }
</style>
