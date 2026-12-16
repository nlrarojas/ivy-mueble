"use client";

import { useId, useRef, useState, type PointerEvent } from "react";
import { isLinearStock, type CuttingPreferences } from "./cutting-optimizer";
import {
  cutFitsMaterial,
  cutOverlapsExisting,
  cutSnapTolerance,
  getCutRectangle,
  getCutKerfGuides,
  minimumCutDimension,
  nextCutNumber,
  resizeCutRectangle,
  resizeCutDimension,
  snapCutRectangle,
  snapCutRectangleEdge,
  type CutRectangle,
  type CutResizeEdge,
} from "./cutting-layout";
import { formatDimension, parseCentimeters } from "./format";
import { canPlaceCutOnStockUnit, canTransferCutToStockUnit, getCutsOnStockUnit, getStockUnitStatus } from "./stock-units";
import type { CutPiece, Material } from "./types";

export type CutRequest = CutRectangle & {
  materialId: string;
  stockUnit: number;
};

type Props = {
  materials: Material[];
  pieces: CutPiece[];
  selectedMaterialId: string;
  preferences: CuttingPreferences;
  stockUnitByMaterial: Record<string, number>;
  open: boolean;
  onToggle: () => void;
  onSelectMaterial: (id: string) => void;
  onDeleteMaterial: (id: string) => void;
  onStockUnitChange: (materialId: string, unit: number) => void;
  onChangePreferences: (preferences: CuttingPreferences) => void;
  onOptimizeCuts: () => void;
  onCommitCut: (cut: CutRequest) => void;
  onMoveCut: (id: string, x: number, y: number, cutRotated: boolean) => void;
  onTransferCut: (id: string, stockUnit: number, x: number, y: number, cutRotated: boolean) => void;
};

type DraftRectangle = CutRectangle;
type PointerMode = "draw" | "move" | `resize-${CutResizeEdge}`;
type MovingCut = { id: string; rectangle: CutRectangle; valid: boolean };
type DraftAnchors = { width: "left" | "right"; depth: "top" | "bottom" };

function centimeters(value: number) {
  return (value / 10).toLocaleString("es-MX", { maximumFractionDigits: 1 });
}

function editableCentimeters(value: number) {
  const centimetersValue = value / 10;
  return Number.isInteger(centimetersValue) ? String(centimetersValue) : centimetersValue.toFixed(1);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function CuttingWorkbench({
  materials,
  pieces,
  selectedMaterialId,
  preferences,
  stockUnitByMaterial,
  open,
  onToggle,
  onSelectMaterial,
  onDeleteMaterial,
  onStockUnitChange,
  onChangePreferences,
  onOptimizeCuts,
  onCommitCut,
  onMoveCut,
  onTransferCut,
}: Props) {
  const selectedMaterial = materials.find(material => material.id === selectedMaterialId) ?? null;
  const id = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const pointerRef = useRef<{ id: number; mode: PointerMode; startX: number; startY: number } | null>(null);
  const movingCutRef = useRef<MovingCut | null>(null);
  const [draft, setDraft] = useState<DraftRectangle | null>(null);
  const [movingCut, setMovingCut] = useState<MovingCut | null>(null);
  const [draftAnchors, setDraftAnchors] = useState<DraftAnchors>({ width: "left", depth: "top" });
  const [draftError, setDraftError] = useState("");
  const [editingDimension, setEditingDimension] = useState<{ axis: "width" | "depth"; value: string } | null>(null);
  const [dimensionError, setDimensionError] = useState(false);
  const [transferCut, setTransferCut] = useState<CutPiece | null>(null);
  const [rotationCut, setRotationCut] = useState<CutPiece | null>(null);
  const nextNumber = nextCutNumber(pieces);
  const unitStatus = selectedMaterial
    ? getStockUnitStatus(selectedMaterial, pieces, stockUnitByMaterial[selectedMaterial.id], preferences)
    : null;
  const stockUnit = unitStatus?.current ?? 1;
  const sheetCuts = selectedMaterial ? getCutsOnStockUnit(pieces, selectedMaterial.id, stockUnit) : [];
  const isLinear = selectedMaterial ? isLinearStock(selectedMaterial) : false;
  const canCutOnSheet = !!unitStatus && (unitStatus.currentAvailable || sheetCuts.length > 0);
  const transferTargetSelected = !!selectedMaterial
    && !!transferCut
    && transferCut.materialId === selectedMaterial.id
    && transferCut.stockUnit !== stockUnit;
  const transferRectangle = transferCut ? getCutRectangle(transferCut) : null;
  const transferPreview = transferTargetSelected && selectedMaterial && transferCut && transferRectangle
    ? movingCut?.id === transferCut.id
      ? movingCut
      : {
          id: transferCut.id,
          rectangle: transferRectangle,
          valid: canTransferCutToStockUnit(
            transferCut,
            selectedMaterial,
            pieces,
            stockUnit,
            transferRectangle.x,
            transferRectangle.y,
            preferences.kerf,
          ),
        }
    : null;
  const rotationTargetSelected = !!selectedMaterial
    && !!rotationCut
    && rotationCut.materialId === selectedMaterial.id
    && rotationCut.stockUnit === stockUnit;
  const rotationRectangle = rotationCut ? getCutRectangle(rotationCut) : null;
  const rotationPreview = rotationTargetSelected && selectedMaterial && rotationCut && rotationRectangle
    ? movingCut?.id === rotationCut.id
      ? movingCut
      : {
          id: rotationCut.id,
          rectangle: rotationRectangle,
          valid: canPlaceCutOnStockUnit(
            rotationCut,
            selectedMaterial,
            pieces,
            stockUnit,
            rotationRectangle.x,
            rotationRectangle.y,
            preferences.kerf,
          ),
        }
    : null;

  function toMaterialPoint(clientX: number, clientY: number) {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }

  function selectMaterial(material: Material) {
    const status = getStockUnitStatus(material, pieces, undefined, preferences);
    onSelectMaterial(material.id);
    onStockUnitChange(material.id, stockUnitByMaterial[material.id] ?? status.current);
    setDraft(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setTransferCut(null);
    setRotationCut(null);
    setDraftError("");
    setEditingDimension(null);
    setDimensionError(false);
  }

  function deleteMaterial(materialId: string) {
    onDeleteMaterial(materialId);
    if (materialId === selectedMaterialId) {
      setDraft(null);
      movingCutRef.current = null;
      setMovingCut(null);
      setDraftError("");
      setEditingDimension(null);
      setDimensionError(false);
    }
  }

  function startTransfer(piece: CutPiece) {
    setTransferCut(piece);
    setRotationCut(null);
    setDraft(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setDraftError("");
    setEditingDimension(null);
    setDimensionError(false);
  }

  function cancelTransfer() {
    setTransferCut(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setDraftError("");
  }

  function confirmTransfer() {
    if (!selectedMaterial || !transferCut || !transferTargetSelected || !canCutOnSheet || !transferPreview?.valid) return;
    onTransferCut(
      transferCut.id,
      stockUnit,
      transferPreview.rectangle.x,
      transferPreview.rectangle.y,
      transferCut.cutRotated === true,
    );
    setTransferCut(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setDraftError("");
  }

  function rotateTransferCut() {
    if (!selectedMaterial || !transferCut || isLinear || !preferences.allowRotation) return;
    const position = transferPreview?.rectangle ?? getCutRectangle(transferCut);
    if (!position) return;
    const rotatedCut = {
      ...transferCut,
      cutX: position.x,
      cutY: position.y,
      cutRotated: !transferCut.cutRotated,
    };
    const rectangle = getCutRectangle(rotatedCut);
    if (!rectangle) return;
    setTransferCut(rotatedCut);
    setMovingCut(transferTargetSelected
      ? {
          id: transferCut.id,
          rectangle,
          valid: canTransferCutToStockUnit(
            rotatedCut,
            selectedMaterial,
            pieces,
            stockUnit,
            rectangle.x,
            rectangle.y,
            preferences.kerf,
          ),
        }
      : null);
    movingCutRef.current = null;
    setDraftError("");
  }

  function startRotation(piece: CutPiece) {
    if (!selectedMaterial || isLinear || !preferences.allowRotation) return;
    setTransferCut(null);
    setRotationCut({ ...piece, cutRotated: !piece.cutRotated });
    setDraft(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setDraftError("");
    setEditingDimension(null);
    setDimensionError(false);
  }

  function cancelRotation() {
    setRotationCut(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setDraftError("");
  }

  function confirmRotation() {
    if (!rotationCut || !rotationTargetSelected || !canCutOnSheet || !rotationPreview?.valid) return;
    onMoveCut(
      rotationCut.id,
      rotationPreview.rectangle.x,
      rotationPreview.rectangle.y,
      rotationCut.cutRotated === true,
    );
    setRotationCut(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setDraftError("");
  }

  function changeStockUnit(unit: number) {
    if (!selectedMaterial || unit < 1 || unit > selectedMaterial.quantity) return;
    onStockUnitChange(selectedMaterial.id, unit);
    setDraft(null);
    movingCutRef.current = null;
    setMovingCut(null);
    setRotationCut(null);
    setDraftError("");
    setEditingDimension(null);
    setDimensionError(false);
  }

  function startDraw(event: PointerEvent<SVGRectElement>) {
    if (!selectedMaterial || event.button !== 0 || !canCutOnSheet || transferCut || rotationCut) return;
    const point = toMaterialPoint(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    pointerRef.current = { id: event.pointerId, mode: "draw", startX: point.x, startY: point.y };
    svgRef.current?.setPointerCapture(event.pointerId);
    setDraft({ x: point.x, y: point.y, width: 1, depth: 1 });
    setDraftAnchors({ width: "left", depth: "top" });
    setDraftError("");
    setEditingDimension(null);
    setDimensionError(false);
  }

  function startResize(event: PointerEvent<SVGCircleElement>, mode: PointerMode) {
    if (!selectedMaterial || !draft || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    pointerRef.current = { id: event.pointerId, mode, startX: draft.x, startY: draft.y };
    if (mode === "resize-left") setDraftAnchors(current => ({ ...current, width: "right" }));
    if (mode === "resize-right") setDraftAnchors(current => ({ ...current, width: "left" }));
    if (mode === "resize-top") setDraftAnchors(current => ({ ...current, depth: "bottom" }));
    if (mode === "resize-bottom") setDraftAnchors(current => ({ ...current, depth: "top" }));
    svgRef.current?.setPointerCapture(event.pointerId);
    setDimensionError(false);
  }

  function startMoveCut(event: PointerEvent<SVGGElement>, piece: CutPiece, rectangle: CutRectangle) {
    if (!selectedMaterial || event.button !== 0 || !canCutOnSheet || draft) return;
    if (transferCut && (!transferTargetSelected || transferCut.id !== piece.id)) return;
    if (rotationCut && (!rotationTargetSelected || rotationCut.id !== piece.id)) return;
    const point = toMaterialPoint(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    pointerRef.current = {
      id: event.pointerId,
      mode: "move",
      startX: rectangle.x - point.x,
      startY: rectangle.y - point.y,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
    const valid = rotationTargetSelected && rotationCut?.id === piece.id && selectedMaterial
      ? canPlaceCutOnStockUnit(piece, selectedMaterial, pieces, stockUnit, rectangle.x, rectangle.y, preferences.kerf)
      : transferTargetSelected && transferCut?.id === piece.id && selectedMaterial
        ? canTransferCutToStockUnit(piece, selectedMaterial, pieces, stockUnit, rectangle.x, rectangle.y, preferences.kerf)
        : true;
    const preview = { id: piece.id, rectangle, valid };
    movingCutRef.current = preview;
    setMovingCut(preview);
    setDraftError("");
    setDimensionError(false);
  }

  function moveDraft(event: PointerEvent<SVGSVGElement>) {
    const pointer = pointerRef.current;
    if (!selectedMaterial || !pointer || pointer.id !== event.pointerId) return;
    const point = toMaterialPoint(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    if (pointer.mode === "draw") {
      const startX = clamp(pointer.startX, 0, selectedMaterial.width);
      const startY = clamp(pointer.startY, 0, selectedMaterial.depth);
      const endX = clamp(point.x, 0, selectedMaterial.width);
      const endY = clamp(point.y, 0, selectedMaterial.depth);
      setDraftAnchors({
        width: endX < startX ? "right" : "left",
        depth: endY < startY ? "bottom" : "top",
      });
      setDraft(snapCutRectangle({
        x: Math.min(startX, endX),
        y: Math.min(startY, endY),
        width: Math.abs(endX - startX),
        depth: Math.abs(endY - startY),
      }, selectedMaterial, sheetCuts, preferences.kerf));
      return;
    }
    if (pointer.mode === "move") {
      const piece = rotationTargetSelected && rotationCut?.id === movingCutRef.current?.id
        ? rotationCut
        : sheetCuts.find(candidate => candidate.id === movingCutRef.current?.id)
        ?? (transferTargetSelected && transferCut?.id === movingCutRef.current?.id ? transferCut : undefined);
      const original = piece && getCutRectangle(piece);
      if (!piece || !original) return;
      const otherCuts = sheetCuts.filter(candidate => candidate.id !== piece.id);
      const requested = snapCutRectangle({
        ...original,
        x: clamp(Math.round(point.x + pointer.startX), 0, selectedMaterial.width - original.width),
        y: clamp(Math.round(point.y + pointer.startY), 0, selectedMaterial.depth - original.depth),
      }, selectedMaterial, otherCuts, preferences.kerf);
      const preview: MovingCut = {
        id: piece.id,
        rectangle: requested,
        valid: cutFitsMaterial(requested, selectedMaterial)
          && !cutOverlapsExisting(requested, otherCuts, preferences.kerf),
      };
      movingCutRef.current = preview;
      setMovingCut(preview);
      return;
    }

    const edge: CutResizeEdge = pointer.mode === "resize-left" ? "left"
      : pointer.mode === "resize-right" ? "right"
        : pointer.mode === "resize-top" ? "top"
          : "bottom";
    const coordinate = edge === "left" || edge === "right" ? point.x : point.y;
    setDraft(current => current
      ? snapCutRectangleEdge(
          resizeCutRectangle(current, edge, coordinate, selectedMaterial),
          edge,
          selectedMaterial,
          sheetCuts,
          preferences.kerf,
        )
      : current);
  }

  function endDraft(event: PointerEvent<SVGSVGElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (pointer.mode === "move") {
      const preview = movingCutRef.current;
      const isTransfer = transferTargetSelected && transferCut?.id === preview?.id;
      const isRotation = rotationTargetSelected && rotationCut?.id === preview?.id;
      if (isTransfer || isRotation) {
        if (preview) {
          setMovingCut(preview);
          setDraftError(preview.valid ? "" : "La vista previa se cruza con otro corte o queda fuera de la lámina.");
        }
      } else if (preview?.valid) {
        const original = sheetCuts.find(piece => piece.id === preview.id);
        const rectangle = original && getCutRectangle(original);
        if (rectangle && (rectangle.x !== preview.rectangle.x || rectangle.y !== preview.rectangle.y)) {
          onMoveCut(preview.id, preview.rectangle.x, preview.rectangle.y, original.cutRotated === true);
        }
        setDraftError("");
      } else if (preview) {
        setDraftError("No se movió: el corte quedaría fuera de la lámina o se solaparía con otro.");
      }
      movingCutRef.current = null;
      if (!isTransfer && !isRotation) setMovingCut(null);
    }
    if (pointer.mode === "draw" && selectedMaterial) {
      setDraft(current => {
        if (!current) return null;
        const width = Math.floor(current.width / 10) * 10;
        const depth = Math.floor(current.depth / 10) * 10;
        return width >= minimumCutDimension && depth >= minimumCutDimension
          ? snapCutRectangle(
              { ...current, x: Math.round(current.x), y: Math.round(current.y), width, depth },
              selectedMaterial,
              sheetCuts,
              preferences.kerf,
            )
          : null;
      });
    }
    if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
    pointerRef.current = null;
  }

  function updateDraftDimension(axis: "width" | "depth", value: number) {
    if (!selectedMaterial) return;
    if (!Number.isFinite(value)) return;
    if (!draft) return;
    const maximum = axis === "width" ? selectedMaterial.width : selectedMaterial.depth;
    const dimension = clamp(Math.round(value * 10), minimumCutDimension, maximum);
    const anchor = draftAnchors[axis];
    const previousPosition = axis === "width" ? draft.x : draft.y;
    const previousSize = axis === "width" ? draft.width : draft.depth;
    const previousEnd = previousPosition + previousSize;
    const resized = resizeCutDimension(
      draft,
      axis,
      dimension,
      anchor === "left" || anchor === "top" ? "start" : "end",
      selectedMaterial,
      sheetCuts,
      preferences.kerf,
    );
    const nextPosition = axis === "width" ? resized.x : resized.y;
    const nextSize = axis === "width" ? resized.width : resized.depth;
    const nextAnchor = Math.abs(nextPosition - previousPosition) < 1e-6
      ? "start"
      : Math.abs(nextPosition + nextSize - previousEnd) < 1e-6
        ? "end"
        : anchor === "left" || anchor === "top" ? "start" : "end";
    setDraft(resized);
    setDraftAnchors(current => axis === "width"
      ? { ...current, width: nextAnchor === "start" ? "left" : "right" }
      : { ...current, depth: nextAnchor === "start" ? "top" : "bottom" });
    setDraftError("");
    setDimensionError(false);
  }

  function changeDraftDimensionInput(axis: "width" | "depth", input: string) {
    setEditingDimension({ axis, value: input });
    const value = parseCentimeters(input);
    if (value !== null) updateDraftDimension(axis, value);
  }

  function finishDraftDimensionInput(axis: "width" | "depth", input: string) {
    const value = parseCentimeters(input);
    if (value === null) {
      setDimensionError(true);
    } else {
      updateDraftDimension(axis, value);
    }
    setEditingDimension(null);
  }

  function commitDraft() {
    if (!selectedMaterial || !draft || !canCutOnSheet) return;
    const cut = { ...draft, width: Math.round(draft.width), depth: Math.round(draft.depth) };
    if (!cutFitsMaterial(cut, selectedMaterial)) {
      setDraftError("El corte debe quedar dentro de la lámina.");
      return;
    }
    if (cutOverlapsExisting(cut, sheetCuts, preferences.kerf)) {
      setDraftError("El rectángulo se cruza con otro corte o no deja espacio para la sierra.");
      return;
    }
    onCommitCut({ ...cut, materialId: selectedMaterial.id, stockUnit });
    setDraft(null);
    setDraftError("");
    setEditingDimension(null);
    setDimensionError(false);
  }

  const draftWithinSheet = !!selectedMaterial && !!draft && cutFitsMaterial(draft, selectedMaterial);
  const draftOverlaps = !!draft && cutOverlapsExisting(draft, sheetCuts, preferences.kerf);
  const draftFits = draftWithinSheet && !draftOverlaps && !dimensionError;
  const draftIssue = dimensionError
    ? "Ingresa una medida válida en centímetros, por ejemplo 58.6."
    : draftError
    || (draft && !draftWithinSheet ? "El corte debe quedar dentro de la lámina." : "")
    || (draft && draftOverlaps ? "Deja suficiente espacio para la sierra entre cortes." : "");
  const completedKerfGuides = sheetCuts.flatMap((piece, index) => {
    if (movingCut?.id === piece.id || rotationCut?.id === piece.id) return [];
    if (piece.cutX === undefined || piece.cutY === undefined || piece.cutKerf === undefined) return [];
    return getCutKerfGuides(
      { x: piece.cutX, y: piece.cutY, width: piece.width, depth: piece.depth },
      sheetCuts.slice(0, index),
      piece.cutKerf,
    );
  });
  const activePreview = rotationPreview ?? transferPreview ?? movingCut;
  const movingKerfGuides = activePreview?.valid
    ? getCutKerfGuides(
        activePreview.rectangle,
        sheetCuts.filter(piece => piece.id !== activePreview.id),
        preferences.kerf,
      )
    : [];
  const kerfGuides = [
    ...completedKerfGuides,
    ...movingKerfGuides,
    ...(draft && draftFits ? getCutKerfGuides(draft, sheetCuts, preferences.kerf) : []),
  ];
  const freeArea = selectedMaterial
    ? Math.max(0, selectedMaterial.width * selectedMaterial.depth - sheetCuts.reduce((sum, piece) => sum + piece.width * piece.depth, 0))
    : 0;

  return (
    <section className={`cut-workbench ${open ? "open" : "collapsed"}`}>
      <header className="cut-workbench-header">
        <div>
          <div className="eyebrow">Corte de material</div>
          <strong>Corte + ensamblaje</strong>
          <span>
            {open
              ? "Elige una lámina, dibuja o arrastra cortes existentes y confirma los nuevos para agregarlos al 3D."
              : "Oculto para ampliar el área de ensamblaje."}
          </span>
        </div>
        <div className="cut-workbench-header-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={onOptimizeCuts}
            disabled={pieces.length === 0}
            title="Reacomoda los cortes de todos los muebles sin cambiar sus dimensiones ni cantidad."
          >Optimizar cortes</button>
          <button
            type="button"
            className="secondary-btn cut-workbench-toggle"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={onToggle}
          >
            {open ? "Ocultar corte" : "Mostrar corte"} <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
          </button>
        </div>
      </header>
      {open && (
        <div id={`${id}-body`} className="cut-workbench-body">
          <aside className="cut-stock-sidebar">
            <div className="cut-stock-sidebar-heading">
              <strong>Material disponible</strong>
              <span>Selecciona una lámina o tabla</span>
            </div>
            <div className="cut-stock-list">
              {materials.map(material => {
                const status = getStockUnitStatus(material, pieces, undefined, preferences);
                const hasCuts = pieces.some(piece => piece.materialId === material.id);
                return (
                  <div className="cut-stock-row" key={material.id}>
                    <button
                      type="button"
                      className={`cut-stock-card ${material.id === selectedMaterial?.id ? "selected" : ""}`}
                      onClick={() => selectMaterial(material)}
                    >
                      <i style={{ background: material.color }} />
                      <span className="cut-stock-card-info">
                        <strong>{material.name}</strong>
                        <small>{centimeters(material.width)} × {centimeters(material.depth)} × {formatDimension(material.thickness)} mm</small>
                        <small>{status.available} de {material.quantity} unidades disponibles</small>
                      </span>
                      <span className="cut-stock-kind">{material.type}</span>
                    </button>
                    <span className="cut-stock-delete-action" title={hasCuts ? "No se puede eliminar: este material tiene cortes asociados." : "Eliminar material"}>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Eliminar material ${material.name}`}
                        disabled={hasCuts}
                        onClick={() => deleteMaterial(material.id)}
                      >×</button>
                    </span>
                  </div>
                );
              })}
              {materials.length === 0 && <p className="selection-empty">Agrega láminas o tablas en Materiales.</p>}
            </div>
          </aside>
          <div className="cut-stock-workspace">
            {!selectedMaterial || !unitStatus ? (
              <div className="cut-workspace-empty">Selecciona un material de la lista para cargarlo aquí.</div>
            ) : (
              <>
                <div className="cut-stock-toolbar">
                  <div className="cut-sheet-switcher">
                    <strong>{selectedMaterial.name}</strong>
                    <span>Unidad {stockUnit} de {selectedMaterial.quantity}</span>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={stockUnit <= 1}
                      onClick={() => changeStockUnit(stockUnit - 1)}
                      aria-label="Ver unidad anterior"
                    >‹</button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={stockUnit >= selectedMaterial.quantity}
                      onClick={() => changeStockUnit(stockUnit + 1)}
                      aria-label="Ver unidad siguiente"
                    >›</button>
                  </div>
                  <label className="kerf-compact">
                    <span>Sierra (mm)</span>
                    <input
                      type="number"
                      min="0"
                      max="25"
                      step="0.5"
                      value={preferences.kerf}
                      onChange={event => {
                        const kerf = Number(event.target.value);
                        if (Number.isFinite(kerf) && kerf >= 0 && kerf <= 25) {
                          onChangePreferences({ ...preferences, kerf });
                        }
                      }}
                    />
                  </label>
                  <span className="cut-stock-metric">Área restante aprox. {(freeArea / 1_000_000).toLocaleString("es-MX", { maximumFractionDigits: 2 })} m²</span>
                </div>
                {transferCut && (
                  <div className="cut-transfer-controls" role="status" aria-live="polite">
                    <span>
                      {transferTargetSelected
                        ? `Corte #${transferCut.cutNumber}: arrástralo a un espacio libre de la unidad ${stockUnit}.`
                        : `Corte #${transferCut.cutNumber}: elige una unidad de destino distinta a la ${transferCut.stockUnit}.`}
                    </span>
                    <label className="cut-transfer-unit">
                      <span>Unidad destino</span>
                      <input
                        type="number"
                        min="1"
                        max={selectedMaterial.quantity}
                        step="1"
                        value={stockUnit}
                        onChange={event => {
                          const unit = Number(event.target.value);
                          if (Number.isSafeInteger(unit)) changeStockUnit(unit);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={!transferTargetSelected || !canCutOnSheet || !transferPreview?.valid}
                      onClick={confirmTransfer}
                    >Confirmar traslado</button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={isLinear || !preferences.allowRotation}
                      title={isLinear ? "No se pueden rotar cortes de material lineal." : "Girar el corte 90°"}
                      onClick={rotateTransferCut}
                    >Rotar 90°</button>
                    <button type="button" className="secondary-btn" onClick={cancelTransfer}>Cancelar</button>
                  </div>
                )}
                {rotationCut && (
                  <div className="cut-transfer-controls" role="status" aria-live="polite">
                    <span>Corte #{rotationCut.cutNumber} girado: arrástralo a una posición libre y confirma.</span>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={!rotationTargetSelected || !canCutOnSheet || !rotationPreview?.valid}
                      onClick={confirmRotation}
                    >Confirmar giro y posición</button>
                    <button type="button" className="secondary-btn" onClick={cancelRotation}>Cancelar</button>
                  </div>
                )}
                {!canCutOnSheet ? (
                  <div className="cut-workspace-empty">
                    {unitStatus.available === 0
                      ? "No quedan unidades disponibles de este material."
                      : "Esta unidad está reservada por cortes anteriores. Elige otra unidad para continuar."}
                  </div>
                ) : (
                  <>
                    <div className="cut-sheet-canvas">
                      <svg
                        ref={svgRef}
                        viewBox={`0 0 ${selectedMaterial.width} ${selectedMaterial.depth}`}
                        preserveAspectRatio={isLinear ? "none" : "xMidYMid meet"}
                        role="img"
                        aria-label={`Lámina ${selectedMaterial.name}, unidad ${stockUnit}, ${sheetCuts.length} cortes realizados`}
                        onPointerMove={moveDraft}
                        onPointerUp={endDraft}
                        onPointerCancel={endDraft}
                      >
                        <defs>
                          <pattern id={`${id}-stock-texture`} width="80" height="80" patternUnits="userSpaceOnUse">
                            <path d="M 0 20 C 20 14, 40 27, 80 17 M 0 58 C 20 50, 50 68, 80 55" fill="none" stroke="#ded8c8" strokeWidth="3" />
                          </pattern>
                          <pattern id={`${id}-offcut`} width="55" height="55" patternUnits="userSpaceOnUse">
                            <path d="M -14 14 L 14 -14 M 0 55 L 55 0 M 41 69 L 69 41" fill="none" stroke="#bdb6a6" strokeWidth="5" />
                          </pattern>
                        </defs>
                        <rect
                          className="cut-stock-sheet"
                          width={selectedMaterial.width}
                          height={selectedMaterial.depth}
                          fill={`url(#${id}-stock-texture)`}
                          stroke="#9e9a8d"
                          strokeWidth={Math.max(3, selectedMaterial.width / 800)}
                          onPointerDown={startDraw}
                        />
                        {sheetCuts.map(piece => {
                          if (rotationCut?.id === piece.id) return null;
                          const original = getCutRectangle(piece);
                          if (!original) return null;
                          const activeMove = movingCut?.id === piece.id ? movingCut : null;
                          const rectangle = activeMove ? activeMove.rectangle : original;
                          return (
                            <g
                              key={piece.id}
                              className="cut-existing-piece"
                              onPointerDown={event => startMoveCut(event, piece, original)}
                            >
                              <title>Arrastra para mover este corte sin cruzar otros</title>
                              <rect
                                x={rectangle.x}
                                y={rectangle.y}
                                width={rectangle.width}
                                height={rectangle.depth}
                                fill={activeMove && !activeMove.valid ? "#d96b54" : activeMove ? selectedMaterial.color : `url(#${id}-offcut)`}
                                fillOpacity={activeMove ? 0.72 : 1}
                                stroke={activeMove && !activeMove.valid ? "#b84330" : activeMove ? "#28573b" : "#898476"}
                                strokeWidth={Math.max(3, selectedMaterial.width / 900)}
                              />
                              <text
                                x={rectangle.x + rectangle.width / 2}
                                y={rectangle.y + rectangle.depth / 2}
                                textAnchor="middle"
                                dominantBaseline="middle"
                                className="cut-sheet-number"
                              >
                                #{piece.cutNumber}
                              </text>
                            </g>
                          );
                        })}
                        {transferPreview && transferCut && (
                          <g
                            className="cut-existing-piece"
                            onPointerDown={event => startMoveCut(event, transferCut, transferPreview.rectangle)}
                          >
                            <title>Arrastra para ubicar este corte en la unidad de destino</title>
                            <rect
                              x={transferPreview.rectangle.x}
                              y={transferPreview.rectangle.y}
                              width={transferPreview.rectangle.width}
                              height={transferPreview.rectangle.depth}
                              fill={transferPreview.valid ? selectedMaterial.color : "#d96b54"}
                              fillOpacity="0.72"
                              stroke={transferPreview.valid ? "#28573b" : "#b84330"}
                              strokeWidth={Math.max(3, selectedMaterial.width / 900)}
                            />
                            <text
                              x={transferPreview.rectangle.x + transferPreview.rectangle.width / 2}
                              y={transferPreview.rectangle.y + transferPreview.rectangle.depth / 2}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              className="cut-sheet-number"
                            >
                              #{transferCut.cutNumber}
                            </text>
                          </g>
                        )}
                        {rotationPreview && rotationCut && (
                          <g
                            className="cut-existing-piece"
                            onPointerDown={event => startMoveCut(event, rotationCut, rotationPreview.rectangle)}
                          >
                            <title>Arrastra el corte girado hasta su nueva posición</title>
                            <rect
                              x={rotationPreview.rectangle.x}
                              y={rotationPreview.rectangle.y}
                              width={rotationPreview.rectangle.width}
                              height={rotationPreview.rectangle.depth}
                              fill={rotationPreview.valid ? selectedMaterial.color : "#d96b54"}
                              fillOpacity="0.72"
                              stroke={rotationPreview.valid ? "#28573b" : "#b84330"}
                              strokeWidth={Math.max(3, selectedMaterial.width / 900)}
                            />
                            <text
                              x={rotationPreview.rectangle.x + rotationPreview.rectangle.width / 2}
                              y={rotationPreview.rectangle.y + rotationPreview.rectangle.depth / 2}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              className="cut-sheet-number"
                            >
                              #{rotationCut.cutNumber}
                            </text>
                          </g>
                        )}
                        {kerfGuides.map((guide, index) => (
                          <line
                            key={index}
                            className="cut-kerf-guide"
                            x1={guide.x1}
                            y1={guide.y1}
                            x2={guide.x2}
                            y2={guide.y2}
                          >
                            <title>Material que elimina la sierra: {guide.kerf} mm</title>
                          </line>
                        ))}
                        {draft && (
                          <g pointerEvents="none">
                            <rect
                              x={draft.x}
                              y={draft.y}
                              width={draft.width}
                              height={draft.depth}
                              fill={draftFits ? selectedMaterial.color : "#d96b54"}
                              fillOpacity="0.72"
                              stroke={draftFits ? "#28573b" : "#b84330"}
                              strokeWidth={Math.max(5, selectedMaterial.width / 700)}
                              strokeDasharray={Math.max(12, selectedMaterial.width / 180)}
                            />
                            <text
                              x={draft.x + draft.width / 2}
                              y={draft.y + draft.depth / 2}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              className="cut-sheet-number"
                            >
                              #{nextNumber} · {centimeters(draft.width)} × {centimeters(draft.depth)} cm
                            </text>
                          </g>
                        )}
                        {draft && draftFits && (
                          <>
                            {(["left", "right", "top", "bottom"] as const)
                              .filter(edge => !isLinear || edge === "left" || edge === "right")
                              .map(edge => {
                                const vertical = edge === "top" || edge === "bottom";
                                const cx = edge === "left" ? draft.x
                                  : edge === "right" ? draft.x + draft.width
                                    : draft.x + draft.width / 2;
                                const cy = edge === "top" ? draft.y
                                  : edge === "bottom" ? draft.y + draft.depth
                                    : draft.y + draft.depth / 2;
                                return (
                                  <circle
                                    key={edge}
                                    className={`cut-resize-handle ${vertical ? "vertical" : "horizontal"}`}
                                    cx={cx}
                                    cy={cy}
                                    r={Math.max(20, selectedMaterial.width / 80)}
                                    onPointerDown={event => startResize(event, `resize-${edge}`)}
                                  />
                                );
                              })}
                          </>
                        )}
                      </svg>
                    </div>
                    <div className="cut-edit-controls">
                      <span className="cut-count-label">Siguiente pieza: <strong>#{nextNumber}</strong></span>
                      {draft && (
                        <>
                          <label>
                            <span>{isLinear ? "Largo" : "Ancho"} (cm)</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editingDimension?.axis === "width" ? editingDimension.value : editableCentimeters(draft.width)}
                              onFocus={() => setEditingDimension({ axis: "width", value: editableCentimeters(draft.width) })}
                              onChange={event => changeDraftDimensionInput("width", event.target.value)}
                              onBlur={event => finishDraftDimensionInput("width", event.currentTarget.value)}
                            />
                          </label>
                          <label>
                            <span>{isLinear ? "Sección" : "Largo"} (cm)</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editingDimension?.axis === "depth" ? editingDimension.value : editableCentimeters(draft.depth)}
                              onFocus={() => setEditingDimension({ axis: "depth", value: editableCentimeters(draft.depth) })}
                              onChange={event => changeDraftDimensionInput("depth", event.target.value)}
                              onBlur={event => finishDraftDimensionInput("depth", event.currentTarget.value)}
                              disabled={isLinear}
                            />
                          </label>
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() => {
                              setDraft(null);
                              setDraftError("");
                              setEditingDimension(null);
                              setDimensionError(false);
                            }}
                          >Cancelar</button>
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={!draftFits}
                            onClick={commitDraft}
                          >Hacer corte y agregar al 3D</button>
                        </>
                      )}
                    </div>
                    {draftIssue && <p id={`${id}-draft-issue`} className="cut-draft-error" role="status">{draftIssue}</p>}
                    <div className="cut-sheet-history" aria-label="Cortes realizados en esta unidad">
                      {sheetCuts.map(piece => (
                        <div className="cut-sheet-history-item" key={piece.id}>
                          <span>#{piece.cutNumber} · {piece.name} · {centimeters(piece.width)} × {centimeters(piece.depth)} cm</span>
                          <button
                            type="button"
                            className="secondary-btn"
                            disabled={isLinear || !preferences.allowRotation || !!rotationCut || !!transferCut}
                            title={isLinear ? "No se pueden rotar cortes de material lineal." : "Girar el corte 90°"}
                            aria-label={`Rotar corte #${piece.cutNumber} 90°`}
                            onClick={() => startRotation(piece)}
                          >Rotar 90°</button>
                          <button
                            type="button"
                            className="secondary-btn"
                            disabled={selectedMaterial.quantity < 2 || !!rotationCut || !!transferCut}
                            aria-label={`Mover corte #${piece.cutNumber} a otra lámina`}
                            onClick={() => startTransfer(piece)}
                          >Mover</button>
                        </div>
                      ))}
                      {sheetCuts.length === 0 && <span>Arrastra sobre la lámina para trazar el primer corte.</span>}
                    </div>
                    <p className="cut-snap-hint">
                      El trazo se alinea a bordes y cortes cercanos (hasta {centimeters(cutSnapTolerance)} cm). La línea punteada marca la franja eliminada por la sierra ({preferences.kerf} mm), no un retal.
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
