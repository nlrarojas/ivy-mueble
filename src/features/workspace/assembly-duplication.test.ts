import { describe, expect, it } from "vitest";
import { canFitCutsInInventory, materializeLegacyDuplicateCuts, planCutsInInventory, planDuplicateSheetAssignments } from "./assembly-duplication";
import type { CutPiece, Material } from "./types";

const material: Material = {
  id: "board",
  name: "Melamina",
  type: "Tablero",
  width: 100,
  depth: 100,
  thickness: 18,
  quantity: 2,
  color: "#eeeeee",
};

function cut(id: string, stockUnit?: number): CutPiece {
  return {
    id,
    name: id,
    materialId: material.id,
    width: 90,
    depth: 90,
    thickness: material.thickness,
    color: material.color,
    placed: true,
    stockUnit,
  };
}

describe("canFitCutsInInventory", () => {
  it("uses free stock units without changing existing physical cuts", () => {
    expect(canFitCutsInInventory(material, [cut("existing", 1)], [cut("copy")], { kerf: 3, allowRotation: true })).toBe(true);
    expect(canFitCutsInInventory(material, [cut("existing", 1)], [cut("copy-a"), cut("copy-b")], { kerf: 3, allowRotation: true })).toBe(false);
  });

  it("rejects duplicated cuts that do not fit the inventory dimensions", () => {
    expect(canFitCutsInInventory(
      { ...material, width: 50, depth: 50, quantity: 1 },
      [],
      [cut("copy")],
      { kerf: 3, allowRotation: true },
    )).toBe(false);
  });

  it("assigns duplicate cuts to a free stock unit and records their sheet position", () => {
    const planned = planCutsInInventory(
      material,
      [{ ...cut("existing", 1), cutX: 0, cutY: 0 }],
      [cut("copy")],
      { kerf: 3, allowRotation: true },
    );

    expect(planned).toContainEqual(expect.objectContaining({
      id: "copy",
      stockUnit: 2,
      cutX: 0,
      cutY: 0,
      cutRotated: false,
    }));
  });

  it("uses free area on an already cut sheet before requiring another stock unit", () => {
    const singleBoard = { ...material, quantity: 1 };
    const existingCut = { ...cut("existing", 1), width: 60, depth: 50, cutX: 0, cutY: 0 };
    const addition = { ...cut("copy"), width: 30, depth: 40 };
    const planned = planCutsInInventory(
      singleBoard,
      [existingCut],
      [addition],
      { kerf: 3, allowRotation: true },
    );

    expect(planned).toContainEqual(expect.objectContaining({
      id: "copy",
      stockUnit: 1,
      cutX: 63,
      cutY: 0,
    }));
  });

  it("previews the numbered sheet used for duplicated cuts", () => {
    const existingCut = { ...cut("existing", 1), width: 60, depth: 50, cutX: 0, cutY: 0 };
    const preview = planDuplicateSheetAssignments(
      [material],
      [existingCut],
      [{ sourceMaterialId: "source", materialId: material.id, order: 0, width: 30, depth: 40 }],
      { kerf: 3, allowRotation: true },
    );

    expect(preview).toEqual({
      sheetsBySourceMaterial: { source: [1] },
      unavailableSourceMaterials: [],
    });
  });

  it("reports when duplicated cuts cannot fit on any numbered sheet", () => {
    const fullCut = { ...cut("existing", 1), cutX: 0, cutY: 0 };
    const preview = planDuplicateSheetAssignments(
      [{ ...material, quantity: 1 }],
      [fullCut],
      [{ sourceMaterialId: "source", materialId: material.id, order: 0, width: 30, depth: 40 }],
      { kerf: 3, allowRotation: true },
    );

    expect(preview.unavailableSourceMaterials).toEqual(["source"]);
  });

  it("records rotated placements without changing the piece dimensions", () => {
    const narrowBoard = { ...material, width: 100, depth: 50, quantity: 1 };
    const tallCut = { ...cut("copy"), width: 50, depth: 90 };
    const planned = planCutsInInventory(
      narrowBoard,
      [],
      [tallCut],
      { kerf: 0, allowRotation: true },
    );

    expect(planned).toContainEqual(expect.objectContaining({
      id: "copy",
      width: 50,
      depth: 90,
      stockUnit: 1,
      cutX: 0,
      cutY: 0,
      cutRotated: true,
    }));
  });

  it("restores old duplicate cuts to their material sheets when loading a project", () => {
    const legacyCopy = { ...cut("copy"), name: "Copia de lado", cutNumber: 2 };
    const recovered = materializeLegacyDuplicateCuts(
      [material],
      [legacyCopy],
      { kerf: 3, allowRotation: true },
    );

    expect(recovered).toContainEqual(expect.objectContaining({
      id: "copy",
      stockUnit: 1,
      cutX: 0,
      cutY: 0,
    }));
  });
});
