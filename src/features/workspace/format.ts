import type { CutPiece, Material, PlacedPiece } from "./types";
import { defaultCuttingPreferences, type CuttingPreferences } from "./cutting-optimizer";
import { getStockUnitStatus } from "./stock-units";

export type PlacedDimensions = {
  name: string;
  width: number;
  depth: number;
  thickness: number;
  color: string;
};

export const formatDimension = (value: number) => value.toLocaleString("es-MX");

export function parseCentimeters(input: string) {
  const normalized = input.trim().replace(",", ".");
  if (!normalized || normalized.endsWith(".")) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function freeMaterialUnits(
  material: Material,
  pieces: CutPiece[],
  preferences: CuttingPreferences = defaultCuttingPreferences,
) {
  return getStockUnitStatus(material, pieces, undefined, preferences).available;
}

export function placedDimensions(item: PlacedPiece, pieces: CutPiece[]): PlacedDimensions | undefined {
  if (item.kind === "cut") {
    const piece = pieces.find(candidate => candidate.id === item.sourceId);
    if (!piece) return undefined;
    return { name: piece.name, width: piece.width, depth: piece.depth, thickness: piece.thickness, color: piece.color };
  }
  if (!item.width || !item.depth || !(item.thickness || item.height)) return undefined;
  return {
    name: item.name ?? "Herraje",
    width: item.width,
    depth: item.depth,
    thickness: item.thickness ?? item.height!,
    color: item.color,
  };
}
