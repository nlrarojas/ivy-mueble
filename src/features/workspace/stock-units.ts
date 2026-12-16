import { optimizeMaterial, type CuttingPreferences, defaultCuttingPreferences } from "./cutting-optimizer";
import { cutFitsMaterial, cutOverlapsExisting, getCutRectangle } from "./cutting-layout";
import type { CutPiece, Material } from "./types";

export type StockUnitStatus = {
  available: number;
  used: number;
  nextAvailable: number | null;
  current: number;
  currentAvailable: boolean;
};

export function getStockUnitStatus(
  material: Material,
  pieces: CutPiece[],
  currentUnit?: number,
  preferences: CuttingPreferences = defaultCuttingPreferences,
): StockUnitStatus {
  const matchingPieces = pieces.filter(piece => piece.materialId === material.id);
  const physicalPieces = matchingPieces.filter(piece => piece.stockUnit !== undefined);
  const legacyPieces = matchingPieces.filter(piece => piece.stockUnit === undefined);
  const estimatedUsed = optimizeMaterial(material, legacyPieces, preferences).stockUsed;
  const usedUnits = new Set<number>();

  for (let unit = 1; unit <= Math.min(material.quantity, estimatedUsed); unit += 1) {
    usedUnits.add(unit);
  }
  for (const piece of physicalPieces) {
    if (piece.stockUnit && piece.stockUnit <= material.quantity) usedUnits.add(piece.stockUnit);
  }

  const nextAvailable = Array.from({ length: material.quantity }, (_, index) => index + 1)
    .find(unit => !usedUnits.has(unit)) ?? null;
  const latestPhysicalUnit = physicalPieces.reduce(
    (latest, piece) => piece.stockUnit && piece.stockUnit <= material.quantity ? Math.max(latest, piece.stockUnit) : latest,
    0,
  );
  const current = currentUnit && currentUnit > 0 && currentUnit <= material.quantity
    ? currentUnit
    : latestPhysicalUnit || nextAvailable || Math.max(1, material.quantity);

  return {
    available: Math.max(0, material.quantity - usedUnits.size),
    used: usedUnits.size,
    nextAvailable,
    current,
    currentAvailable: !usedUnits.has(current),
  };
}

export function getCutsOnStockUnit(pieces: CutPiece[], materialId: string, stockUnit: number) {
  return pieces.filter(piece =>
    piece.materialId === materialId
    && piece.stockUnit === stockUnit
    && piece.cutX !== undefined
    && piece.cutY !== undefined,
  );
}

export function canPlaceCutOnStockUnit(
  piece: CutPiece,
  material: Material,
  pieces: CutPiece[],
  stockUnit: number,
  x: number,
  y: number,
  kerf: number,
) {
  if (piece.materialId !== material.id
    || !Number.isSafeInteger(stockUnit)
    || stockUnit < 1
    || stockUnit > material.quantity
    || !Number.isSafeInteger(x)
    || !Number.isSafeInteger(y)) return false;

  const rectangle = getCutRectangle({ ...piece, stockUnit, cutX: x, cutY: y });
  if (!rectangle || !cutFitsMaterial(rectangle, material)) return false;
  const destinationCuts = getCutsOnStockUnit(pieces, material.id, stockUnit)
    .filter(candidate => candidate.id !== piece.id);
  return !cutOverlapsExisting(rectangle, destinationCuts, kerf);
}

export function canTransferCutToStockUnit(
  piece: CutPiece,
  material: Material,
  pieces: CutPiece[],
  stockUnit: number,
  x: number,
  y: number,
  kerf: number,
) {
  return Number.isSafeInteger(piece.stockUnit)
    && piece.stockUnit !== stockUnit
    && canPlaceCutOnStockUnit(piece, material, pieces, stockUnit, x, y, kerf);
}
