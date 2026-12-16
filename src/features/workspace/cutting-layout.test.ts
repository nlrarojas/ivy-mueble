import { describe, expect, it } from "vitest";
import {
  cutFitsMaterial,
  cutOverlapsExisting,
  getCutRectangle,
  resizeCutDimension,
  getCutKerfGuides,
  nextCutNumber,
  resizeCutRectangle,
  snapCutRectangle,
  snapCutRectangleEdge,
  type CutRectangle,
} from "./cutting-layout";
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

function cut(overrides: Partial<CutPiece> = {}): CutPiece {
  return {
    id: "cut-1",
    name: "Pieza 1",
    materialId: material.id,
    width: 100,
    depth: 50,
    thickness: 18,
    color: material.color,
    placed: true,
    cutNumber: 1,
    stockUnit: 1,
    cutX: 0,
    cutY: 0,
    ...overrides,
  };
}

describe("physical cut layout", () => {
  it("accepts rectangles within the sheet and rejects cuts beyond its edge", () => {
    expect(cutFitsMaterial({ x: 100, y: 50, width: 100, depth: 50 }, material)).toBe(true);
    expect(cutFitsMaterial({ x: 101, y: 50, width: 100, depth: 50 }, material)).toBe(false);
  });

  it("keeps the configured kerf clearance between sequential cuts", () => {
    const candidate: CutRectangle = { x: 102, y: 0, width: 98, depth: 50 };

    expect(cutOverlapsExisting(candidate, [cut()], 3)).toBe(true);
    expect(cutOverlapsExisting({ ...candidate, x: 103 }, [cut()], 3)).toBe(false);
  });

  it("resizes from the selected anchor and clamps to the sheet edge", () => {
    const fromRight = resizeCutDimension(
      { x: 40, y: 10, width: 60, depth: 30 },
      "width",
      90,
      "end",
      { ...material, width: 100 },
    );
    const fromBottom = resizeCutDimension(
      { x: 10, y: 20, width: 30, depth: 60 },
      "depth",
      90,
      "end",
      { ...material, depth: 80 },
    );

    expect(fromRight).toEqual({ x: 10, y: 10, width: 90, depth: 30 });
    expect(fromBottom).toEqual({ x: 10, y: 0, width: 30, depth: 80 });
    expect(cutFitsMaterial(fromRight, { ...material, width: 100 })).toBe(true);
    expect(cutFitsMaterial(fromBottom, { ...material, depth: 80 })).toBe(true);
  });

  it("uses the opposite edge when the preferred direction lacks room", () => {
    const cutNearRightEdge = resizeCutDimension(
      { x: 80, y: 10, width: 20, depth: 30 },
      "width",
      50,
      "start",
      { ...material, width: 100 },
    );
    const cutNearOtherCut = resizeCutDimension(
      { x: 20, y: 10, width: 30, depth: 30 },
      "width",
      40,
      "start",
      material,
      [cut({ cutX: 53, cutY: 10, width: 20, depth: 30 })],
      3,
    );

    expect(cutNearRightEdge).toEqual({ x: 50, y: 10, width: 50, depth: 30 });
    expect(cutNearOtherCut).toEqual({ x: 10, y: 10, width: 40, depth: 30 });
  });

  it("uses the rotated footprint of cuts placed on a sheet", () => {
    const rotated = cut({ width: 40, depth: 80, cutX: 0, cutY: 0, cutRotated: true });

    expect(getCutRectangle(rotated)).toEqual({ x: 0, y: 0, width: 80, depth: 40 });
    expect(cutOverlapsExisting({ x: 70, y: 0, width: 30, depth: 40 }, [rotated], 0)).toBe(true);
    expect(cutOverlapsExisting({ x: 80, y: 0, width: 30, depth: 40 }, [rotated], 0)).toBe(false);
  });

  it("snaps nearby edges to the sheet and existing cut kerf boundaries", () => {
    expect(snapCutRectangle({ x: 8, y: 5, width: 40, depth: 30 }, material, [], 3)).toEqual({
      x: 0, y: 0, width: 40, depth: 30,
    });
    expect(snapCutRectangle({ x: 104, y: 0, width: 40, depth: 40 }, material, [cut()], 3)).toEqual({
      x: 103, y: 0, width: 40, depth: 40,
    });
    expect(snapCutRectangle({ x: 125, y: 20, width: 40, depth: 20 }, material, [cut()], 3)).toMatchObject({
      x: 125, width: 40,
    });
  });

  it("marks the saw kerf between an aligned new cut and an existing piece", () => {
    const guides = getCutKerfGuides({ x: 103, y: 10, width: 40, depth: 30 }, [cut()], 3);

    expect(guides).toEqual([{ x1: 101.5, y1: 10, x2: 101.5, y2: 40, kerf: 3 }]);
    expect(getCutKerfGuides({ x: 108, y: 10, width: 40, depth: 30 }, [cut()], 3)).toEqual([]);
  });

  it("snaps a resized edge to a boundary without moving the opposite edge", () => {
    expect(snapCutRectangleEdge({ x: 104, y: 10, width: 50, depth: 50 }, "left", material, [cut()], 3)).toEqual({
      x: 103, y: 10, width: 51, depth: 50,
    });
    expect(snapCutRectangleEdge({ x: 20, y: 10, width: 80, depth: 50 }, "right", material, [cut()], 3)).toEqual({
      x: 20, y: 10, width: 83, depth: 50,
    });
    expect(snapCutRectangleEdge({ x: 20, y: 55, width: 80, depth: 20 }, "top", material, [cut()], 3)).toEqual({
      x: 20, y: 53, width: 80, depth: 22,
    });
    expect(snapCutRectangleEdge({ x: 20, y: 10, width: 80, depth: 40 }, "bottom", material, [cut()], 3)).toEqual({
      x: 20, y: 10, width: 80, depth: 43,
    });
  });

  it("resizes from all four edges while preserving the opposite edge", () => {
    const rectangle = { x: 20, y: 10, width: 80, depth: 50 };
    const left = resizeCutRectangle(rectangle, "left", 40, material);
    const right = resizeCutRectangle(rectangle, "right", 70, material);
    const top = resizeCutRectangle(rectangle, "top", 20, material);
    const bottom = resizeCutRectangle(rectangle, "bottom", 40, material);

    expect(left).toEqual({ x: 40, y: 10, width: 60, depth: 50 });
    expect(right).toEqual({ x: 20, y: 10, width: 50, depth: 50 });
    expect(top).toEqual({ x: 20, y: 20, width: 80, depth: 40 });
    expect(bottom).toEqual({ x: 20, y: 10, width: 80, depth: 30 });
  });

  it("keeps resized edges within the sheet and the minimum dimension", () => {
    const rectangle = { x: 20, y: 10, width: 80, depth: 50 };

    expect(resizeCutRectangle(rectangle, "left", 500, material)).toEqual({
      x: 90, y: 10, width: 10, depth: 50,
    });
    expect(resizeCutRectangle(rectangle, "right", 500, material)).toEqual({
      x: 20, y: 10, width: 180, depth: 50,
    });
    expect(resizeCutRectangle({ x: 26, y: 17, width: 80, depth: 50 }, "left", -20, material)).toEqual({
      x: 0, y: 17, width: 106, depth: 50,
    });
    expect(resizeCutRectangle({ x: 26, y: 17, width: 80, depth: 50 }, "top", -20, material)).toEqual({
      x: 26, y: 0, width: 80, depth: 67,
    });
  });

  it("assigns the next consecutive number without reusing a removed sequence", () => {
    expect(nextCutNumber([cut(), cut({ id: "cut-4", cutNumber: 4 })])).toBe(5);
  });
});
