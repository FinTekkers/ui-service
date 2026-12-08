/**
 * US-382 guardrail 3: /free/btc-vs-spy's two-handle date-range slider,
 * rendered on its own. Each handle is a labelled native range input that
 * names its date, never crosses the other handle, and reports a "change"
 * only when it settles.
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, test, vi } from "vitest";
import DateRangeSlider from "../components/free/btc/DateRangeSlider.svelte";

const DATES = [
  "2016-12-01",
  "2016-12-02",
  "2016-12-05",
  "2016-12-06",
  "2016-12-07",
  "2016-12-08",
];

function renderSlider(fromIndex = 1, toIndex = 4) {
  const onChange = vi.fn();
  const { component } = render(DateRangeSlider, {
    props: { dates: DATES, fromIndex, toIndex },
  });
  component.$on("change", (e: CustomEvent) => onChange(e.detail));
  return {
    onChange,
    start: screen.getByRole("slider", { name: "Start date" }),
    end: screen.getByRole("slider", { name: "End date" }),
  };
}

describe("DateRangeSlider", () => {
  test("two labelled handles on the full history, each naming its date", () => {
    const { start, end } = renderSlider();
    for (const handle of [start, end]) {
      expect(handle).toHaveAttribute("type", "range");
      expect(handle).toHaveAttribute("min", "0");
      expect(handle).toHaveAttribute("max", String(DATES.length - 1));
    }
    expect(start).toHaveValue("1");
    expect(end).toHaveValue("4");
    expect(start).toHaveAttribute("aria-valuetext", "Dec 2, 2016");
    expect(end).toHaveAttribute("aria-valuetext", "Dec 7, 2016");
    expect(screen.getByText("Dec 1, 2016")).toBeInTheDocument();
    expect(screen.getByText("Dec 8, 2016")).toBeInTheDocument();
  });

  test("an input that would cross is clamped one date short of the other handle", async () => {
    const { start, end, onChange } = renderSlider();
    await fireEvent.input(start, { target: { value: "5" } });
    expect(start).toHaveValue("3");
    expect(start).toHaveAttribute("aria-valuetext", "Dec 6, 2016");
    await fireEvent.input(end, { target: { value: "0" } });
    expect(end).toHaveValue("4");
    // Dragging reports nothing; settling reports both handles.
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.change(start);
    expect(onChange).toHaveBeenCalledWith({ fromIndex: 3, toIndex: 4 });
  });

  test("the readout follows a drag before it settles", async () => {
    const { start } = renderSlider();
    expect(screen.getByText("Dec 2, 2016 – Dec 7, 2016")).toBeInTheDocument();
    await fireEvent.input(start, { target: { value: "2" } });
    expect(screen.getByText("Dec 5, 2016 – Dec 7, 2016")).toBeInTheDocument();
  });

  test("Page Up/Down jump a month and still stop at the other handle and the ends", async () => {
    const { start, end, onChange } = renderSlider();
    await fireEvent.keyDown(start, { key: "PageUp" });
    expect(start).toHaveValue("3");
    expect(onChange).toHaveBeenLastCalledWith({ fromIndex: 3, toIndex: 4 });
    await fireEvent.keyDown(end, { key: "PageUp" });
    expect(end).toHaveValue("5");
    await fireEvent.keyDown(start, { key: "PageDown" });
    expect(start).toHaveValue("0");
    expect(onChange).toHaveBeenLastCalledWith({ fromIndex: 0, toIndex: 5 });
  });
});
