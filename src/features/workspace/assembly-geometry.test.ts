import { describe, expect, it } from "vitest";
import { Euler, Matrix4, Vector3 } from "three";
import { getBoxSurfaceGap, getCornerAlignment, getPlacedBoxCenter, getPlacedBoxCorners, projectBoxFootprint, type OrientedBox } from "./assembly-geometry";

function box(
  center: [number, number, number],
  rotation = { x: 0, y: 0, z: 0 },
  halfSize: [number, number, number] = [0.5, 0.5, 0.5],
): OrientedBox {
  return {
    center: new Vector3(...center),
    halfSize: new Vector3(...halfSize),
    rotation,
  };
}

describe("assembly box projection", () => {
  it("swaps the top-view dimensions after a quarter turn around the vertical axis", () => {
    const footprint = projectBoxFootprint(1000, 18, 500, { x: 0, y: 90, z: 0 });

    expect(footprint.width).toBeCloseTo(500);
    expect(footprint.depth).toBeCloseTo(1000);
    expect(footprint.height).toBeCloseTo(18);
  });

  it("shows a vertically tilted board by its thickness in the top view", () => {
    const footprint = projectBoxFootprint(1000, 18, 500, { x: 90, y: 0, z: 0 });

    expect(footprint.width).toBeCloseTo(1000);
    expect(footprint.depth).toBeCloseTo(18);
    expect(footprint.height).toBeCloseTo(500);
  });

  it("anchors the rotated footprint at the requested assembly coordinates", () => {
    const placed = getPlacedBoxCenter(0, 0, 1000, 18, 500, { x: 90, y: 0, z: 0 });

    expect(placed.x - placed.footprint.width / 2).toBeCloseTo(0);
    expect(placed.z - placed.footprint.depth / 2).toBeCloseTo(0);
    expect(placed.footprint.width).toBeCloseTo(1000);
    expect(placed.footprint.depth).toBeCloseTo(18);
  });

  it("returns placed corner coordinates in millimeters", () => {
    const corners = getPlacedBoxCorners(
      { x: 10, y: 20, z: 30 },
      { width: 100, depth: 60, thickness: 10 },
    );

    expect(corners[0].toArray()).toEqual([10, 30, 20]);
    expect(corners[7].toArray()).toEqual([110, 40, 80]);
  });

  it("rotates the corner coordinates with the piece", () => {
    const corners = getPlacedBoxCorners(
      { x: 0, y: 0, z: 0, rotation: { x: 0, y: 90, z: 0 } },
      { width: 100, depth: 60, thickness: 10 },
    );

    expect(corners[0].x).toBeCloseTo(0);
    expect(corners[0].y).toBeCloseTo(0);
    expect(corners[0].z).toBeCloseTo(100);
    expect(corners[7].x).toBeCloseTo(60);
    expect(corners[7].y).toBeCloseTo(10);
    expect(corners[7].z).toBeCloseTo(0);
  });

  it("uses the hardware's bottom-anchored origin when rotating its corners", () => {
    const corners = getPlacedBoxCorners(
      { x: 0, y: 0, z: 30, rotation: { x: 90, y: 0, z: 0 } },
      { width: 100, depth: 60, thickness: 10 },
      true,
    );

    expect(corners[0].x).toBeCloseTo(0);
    expect(corners[0].y).toBeCloseTo(60);
    expect(corners[0].z).toBeCloseTo(5);
    expect(corners[7].x).toBeCloseTo(100);
    expect(corners[7].y).toBeCloseTo(0);
    expect(corners[7].z).toBeCloseTo(15);
  });

  it("translates the source piece to join corners without changing its rotation", () => {
    const alignment = getCornerAlignment(
      { x: 0, y: 0, z: 0, rotation: { x: 0, y: 90, z: 0 } },
      { width: 100, depth: 60, thickness: 10 },
      0,
      { x: 100, y: 0, z: 0, rotation: { x: 0, y: 90, z: 0 } },
      { width: 100, depth: 60, thickness: 10 },
      0,
    );

    expect(alignment.position).toEqual({ x: 100, y: 0, z: 0 });
    expect(alignment.distance).toBeCloseTo(100);
  });

  it("keeps the rotated footprint anchored at its saved position for combined angles", () => {
    const position = { x: 275, z: 640 };
    const rotation = { x: 32, y: 47, z: -18 };
    const placed = getPlacedBoxCenter(position.x, position.z, 1000, 18, 500, rotation);
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(
      rotation.x * Math.PI / 180,
      rotation.y * Math.PI / 180,
      rotation.z * Math.PI / 180,
    ));
    const corners = [-500, 500].flatMap(x => [-9, 9].flatMap(y =>
      [-250, 250].map(z => new Vector3(x, y, z).applyMatrix4(matrix)),
    ));

    expect(placed.x + Math.min(...corners.map(point => point.x))).toBeCloseTo(position.x);
    expect(placed.z + Math.min(...corners.map(point => point.z))).toBeCloseTo(position.z);
  });

  it("measures the minimum surface gap between separated boxes", () => {
    const gap = getBoxSurfaceGap(box([0, 0, 0]), box([2, 0, 0]));

    expect(gap.distance).toBeCloseTo(1);
    expect(gap.pointA.distanceTo(gap.pointB)).toBeCloseTo(gap.distance);
  });

  it("returns zero when boxes touch or overlap", () => {
    expect(getBoxSurfaceGap(box([0, 0, 0]), box([1, 0, 0])).distance).toBeCloseTo(0);
    expect(getBoxSurfaceGap(box([0, 0, 0]), box([0.25, 0, 0])).distance).toBe(0);
  });

  it("measures surface gaps for rotated boxes", () => {
    const rotation = { x: 0, y: 90, z: 0 };
    const gap = getBoxSurfaceGap(box([0, 0, 0], rotation, [1, 0.1, 0.5]), box([0, 0, -2.5], rotation, [1, 0.1, 0.5]));

    expect(gap.distance).toBeCloseTo(0.5);
  });

  it("measures gaps along an arbitrarily rotated box axis", () => {
    const rotation = { x: 22, y: 45, z: 11 };
    const offset = new Vector3(3, 0, 0).applyEuler(new Euler(
      rotation.x * Math.PI / 180,
      rotation.y * Math.PI / 180,
      rotation.z * Math.PI / 180,
    ));
    const gap = getBoxSurfaceGap(box([0, 0, 0], rotation, [1, 0.1, 0.5]), box([offset.x, offset.y, offset.z], rotation, [1, 0.1, 0.5]));

    expect(gap.distance).toBeCloseTo(1);
  });

  it("measures the inside face-to-face opening between cabinet side panels", () => {
    const rotation = { x: 0, y: 0, z: 90 };
    const makePanel = (anchorX: number): OrientedBox => {
      const { x, z, footprint } = getPlacedBoxCenter(anchorX, 0, 700, 18, 500, rotation);
      return {
        center: new Vector3(x / 1000, footprint.height / 2000, z / 1000),
        halfSize: new Vector3(700 / 2000, 18 / 2000, 500 / 2000),
        rotation,
      };
    };

    const gap = getBoxSurfaceGap(makePanel(0), makePanel(600));

    expect(gap.distance).toBeCloseTo(0.582);
    expect(gap.pointB.x - gap.pointA.x).toBeCloseTo(gap.distance);
  });
});
