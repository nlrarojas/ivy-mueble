import type { CutPiece, Material } from "./types";

export type CutRectangle = { x: number; y: number; width: number; depth: number };
export type CutResizeEdge = "left" | "right" | "top" | "bottom";
export type CutKerfGuide = { x1: number; y1: number; x2: number; y2: number; kerf: number };

export function getCutRectangle(piece: CutPiece): CutRectangle | null {
  if (piece.cutX === undefined || piece.cutY === undefined) return null;
  return {
    x: piece.cutX,
    y: piece.cutY,
    width: piece.cutRotated ? piece.depth : piece.width,
    depth: piece.cutRotated ? piece.width : piece.depth,
  };
}

export const minimumCutDimension = 10;
export const cutSnapTolerance = 20;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function resizeCutDimension(
  rectangle: CutRectangle,
  axis: "width" | "depth",
  dimension: number,
  anchor: "start" | "end",
  material: Material,
  existingCuts: CutPiece[] = [],
  kerf = 0,
) {
  const isWidth = axis === "width";
  const position = isWidth ? rectangle.x : rectangle.y;
  const size = isWidth ? rectangle.width : rectangle.depth;
  const materialSize = isWidth ? material.width : material.depth;
  const getAvailable = (direction: "start" | "end") => {
    const fixedEdge = direction === "start" ? position : position + size;
    let available = direction === "start" ? materialSize - fixedEdge : fixedEdge;
    for (const piece of existingCuts) {
      const obstacle = getCutRectangle(piece);
      if (!obstacle) continue;
      const overlapsOtherAxis = isWidth
        ? rectangle.y < obstacle.y + obstacle.depth + kerf && rectangle.y + rectangle.depth + kerf > obstacle.y
        : rectangle.x < obstacle.x + obstacle.width + kerf && rectangle.x + rectangle.width + kerf > obstacle.x;
      if (!overlapsOtherAxis) continue;

      const obstacleStart = isWidth ? obstacle.x : obstacle.y;
      const obstacleEnd = obstacleStart + (isWidth ? obstacle.width : obstacle.depth);
      if (obstacleStart < fixedEdge && obstacleEnd + kerf > fixedEdge) return 0;
      if (direction === "start" && obstacleStart >= fixedEdge) {
        available = Math.min(available, obstacleStart - fixedEdge - kerf);
      } else if (direction === "end" && obstacleEnd <= fixedEdge) {
        available = Math.min(available, fixedEdge - obstacleEnd - kerf);
      }
    }
    return Math.max(0, Math.floor(available));
  };
  const startAvailable = getAvailable("start");
  const endAvailable = getAvailable("end");
  const preferredAvailable = anchor === "start" ? startAvailable : endAvailable;
  const oppositeAvailable = anchor === "start" ? endAvailable : startAvailable;
  const resizeAnchor = preferredAvailable >= dimension
    ? anchor
    : oppositeAvailable >= dimension
      ? anchor === "start" ? "end" : "start"
      : startAvailable >= endAvailable ? "start" : "end";
  const available = resizeAnchor === "start" ? startAvailable : endAvailable;
  const fixedEdge = resizeAnchor === "start" ? position : position + size;
  const nextSize = Math.min(Math.max(minimumCutDimension, dimension), available);
  const nextPosition = resizeAnchor === "start" ? fixedEdge : fixedEdge - nextSize;
  return isWidth
    ? { ...rectangle, x: nextPosition, width: nextSize }
    : { ...rectangle, y: nextPosition, depth: nextSize };
}

function snapOffset(position: number, size: number, targets: number[], tolerance: number, materialSize: number) {
  let closestOffset = 0;
  let closestDistance = tolerance + 1;
  for (const target of targets) {
    for (const edge of [position, position + size]) {
      const offset = target - edge;
      const nextPosition = position + offset;
      const distance = Math.abs(offset);
      if (distance <= tolerance
        && nextPosition >= 0
        && nextPosition + size <= materialSize
        && distance < closestDistance) {
        closestOffset = offset;
        closestDistance = distance;
      }
    }
  }
  return closestDistance > tolerance ? position : Math.round(position + closestOffset);
}

function snapBoundary(value: number, targets: number[], tolerance: number, min: number, max: number) {
  let closest: number | null = null;
  let closestDistance = tolerance + 1;
  for (const target of targets) {
    const distance = Math.abs(value - target);
    if (target >= min && target <= max && distance <= tolerance && distance < closestDistance) {
      closest = target;
      closestDistance = distance;
    }
  }
  return closest === null ? null : clamp(Math.round(closest), min, max);
}

function getCutSnapTargets(material: Material, existingCuts: CutPiece[], kerf: number) {
  const x = [0, material.width];
  const y = [0, material.depth];
  for (const piece of existingCuts) {
    const rectangle = getCutRectangle(piece);
    if (!rectangle) continue;
    x.push(rectangle.x - kerf, rectangle.x + rectangle.width + kerf);
    y.push(rectangle.y - kerf, rectangle.y + rectangle.depth + kerf);
  }
  return { x, y };
}

export function cutFitsMaterial(rectangle: CutRectangle, material: Material) {
  return rectangle.x >= 0
    && rectangle.y >= 0
    && rectangle.width > 0
    && rectangle.depth > 0
    && rectangle.x + rectangle.width <= material.width
    && rectangle.y + rectangle.depth <= material.depth;
}

export function snapCutRectangle(
  rectangle: CutRectangle,
  material: Material,
  existingCuts: CutPiece[],
  kerf: number,
  tolerance = cutSnapTolerance,
) {
  const { x: xTargets, y: yTargets } = getCutSnapTargets(material, existingCuts, kerf);

  return {
    ...rectangle,
    x: snapOffset(rectangle.x, rectangle.width, xTargets, tolerance, material.width),
    y: snapOffset(rectangle.y, rectangle.depth, yTargets, tolerance, material.depth),
  };
}

export function resizeCutRectangle(
  rectangle: CutRectangle,
  edge: CutResizeEdge,
  position: number,
  material: Material,
) {
  if (edge === "left" || edge === "right") {
    if (edge === "left") {
      const right = rectangle.x + rectangle.width;
      const width = Math.min(Math.round(clamp(right - position, minimumCutDimension, right) / 10) * 10, right);
      return { ...rectangle, x: right - width, width };
    }

    const width = Math.round(clamp(position - rectangle.x, minimumCutDimension, material.width - rectangle.x) / 10) * 10;
    return { ...rectangle, width: Math.min(width, material.width - rectangle.x) };
  }

  if (edge === "top") {
    const bottom = rectangle.y + rectangle.depth;
    const depth = Math.min(Math.round(clamp(bottom - position, minimumCutDimension, bottom) / 10) * 10, bottom);
    return { ...rectangle, y: bottom - depth, depth };
  }

  const depth = Math.round(clamp(position - rectangle.y, minimumCutDimension, material.depth - rectangle.y) / 10) * 10;
  return { ...rectangle, depth: Math.min(depth, material.depth - rectangle.y) };
}

export function snapCutRectangleEdge(
  rectangle: CutRectangle,
  edge: CutResizeEdge,
  material: Material,
  existingCuts: CutPiece[],
  kerf: number,
  tolerance = cutSnapTolerance,
) {
  const targets = getCutSnapTargets(material, existingCuts, kerf);
  if (edge === "left") {
    const right = rectangle.x + rectangle.width;
    const left = snapBoundary(rectangle.x, targets.x, tolerance, 0, right - minimumCutDimension);
    return left === null ? rectangle : { ...rectangle, x: left, width: right - left };
  }
  if (edge === "right") {
    const right = snapBoundary(rectangle.x + rectangle.width, targets.x, tolerance, rectangle.x + minimumCutDimension, material.width);
    return right === null ? rectangle : { ...rectangle, width: right - rectangle.x };
  }
  if (edge === "top") {
    const bottom = rectangle.y + rectangle.depth;
    const top = snapBoundary(rectangle.y, targets.y, tolerance, 0, bottom - minimumCutDimension);
    return top === null ? rectangle : { ...rectangle, y: top, depth: bottom - top };
  }
  const bottom = snapBoundary(rectangle.y + rectangle.depth, targets.y, tolerance, rectangle.y + minimumCutDimension, material.depth);
  return bottom === null ? rectangle : { ...rectangle, depth: bottom - rectangle.y };
}

export function cutOverlapsExisting(
  rectangle: CutRectangle,
  existingCuts: CutPiece[],
  kerf: number,
) {
  return existingCuts.some(piece => {
    const existing = getCutRectangle(piece);
    if (!existing) return false;
    return rectangle.x < existing.x + existing.width + kerf
      && rectangle.x + rectangle.width + kerf > existing.x
      && rectangle.y < existing.y + existing.depth + kerf
      && rectangle.y + rectangle.depth + kerf > existing.y;
  });
}

export function getCutKerfGuides(rectangle: CutRectangle, existingCuts: CutPiece[], kerf: number): CutKerfGuide[] {
  if (kerf <= 0) return [];
  const guides: CutKerfGuide[] = [];

  for (const piece of existingCuts) {
    const existing = getCutRectangle(piece);
    if (!existing) continue;
    const horizontalOverlapStart = Math.max(rectangle.y, existing.y);
    const horizontalOverlapEnd = Math.min(rectangle.y + rectangle.depth, existing.y + existing.depth);
    const verticalOverlapStart = Math.max(rectangle.x, existing.x);
    const verticalOverlapEnd = Math.min(rectangle.x + rectangle.width, existing.x + existing.width);

    const rightGap = rectangle.x - (existing.x + existing.width);
    if (horizontalOverlapEnd > horizontalOverlapStart && Math.abs(rightGap - kerf) <= 1) {
      const guideX = existing.x + existing.width + rightGap / 2;
      guides.push({ x1: guideX, y1: horizontalOverlapStart, x2: guideX, y2: horizontalOverlapEnd, kerf });
    }

    const leftGap = existing.x - (rectangle.x + rectangle.width);
    if (horizontalOverlapEnd > horizontalOverlapStart && Math.abs(leftGap - kerf) <= 1) {
      const guideX = rectangle.x + rectangle.width + leftGap / 2;
      guides.push({ x1: guideX, y1: horizontalOverlapStart, x2: guideX, y2: horizontalOverlapEnd, kerf });
    }

    const bottomGap = rectangle.y - (existing.y + existing.depth);
    if (verticalOverlapEnd > verticalOverlapStart && Math.abs(bottomGap - kerf) <= 1) {
      const guideY = existing.y + existing.depth + bottomGap / 2;
      guides.push({ x1: verticalOverlapStart, y1: guideY, x2: verticalOverlapEnd, y2: guideY, kerf });
    }

    const topGap = existing.y - (rectangle.y + rectangle.depth);
    if (verticalOverlapEnd > verticalOverlapStart && Math.abs(topGap - kerf) <= 1) {
      const guideY = rectangle.y + rectangle.depth + topGap / 2;
      guides.push({ x1: verticalOverlapStart, y1: guideY, x2: verticalOverlapEnd, y2: guideY, kerf });
    }
  }

  return guides;
}

export function nextCutNumber(pieces: CutPiece[]) {
  return Math.max(0, ...pieces.map(piece => piece.cutNumber ?? 0)) + 1;
}
