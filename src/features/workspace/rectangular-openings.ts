export type AxisAlignedBounds = {
  min: [number, number, number];
  max: [number, number, number];
  axisAligned: boolean;
};

export type RectangularOpening = {
  normalAxis: 0 | 1 | 2;
  firstAxis: 0 | 1 | 2;
  secondAxis: 0 | 1 | 2;
  normal: number;
  firstMin: number;
  firstMax: number;
  secondMin: number;
  secondMax: number;
};

type ProjectedBounds = {
  minFirst: number;
  maxFirst: number;
  minSecond: number;
  maxSecond: number;
  axisAligned: boolean;
};

type OpeningCandidate = RectangularOpening & {
  normalMin: number;
  normalMax: number;
};

const planes = [
  { normalAxis: 0, firstAxis: 1, secondAxis: 2 },
  { normalAxis: 1, firstAxis: 0, secondAxis: 2 },
  { normalAxis: 2, firstAxis: 0, secondAxis: 1 },
] as const;

function uniqueCoordinates(values: number[]) {
  return [...new Set(values.map(value => Math.round(value)))].sort((a, b) => a - b);
}

function coversSegment(start: number, end: number, intervals: Array<[number, number]>) {
  let coveredUntil = start;
  for (const [intervalStart, intervalEnd] of intervals.sort((a, b) => a[0] - b[0])) {
    if (intervalStart > coveredUntil) return false;
    coveredUntil = Math.max(coveredUntil, intervalEnd);
    if (coveredUntil >= end) return true;
  }
  return false;
}

function hasFourWalls(bounds: ProjectedBounds[], firstMin: number, firstMax: number, secondMin: number, secondMax: number) {
  const aligned = bounds.filter(bound => bound.axisAligned);
  const firstMinIntervals = aligned
    .filter(bound => bound.maxFirst === firstMin)
    .map(bound => [bound.minSecond, bound.maxSecond] as [number, number]);
  const firstMaxIntervals = aligned
    .filter(bound => bound.minFirst === firstMax)
    .map(bound => [bound.minSecond, bound.maxSecond] as [number, number]);
  const secondMinIntervals = aligned
    .filter(bound => bound.maxSecond === secondMin)
    .map(bound => [bound.minFirst, bound.maxFirst] as [number, number]);
  const secondMaxIntervals = aligned
    .filter(bound => bound.minSecond === secondMax)
    .map(bound => [bound.minFirst, bound.maxFirst] as [number, number]);

  return coversSegment(secondMin, secondMax, firstMinIntervals)
    && coversSegment(secondMin, secondMax, firstMaxIntervals)
    && coversSegment(firstMin, firstMax, secondMinIntervals)
    && coversSegment(firstMin, firstMax, secondMaxIntervals);
}

function findOpeningsOnSlice(
  bounds: ProjectedBounds[],
  normalAxis: 0 | 1 | 2,
  firstAxis: 0 | 1 | 2,
  secondAxis: 0 | 1 | 2,
  normal: number,
  normalMin: number,
  normalMax: number,
  openings: OpeningCandidate[],
) {
  const firstCoordinates = uniqueCoordinates(bounds.flatMap(bound => [bound.minFirst, bound.maxFirst]));
  const secondCoordinates = uniqueCoordinates(bounds.flatMap(bound => [bound.minSecond, bound.maxSecond]));
  const firstCellCount = firstCoordinates.length - 1;
  const secondCellCount = secondCoordinates.length - 1;
  if (firstCellCount < 1 || secondCellCount < 1) return;

  const occupied = Array.from({ length: firstCellCount * secondCellCount }, (_, index) => {
    const first = index % firstCellCount;
    const second = Math.floor(index / firstCellCount);
    return bounds.some(bound =>
      bound.minFirst < firstCoordinates[first + 1]
      && bound.maxFirst > firstCoordinates[first]
      && bound.minSecond < secondCoordinates[second + 1]
      && bound.maxSecond > secondCoordinates[second],
    );
  });
  const visited = new Uint8Array(occupied.length);

  for (let index = 0; index < occupied.length; index += 1) {
    if (occupied[index] || visited[index]) continue;
    const queue = [index];
    visited[index] = 1;
    let minFirstCell = firstCellCount;
    let maxFirstCell = -1;
    let minSecondCell = secondCellCount;
    let maxSecondCell = -1;
    let cellCount = 0;

    while (queue.length) {
      const current = queue.pop()!;
      const first = current % firstCellCount;
      const second = Math.floor(current / firstCellCount);
      minFirstCell = Math.min(minFirstCell, first);
      maxFirstCell = Math.max(maxFirstCell, first);
      minSecondCell = Math.min(minSecondCell, second);
      maxSecondCell = Math.max(maxSecondCell, second);
      cellCount += 1;

      for (const neighbor of [
        first > 0 ? current - 1 : -1,
        first + 1 < firstCellCount ? current + 1 : -1,
        second > 0 ? current - firstCellCount : -1,
        second + 1 < secondCellCount ? current + firstCellCount : -1,
      ]) {
        if (neighbor < 0 || occupied[neighbor] || visited[neighbor]) continue;
        visited[neighbor] = 1;
        queue.push(neighbor);
      }
    }

    const rectangleCellCount = (maxFirstCell - minFirstCell + 1) * (maxSecondCell - minSecondCell + 1);
    if (cellCount !== rectangleCellCount) continue;

    const firstMin = firstCoordinates[minFirstCell];
    const firstMax = firstCoordinates[maxFirstCell + 1];
    const secondMin = secondCoordinates[minSecondCell];
    const secondMax = secondCoordinates[maxSecondCell + 1];
    if (firstMax <= firstMin || secondMax <= secondMin
      || !hasFourWalls(bounds, firstMin, firstMax, secondMin, secondMax)) continue;

    openings.push({
      normalAxis,
      firstAxis,
      secondAxis,
      normal,
      firstMin,
      firstMax,
      secondMin,
      secondMax,
      normalMin,
      normalMax,
    });
  }
}

export function findRectangularOpenings(objects: AxisAlignedBounds[]): RectangularOpening[] {
  const candidates: OpeningCandidate[] = [];

  for (const plane of planes) {
    const normalCoordinates = uniqueCoordinates(objects.flatMap(object => [
      object.min[plane.normalAxis],
      object.max[plane.normalAxis],
    ]));

    for (let index = 0; index < normalCoordinates.length - 1; index += 1) {
      const normalMin = normalCoordinates[index];
      const normalMax = normalCoordinates[index + 1];
      if (normalMax <= normalMin) continue;
      const normal = (normalMin + normalMax) / 2;
      const active = objects.filter(object =>
        object.min[plane.normalAxis] < normal && object.max[plane.normalAxis] > normal,
      );
      if (active.length < 4) continue;

      const projected = active.map(object => ({
        minFirst: Math.round(object.min[plane.firstAxis]),
        maxFirst: Math.round(object.max[plane.firstAxis]),
        minSecond: Math.round(object.min[plane.secondAxis]),
        maxSecond: Math.round(object.max[plane.secondAxis]),
        axisAligned: object.axisAligned,
      }));
      findOpeningsOnSlice(
        projected,
        plane.normalAxis,
        plane.firstAxis,
        plane.secondAxis,
        normal,
        normalMin,
        normalMax,
        candidates,
      );
    }
  }

  const groups = new Map<string, OpeningCandidate[]>();
  for (const candidate of candidates) {
    const key = `${candidate.normalAxis}:${candidate.firstMin}:${candidate.firstMax}:${candidate.secondMin}:${candidate.secondMax}`;
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }

  return [...groups.values()].flatMap(group => {
    const intervals = group
      .map(({ normalMin, normalMax }) => ({ normalMin, normalMax }))
      .sort((a, b) => a.normalMin - b.normalMin);
    const merged: Array<{ normalMin: number; normalMax: number }> = [];
    for (const interval of intervals) {
      const current = merged[merged.length - 1];
      if (current && interval.normalMin <= current.normalMax) {
        current.normalMax = Math.max(current.normalMax, interval.normalMax);
      } else {
        merged.push({ ...interval });
      }
    }

    return merged.map(({ normalMax }) => {
      const opening = group[0];
      return {
        normalAxis: opening.normalAxis,
        firstAxis: opening.firstAxis,
        secondAxis: opening.secondAxis,
        normal: normalMax,
        firstMin: opening.firstMin,
        firstMax: opening.firstMax,
        secondMin: opening.secondMin,
        secondMax: opening.secondMax,
      };
    });
  });
}
