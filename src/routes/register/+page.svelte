<!-- US-526: sign-up in the Free shell, as on /contactus: PublicShell
     around one white card. The POST action, messages and login link are
     exactly as before. The headline is back in normal flow, so "Already
     have an account?" no longer overlaps "Sign Up". -->
<script lang="ts">
  import PublicShell from "../../components/free/PublicShell.svelte";
  import PrehydrateCapture from "../../components/login/PrehydrateCapture.svelte";
  import SignUpForm from "../../components/login/SignUpForm.svelte";
  import { page } from "$app/stores";
  import "$lib/styles/ft-form.css";
  export let data: App.PageData;
  export let form: App.Error;

  $: redirectTo = $page.url.searchParams.get("redirectTo") ?? "";
  $: loginHref = redirectTo
    ? `/login?redirectTo=${encodeURIComponent(redirectTo)}`
    : "/login";
</script>

<PublicShell current="home">
  <PrehydrateCapture />
  <div class="signup ft-form">
    <section class="card form-card" aria-labelledby="signup-title">
      <h1 id="signup-title" class="section-title">Sign Up</h1>
      {#if form?.formError}
        <p class="form-error" role="alert">
          {form.formError.message ?? form.formError}
        </p>
      {/if}
      <form method="POST" action="?/register">
        <SignUpForm {data} {form} />
      </form>
      <p class="switch">
        Already have an account?
        <a href={loginHref}>Sign in</a>
      </p>
    </section>
  </div>
</PublicShell>

<style>
  /* One narrow card under the nav, as on /contactus. */
  .signup {
    max-width: 560px;
    padding-top: 48px;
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
