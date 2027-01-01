/**
 * US-526: keep text typed before hydration. Svelte sets every input's
 * `value` when it hydrates, wiping anything typed after the HTML arrived
 * but before the scripts ran. PrehydrateCapture (in <svelte:head>, so it
 * runs first) stashes each keystroke in a data-prehydrate attribute; the
 * sign-in forms call this from onMount — after hydration ran — to put the
 * typed text back. Inputs the visitor never touched keep their server
 * value, and failed submits still restore through `form` as before.
 */
export function restorePrehydratedValues(root: HTMLElement): void {
  for (const el of root.querySelectorAll(
    "input[data-prehydrate], textarea[data-prehydrate]"
  )) {
    const typed = el.getAttribute("data-prehydrate");
    if (typed !== null && (el as HTMLInputElement).value !== typed) {
      (el as HTMLInputElement).value = typed;
    }
    el.removeAttribute("data-prehydrate");
  }
}
