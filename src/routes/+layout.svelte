<script lang="ts">
  import "@skeletonlabs/skeleton/styles/skeleton.css";
  import "@skeletonlabs/skeleton/themes/theme-skeleton.css";
  import "../app.postcss";
  import { getFlash } from "sveltekit-flash-message";
  import { page } from "$app/stores";
  // external imports
  import { AppShell } from "@skeletonlabs/skeleton";
  // internal imports
  // US-526: the old Navbar and SidebarNav are deleted; every route renders
  // its own nav now (FreeNav on the public site and the Pro frame).
  import "../style.scss"; // Global styles

  // form data
  export let data;
  export let form;

  export let title = "Fintekkers: Fintech's Infrastructure";

  import { addCollection } from "@iconify/svelte";
  import mdiIcons from "@iconify-json/mdi/icons.json";
  import phIcons from "@iconify-json/ph/icons.json";
  addCollection(mdiIcons);
  addCollection(phIcons);

  // US-531: after every navigation (including first hydration) consume
  // the sign-in success cookie, if the server set one, and send the
  // event once.
  import { afterNavigate } from "$app/navigation";
  import { consumeAuthEvent } from "$lib/analytics";
  afterNavigate(() => consumeAuthEvent());
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<AppShell>
  <slot />
</AppShell>

<style lang="scss">
  @import "../styles/_shared.scss";
</style>
