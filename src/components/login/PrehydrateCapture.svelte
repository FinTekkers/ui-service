<!-- US-526: the capturing half of $lib/prehydrate. This inline script
     sits in <svelte:head>, so it runs before Svelte hydrates and sees
     every keystroke the visitor types while the scripts load. Each one is
     stashed on its input; the form restores it on mount. -->
<svelte:head>
  <script>
    document.addEventListener(
      "input",
      function (e) {
        var t = e.target;
        if (
          t &&
          (t.tagName === "INPUT" || t.tagName === "TEXTAREA") &&
          t.name
        ) {
          t.setAttribute("data-prehydrate", t.value);
        }
      },
      true
    );
  </script>
</svelte:head>
