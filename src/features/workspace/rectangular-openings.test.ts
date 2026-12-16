import { describe, expect, it } from "vitest";
import { findRectangularOpenings, type AxisAlignedBounds } from "./rectangular-openings";

function box(min: [number, number, number], max: [number, number, number]): AxisAlignedBounds {
  return { min, max, axisAligned: true };
}

describe("rectangular opening detection", () => {
  it("finds one rectangular opening bounded on all four sides", () => {
    const openings = findRectangularOpenings([
      box([0, 0, 0], [10, 100, 100]),
      box([110, 0, 0], [120, 100, 100]),
      box([10, 0, 0], [110, 10, 100]),
      box([10, 90, 0], [110, 100, 100]),
    ]);

    expect(openings).toEqual([{
      normalAxis: 2,
      firstAxis: 0,
      secondAxis: 1,
      normal: 100,
      firstMin: 10,
      firstMax: 110,
      secondMin: 10,
      secondMax: 90,
    }]);
  });

  it("finds multiple openings separated by a shared wall", () => {
    const openings = findRectangularOpenings([
      box([0, 0, 0], [10, 100, 100]),
      box([210, 0, 0], [220, 100, 100]),
      box([105, 10, 0], [115, 90, 100]),
      box([10, 0, 0], [210, 10, 100]),
      box([10, 90, 0], [210, 100, 100]),
    ]);

    expect(openings.filter(opening => opening.normalAxis === 2)).toEqual([
      {
        normalAxis: 2,
        firstAxis: 0,
        secondAxis: 1,
        normal: 100,
        firstMin: 10,
        firstMax: 105,
        secondMin: 10,
        secondMax: 90,
      },
      {
        normalAxis: 2,
        firstAxis: 0,
        secondAxis: 1,
        normal: 100,
        firstMin: 115,
        firstMax: 210,
        secondMin: 10,
        secondMax: 90,
      },
    ]);
  });

  it("keeps openings with the same footprint when they are separated in depth", () => {
    const wallsAtDepth = (minDepth: number, maxDepth: number) => [
      box([0, 0, minDepth], [10, 100, maxDepth]),
      box([110, 0, minDepth], [120, 100, maxDepth]),
      box([10, 0, minDepth], [110, 10, maxDepth]),
      box([10, 90, minDepth], [110, 100, maxDepth]),
    ];
    const openings = findRectangularOpenings([
      ...wallsAtDepth(0, 10),
      ...wallsAtDepth(20, 30),
    ]).filter(opening => opening.normalAxis === 2);

    expect(openings.map(opening => opening.normal)).toEqual([10, 30]);
  });

  it("does not detect an opening when one side is missing", () => {
    const openings = findRectangularOpenings([
      box([0, 0, 0], [10, 100, 100]),
      box([110, 0, 0], [120, 100, 100]),
      box([10, 0, 0], [110, 10, 100]),
    ]);

    expect(openings).toEqual([]);
  });

  it("does not use a tilted object as a wall of an orthogonal opening", () => {
    const openings = findRectangularOpenings([
      box([0, 0, 0], [10, 100, 100]),
      box([110, 0, 0], [120, 100, 100]),
      box([10, 0, 0], [110, 10, 100]),
      { ...box([10, 90, 0], [110, 100, 100]), axisAligned: false },
    ]);

    expect(openings).toEqual([]);
  });
});
