import { describe, expect, it } from "vitest";
import { snapAssemblyPosition, type AssemblySnapBox } from "./assembly-snapping";

const box = (
  id: string,
  x: number,
  y: number,
  z = 0,
  width = 100,
  depth = 100,
  height = 18,
  groupId?: string,
): AssemblySnapBox => ({
  id, kind: "cut", x, y, z, width, depth, height, groupId,
});

describe("snapAssemblyPosition", () => {
  it("snaps nearby faces flush", () => {
    const boxes = [box("moving", 0, 0), box("fixed", 200, 0)];

    expect(snapAssemblyPosition("moving", { x: 115, y: 0 }, boxes)).toMatchObject({
      x: 100, y: 0, z: 0, snapped: true,
    });
  });

  it("stops a dragged piece before it can cross another piece", () => {
    const boxes = [box("moving", 0, 0), box("fixed", 200, 0)];

    expect(snapAssemblyPosition("moving", { x: 400, y: 0 }, boxes)).toMatchObject({
      x: 100, y: 0, z: 0, blocked: true,
    });
  });

  it("snaps perpendicular pieces together along their vertical faces", () => {
    const boxes = [
      box("shelf", 0, 0, 0, 300, 200, 18),
      box("side", 0, 0, 500, 18, 200, 500),
    ];

    expect(snapAssemblyPosition("shelf", { z: 485 }, boxes)).toMatchObject({
      x: 0, y: 0, z: 482, snapped: true,
    });
  });

  it("does not block or snap parts separated vertically", () => {
    const boxes = [box("moving", 0, 0), box("fixed", 0, 0, 100)];

    expect(snapAssemblyPosition("moving", { x: 20, y: 0 }, boxes)).toMatchObject({
      x: 20, y: 0, z: 0, snapped: false, blocked: false,
    });
  });

  it("moves grouped pieces together without intersecting other pieces", () => {
    const boxes = [
      box("moving", 0, 0, 0, 100, 100, 18, "group"),
      box("member", 0, 120, 0, 100, 100, 18, "group"),
      box("fixed", 200, 0),
    ];

    expect(snapAssemblyPosition("moving", { x: 130, y: 0 }, boxes)).toMatchObject({
      x: 100, y: 0, z: 0, snapped: true,
    });
  });
});
