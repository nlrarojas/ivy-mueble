import type { CutPiece, Material } from "./types";

export type CuttingPreferences = {
  kerf: number;
  allowRotation: boolean;
};

export const defaultCuttingPreferences: CuttingPreferences = {
  kerf: 3,
  allowRotation: true,
};

export type CutPlacement = {
  piece: CutPiece;
  x: number;
  y: number;
  width: number;
  depth: number;
  rotated: boolean;
};

export type StockLayout = {
  index: number;
  cuts: CutPlacement[];
};

export type CuttingPlan = {
  layouts: StockLayout[];
  unplaced: CutPiece[];
  stockUsed: number;
  stockRemaining: number;
  placedCount: number;
  usedArea: number;
  availableArea: number;
};

type FreeRectangle = {
  x: number;
  y: number;
  width: number;
  depth: number;
};

type LayoutState = {
  freeRectangles: FreeRectangle[];
  cuts: CutPlacement[];
};

type Orientation = {
  width: number;
  depth: number;
  rotated: boolean;
};

type PlacementCandidate = {
  layoutIndex: number;
  freeRectangleIndex: number;
  orientation: Orientation;
  score: number;
};

export function isLinearStock(material: Material) {
  return material.width / material.depth >= 8;
}

function splitFreeRectangles(freeRectangles: FreeRectangle[], placed: FreeRectangle) {
  const result: FreeRectangle[] = [];
  for (const free of freeRectangles) {
    const freeRight = free.x + free.width;
    const freeBottom = free.y + free.depth;
    const placedRight = placed.x + placed.width;
    const placedBottom = placed.y + placed.depth;
    if (placed.x >= freeRight || placedRight <= free.x || placed.y >= freeBottom || placedBottom <= free.y) {
      result.push(free);
      continue;
    }

    if (placed.x > free.x) result.push({ x: free.x, y: free.y, width: placed.x - free.x, depth: free.depth });
    if (placedRight < freeRight) result.push({ x: placedRight, y: free.y, width: freeRight - placedRight, depth: free.depth });
    if (placed.y > free.y) result.push({ x: free.x, y: free.y, width: free.width, depth: placed.y - free.y });
    if (placedBottom < freeBottom) result.push({ x: free.x, y: placedBottom, width: free.width, depth: freeBottom - placedBottom });
  }

  return result.filter((rectangle, index) => !result.some((other, otherIndex) =>
    otherIndex !== index
    && other.x <= rectangle.x
    && other.y <= rectangle.y
    && other.x + other.width >= rectangle.x + rectangle.width
    && other.y + other.depth >= rectangle.y + rectangle.depth
    && (other.x !== rectangle.x
      || other.y !== rectangle.y
      || other.width !== rectangle.width
      || other.depth !== rectangle.depth
      || otherIndex < index),
  ));
}

// shortcut: MaxRects is heuristic, use multi-start search if projects still waste stock.
export function optimizeMaterial(
  material: Material,
  pieces: CutPiece[],
  preferences: CuttingPreferences = defaultCuttingPreferences,
): CuttingPlan {
  const stockWidth = material.width + preferences.kerf;
  const stockDepth = material.depth + preferences.kerf;
  const allowRotation = preferences.allowRotation && !isLinearStock(material);
  const layoutStates: LayoutState[] = [];
  const unplaced: CutPiece[] = [];
  const matchingPieces = pieces
    .filter(piece => piece.materialId === material.id)
    .map((piece, index) => ({ piece, index }))
    .sort((a, b) => b.piece.width * b.piece.depth - a.piece.width * a.piece.depth || a.index - b.index);

  for (const { piece } of matchingPieces) {
    if (piece.thickness > material.thickness) {
      unplaced.push(piece);
      continue;
    }

    const orientations: Orientation[] = [{ width: piece.width, depth: piece.depth, rotated: false }];
    if (allowRotation && piece.width !== piece.depth) {
      orientations.push({ width: piece.depth, depth: piece.width, rotated: true });
    }

    const fittingOrientations = orientations.filter(orientation =>
      orientation.width + preferences.kerf <= stockWidth &&
      orientation.depth + preferences.kerf <= stockDepth,
    );
    if (fittingOrientations.length === 0) {
      unplaced.push(piece);
      continue;
    }

    let best: PlacementCandidate | undefined;
    for (let layoutIndex = 0; layoutIndex < layoutStates.length; layoutIndex += 1) {
      const layout = layoutStates[layoutIndex];
      for (let freeRectangleIndex = 0; freeRectangleIndex < layout.freeRectangles.length; freeRectangleIndex += 1) {
        const free = layout.freeRectangles[freeRectangleIndex];
        for (const orientation of fittingOrientations) {
          const width = orientation.width + preferences.kerf;
          const depth = orientation.depth + preferences.kerf;
          if (width > free.width || depth > free.depth) continue;
          const leftoverWidth = free.width - width;
          const leftoverDepth = free.depth - depth;
          const score = Math.min(leftoverWidth, leftoverDepth) * (stockWidth + stockDepth + 1)
            + Math.max(leftoverWidth, leftoverDepth);
          if (!best || score < best.score) {
            best = { layoutIndex, freeRectangleIndex, orientation, score };
          }
        }
      }
    }

    if (!best && layoutStates.length < material.quantity) {
      const layoutIndex = layoutStates.length;
      layoutStates.push({
        freeRectangles: [{ x: 0, y: 0, width: stockWidth, depth: stockDepth }],
        cuts: [],
      });
      best = { layoutIndex, freeRectangleIndex: 0, orientation: fittingOrientations[0], score: 0 };
    }

    if (!best) {
      unplaced.push(piece);
      continue;
    }

    const layout = layoutStates[best.layoutIndex];
    const free = layout.freeRectangles[best.freeRectangleIndex];
    const placed = {
      x: free.x,
      y: free.y,
      width: best.orientation.width + preferences.kerf,
      depth: best.orientation.depth + preferences.kerf,
    };

    layout.cuts.push({
      piece,
      x: free.x,
      y: free.y,
      width: best.orientation.width,
      depth: best.orientation.depth,
      rotated: best.orientation.rotated,
    });
    layout.freeRectangles = splitFreeRectangles(layout.freeRectangles, placed);
  }

  const layouts = layoutStates.map((layout, index) => ({ index, cuts: layout.cuts }));
  const usedArea = layouts.reduce(
    (total, layout) => total + layout.cuts.reduce((area, cut) => area + cut.piece.width * cut.piece.depth, 0),
    0,
  );
  const availableArea = layouts.length * material.width * material.depth;

  return {
    layouts,
    unplaced,
    stockUsed: layouts.length,
    stockRemaining: Math.max(0, material.quantity - layouts.length),
    placedCount: layouts.reduce((total, layout) => total + layout.cuts.length, 0),
    usedArea,
    availableArea,
  };
}

export function optimizeMaterialCuts(
  material: Material,
  pieces: CutPiece[],
  preferences: CuttingPreferences = defaultCuttingPreferences,
) {
  const matchingPieces = pieces.filter(piece => piece.materialId === material.id);
  const plan = optimizeMaterial(material, matchingPieces, preferences);
  if (plan.unplaced.length || plan.placedCount !== matchingPieces.length) return null;

  return plan.layouts.flatMap(layout => layout.cuts.map(cut => ({
    ...cut.piece,
    stockUnit: layout.index + 1,
    cutX: cut.x,
    cutY: cut.y,
    cutRotated: cut.rotated,
    cutKerf: preferences.kerf,
  })));
}
