import type { PlacedPiece } from "./types";

export type AssemblySnapBox = Pick<PlacedPiece, "id" | "x" | "y" | "z" | "kind" | "groupId"> & {
  width: number;
  depth: number;
  height: number;
};

export type AssemblyPosition = { x: number; y: number; z: number };
export const assemblySnapDistance = 60;

const axes = ["x", "y", "z"] as const;
const sizeKeys = { x: "width", y: "depth", z: "height" } as const;

function getCoordinate(box: AssemblySnapBox, axis: typeof axes[number]) {
  return box[axis];
}

function getSize(box: AssemblySnapBox, axis: typeof axes[number]) {
  return box[sizeKeys[axis]];
}

function overlaps(first: AssemblyPosition & { width: number; depth: number; height: number }, second: AssemblySnapBox) {
  // shortcut: projected AABBs can over-block angled parts; use OBB SAT if angled assembly needs exact clearance.
  return axes.every(axis => first[axis] < getCoordinate(second, axis) + getSize(second, axis)
    && first[axis] + first[sizeKeys[axis]] > getCoordinate(second, axis));
}

function getMovingBoxes(id: string, boxes: AssemblySnapBox[]) {
  const moving = boxes.find(box => box.id === id);
  if (!moving) return null;
  const members = moving.groupId
    ? boxes.filter(box => box.groupId === moving.groupId)
    : [moving];
  return {
    moving,
    members,
    collisionMembers: members.filter(box => box.kind === "cut"),
    peers: boxes.filter(box => box.kind === "cut" && !members.some(member => member.id === box.id)),
  };
}

export function hasAssemblyCollision(id: string, boxes: AssemblySnapBox[]) {
  const group = getMovingBoxes(id, boxes);
  if (!group || group.moving.kind !== "cut") return false;
  return group.collisionMembers.some(member => group.peers.some(peer => overlaps(member, peer)));
}

function getFirstCollisionFraction(
  member: AssemblySnapBox,
  peer: AssemblySnapBox,
  delta: AssemblyPosition,
) {
  if (overlaps(member, peer)) return null;

  let entry = -Infinity;
  let exit = Infinity;
  for (const axis of axes) {
    const centerDistance = getCoordinate(member, axis) + getSize(member, axis) / 2
      - getCoordinate(peer, axis) - getSize(peer, axis) / 2;
    const radius = Math.max(0, (getSize(member, axis) + getSize(peer, axis)) / 2 - 0.25);
    const velocity = delta[axis];
    if (Math.abs(velocity) < 1e-8) {
      if (Math.abs(centerDistance) >= radius) return null;
      continue;
    }

    const first = (-radius - centerDistance) / velocity;
    const second = (radius - centerDistance) / velocity;
    entry = Math.max(entry, Math.min(first, second));
    exit = Math.min(exit, Math.max(first, second));
    if (entry > exit) return null;
  }

  return exit >= 0 && entry <= 1 ? Math.max(0, entry) : null;
}

export function snapAssemblyPosition(
  id: string,
  position: Partial<AssemblyPosition>,
  boxes: AssemblySnapBox[],
  snapDistance = assemblySnapDistance,
) {
  const group = getMovingBoxes(id, boxes);
  if (!group) return { x: position.x ?? 0, y: position.y ?? 0, z: position.z ?? 0, snapped: false, blocked: false };
  const { moving, collisionMembers, peers } = group;
  const requested = { x: position.x ?? moving.x, y: position.y ?? moving.y, z: position.z ?? moving.z };
  if (collisionMembers.length === 0 || peers.length === 0) {
    return { ...requested, snapped: false, blocked: false };
  }

  const delta = { x: requested.x - moving.x, y: requested.y - moving.y, z: requested.z - moving.z };
  const collisions = collisionMembers.flatMap(member => peers
    .map(peer => getFirstCollisionFraction(member, peer, delta))
    .filter((fraction): fraction is number => fraction !== null));
  const firstCollision = collisions.length > 0 ? Math.min(...collisions) : null;
  const limited = firstCollision !== null && firstCollision < 1
    ? axes.reduce((result, axis) => {
        result[axis] = moving[axis] + delta[axis] * Math.max(0, firstCollision - 0.25 / Math.max(0.25, Math.hypot(delta.x, delta.y, delta.z)));
        return result;
      }, { ...requested } as AssemblyPosition)
    : requested;
  const movement = { x: limited.x - moving.x, y: limited.y - moving.y, z: limited.z - moving.z };
  const candidates = new Map<string, AssemblyPosition>();
  const addCandidate = (candidate: AssemblyPosition) => {
    const bounded = {
      x: Math.max(0, Math.min(100_000, candidate.x)),
      y: Math.max(0, Math.min(100_000, candidate.y)),
      z: Math.max(0, Math.min(100_000, candidate.z)),
    };
    candidates.set(`${bounded.x}:${bounded.y}:${bounded.z}`, bounded);
  };

  for (const member of collisionMembers) {
    const offset = { x: member.x - moving.x, y: member.y - moving.y, z: member.z - moving.z };
    const proposedMember = {
      ...member,
      x: member.x + movement.x,
      y: member.y + movement.y,
      z: member.z + movement.z,
    };

    for (const peer of peers) {
      const gaps = {} as Record<typeof axes[number], number>;
      const edges = {} as Record<typeof axes[number], number[]>;
      const overlapsByAxis = {} as Record<typeof axes[number], boolean>;
      for (const axis of axes) {
        const peerPosition = getCoordinate(peer, axis);
        const memberPosition = getCoordinate(proposedMember, axis);
        const memberSize = getSize(member, axis);
        const peerSize = getSize(peer, axis);
        const boundaryPositions = [peerPosition - memberSize, peerPosition + peerSize];
        gaps[axis] = Math.min(...boundaryPositions.map(boundary => Math.abs(memberPosition - boundary)));
        overlapsByAxis[axis] = memberPosition < peerPosition + peerSize && memberPosition + memberSize > peerPosition;
        edges[axis] = boundaryPositions.map(boundary => boundary - offset[axis]);
      }

      const collides = axes.every(axis => overlapsByAxis[axis]);
      const candidatesByAxis = {} as Record<typeof axes[number], number[]>;
      for (const axis of axes) {
        const otherAxes = axes.filter(other => other !== axis);
        const nearOnOtherAxes = otherAxes.every(other => overlapsByAxis[other] || gaps[other] <= snapDistance);
        candidatesByAxis[axis] = (collides || (gaps[axis] <= snapDistance && nearOnOtherAxes))
          ? edges[axis]
          : [];
      }

      for (let mask = 1; mask < 8; mask += 1) {
        if (axes.some((axis, index) => (mask & (1 << index)) !== 0 && candidatesByAxis[axis].length === 0)) continue;
        for (const x of (mask & 1) ? candidatesByAxis.x : [limited.x]) {
          for (const y of (mask & 2) ? candidatesByAxis.y : [limited.y]) {
            for (const z of (mask & 4) ? candidatesByAxis.z : [limited.z]) {
              addCandidate({ x, y, z });
            }
          }
        }
      }
    }
  }

  const isClear = (candidate: AssemblyPosition) => collisionMembers.every(member => peers.every(peer => {
    return !overlaps({
      ...member,
      x: member.x + candidate.x - moving.x,
      y: member.y + candidate.y - moving.y,
      z: member.z + candidate.z - moving.z,
    }, peer);
  }));
  const validCandidates = [...candidates.values()].filter(isClear);
  if (validCandidates.length > 0) {
    const result = validCandidates.reduce((best, candidate) =>
      Math.hypot(candidate.x - limited.x, candidate.y - limited.y, candidate.z - limited.z)
        < Math.hypot(best.x - limited.x, best.y - limited.y, best.z - limited.z)
        ? candidate
        : best,
    );
    return {
      ...result,
      snapped: Math.hypot(result.x - requested.x, result.y - requested.y, result.z - requested.z) > 0.5,
      blocked: firstCollision !== null && firstCollision < 1,
    };
  }

  return {
    ...limited,
    snapped: false,
    blocked: firstCollision !== null || !isClear(requested),
  };
}
