import { describe, expect, it } from "vitest";
import { addMaterialToInventory, mergeIdenticalMaterials } from "./material-inventory";
import type { FurnitureDocument, Material } from "./types";

const material: Material = {
  id: "melamine-a",
  name: "Melamina blanca",
  type: "Tablero",
  width: 2440,
  depth: 1830,
  thickness: 18,
  quantity: 2,
  color: "#e7e2d5",
};

function furniture(id: string, materialId: string, stockUnit: number): FurnitureDocument {
  return {
    id,
    name: id,
    pieces: [{
      id: `cut-${id}`,
      name: "Costado",
      materialId,
      width: 600,
      depth: 400,
      thickness: 18,
      color: material.color,
      placed: true,
      cutNumber: 1,
      stockUnit,
      cutX: 0,
      cutY: 0,
    }],
    placed: [],
    assemblyArea: { width: 3000, depth: 2000 },
  };
}

describe("material inventory grouping", () => {
  it("adds matching stock to the existing material", () => {
    const addition = { ...material, id: "new-stock", name: " MELAMINA BLANCA ", quantity: 3 };

    expect(addMaterialToInventory([material], addition)).toEqual([{ ...material, quantity: 5 }]);
  });

  it("merges identical stock and preserves cuts with distinct sheet numbers", () => {
    const duplicate = {
      ...material,
      id: "melamine-b",
      name: " melamina BLANCA ",
      quantity: 3,
    };
    const result = mergeIdenticalMaterials(
      [material, duplicate],
      [furniture("cabinet", material.id, 1), furniture("desk", duplicate.id, 1)],
    );

    expect(result.materials).toEqual([{ ...material, quantity: 5 }]);
    expect(result.furniture.map(item => item.pieces[0])).toMatchObject([
      { materialId: material.id, stockUnit: 1 },
      { materialId: material.id, stockUnit: 3 },
    ]);
  });

  it("keeps materials separate when dimensions or type differ", () => {
    const differentThickness = { ...material, id: "melamine-19", thickness: 19 };
    const result = mergeIdenticalMaterials([material, differentThickness], []);

    expect(result.materials).toHaveLength(2);
  });
});
