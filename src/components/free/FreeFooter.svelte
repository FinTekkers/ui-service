<!-- Free data explorer footer, from the DataExplorer.dc.html artboard. -->
<script lang="ts">
  // US-526: the footer shows the current year, not a pinned one.
  const year = new Date().getFullYear();
</script>

<footer class="free-footer">
  <div class="container footer">
    <span>© {year} Fintekkers</span>
    <nav aria-label="Footer">
      <a href="/">Home</a>
      <a href="https://github.com/FinTekkers/ledger-models">GitHub</a>
      <a href="/contactus">Contact</a>
      <a href="/free/request">Request an analysis</a>
    </nav>
  </div>
</footer>

<style>
  .free-footer {
    background: #ffffff;
    border-top: 1px solid var(--line);
  }
  .footer {
    padding-top: 24px;
    padding-bottom: 24px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
    justify-content: space-between;
    font-size: 14px;
    color: var(--muted);
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
  }
  nav a {
    color: var(--ink);
    text-decoration: none;
  }
  nav a:hover {
    color: var(--accent);
    text-decoration: underline;
  }
</style>
