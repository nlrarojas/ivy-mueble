"use client";

import { Edges, Grid, Html, Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useLoader, useThree, type ThreeEvent } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import * as THREE from "three";
import { getBoxSurfaceGap, getCornerAlignment, getPlacedBoxCenter, getPlacedBoxCorners, type OrientedBox } from "./assembly-geometry";
import { hasAssemblyCollision, snapAssemblyPosition, type AssemblySnapBox } from "./assembly-snapping";
import { formatDimension } from "./format";
import { findRectangularOpenings } from "./rectangular-openings";
import type { CutPiece, PlacedPiece } from "./types";

type Props = {
  pieces: CutPiece[];
  placed: PlacedPiece[];
  selectedId: string | null;
  groupingSelection: string[];
  onSelect: (id: string | null) => void;
  onToggleGroupingSelection: (id: string) => void;
  onDropPiece: (id: string, x: number, y: number) => void;
  onMovePlaced: (id: string, x: number, y: number, z: number, recordHistory: boolean) => void;
};

type CornerSelection = { itemId: string; index: number };
type CornerMeasurement = { start: CornerSelection; end: CornerSelection };

function getMeasurementBox(item: PlacedPiece, piece: { width: number; depth: number; thickness: number }): OrientedBox {
  const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
  const { x, z, footprint } = getPlacedBoxCenter(
    item.x,
    item.y,
    piece.width,
    piece.thickness,
    piece.depth,
    rotation,
  );
  const centerY = item.kind === "hardware" ? item.z + piece.thickness / 2 : item.z + footprint.height / 2;
  return {
    center: new THREE.Vector3(x / 1000, centerY / 1000, z / 1000),
    halfSize: new THREE.Vector3(piece.width / 2000, piece.thickness / 2000, piece.depth / 2000),
    rotation,
  };
}

function isAxisAlignedRotation(rotation: { x: number; y: number; z: number }) {
  return [rotation.x, rotation.y, rotation.z].every(angle =>
    Math.abs(angle / 90 - Math.round(angle / 90)) < 1e-6,
  );
}

function DistanceMeasurement({ distance, pointA, pointB, zeroDescription, automatic = false }: {
  distance: number;
  pointA: THREE.Vector3;
  pointB: THREE.Vector3;
  zeroDescription?: string;
  automatic?: boolean;
}) {
  const { camera } = useThree();
  const labelRef = useRef<HTMLDivElement>(null);
  const midpoint = pointA.clone().add(pointB).multiplyScalar(0.5);
  const direction = pointB.clone().sub(pointA);
  useFrame(() => {
    if (!labelRef.current) return;
    const projectedA = pointA.clone().project(camera);
    const projectedB = pointB.clone().project(camera);
    let angle = Math.atan2(projectedA.y - projectedB.y, projectedB.x - projectedA.x) * 180 / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    labelRef.current.style.transform = `rotate(${angle}deg)`;
  });
  const viewDirection = new THREE.Vector3();
  camera.getWorldDirection(viewDirection);
  const tick = direction.clone().cross(viewDirection);
  if (tick.lengthSq() < 1e-8) tick.copy(camera.up).cross(direction);
  if (tick.lengthSq() < 1e-8) tick.set(1, 0, 0);
  tick.normalize().multiplyScalar(0.012);

  return (
    <>
      {distance > 0 && (
        <>
          <Line points={[pointA, pointB]} color={automatic ? "#718b77" : "#df7041"} lineWidth={automatic ? 1.25 : 2} />
          <Line points={[pointA.clone().sub(tick), pointA.clone().add(tick)]} color={automatic ? "#718b77" : "#df7041"} lineWidth={automatic ? 1.25 : 2} />
          <Line points={[pointB.clone().sub(tick), pointB.clone().add(tick)]} color={automatic ? "#718b77" : "#df7041"} lineWidth={automatic ? 1.25 : 2} />
        </>
      )}
      <Html position={[midpoint.x, midpoint.y + 0.02, midpoint.z]} center pointerEvents="none" zIndexRange={[999, 0]}>
        <div ref={labelRef} className={`scene-distance-label${automatic ? " automatic" : ""}`} aria-live="polite">
          <strong>{formatDimension(distance * 1000)} mm</strong>
          {distance === 0 && <span>{zeroDescription ?? "En contacto o solapadas"}</span>}
        </div>
      </Html>
    </>
  );
}

function DropTarget({ onDropPiece }: Pick<Props, "onDropPiece">) {
  const { camera, gl } = useThree();

  useEffect(() => {
    const canvas = gl.domElement;
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      const pieceId = event.dataTransfer?.getData("text/plain");
      if (!pieceId) return;

      const bounds = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      const point = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (point) onDropPiece(pieceId, Math.max(0, Math.round(point.x * 1000)), Math.max(0, Math.round(point.z * 1000)));
    };

    canvas.addEventListener("dragover", onDragOver);
    canvas.addEventListener("drop", onDrop);
    return () => {
      canvas.removeEventListener("dragover", onDragOver);
      canvas.removeEventListener("drop", onDrop);
    };
  }, [camera, gl, onDropPiece]);

  return null;
}

function CameraPan({ controlsRef }: {
  controlsRef: { current: ComponentRef<typeof OrbitControls> | null };
}) {
  const { gl } = useThree();
  const altDragRef = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);

  useEffect(() => {
    const canvas = gl.domElement;
    const handleContextMenu = (event: MouseEvent) => event.preventDefault();
    const handleWheel = (event: WheelEvent) => {
      const axis = event.ctrlKey ? "x" : event.shiftKey ? "y" : event.altKey ? "z" : null;
      const controls = controlsRef.current;
      if (!axis || !controls) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? event.deltaY * 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? event.deltaY * gl.domElement.clientHeight
          : event.deltaY;
      const distance = -delta * 0.0004;
      const offset = axis === "x"
        ? new THREE.Vector3(distance, 0, 0)
        : axis === "y"
          ? new THREE.Vector3(0, 0, distance)
          : new THREE.Vector3(0, distance, 0);

      controls.object.position.add(offset);
      controls.target.add(offset);
      controls.update();
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.altKey || event.button !== 0 || event.target !== canvas || !controlsRef.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      altDragRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    const handlePointerMove = (event: PointerEvent) => {
      const drag = altDragRef.current;
      const controls = controlsRef.current;
      if (!drag || drag.pointerId !== event.pointerId || !controls) return;
      event.preventDefault();
      event.stopImmediatePropagation();

      const deltaX = event.clientX - drag.clientX;
      const deltaY = event.clientY - drag.clientY;
      drag.clientX = event.clientX;
      drag.clientY = event.clientY;

      const camera = controls.object;
      const distance = camera.position.distanceTo(controls.target);
      const pixelScale = 2 * distance * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2)) / canvas.clientHeight;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).setY(0);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).setY(0);
      if (right.lengthSq() < 1e-6 || up.lengthSq() < 1e-6) return;
      const offset = right.normalize().multiplyScalar(-deltaX * pixelScale)
        .add(up.normalize().multiplyScalar(deltaY * pixelScale));
      camera.position.add(offset);
      controls.target.add(offset);
      controls.update();
    };
    const handlePointerEnd = (event: PointerEvent) => {
      if (altDragRef.current?.pointerId !== event.pointerId) return;
      event.stopImmediatePropagation();
      altDragRef.current = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };

    canvas.addEventListener("wheel", handleWheel, { capture: true, passive: false });
    canvas.addEventListener("contextmenu", handleContextMenu);
    canvas.addEventListener("pointerdown", handlePointerDown, true);
    canvas.addEventListener("pointermove", handlePointerMove, true);
    canvas.addEventListener("pointerup", handlePointerEnd, true);
    canvas.addEventListener("pointercancel", handlePointerEnd, true);
    canvas.addEventListener("lostpointercapture", handlePointerEnd, true);
    return () => {
      canvas.removeEventListener("wheel", handleWheel, true);
      canvas.removeEventListener("contextmenu", handleContextMenu);
      canvas.removeEventListener("pointerdown", handlePointerDown, true);
      canvas.removeEventListener("pointermove", handlePointerMove, true);
      canvas.removeEventListener("pointerup", handlePointerEnd, true);
      canvas.removeEventListener("pointercancel", handlePointerEnd, true);
      canvas.removeEventListener("lostpointercapture", handlePointerEnd, true);
    };
  }, [controlsRef, gl]);

  return null;
}

function CutNumberMark({ number, width, depth, thickness }: {
  number: number;
  width: number;
  depth: number;
  thickness: number;
}) {
  const textureUrl = useMemo(() => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256"><text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="#30352f" font-family="Arial, sans-serif" font-size="170" font-weight="700">#${number}</text></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }, [number]);
  const texture = useLoader(THREE.TextureLoader, textureUrl);
  const markWidth = Math.min(width * 0.7, depth * 1.3, 0.3);

  return (
    <mesh position={[0, thickness / 2 + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <planeGeometry args={[markWidth, markWidth / 2]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

function ObjectMesh({ item, piece, selected, groupSelected, onSelect, onToggleGroupingSelection, onMovePlaced, onDragStateChange, onMeasureHover, snapBoxes, cornerSelection, cornerMeasureStart, cornerMeasurement, onCornerSelect }: {
  item: PlacedPiece;
  piece: Pick<CutPiece, "width" | "depth" | "thickness" | "color" | "cutNumber"> & { name: string };
  selected: boolean;
  groupSelected: boolean;
  onSelect: (id: string | null) => void;
  onToggleGroupingSelection: (id: string) => void;
  onMovePlaced: Props["onMovePlaced"];
  onDragStateChange: (dragging: boolean) => void;
  onMeasureHover: (id: string | null) => void;
  snapBoxes: AssemblySnapBox[];
  cornerSelection: CornerSelection | null;
  cornerMeasureStart: CornerSelection | null;
  cornerMeasurement: CornerMeasurement | null;
  onCornerSelect: (itemId: string, index: number, measure: boolean) => void;
}) {
  const width = piece.width / 1000;
  const height = piece.thickness / 1000;
  const depth = piece.depth / 1000;
  const hardware = item.kind === "hardware";
  const radius = Math.max(0.002, Math.min(depth, height) * 0.14);
  const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
  const { x: centerX, z: centerZ, footprint } = getPlacedBoxCenter(
    item.x,
    item.y,
    piece.width,
    piece.thickness,
    piece.depth,
    rotation,
  );
  const verticalOffset = hardware ? item.z : item.z + footprint.height / 2;
  const dragPlaneHeight = (verticalOffset + (hardware ? height / 2 : 0)) / 1000;
  const dragPlane = useMemo(
    () => new THREE.Plane(new THREE.Vector3(0, 1, 0), -dragPlaneHeight),
    [dragPlaneHeight],
  );
  const [snapStatus, setSnapStatus] = useState<"aligned" | "blocked" | null>(null);
  const drag = useRef<{
    pointerId: number;
    offsetX: number;
    offsetZ: number;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);

  function startDrag(event: ThreeEvent<PointerEvent>) {
    if (event.button !== 0) return;
    const point = event.ray.intersectPlane(dragPlane, new THREE.Vector3());
    if (!point) return;
    event.stopPropagation();
    setSnapStatus(null);
    drag.current = {
      pointerId: event.pointerId,
      offsetX: centerX / 1000 - point.x,
      offsetZ: centerZ / 1000 - point.z,
      startClientX: event.clientX,
      startClientY: event.clientY,
      moved: false,
    };
    onDragStateChange(true);
    const target = event.target as EventTarget & { setPointerCapture: (pointerId: number) => void };
    target.setPointerCapture(event.pointerId);
    onSelect(item.id);
  }

  function moveDrag(event: ThreeEvent<PointerEvent>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    if (!drag.current.moved && Math.hypot(
      event.clientX - drag.current.startClientX,
      event.clientY - drag.current.startClientY,
    ) < 3) return;
    const recordHistory = !drag.current.moved;
    const point = event.ray.intersectPlane(dragPlane, new THREE.Vector3());
    if (!point) return;
    drag.current.moved = true;
    event.stopPropagation();
    const requested = {
      x: Math.max(0, Math.round((point.x + drag.current.offsetX) * 1000 - footprint.width / 2)),
      y: Math.max(0, Math.round((point.z + drag.current.offsetZ) * 1000 - footprint.depth / 2)),
      z: item.z,
    };
    const snapped = snapAssemblyPosition(item.id, requested, snapBoxes);
    setSnapStatus(snapped.blocked ? "blocked" : snapped.snapped ? "aligned" : null);
    onMovePlaced(
      item.id,
      snapped.x,
      snapped.y,
      snapped.z,
      recordHistory,
    );
  }

  function endDrag(event: ThreeEvent<PointerEvent>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const target = event.target as EventTarget & { releasePointerCapture: (pointerId: number) => void };
    target.releasePointerCapture(event.pointerId);
    drag.current = null;
    onDragStateChange(false);
  }

  function handlePointerMove(event: ThreeEvent<PointerEvent>) {
    moveDrag(event);
    if (!drag.current) onMeasureHover(item.id);
  }

  return (
    <group
      position={[
        centerX / 1000,
        verticalOffset / 1000,
        centerZ / 1000,
      ]}
      rotation={[THREE.MathUtils.degToRad(rotation.x), THREE.MathUtils.degToRad(rotation.y), THREE.MathUtils.degToRad(rotation.z)]}
      onClick={event => {
        event.stopPropagation();
        onSelect(item.id);
        if (event.shiftKey) onToggleGroupingSelection(item.id);
      }}
      onPointerDown={startDrag}
      onPointerOver={() => onMeasureHover(item.id)}
      onPointerMove={handlePointerMove}
      onPointerOut={() => onMeasureHover(null)}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {(selected || cornerSelection || cornerMeasureStart !== null || cornerMeasurement?.start.itemId === item.id || cornerMeasurement?.end.itemId === item.id) && Array.from({ length: 8 }, (_, index) => {
        const isSourceCorner = cornerSelection?.itemId === item.id && cornerSelection.index === index;
        const isMeasuredCorner = (cornerMeasureStart?.itemId === item.id && cornerMeasureStart.index === index)
          || (cornerMeasurement?.start.itemId === item.id && cornerMeasurement.start.index === index)
          || (cornerMeasurement?.end.itemId === item.id && cornerMeasurement.end.index === index);
        const cornerY = hardware
          ? (index & 2 ? height : 0)
          : (index & 2 ? height / 2 : -height / 2);
        const localPosition: [number, number, number] = [
          index & 1 ? width / 2 : -width / 2,
          cornerY,
          index & 4 ? depth / 2 : -depth / 2,
        ];
        return (
          <group key={index} position={localPosition}>
            <mesh
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation();
                onCornerSelect(item.id, index, event.ctrlKey);
              }}
              onContextMenu={event => {
                event.stopPropagation();
                event.nativeEvent.preventDefault();
                onCornerSelect(item.id, index, false);
              }}
            >
              <sphereGeometry args={[0.022, 12, 12]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} depthTest={false} />
            </mesh>
            <mesh raycast={() => null}>
              <sphereGeometry args={[0.012, 10, 10]} />
              <meshBasicMaterial color={isSourceCorner || isMeasuredCorner ? "#df7041" : selected ? "#376d4c" : "#438b9f"} depthTest={false} />
            </mesh>
          </group>
        );
      })}
      {hardware ? (
        <HardwareShape item={item} width={width} depth={depth} height={height} radius={radius} />
      ) : (
        <>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[width, height, depth]} />
            <meshStandardMaterial color={piece.color} roughness={0.82} emissive={selected ? "#376d4c" : "#000000"} emissiveIntensity={selected ? 0.12 : 0} />
            <Edges color={selected ? "#376d4c" : groupSelected ? "#df7041" : "#746e60"} threshold={15} />
          </mesh>
          {piece.cutNumber !== undefined && <CutNumberMark number={piece.cutNumber} width={width} depth={depth} thickness={height} />}
          {selected && (
            <Html position={[0, height / 2 + 0.03, depth * 0.3]} center pointerEvents="none">
              <div className="scene-piece-dimensions">
                <span>Largo: {formatDimension(piece.width)} mm</span>
                <span>Ancho: {formatDimension(piece.depth)} mm</span>
              </div>
            </Html>
          )}
          {selected && snapStatus && (
            <Html position={[-width * 0.25, height / 2 + 0.04, -depth * 0.3]} center pointerEvents="none">
              <div className={`scene-snap-indicator ${snapStatus}`}>
                {snapStatus === "blocked" ? "Tope: pieza protegida" : "Caras alineadas"}
              </div>
            </Html>
          )}
        </>
      )}
      {selected && <mesh position={hardware ? [0, height / 2, 0] : [0, 0, 0]}>
        <boxGeometry args={[width + 0.01, height + 0.01, depth + 0.01]} />
        <meshBasicMaterial color="#376d4c" wireframe transparent opacity={0.7} depthTest={false} />
      </mesh>}
    </group>
  );
}

function HardwareShape({ item, width, depth, height, radius }: {
  item: PlacedPiece;
  width: number;
  depth: number;
  height: number;
  radius: number;
}) {
  const color = item.color;
  const metal = { color, metalness: 0.72, roughness: 0.3 } as const;

  if (item.hardwareKind === "leg") {
    return <group>
      <mesh position={[0, height * 0.48, 0]} castShadow><cylinderGeometry args={[radius * 1.2, radius * 1.6, height * 0.82, 16]} /><meshStandardMaterial {...metal} /></mesh>
      <mesh position={[0, height * 0.08, 0]} castShadow><cylinderGeometry args={[radius * 1.9, radius * 1.9, height * 0.12, 16]} /><meshStandardMaterial {...metal} /></mesh>
    </group>;
  }

  if (item.hardwareKind === "hinge") {
    return <group>
      <mesh position={[-width * 0.23, height * 0.18, 0]} castShadow><boxGeometry args={[width * 0.48, height * 0.16, depth * 0.82]} /><meshStandardMaterial {...metal} /></mesh>
      <mesh position={[width * 0.23, height * 0.18, 0]} castShadow><boxGeometry args={[width * 0.48, height * 0.16, depth * 0.82]} /><meshStandardMaterial {...metal} /></mesh>
      <mesh position={[0, height * 0.54, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[radius, radius, depth * 0.92, 12]} /><meshStandardMaterial {...metal} /></mesh>
    </group>;
  }

  if (item.hardwareKind === "concealedHinge") {
    const cupRadius = Math.min(width * 0.175, depth * 0.48);
    const cupY = height * 0.16;
    const cupFaceZ = depth * 0.42;
    const screwPositions: Array<[number, number, number]> = [
      [-width * 0.37, height * 0.72, depth * 0.07],
      [width * 0.37, height * 0.72, depth * 0.07],
      [-width * 0.37, height * 0.12, depth * 0.07],
      [width * 0.37, height * 0.12, depth * 0.07],
      [0, height * 0.91, depth * 0.21],
      [0, height * 0.79, depth * 0.21],
    ];
    const slotPositions: Array<[number, number]> = [
      [-width * 0.37, height * 0.84],
      [width * 0.37, height * 0.84],
    ];
    return <group>
      <mesh position={[0, height * 0.12, 0]} castShadow>
        <boxGeometry args={[width * 0.94, height * 0.2, depth * 0.14]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0, height * 0.16, depth * 0.17]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[cupRadius, cupRadius, depth * 0.42, 32]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0, cupY, cupFaceZ]}>
        <torusGeometry args={[cupRadius * 0.82, cupRadius * 0.12, 8, 32]} />
        <meshStandardMaterial color="#d9dddd" metalness={0.84} roughness={0.2} />
      </mesh>
      <mesh position={[0, cupY, cupFaceZ + depth * 0.02]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[cupRadius * 0.55, cupRadius * 0.55, depth * 0.04, 24]} />
        <meshStandardMaterial color="#626b6d" metalness={0.68} roughness={0.34} />
      </mesh>
      <mesh position={[0, height * 0.43, depth * 0.1]} rotation={[0, 0, -0.08]} castShadow>
        <boxGeometry args={[width * 0.24, height * 0.34, depth * 0.18]} />
        <meshStandardMaterial color="#c6cbcc" metalness={0.78} roughness={0.25} />
      </mesh>
      <mesh position={[width * 0.015, height * 0.64, depth * 0.1]} rotation={[0, 0, 0.06]} castShadow>
        <boxGeometry args={[width * 0.2, height * 0.18, depth * 0.16]} />
        <meshStandardMaterial color="#858e90" metalness={0.76} roughness={0.28} />
      </mesh>
      <mesh position={[0, height * 0.57, depth * 0.22]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[height * 0.055, height * 0.055, depth * 0.25, 16]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0, height * 0.81, 0]} castShadow>
        <boxGeometry args={[width * 0.96, height * 0.24, depth * 0.14]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0, height * 0.8, depth * 0.12]} castShadow>
        <boxGeometry args={[width * 0.28, height * 0.38, depth * 0.18]} />
        <meshStandardMaterial color="#c6cbcc" metalness={0.78} roughness={0.25} />
      </mesh>
      {slotPositions.map(([x, y], index) => (
        <group key={index} position={[x, y, depth * 0.08]}>
          <mesh scale={[2, 0.65, 0.15]}>
            <sphereGeometry args={[height * 0.032, 12, 8]} />
            <meshStandardMaterial color="#51595b" metalness={0.48} roughness={0.45} />
          </mesh>
          <mesh scale={[2, 0.65, 1]}>
            <torusGeometry args={[height * 0.032, depth * 0.01, 8, 24]} />
            <meshStandardMaterial color="#d9dddd" metalness={0.84} roughness={0.2} />
          </mesh>
        </group>
      ))}
      {screwPositions.map(([x, y, faceZ], index) => (
        <group key={index} position={[x, y, faceZ + depth * 0.02]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[height * 0.035, height * 0.035, depth * 0.035, 16]} />
            <meshStandardMaterial color="#737b7d" metalness={0.78} roughness={0.24} />
          </mesh>
          <mesh position={[0, 0, depth * 0.025]} rotation={[0, 0, Math.PI / 4]}>
            <boxGeometry args={[height * 0.04, height * 0.008, depth * 0.01]} />
            <meshStandardMaterial color="#464d4f" metalness={0.35} roughness={0.5} />
          </mesh>
        </group>
      ))}
    </group>;
  }

  if (item.hardwareKind === "slide") {
    return <group>
      <mesh position={[0, height * 0.18, 0]} castShadow><boxGeometry args={[width, height * 0.22, depth]} /><meshStandardMaterial {...metal} /></mesh>
      {[-1, 1].map(side => <mesh key={side} position={[0, height * 0.58, side * depth * 0.34]} castShadow><boxGeometry args={[width, height * 0.72, depth * 0.12]} /><meshStandardMaterial {...metal} /></mesh>)}
      <mesh position={[0, height * 0.87, 0]} castShadow><boxGeometry args={[width * 0.82, height * 0.12, depth * 0.52]} /><meshStandardMaterial {...metal} /></mesh>
    </group>;
  }

  if (item.hardwareKind?.startsWith("telescopicSlide")) {
    const holePositions = [-0.36, -0.12, 0.12, 0.36];
    const bearingPositions = Array.from({ length: 8 }, (_, index) => -0.36 + index * 0.1);
    return <group>
      <mesh position={[0, height * 0.12, 0]} castShadow>
        <boxGeometry args={[width * 0.96, height * 0.2, depth]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      {[-1, 1].map(side => (
        <group key={side}>
          <mesh position={[0, height * 0.48, side * depth * 0.36]} castShadow>
            <boxGeometry args={[width * 0.96, height * 0.72, depth * 0.22]} />
            <meshStandardMaterial {...metal} />
          </mesh>
          <mesh position={[width * 0.04, height * 0.44, side * depth * 0.16]} castShadow>
            <boxGeometry args={[width * 0.78, height * 0.18, depth * 0.36]} />
            <meshStandardMaterial color="#d4d8d8" metalness={0.78} roughness={0.24} />
          </mesh>
          <mesh position={[-width * 0.08, height * 0.7, side * depth * 0.06]} castShadow>
            <boxGeometry args={[width * 0.56, height * 0.14, depth * 0.28]} />
            <meshStandardMaterial color="#818a8c" metalness={0.76} roughness={0.28} />
          </mesh>
          {holePositions.map(position => (
            <mesh
              key={`hole-${position}`}
              position={[width * position, height * 0.5, side * depth * 0.49]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[depth * 0.1, depth * 0.1, depth * 0.04, 12]} />
              <meshStandardMaterial color="#51595b" metalness={0.35} roughness={0.62} />
            </mesh>
          ))}
          {bearingPositions.map(position => (
            <mesh key={`bearing-${position}`} position={[width * position, height * 0.32, side * depth * 0.2]} castShadow>
              <sphereGeometry args={[depth * 0.1, 8, 8]} />
              <meshStandardMaterial color="#e2e5e5" metalness={0.84} roughness={0.2} />
            </mesh>
          ))}
        </group>
      ))}
    </group>;
  }

  if (item.hardwareKind === "handle" || item.hardwareKind === "bar") {
    return <group>
      {[-1, 1].map(side => <group key={side} position={[side * width * 0.3, 0, 0]}>
        <mesh position={[0, height * 0.21, 0]} castShadow><cylinderGeometry args={[radius * 1.8, radius * 1.8, height * 0.14, 12]} /><meshStandardMaterial {...metal} /></mesh>
        <mesh position={[0, height * 0.48, 0]} castShadow><cylinderGeometry args={[radius * 0.75, radius * 0.75, height * 0.52, 12]} /><meshStandardMaterial {...metal} /></mesh>
      </group>)}
      <mesh position={[0, height * 0.78, 0]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[radius, radius, width * 0.74, 16]} /><meshStandardMaterial {...metal} /></mesh>
    </group>;
  }

  return <mesh castShadow><boxGeometry args={[width, height, depth]} /><meshStandardMaterial {...metal} /></mesh>;
}

export function SceneCanvas({ pieces, placed, selectedId, groupingSelection, onSelect, onToggleGroupingSelection, onDropPiece, onMovePlaced }: Props) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const controlPressedRef = useRef(false);
  const hoveredItemRef = useRef<string | null>(null);
  const [measurementRequest, setMeasurementRequest] = useState<{ sourceId: string; targetId: string } | null>(null);
  const [cornerSelection, setCornerSelection] = useState<CornerSelection | null>(null);
  const [cornerMeasureStart, setCornerMeasureStart] = useState<CornerSelection | null>(null);
  const [cornerMeasurement, setCornerMeasurement] = useState<CornerMeasurement | null>(null);
  const [cornerFeedback, setCornerFeedback] = useState("");
  const [showAutomaticMeasurements, setShowAutomaticMeasurements] = useState(true);
  const handleDragStateChange = (dragging: boolean) => {
    if (controlsRef.current) controlsRef.current.enabled = !dragging;
  };
  const setMeasurementTarget = useCallback((targetId: string | null) => {
    setMeasurementRequest(current => {
      const next = controlPressedRef.current && targetId && selectedId && targetId !== selectedId
        ? { sourceId: selectedId, targetId }
        : null;
      return current?.sourceId === next?.sourceId && current?.targetId === next?.targetId ? current : next;
    });
  }, [selectedId]);
  const handleMeasureHover = useCallback((targetId: string | null) => {
    hoveredItemRef.current = targetId;
    setMeasurementTarget(targetId);
  }, [setMeasurementTarget]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Control") return;
      controlPressedRef.current = true;
      setMeasurementTarget(hoveredItemRef.current);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== "Control") return;
      controlPressedRef.current = false;
      setMeasurementTarget(null);
    };
    const clearMeasurement = () => {
      controlPressedRef.current = false;
      setMeasurementTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearMeasurement);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearMeasurement);
    };
  }, [setMeasurementTarget]);
  const zoomIn = () => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.dollyOut(1.025);
    controls.update();
  };
  const zoomOut = () => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.dollyIn(1.025);
    controls.update();
  };
  const centerOrigin = () => controlsRef.current?.reset();
  const placedObjects = useMemo(() => placed.flatMap(item => {
    const cut = item.kind === "cut" ? pieces.find(piece => piece.id === item.sourceId) : undefined;
    const piece = cut ?? (item.kind === "hardware" && item.width && item.depth && (item.thickness || item.height)
      ? {
          name: item.name ?? "Herraje",
          width: item.width,
          depth: item.depth,
          thickness: item.thickness ?? item.height!,
          color: item.color,
        }
      : undefined);
    return piece ? [{ item, piece }] : [];
  }), [pieces, placed]);
  const snapBoxes = useMemo(() => placedObjects.map(({ item, piece }): AssemblySnapBox => {
    const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
    const { footprint } = getPlacedBoxCenter(item.x, item.y, piece.width, piece.thickness, piece.depth, rotation);
    return {
      id: item.id,
      kind: item.kind,
      groupId: item.groupId,
      x: item.x,
      y: item.y,
      z: item.z,
      width: footprint.width,
      depth: footprint.depth,
      height: item.kind === "hardware" ? item.height ?? piece.thickness : footprint.height,
    };
  }), [placedObjects]);
  const selectPiece = (id: string | null) => {
    setCornerSelection(null);
    setCornerFeedback("");
    onSelect(id);
  };
  const handleCornerSelect = (itemId: string, index: number, measure: boolean) => {
    const target = placedObjects.find(({ item }) => item.id === itemId);
    if (!target) return;
    if (measure) {
      setCornerSelection(null);
      if (!cornerMeasureStart) {
        setCornerMeasureStart({ itemId, index });
        setCornerMeasurement(null);
        setCornerFeedback("Esquina inicial seleccionada. Mantén Ctrl y haz clic en la esquina final.");
        return;
      }
      if (cornerMeasureStart.itemId === itemId && cornerMeasureStart.index === index) {
        setCornerFeedback("Mantén Ctrl y haz clic en una esquina diferente para completar la medición.");
        return;
      }
      if (!placedObjects.some(({ item }) => item.id === cornerMeasureStart.itemId)) {
        setCornerMeasureStart(null);
        setCornerFeedback("La pieza de la primera esquina ya no está en el plano. Mantén Ctrl y elige otra.");
        return;
      }
      setCornerMeasurement({ start: cornerMeasureStart, end: { itemId, index } });
      setCornerMeasureStart(null);
      setCornerFeedback("Distancia medida. Mantén Ctrl y haz clic en dos esquinas para medir otra.");
      return;
    }
    setCornerMeasureStart(null);
    setCornerMeasurement(null);
    if (!cornerSelection) {
      setCornerSelection({ itemId, index });
      setCornerFeedback("Ahora haz clic izquierdo en la esquina destino.");
      onSelect(itemId);
      return;
    }

    const source = placedObjects.find(({ item }) => item.id === cornerSelection.itemId);
    if (!source) {
      setCornerSelection(null);
      setCornerFeedback("");
      return;
    }
    if (source.item.id === itemId) {
      setCornerSelection({ itemId, index });
      setCornerFeedback("Elige una esquina de otra pieza.");
      return;
    }
    if (source.item.groupId && source.item.groupId === target.item.groupId) {
      setCornerFeedback("Las piezas del mismo grupo ya se mueven juntas.");
      return;
    }

    const alignment = getCornerAlignment(source.item, source.piece, cornerSelection.index, target.item, target.piece, index);
    const { x, y, z } = alignment.position;
    const groupId = source.item.groupId;
    const movedBoxes = snapBoxes.map(box => {
      if (box.id !== source.item.id && (!groupId || box.groupId !== groupId)) return box;
      return { ...box, x: box.x + x - source.item.x, y: box.y + y - source.item.y, z: box.z + z - source.item.z };
    });

    if (hasAssemblyCollision(source.item.id, movedBoxes)) {
      setCornerFeedback("No se pueden unir: las piezas se atravesarían.");
      return;
    }

    if (alignment.distance > 0.5) onMovePlaced(source.item.id, x, y, z, true);
    setCornerSelection(null);
    setCornerFeedback(alignment.distance > 0.5
      ? "Esquinas unidas. Ctrl+Z para deshacer."
      : "Esas esquinas ya coinciden.");
  };
  const activeRequest = measurementRequest?.sourceId === selectedId ? measurementRequest : null;
  const measurement = useMemo(() => {
    if (!activeRequest) return null;
    const source = placedObjects.find(({ item }) => item.id === activeRequest.sourceId);
    const target = placedObjects.find(({ item }) => item.id === activeRequest.targetId);
    if (!source || !target) return null;
    return getBoxSurfaceGap(getMeasurementBox(source.item, source.piece), getMeasurementBox(target.item, target.piece));
  }, [activeRequest, placedObjects]);
  const automaticMeasurements = useMemo(() => {
    const bounds = placedObjects.map(({ item, piece }) => {
      const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
      const corners = getPlacedBoxCorners(
        { x: item.x, y: item.y, z: item.z, rotation },
        { width: piece.width, depth: piece.depth, thickness: piece.thickness },
        item.kind === "hardware",
      );
      const minimum = new THREE.Vector3(Infinity, Infinity, Infinity);
      const maximum = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      corners.forEach(corner => {
        minimum.min(corner);
        maximum.max(corner);
      });
      return {
        min: [Math.round(minimum.x), Math.round(minimum.y), Math.round(minimum.z)] as [number, number, number],
        max: [Math.round(maximum.x), Math.round(maximum.y), Math.round(maximum.z)] as [number, number, number],
        axisAligned: isAxisAlignedRotation(rotation),
      };
    });

    return findRectangularOpenings(bounds)
      .filter(opening => opening.normalAxis === 2)
      .flatMap(opening => {
      const point = (first: number, second: number) => {
        const coordinates = [0, 0, 0];
        coordinates[opening.normalAxis] = opening.normal;
        coordinates[opening.firstAxis] = first;
        coordinates[opening.secondAxis] = second;
        return new THREE.Vector3(coordinates[0] / 1000, coordinates[1] / 1000, coordinates[2] / 1000);
      };
      const key = `${opening.normalAxis}:${opening.normal}:${opening.firstMin}:${opening.firstMax}:${opening.secondMin}:${opening.secondMax}`;
      const edges: Array<[string, THREE.Vector3, THREE.Vector3]> = [
        ["first-min", point(opening.firstMin, opening.secondMin), point(opening.firstMin, opening.secondMax)],
        ["first-max", point(opening.firstMax, opening.secondMin), point(opening.firstMax, opening.secondMax)],
        ["second-min", point(opening.firstMin, opening.secondMin), point(opening.firstMax, opening.secondMin)],
        ["second-max", point(opening.firstMin, opening.secondMax), point(opening.firstMax, opening.secondMax)],
      ];
      return edges.map(([side, pointA, pointB]) => ({
        key: `${key}:${side}`,
        pointA,
        pointB,
        distance: pointA.distanceTo(pointB),
      }));
      });
  }, [placedObjects]);
  const cornerMeasurementDisplay = useMemo(() => {
    if (!cornerMeasurement) return null;
    const start = placedObjects.find(({ item }) => item.id === cornerMeasurement.start.itemId);
    const end = placedObjects.find(({ item }) => item.id === cornerMeasurement.end.itemId);
    if (!start || !end) return null;
    const getCorner = ({ item, piece }: typeof start, index: number) => getPlacedBoxCorners(
      { x: item.x, y: item.y, z: item.z, rotation: item.rotation },
      { width: piece.width, depth: piece.depth, thickness: piece.thickness },
      item.kind === "hardware",
    )[index].multiplyScalar(0.001);
    const pointA = getCorner(start, cornerMeasurement.start.index);
    const pointB = getCorner(end, cornerMeasurement.end.index);
    return { pointA, pointB, distance: pointA.distanceTo(pointB) };
  }, [cornerMeasurement, placedObjects]);

  return (
    <div className="scene-canvas">
      <div className="scene-camera-controls" role="group" aria-label="Controles de vista 3D">
        <button
          type="button"
          className={`measurement-toggle${showAutomaticMeasurements ? " active" : ""}`}
          aria-label={showAutomaticMeasurements ? "Ocultar distancias entre piezas" : "Mostrar distancias entre piezas"}
          aria-pressed={showAutomaticMeasurements}
          title={showAutomaticMeasurements ? "Ocultar distancias automáticas" : "Mostrar distancias automáticas"}
          onClick={() => setShowAutomaticMeasurements(value => !value)}
        >mm</button>
        <button type="button" onClick={zoomIn} aria-label="Acercar" title="Acercar">+</button>
        <button type="button" onClick={zoomOut} aria-label="Alejar" title="Alejar">−</button>
        <button type="button" onClick={centerOrigin} aria-label="Centrar en el origen" title="Centrar en el origen">⌖ Origen</button>
      </div>
      <Canvas
        shadows="basic"
        camera={{ position: [2.2, 2.1, 2.8], fov: 42, near: 0.1, far: 100 }}
        onPointerMissed={() => selectPiece(null)}
      >
        <color attach="background" args={["#fbfaf6"]} />
        <ambientLight intensity={0.8} />
        <directionalLight position={[4, 8, 5]} intensity={1.2} castShadow />
        <Grid
          args={[10, 10]}
          position={[0, -0.01, 0]}
          cellSize={0.25}
          sectionSize={1}
          cellColor="#e5e2d9"
          sectionColor="#cbc8bc"
          fadeDistance={14}
          infiniteGrid
        />
        <axesHelper args={[1.5]} />
        {placedObjects.map(({ item, piece }) => (
          <ObjectMesh
            key={item.id}
            item={item}
            piece={piece}
            selected={item.id === selectedId}
            groupSelected={groupingSelection.includes(item.id)}
            onSelect={selectPiece}
            onToggleGroupingSelection={onToggleGroupingSelection}
            onMovePlaced={onMovePlaced}
            onDragStateChange={handleDragStateChange}
            onMeasureHover={handleMeasureHover}
            snapBoxes={snapBoxes}
            cornerSelection={cornerSelection}
            cornerMeasureStart={cornerMeasureStart}
            cornerMeasurement={cornerMeasurement}
            onCornerSelect={handleCornerSelect}
          />
        ))}
        {showAutomaticMeasurements && automaticMeasurements.map(({ key, ...measurement }) => (
          <group key={key}>
            <DistanceMeasurement {...measurement} automatic />
          </group>
        ))}
        {measurement && <DistanceMeasurement {...measurement} />}
        {cornerMeasurementDisplay && <DistanceMeasurement {...cornerMeasurementDisplay} zeroDescription="Esquinas coincidentes" />}
        <DropTarget onDropPiece={onDropPiece} />
        <CameraPan controlsRef={controlsRef} />
        <OrbitControls
          ref={controlsRef}
          makeDefault
          target={[0, 0, 0]}
          zoomSpeed={0.2}
          enableDamping
          dampingFactor={0.08}
        />
      </Canvas>
      {(cornerSelection || cornerFeedback) && (
        <div className={`scene-corner-hint${cornerFeedback.startsWith("No se pueden") ? " blocked" : ""}`} role="status">
          {cornerFeedback}
        </div>
      )}
    </div>
  );
}
