import { Euler, Matrix3, Matrix4, Vector3 } from "three";
import { OBB } from "three/examples/jsm/math/OBB.js";

export type RotationDegrees = { x: number; y: number; z: number };
export type PlacedBoxDimensions = { width: number; depth: number; thickness: number };
export type FootprintPoint = { x: number; y: number };
export type OrientedBox = { center: Vector3; halfSize: Vector3; rotation: RotationDegrees };

function boxCorners(box: OBB) {
  const axes = [new Vector3(), new Vector3(), new Vector3()];
  box.rotation.extractBasis(axes[0], axes[1], axes[2]);
  return Array.from({ length: 8 }, (_, index) => box.center.clone()
    .addScaledVector(axes[0], index & 1 ? box.halfSize.x : -box.halfSize.x)
    .addScaledVector(axes[1], index & 2 ? box.halfSize.y : -box.halfSize.y)
    .addScaledVector(axes[2], index & 4 ? box.halfSize.z : -box.halfSize.z));
}

function boxEdges(corners: Vector3[]) {
  const edges: Array<[Vector3, Vector3]> = [];
  for (let index = 0; index < corners.length; index += 1) {
    for (const axis of [1, 2, 4]) {
      if ((index & axis) === 0) edges.push([corners[index], corners[index | axis]]);
    }
  }
  return edges;
}

type Point2D = { x: number; y: number };

function cross2D(origin: Point2D, first: Point2D, second: Point2D) {
  return (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x);
}

function counterClockwise(points: Point2D[]) {
  const area = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0);
  return area < 0 ? [...points].reverse() : points;
}

function intersectConvexPolygons(subjectPoints: Point2D[], clipPoints: Point2D[]) {
  let subject = counterClockwise(subjectPoints);
  const clip = counterClockwise(clipPoints);

  for (let index = 0; index < clip.length && subject.length > 0; index += 1) {
    const start = clip[index];
    const end = clip[(index + 1) % clip.length];
    const input = subject;
    subject = [];
    let previous = input[input.length - 1];

    for (const current of input) {
      const currentInside = cross2D(start, end, current) >= -1e-9;
      const previousInside = cross2D(start, end, previous) >= -1e-9;
      if (currentInside !== previousInside) {
        const edgeX = end.x - start.x;
        const edgeY = end.y - start.y;
        const segmentX = current.x - previous.x;
        const segmentY = current.y - previous.y;
        const denominator = edgeX * segmentY - edgeY * segmentX;
        if (Math.abs(denominator) > 1e-12) {
          const ratio = -((edgeX * (previous.y - start.y)) - (edgeY * (previous.x - start.x))) / denominator;
          subject.push({
            x: previous.x + ratio * segmentX,
            y: previous.y + ratio * segmentY,
          });
        }
      }
      if (currentInside) subject.push(current);
      previous = current;
    }
  }
  return subject;
}

function getBoxFaces(box: OBB) {
  const axes = [new Vector3(), new Vector3(), new Vector3()];
  box.rotation.extractBasis(axes[0], axes[1], axes[2]);
  const halfSizes = [box.halfSize.x, box.halfSize.y, box.halfSize.z];

  return axes.flatMap((normal, faceAxis) => {
    const tangentAxes = axes.filter((_, axis) => axis !== faceAxis);
    return [-1, 1].map(side => {
      const faceNormal = normal.clone().multiplyScalar(side);
      const center = box.center.clone().addScaledVector(faceNormal, halfSizes[faceAxis]);
      const firstOffset = tangentAxes[0].clone().multiplyScalar(halfSizes[axes.indexOf(tangentAxes[0])]);
      const secondOffset = tangentAxes[1].clone().multiplyScalar(halfSizes[axes.indexOf(tangentAxes[1])]);
      const corners = [
        center.clone().sub(firstOffset).sub(secondOffset),
        center.clone().add(firstOffset).sub(secondOffset),
        center.clone().add(firstOffset).add(secondOffset),
        center.clone().sub(firstOffset).add(secondOffset),
      ];
      return { normal: faceNormal, center, corners };
    });
  });
}

function getParallelFaceGap(boxA: OBB, boxB: OBB) {
  let nearest: { distance: number; pointA: Vector3; pointB: Vector3 } | null = null;

  for (const faceA of getBoxFaces(boxA)) {
    const tangentA = faceA.corners[1].clone().sub(faceA.corners[0]).normalize();
    const tangentB = faceA.corners[3].clone().sub(faceA.corners[0]).normalize();
    const project = (point: Vector3): Point2D => ({ x: point.dot(tangentA), y: point.dot(tangentB) });
    const polygonA = faceA.corners.map(project);

    for (const faceB of getBoxFaces(boxB)) {
      if (faceA.normal.dot(faceB.normal) > -1 + 1e-7) continue;
      const distance = faceB.center.clone().sub(faceA.center).dot(faceA.normal);
      if (distance <= 1e-9 || (nearest && distance >= nearest.distance)) continue;

      const overlap = intersectConvexPolygons(polygonA, faceB.corners.map(project));
      if (overlap.length === 0) continue;
      const point = overlap.reduce<Vector3>((sum, corner) => sum.add(new Vector3(
        tangentA.x * corner.x + tangentB.x * corner.y,
        tangentA.y * corner.x + tangentB.y * corner.y,
        tangentA.z * corner.x + tangentB.z * corner.y,
      )), new Vector3()).multiplyScalar(1 / overlap.length)
        .addScaledVector(faceA.normal, faceA.center.dot(faceA.normal));

      nearest = {
        distance,
        pointA: point,
        pointB: point.clone().addScaledVector(faceA.normal, distance),
      };
    }
  }
  return nearest;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function closestPointsOnSegments(startA: Vector3, endA: Vector3, startB: Vector3, endB: Vector3) {
  const directionA = endA.clone().sub(startA);
  const directionB = endB.clone().sub(startB);
  const betweenStarts = startA.clone().sub(startB);
  const lengthA = directionA.lengthSq();
  const lengthB = directionB.lengthSq();
  const projectionB = directionB.dot(betweenStarts);
  let alongA = 0;
  let alongB = 0;

  if (lengthA <= Number.EPSILON && lengthB <= Number.EPSILON) {
    return [startA.clone(), startB.clone()] as const;
  }
  if (lengthA <= Number.EPSILON) {
    alongB = clamp(projectionB / lengthB, 0, 1);
  } else {
    const projectionA = directionA.dot(betweenStarts);
    if (lengthB <= Number.EPSILON) {
      alongA = clamp(-projectionA / lengthA, 0, 1);
    } else {
      const crossProjection = directionA.dot(directionB);
      const denominator = lengthA * lengthB - crossProjection * crossProjection;
      if (denominator > Number.EPSILON) {
        alongA = clamp((crossProjection * projectionB - projectionA * lengthB) / denominator, 0, 1);
      }
      alongB = (crossProjection * alongA + projectionB) / lengthB;
      if (alongB < 0) {
        alongB = 0;
        alongA = clamp(-projectionA / lengthA, 0, 1);
      } else if (alongB > 1) {
        alongB = 1;
        alongA = clamp((crossProjection - projectionA) / lengthA, 0, 1);
      }
    }
  }

  return [
    startA.clone().addScaledVector(directionA, alongA),
    startB.clone().addScaledVector(directionB, alongB),
  ] as const;
}

export function getBoxSurfaceGap(first: OrientedBox, second: OrientedBox) {
  const toObb = (box: OrientedBox) => new OBB(
    box.center,
    box.halfSize,
    new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromEuler(new Euler(
      box.rotation.x * Math.PI / 180,
      box.rotation.y * Math.PI / 180,
      box.rotation.z * Math.PI / 180,
    ))),
  );
  const boxA = toObb(first);
  const boxB = toObb(second);

  if (boxA.intersectsOBB(boxB)) {
    const point = boxA.center.clone().add(boxB.center).multiplyScalar(0.5);
    return { distance: 0, pointA: point, pointB: point.clone() };
  }
  const faceGap = getParallelFaceGap(boxA, boxB);
  if (faceGap) return faceGap;

  let bestDistanceSquared = Infinity;
  let pointA = new Vector3();
  let pointB = new Vector3();
  const consider = (candidateA: Vector3, candidateB: Vector3) => {
    const distanceSquared = candidateA.distanceToSquared(candidateB);
    if (distanceSquared >= bestDistanceSquared) return;
    bestDistanceSquared = distanceSquared;
    pointA = candidateA.clone();
    pointB = candidateB.clone();
  };
  const cornersA = boxCorners(boxA);
  const cornersB = boxCorners(boxB);
  const clampedPoint = new Vector3();

  for (const corner of cornersA) {
    boxB.clampPoint(corner, clampedPoint);
    consider(corner, clampedPoint);
  }
  for (const corner of cornersB) {
    boxA.clampPoint(corner, clampedPoint);
    consider(clampedPoint, corner);
  }
  for (const edgeA of boxEdges(cornersA)) {
    for (const edgeB of boxEdges(cornersB)) {
      const [closestA, closestB] = closestPointsOnSegments(...edgeA, ...edgeB);
      consider(closestA, closestB);
    }
  }

  return { distance: Math.sqrt(bestDistanceSquared), pointA, pointB };
}

function convexHull(points: FootprintPoint[]) {
  const unique = [...new Map(points.map(point => [`${point.x.toFixed(6)}:${point.y.toFixed(6)}`, point])).values()]
    .sort((a, b) => a.x - b.x || a.y - b.y);
  if (unique.length < 3) return unique;

  const cross = (origin: FootprintPoint, a: FootprintPoint, b: FootprintPoint) =>
    (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
  const lower: FootprintPoint[] = [];
  for (const point of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: FootprintPoint[] = [];
  for (const point of unique.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export function projectBoxFootprint(width: number, height: number, depth: number, rotation: RotationDegrees) {
  const radians = Math.PI / 180;
  const matrix = new Matrix4().makeRotationFromEuler(new Euler(
    rotation.x * radians,
    rotation.y * radians,
    rotation.z * radians,
  ));
  const points: FootprintPoint[] = [];
  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (const x of [-width / 2, width / 2]) {
    for (const y of [-height / 2, height / 2]) {
      for (const z of [-depth / 2, depth / 2]) {
        const corner = new Vector3(x, y, z).applyMatrix4(matrix);
        points.push({ x: corner.x, y: corner.z });
        minHeight = Math.min(minHeight, corner.y);
        maxHeight = Math.max(maxHeight, corner.y);
      }
    }
  }

  const footprint = convexHull(points);
  const xs = footprint.map(point => point.x);
  const ys = footprint.map(point => point.y);
  return {
    points: footprint,
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...ys) - Math.min(...ys),
    height: maxHeight - minHeight,
  };
}

export function getPlacedBoxCenter(
  x: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  rotation: RotationDegrees,
) {
  const footprint = projectBoxFootprint(width, height, depth, rotation);
  return {
    x: x + footprint.width / 2,
    z: z + footprint.depth / 2,
    footprint,
  };
}

export function getPlacedBoxCorners(
  item: { x: number; y: number; z: number; rotation?: RotationDegrees },
  dimensions: PlacedBoxDimensions,
  originAtBottom = false,
) {
  const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
  const placed = getPlacedBoxCenter(
    item.x,
    item.y,
    dimensions.width,
    dimensions.thickness,
    dimensions.depth,
    rotation,
  );
  const matrix = new Matrix4().makeRotationFromEuler(new Euler(
    rotation.x * Math.PI / 180,
    rotation.y * Math.PI / 180,
    rotation.z * Math.PI / 180,
  ));
  const center = originAtBottom
    ? new Vector3(placed.x, item.z, placed.z).add(new Vector3(0, dimensions.thickness / 2, 0).applyMatrix4(matrix))
    : new Vector3(placed.x, item.z + placed.footprint.height / 2, placed.z);

  return Array.from({ length: 8 }, (_, index) => center.clone().add(new Vector3(
    index & 1 ? dimensions.width / 2 : -dimensions.width / 2,
    index & 2 ? dimensions.thickness / 2 : -dimensions.thickness / 2,
    index & 4 ? dimensions.depth / 2 : -dimensions.depth / 2,
  ).applyMatrix4(matrix)));
}

export function getCornerAlignment(
  source: { x: number; y: number; z: number; rotation?: RotationDegrees },
  sourceDimensions: PlacedBoxDimensions,
  sourceIndex: number,
  target: { x: number; y: number; z: number; rotation?: RotationDegrees },
  targetDimensions: PlacedBoxDimensions,
  targetIndex: number,
) {
  const delta = getPlacedBoxCorners(target, targetDimensions)[targetIndex]
    .sub(getPlacedBoxCorners(source, sourceDimensions)[sourceIndex]);
  return {
    position: {
      x: source.x + Math.round(delta.x),
      y: source.y + Math.round(delta.z),
      z: source.z + Math.round(delta.y),
    },
    distance: delta.length(),
  };
}
