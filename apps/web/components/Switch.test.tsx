import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Switch } from "./Switch";

function Controlled({ onChange }: { onChange?: (checked: boolean) => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <Switch
      label="Neue Staffel"
      checked={checked}
      onChange={(next) => {
        setChecked(next);
        onChange?.(next);
      }}
    />
  );
}

describe("Switch", () => {
  it("rendert eine native, beschriftete Checkbox mit role=switch", () => {
    render(<Controlled />);
    const input = screen.getByRole("switch", { name: "Neue Staffel" });
    expect(input.tagName).toBe("INPUT");
    expect(input).toHaveAttribute("type", "checkbox");
    expect(input).not.toBeChecked();
  });

  it("ist fokussierbar und schaltet per Tastatur (Leertaste löst click aus) um", () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    const input = screen.getByRole("switch", { name: "Neue Staffel" });
    input.focus();
    expect(input).toHaveFocus();

    // Native Checkboxen lösen bei der Leertaste ein click-Ereignis aus.
    fireEvent.click(input);
    expect(input).toBeChecked();
    expect(onChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(input);
    expect(input).not.toBeChecked();
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("schaltet auch über einen Klick auf die Beschriftung um", () => {
    render(<Controlled />);
    fireEvent.click(screen.getByText("Neue Staffel"));
    expect(screen.getByRole("switch", { name: "Neue Staffel" })).toBeChecked();
  });

  it("lässt sich deaktivieren", () => {
    render(<Switch label="E-Mail" checked onChange={() => {}} disabled />);
    expect(screen.getByRole("switch", { name: "E-Mail" })).toBeDisabled();
  });
});
