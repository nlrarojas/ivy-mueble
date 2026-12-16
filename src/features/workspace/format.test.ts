import { describe, expect, it } from "vitest";
import { parseCentimeters } from "./format";

describe("centimeter input parsing", () => {
  it("accepts decimal points and commas", () => {
    expect(parseCentimeters("58.6")).toBe(58.6);
    expect(parseCentimeters("58,6")).toBe(58.6);
  });

  it("keeps empty or incomplete values editable", () => {
    expect(parseCentimeters("")).toBeNull();
    expect(parseCentimeters("58.")).toBeNull();
  });

  it("rejects non-numeric input", () => {
    expect(parseCentimeters("58 cm")).toBeNull();
  });
});
