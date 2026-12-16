import type { PlacedPiece } from "./types";

type Position = Partial<Pick<PlacedPiece, "x" | "y" | "z">>;
const axes = ["x", "y", "z"] as const;

export function movePlacedGroup(placed: PlacedPiece[], id: string, position: Position): PlacedPiece[] {
  const target = placed.find(item => item.id === id);
  if (!target) return placed;

  const members = placed.filter(item => target.groupId ? item.groupId === target.groupId : item.id === id);
  const getDelta = (axis: typeof axes[number]) => {
    const next = position[axis];
    const requested = next === undefined ? 0 : next - target[axis];
    const min = Math.min(...members.map(item => item[axis]));
    const max = Math.max(...members.map(item => item[axis]));
    return Math.max(-min, Math.min(100_000 - max, requested));
  };
  const delta = { x: getDelta("x"), y: getDelta("y"), z: getDelta("z") };

  if (axes.every(axis => delta[axis] === 0)) return placed;
  const memberIds = new Set(members.map(item => item.id));
  return placed.map(item => memberIds.has(item.id)
    ? { ...item, x: item.x + delta.x, y: item.y + delta.y, z: item.z + delta.z }
    : item);
}
