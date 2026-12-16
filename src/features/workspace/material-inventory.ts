import type { FurnitureDocument, Material } from "./types";

function getMaterialKey(material: Material) {
  return JSON.stringify([
    material.name.trim().toLocaleLowerCase("es-MX"),
    material.type,
    material.width,
    material.depth,
    material.thickness,
    material.color.toLocaleLowerCase("es-MX"),
  ]);
}

export function areMaterialsIdentical(first: Material, second: Material) {
  return getMaterialKey(first) === getMaterialKey(second);
}

export function addMaterialToInventory(materials: Material[], addition: Material) {
  const existing = materials.find(material => areMaterialsIdentical(material, addition));
  if (!existing) return [...materials, addition];
  return materials.map(material => material.id === existing.id
    ? { ...material, quantity: material.quantity + addition.quantity }
    : material);
}

export function mergeIdenticalMaterials(materials: Material[], furniture: FurnitureDocument[]) {
  const mergedMaterials: Material[] = [];
  const groups = new Map<string, { material: Material }>();
  const materialIds = new Map<string, { id: string; stockOffset: number }>();

  for (const material of materials) {
    const key = getMaterialKey(material);
    const existing = groups.get(key);
    if (!existing) {
      const merged = { ...material, name: material.name.trim() };
      mergedMaterials.push(merged);
      groups.set(key, { material: merged });
      materialIds.set(material.id, { id: merged.id, stockOffset: 0 });
      continue;
    }

    materialIds.set(material.id, { id: existing.material.id, stockOffset: existing.material.quantity });
    existing.material.quantity += material.quantity;
  }

  const mergedFurniture = furniture.map(item => ({
    ...item,
    pieces: item.pieces.map(piece => {
      const match = materialIds.get(piece.materialId);
      if (!match) return piece;
      return {
        ...piece,
        materialId: match.id,
        ...(piece.stockUnit === undefined ? {} : { stockUnit: piece.stockUnit + match.stockOffset }),
      };
    }),
  }));

  return { materials: mergedMaterials, furniture: mergedFurniture };
}
