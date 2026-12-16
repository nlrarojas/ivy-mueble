import { isLinearStock, optimizeMaterial, type CuttingPreferences } from "./cutting-optimizer";
import { cutFitsMaterial, cutOverlapsExisting, getCutRectangle } from "./cutting-layout";
import type { CutPiece, Material } from "./types";

function findPlacementOnUsedSheet(
  material: Material,
  existingCuts: CutPiece[],
  addition: CutPiece,
  stockUnit: number,
  preferences: CuttingPreferences,
) {
  const xPositions = new Set([0]);
  const yPositions = new Set([0]);
  for (const piece of existingCuts) {
    const rectangle = getCutRectangle(piece);
    if (!rectangle) continue;
    xPositions.add(Math.ceil(rectangle.x + rectangle.width + preferences.kerf));
    yPositions.add(Math.ceil(rectangle.y + rectangle.depth + preferences.kerf));
  }

  const orientations = [{ width: addition.width, depth: addition.depth, rotated: false }];
  if (preferences.allowRotation && !isLinearStock(material) && addition.width !== addition.depth) {
    orientations.push({ width: addition.depth, depth: addition.width, rotated: true });
  }

  for (const orientation of orientations) {
    for (const y of yPositions) {
      for (const x of xPositions) {
        const rectangle = { x, y, width: orientation.width, depth: orientation.depth };
        if (!cutFitsMaterial(rectangle, material) || cutOverlapsExisting(rectangle, existingCuts, preferences.kerf)) continue;
        return {
          ...addition,
          stockUnit,
          cutX: x,
          cutY: y,
          cutRotated: orientation.rotated,
          cutKerf: preferences.kerf,
        };
      }
    }
  }

  return null;
}

export function canFitCutsInInventory(
  material: Material,
  existingPieces: CutPiece[],
  additions: CutPiece[],
  preferences: CuttingPreferences,
) {
  return planCutsInInventory(material, existingPieces, additions, preferences) !== null;
}

export function planDuplicateSheetAssignments(
  materials: Material[],
  existingPieces: CutPiece[],
  requests: Array<{
    sourceMaterialId: string;
    materialId: string;
    order: number;
    width: number;
    depth: number;
  }>,
  preferences: CuttingPreferences,
) {
  const groupedRequests = new Map<string, typeof requests>();
  for (const request of [...requests].sort((a, b) => a.order - b.order)) {
    const group = groupedRequests.get(request.materialId) ?? [];
    group.push(request);
    groupedRequests.set(request.materialId, group);
  }

  const sheetsBySourceMaterial = new Map<string, Set<number>>();
  const unavailableSourceMaterials = new Set<string>();
  for (const [materialId, materialRequests] of groupedRequests) {
    const material = materials.find(candidate => candidate.id === materialId);
    if (!material) {
      materialRequests.forEach(request => unavailableSourceMaterials.add(request.sourceMaterialId));
      continue;
    }

    const sourceByPreviewId = new Map<string, string>();
    const additions = materialRequests.map((request, index) => {
      const id = `duplicate-preview-${materialId}-${index}`;
      sourceByPreviewId.set(id, request.sourceMaterialId);
      return {
        id,
        name: "Copia",
        materialId,
        width: request.width,
        depth: request.depth,
        thickness: material.thickness,
        color: material.color,
        placed: true,
      };
    });
    const plan = planCutsInInventory(material, existingPieces, additions, preferences);
    if (!plan) {
      materialRequests.forEach(request => unavailableSourceMaterials.add(request.sourceMaterialId));
      continue;
    }

    for (const piece of plan) {
      const sourceMaterialId = sourceByPreviewId.get(piece.id);
      if (!sourceMaterialId || piece.stockUnit === undefined) continue;
      const sheets = sheetsBySourceMaterial.get(sourceMaterialId) ?? new Set<number>();
      sheets.add(piece.stockUnit);
      sheetsBySourceMaterial.set(sourceMaterialId, sheets);
    }
  }

  for (const request of requests) {
    if (!sheetsBySourceMaterial.has(request.sourceMaterialId)) {
      unavailableSourceMaterials.add(request.sourceMaterialId);
    }
  }

  return {
    sheetsBySourceMaterial: Object.fromEntries(
      [...sheetsBySourceMaterial].map(([id, sheets]) => [id, [...sheets].sort((a, b) => a - b)]),
    ) as Record<string, number[]>,
    unavailableSourceMaterials: [...unavailableSourceMaterials],
  };
}

export function planCutsInInventory(
  material: Material,
  existingPieces: CutPiece[],
  additions: CutPiece[],
  preferences: CuttingPreferences,
) {
  const matchingPieces = existingPieces.filter(piece => piece.materialId === material.id);
  const occupiedUnits = new Set<number>();
  for (const piece of matchingPieces) {
    if (piece.stockUnit !== undefined && piece.stockUnit >= 1 && piece.stockUnit <= material.quantity) {
      occupiedUnits.add(piece.stockUnit);
    }
  }
  const placedAdditions = new Map<string, CutPiece>();
  const remainingAdditions = [...additions].sort((a, b) => b.width * b.depth - a.width * a.depth);

  for (const stockUnit of [...occupiedUnits].sort((a, b) => a - b)) {
    const unitPieces = matchingPieces.filter(piece => piece.stockUnit === stockUnit);
    if (unitPieces.some(piece => !getCutRectangle(piece))) continue;
    for (let index = 0; index < remainingAdditions.length;) {
      const placement = findPlacementOnUsedSheet(material, unitPieces, remainingAdditions[index], stockUnit, preferences);
      if (!placement) {
        index += 1;
        continue;
      }
      placedAdditions.set(placement.id, placement);
      unitPieces.push(placement);
      remainingAdditions.splice(index, 1);
    }
  }

  const availableStockUnits = Array.from({ length: material.quantity }, (_, index) => index + 1)
    .filter(unit => !occupiedUnits.has(unit));
  const plannedPieces = [
    ...matchingPieces.filter(piece => piece.stockUnit === undefined),
    ...remainingAdditions,
  ];
  const plan = optimizeMaterial(
    { ...material, quantity: availableStockUnits.length },
    plannedPieces,
    preferences,
  );
  const additionIds = new Set(remainingAdditions.map(piece => piece.id));

  if (!plan.unplaced.every(piece => !additionIds.has(piece.id))) return null;

  const plannedOnNewSheets = plan.layouts.flatMap(layout => {
    const stockUnit = availableStockUnits[layout.index];
    if (stockUnit === undefined) return [];
    return layout.cuts.map(cut => ({
      ...cut.piece,
      stockUnit,
      cutX: cut.x,
      cutY: cut.y,
      cutRotated: cut.rotated,
      cutKerf: preferences.kerf,
    }));
  });
  return [...placedAdditions.values(), ...plannedOnNewSheets];
}

export function materializeLegacyDuplicateCuts(
  materials: Material[],
  pieces: CutPiece[],
  preferences: CuttingPreferences,
) {
  const updatedPieces = new Map<string, CutPiece>();

  for (const material of materials) {
    const additions = pieces.filter(piece =>
      piece.materialId === material.id
      && piece.cutNumber !== undefined
      && piece.name.startsWith("Copia de ")
      && (piece.stockUnit === undefined || piece.cutX === undefined || piece.cutY === undefined),
    );
    if (additions.length === 0) continue;

    const additionIds = new Set(additions.map(piece => piece.id));
    const planned = planCutsInInventory(
      material,
      pieces.filter(piece => !additionIds.has(piece.id)),
      additions,
      preferences,
    );
    if (!planned) return null;
    for (const piece of planned) updatedPieces.set(piece.id, piece);
  }

  if (updatedPieces.size === 0) return pieces;
  return pieces.map(piece => updatedPieces.get(piece.id) ?? piece);
}
