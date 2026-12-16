import { describe, expect, it } from "vitest";
import { canPlaceCutOnStockUnit, canTransferCutToStockUnit, getStockUnitStatus } from "./stock-units";
import type { CutPiece, Material } from "./types";

const material: Material = {
  id: "sheet",
  name: "Melamina",
  type: "Tablero",
  width: 200,
  depth: 100,
  thickness: 18,
  quantity: 3,
  color: "#e7e2d5",
};

function cut(id: string, stockUnit?: number): CutPiece {
  return {
    id,
    name: id,
    materialId: material.id,
    width: 50,
    depth: 50,
    thickness: 18,
    color: material.color,
    placed: true,
    ...(stockUnit === undefined ? {} : { stockUnit, cutNumber: 1, cutX: 0, cutY: 0 }),
  };
}

describe("material stock unit accounting", () => {
  it("counts multiple cuts from one physical sheet as a single unit used", () => {
    const status = getStockUnitStatus(material, [cut("a", 1), cut("b", 1)]);

    expect(status.used).toBe(1);
    expect(status.available).toBe(2);
    expect(status.current).toBe(1);
    expect(status.currentAvailable).toBe(false);
  });

  it("reserves estimated stock for older cuts without sheet positions", () => {
    const status = getStockUnitStatus(material, [cut("legacy"), cut("physical", 2)]);

    expect(status.used).toBe(2);
    expect(status.available).toBe(1);
    expect(status.nextAvailable).toBe(3);
    expect(status.currentAvailable).toBe(false);
  });

  it("allows selecting a free unit beyond the first available unit", () => {
    const status = getStockUnitStatus(material, [cut("physical", 2)], 3);

    expect(status.current).toBe(3);
    expect(status.currentAvailable).toBe(true);
  });

  it("allows transferring a cut to free space on another unit, but rejects overlap or the source unit", () => {
    const source = cut("source", 1);
    const destination = cut("destination", 2);
    const pieces = [source, destination];

    expect(canTransferCutToStockUnit(source, material, pieces, 2, 60, 0, 0)).toBe(true);
    expect(canTransferCutToStockUnit(source, material, pieces, 2, 40, 0, 0)).toBe(false);
    expect(canTransferCutToStockUnit(source, material, pieces, 1, 60, 0, 0)).toBe(false);
  });

  it("allows a rotated cut to fit when its original orientation does not", () => {
    const stock = { ...material, width: 240, depth: 180 };
    const source = { ...cut("source", 1), width: 140, depth: 70 };
    const blocker = { ...cut("blocker", 2), width: 150, depth: 80 };
    const pieces = [source, blocker];

    expect(canTransferCutToStockUnit(source, stock, pieces, 2, 150, 0, 0)).toBe(false);
    expect(canTransferCutToStockUnit(
      { ...source, cutRotated: true },
      stock,
      pieces,
      2,
      150,
      0,
      0,
    )).toBe(true);
  });

  it("checks a rotated cut against the other cuts on its current unit", () => {
    const piece = { ...cut("rotated", 1), width: 50, depth: 80, cutX: 0, cutY: 0 };
    const blocker = { ...cut("blocker", 1), width: 50, depth: 50, cutX: 70, cutY: 0 };
    const pieces = [piece, blocker];

    expect(canPlaceCutOnStockUnit(
      { ...piece, cutRotated: true },
      material,
      pieces,
      1,
      0,
      0,
      0,
    )).toBe(false);
    expect(canPlaceCutOnStockUnit(
      { ...piece, cutRotated: true },
      material,
      pieces,
      1,
      0,
      50,
      0,
    )).toBe(true);
  });
});
