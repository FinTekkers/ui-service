<!-- US-526: the embedded investor page, unchanged, inside the Free
     section's nav and footer. -->
<script lang="ts">
  import PublicShell from "../../components/free/PublicShell.svelte";

  let landingUrl = "https://zingy-cannoli-1eadac.netlify.app/"; // or wherever it's hosted
</script>

<PublicShell current="home">
  <div class="investors">
    <iframe
      src={landingUrl}
      style="width: 100%; height: 100vh; border: none;"
      title="Landing Page"
    />
  </div>
</PublicShell>

<style>
  .investors {
    padding-top: 24px;
  }

  .investors iframe {
    display: block;
    border-radius: 12px;
    background: #ffffff;
  }
</style>
