import { describe, expect, it } from "vitest";
import { optimizeMaterial, optimizeMaterialCuts } from "./cutting-optimizer";
import type { CutPiece, Material } from "./types";

const material: Material = {
  id: "sheet",
  name: "Melamina",
  type: "Tablero",
  width: 100,
  depth: 100,
  thickness: 18,
  quantity: 2,
  color: "#e7e2d5",
};

function cut(id: string, width: number, depth: number, thickness = 18): CutPiece {
  return { id, name: id, materialId: material.id, width, depth, thickness, color: material.color, placed: false };
}

describe("material cutting optimizer", () => {
  it("packs cuts into the available sheets and reports unused stock", () => {
    const plan = optimizeMaterial(material, [cut("a", 60, 40), cut("b", 40, 60)], { kerf: 0, allowRotation: true });

    expect(plan.layouts).toHaveLength(1);
    expect(plan.placedCount).toBe(2);
    expect(plan.stockRemaining).toBe(1);
    expect(plan.availableArea).toBe(10_000);
  });

  it("uses free gaps beside a large cut instead of opening another sheet", () => {
    const stock = { ...material, quantity: 1 };
    const pieces = [
      cut("small-a", 20, 20),
      cut("small-b", 20, 20),
      cut("large", 70, 90),
    ];

    const plan = optimizeMaterial(stock, pieces, { kerf: 0, allowRotation: true });

    expect(plan.stockUsed).toBe(1);
    expect(plan.placedCount).toBe(3);
    expect(plan.unplaced).toEqual([]);
    expect(plan.layouts[0].cuts).toEqual(expect.arrayContaining([
      expect.objectContaining({ piece: pieces[0] }),
      expect.objectContaining({ piece: pieces[1] }),
      expect.objectContaining({ piece: pieces[2] }),
    ]));
  });

  it("accounts for saw kerf and reports cuts that exceed stock", () => {
    const plan = optimizeMaterial(
      { ...material, width: 100, depth: 50, quantity: 1 },
      [cut("a", 50, 50), cut("b", 50, 50)],
      { kerf: 3, allowRotation: true },
    );

    expect(plan.placedCount).toBe(1);
    expect(plan.unplaced.map(piece => piece.id)).toEqual(["b"]);
    expect(plan.stockRemaining).toBe(0);
  });

  it("rotates sheet cuts only when rotation is enabled", () => {
    const stock = { ...material, width: 100, depth: 60, quantity: 1 };
    const piece = cut("rotated", 50, 90);

    expect(optimizeMaterial(stock, [piece], { kerf: 0, allowRotation: false }).unplaced).toEqual([piece]);
    expect(optimizeMaterial(stock, [piece], { kerf: 0, allowRotation: true }).placedCount).toBe(1);
  });

  it("keeps cuts aligned with the length of linear stock", () => {
    const bar = { ...material, width: 2_000, depth: 30, thickness: 30, quantity: 1 };
    const pieces = [cut("first", 1_000, 30, 30), cut("second", 1_000, 30, 30)];

    const plan = optimizeMaterial(bar, pieces, { kerf: 0, allowRotation: true });

    expect(plan.placedCount).toBe(2);
    expect(plan.layouts[0].cuts.every(cut => !cut.rotated)).toBe(true);
  });

  it("re-packs existing cuts onto fewer sheets without changing their dimensions or count", () => {
    const existing = [
      { ...cut("a", 60, 40), cutNumber: 1, stockUnit: 2, cutX: 20, cutY: 30, cutKerf: 3 },
      { ...cut("b", 40, 60), cutNumber: 2, stockUnit: 2, cutX: 0, cutY: 50, cutKerf: 3 },
    ];
    const optimized = optimizeMaterialCuts(material, existing, { kerf: 0, allowRotation: true });

    expect(optimized).toHaveLength(2);
    expect(new Set(optimized?.map(piece => piece.stockUnit))).toEqual(new Set([1]));
    expect(optimized).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "a", width: 60, depth: 40, cutNumber: 1 }),
      expect.objectContaining({ id: "b", width: 40, depth: 60, cutNumber: 2 }),
    ]));
    expect(existing.map(piece => piece.stockUnit)).toEqual([2, 2]);
  });

  it("does not return a partial layout when the registered inventory cannot fit every cut", () => {
    const insufficientStock = { ...material, width: 100, depth: 50, quantity: 1 };
    const existing = [cut("a", 50, 50), cut("b", 50, 50)];

    expect(optimizeMaterialCuts(insufficientStock, existing, { kerf: 3, allowRotation: true })).toBeNull();
  });
});
