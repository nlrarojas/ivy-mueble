import { describe, expect, it } from "vitest";
import { movePlacedGroup } from "./assembly-groups";
import type { PlacedPiece } from "./types";

const placed: PlacedPiece[] = [
  { id: "front", kind: "cut", color: "#e7e2d5", x: 200, y: 50, z: 0, groupId: "drawer" },
  { id: "side", kind: "cut", color: "#e7e2d5", x: 0, y: 50, z: 0, groupId: "drawer" },
  { id: "other", kind: "cut", color: "#e7e2d5", x: 500, y: 50, z: 0 },
];

describe("movePlacedGroup", () => {
  it("moves all group members together while preserving their spacing", () => {
    const moved = movePlacedGroup(placed, "front", { x: 300, y: 150 });

    expect(moved.map(item => [item.id, item.x, item.y])).toEqual([
      ["front", 300, 150],
      ["side", 100, 150],
      ["other", 500, 50],
    ]);
  });

  it("keeps every group member within the valid coordinate range", () => {
    const moved = movePlacedGroup(placed, "front", { x: 0 });

    expect(moved.map(item => item.x)).toEqual([200, 0, 500]);
  });
});
