"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { AssemblyPanel } from "./AssemblyPanel";
import { DuplicateGroupDialog, type DuplicateMaterialRequirement } from "./DuplicateGroupDialog";
import { CutsPanel } from "./CutsPanel";
import { CuttingWorkbench, type CutRequest } from "./CuttingWorkbench";
import { HardwarePanel } from "./HardwarePanel";
import { HelpPanel } from "./HelpPanel";
import { MaterialsPanel } from "./MaterialsPanel";
import { placedDimensions } from "./format";
import { defaultCuttingPreferences, optimizeMaterialCuts } from "./cutting-optimizer";
import { cutFitsMaterial, cutOverlapsExisting, nextCutNumber } from "./cutting-layout";
import { canPlaceCutOnStockUnit, canTransferCutToStockUnit, getCutsOnStockUnit, getStockUnitStatus } from "./stock-units";
import { hardwareLibrary, type HardwareKind } from "./hardware";
import { projectApi } from "./project-api";
import { SceneCanvas } from "./SceneCanvas";
import { projectBoxFootprint } from "./assembly-geometry";
import { movePlacedGroup } from "./assembly-groups";
import { materializeLegacyDuplicateCuts, planCutsInInventory } from "./assembly-duplication";
import { addMaterialToInventory, areMaterialsIdentical, mergeIdenticalMaterials } from "./material-inventory";
import { hasAssemblyCollision, snapAssemblyPosition, type AssemblySnapBox } from "./assembly-snapping";
import { addUndoSnapshot, redoDocumentHistory, undoDocumentHistory } from "./document-history";
import { buildProjectExportHtml } from "./project-export";
import {
  createStarterDocument,
  defaultAssemblyArea,
  getActiveFurnitureDocument,
  normalizeProjectDocument,
  type ActiveProjectDocument,
  type CutPiece,
  type FurnitureDocument,
  type Material,
  type PlacedPiece,
  type ProjectDocument,
  type ProjectSummary,
  type StoredProjectDocument,
} from "./types";

type Props = { userName: string };
type Tab = "materials" | "cuts" | "hardware" | "help";

const emptyDocument: ProjectDocument = {
  version: 2,
  materials: [],
  furniture: [{ id: "empty", name: "", pieces: [], placed: [], assemblyArea: defaultAssemblyArea }],
  activeFurnitureId: "empty",
};

function placedFootprintWidth(item: PlacedPiece, pieces: CutPiece[]) {
  const dimensions = placedDimensions(item, pieces);
  if (!dimensions) return 0;
  const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
  return projectBoxFootprint(dimensions.width, dimensions.thickness, dimensions.depth, rotation).width;
}

function getAssemblySnapBoxes(placed: PlacedPiece[], pieces: CutPiece[]): AssemblySnapBox[] {
  return placed.flatMap(item => {
    const dimensions = placedDimensions(item, pieces);
    if (!dimensions) return [];
    const rotation = item.rotation ?? { x: 0, y: 0, z: 0 };
    const footprint = projectBoxFootprint(dimensions.width, dimensions.thickness, dimensions.depth, rotation);
    return [{
      id: item.id,
      kind: item.kind,
      groupId: item.groupId,
      x: item.x,
      y: item.y,
      z: item.z,
      width: footprint.width,
      depth: footprint.depth,
      height: item.kind === "hardware" ? item.height ?? dimensions.thickness : footprint.height,
    }];
  });
}

export function Workspace({ userName }: Props) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("Mi primer mueble");
  const [projectDocument, setProjectDocument] = useState<ProjectDocument>(emptyDocument);
  const document = useMemo(() => getActiveFurnitureDocument(projectDocument), [projectDocument]);
  const activeFurniture = projectDocument.furniture.find(item => item.id === projectDocument.activeFurnitureId);
  const allPieces = useMemo(() => projectDocument.furniture.flatMap(item => item.pieces), [projectDocument.furniture]);
  const documentRef = useRef(projectDocument);
  const undoStackRef = useRef<ProjectDocument[]>([]);
  const redoStackRef = useRef<ProjectDocument[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [groupingSelection, setGroupingSelection] = useState<string[]>([]);
  const [duplicateGroupId, setDuplicateGroupId] = useState<string | null>(null);
  const [duplicateError, setDuplicateError] = useState("");
  const [tab, setTab] = useState<Tab>("materials");
  const [cutMaterialId, setCutMaterialId] = useState("");
  const [stockUnitByMaterial, setStockUnitByMaterial] = useState<Record<string, number>>({});
  const [cuttingOpen, setCuttingOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<"saved" | "saving" | "error">("saved");
  const [error, setError] = useState("");

  const replaceDocument = useCallback((next: StoredProjectDocument) => {
    const normalized = normalizeProjectDocument(next);
    const grouped = mergeIdenticalMaterials(normalized.materials, normalized.furniture);
    const concealedHinge = hardwareLibrary.find(item => item.kind === "concealedHinge");
    const furniture = grouped.furniture.map(item => {
      const placed = concealedHinge && item.placed.some(placedItem =>
        placedItem.kind === "hardware"
        && placedItem.hardwareKind === "concealedHinge"
        && (placedItem.width !== concealedHinge.width || placedItem.depth !== concealedHinge.depth || placedItem.height !== concealedHinge.height),
      )
        ? item.placed.map(placedItem => placedItem.kind === "hardware" && placedItem.hardwareKind === "concealedHinge"
          ? {
              ...placedItem,
              name: concealedHinge.name,
              width: concealedHinge.width,
              depth: concealedHinge.depth,
              height: concealedHinge.height,
            }
          : placedItem)
        : item.placed;
      return placed === item.placed ? item : { ...item, placed };
    });
    const current = { ...normalized, materials: grouped.materials, furniture };
    const materializedPieces = materializeLegacyDuplicateCuts(
      current.materials,
      current.furniture.flatMap(item => item.pieces),
      current.cuttingPreferences ?? defaultCuttingPreferences,
    );
    const materializedById = materializedPieces && new Map(materializedPieces.map(piece => [piece.id, piece]));
    const recovered = materializedById
      ? {
          ...current,
          furniture: current.furniture.map(item => ({
            ...item,
            pieces: item.pieces.map(piece => materializedById.get(piece.id) ?? piece),
          })),
        }
      : current;
    if (!materializedPieces) setError("No se pudieron ubicar algunas copias antiguas en el inventario; revisa la disponibilidad de material.");
    documentRef.current = recovered;
    undoStackRef.current = [];
    redoStackRef.current = [];
    setCanUndo(false);
    setCanRedo(false);
    setGroupingSelection([]);
    setDuplicateGroupId(null);
    setDuplicateError("");
    setStockUnitByMaterial({});
    setProjectDocument(recovered);
  }, []);

  const updateProjectDocument = useCallback((update: (current: ProjectDocument) => ProjectDocument, recordHistory = true) => {
    const current = documentRef.current;
    const next = update(current);
    if (next === current) return;
    if (recordHistory) {
      undoStackRef.current = addUndoSnapshot(undoStackRef.current, current);
      redoStackRef.current = [];
      setCanUndo(true);
      setCanRedo(false);
    }
    documentRef.current = next;
    setProjectDocument(next);
  }, []);

  const updateDocument = useCallback((update: (current: ActiveProjectDocument) => ActiveProjectDocument, recordHistory = true) => {
    updateProjectDocument(current => {
      const active = getActiveFurnitureDocument(current);
      const next = update(active);
      if (next === active) return current;
      return {
        ...current,
        materials: next.materials,
        cuttingPreferences: next.cuttingPreferences,
        furniture: current.furniture.map(item => item.id === current.activeFurnitureId
          ? { ...item, pieces: next.pieces, placed: next.placed, assemblyArea: next.assemblyArea }
          : item),
      };
    }, recordHistory);
  }, [updateProjectDocument]);

  const undo = useCallback(() => {
    const history = undoDocumentHistory(
      undoStackRef.current,
      redoStackRef.current,
      documentRef.current,
    );
    if (!history) return;
    undoStackRef.current = history.undoStack;
    redoStackRef.current = history.redoStack;
    const activeId = history.document.furniture.some(item => item.id === documentRef.current.activeFurnitureId)
      ? documentRef.current.activeFurnitureId
      : history.document.activeFurnitureId;
    const restored = { ...history.document, activeFurnitureId: activeId };
    documentRef.current = restored;
    setProjectDocument(restored);
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const redo = useCallback(() => {
    const history = redoDocumentHistory(
      undoStackRef.current,
      redoStackRef.current,
      documentRef.current,
    );
    if (!history) return;
    undoStackRef.current = history.undoStack;
    redoStackRef.current = history.redoStack;
    const activeId = history.document.furniture.some(item => item.id === documentRef.current.activeFurnitureId)
      ? documentRef.current.activeFurnitureId
      : history.document.activeFurnitureId;
    const restored = { ...history.document, activeFurnitureId: activeId };
    documentRef.current = restored;
    setProjectDocument(restored);
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  useEffect(() => {
    function handleHistoryKey(event: KeyboardEvent) {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.repeat || event.isComposing) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']"))) return;
      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo = (key === "y" && !event.shiftKey) || (key === "z" && event.shiftKey);
      if (!isUndo && !isRedo) return;
      event.preventDefault();
      if (isUndo) undo();
      else redo();
    }
    window.addEventListener("keydown", handleHistoryKey);
    return () => window.removeEventListener("keydown", handleHistoryKey);
  }, [redo, undo]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const saved = await projectApi.list();
        if (!active) return;
        setProjects(saved);
        if (saved[0]) {
          setProjectId(saved[0].id);
          setProjectName(saved[0].name);
          replaceDocument(saved[0].data);
          setCutMaterialId(saved[0].data.materials[0]?.id ?? "");
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "No se pudieron cargar los proyectos.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [replaceDocument]);

  useEffect(() => {
    if (!projectId || loading) return;
    const timer = window.setTimeout(async () => {
      setSaving("saving");
      try {
        const updated = await projectApi.update(projectId, projectName, projectDocument);
        setProjects(current => current.map(project => project.id === updated.id ? updated : project));
        setSaving("saved");
        setError("");
      } catch (reason) {
        setSaving("error");
        setError(reason instanceof Error ? reason.message : "No se pudo guardar el proyecto.");
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [loading, projectDocument, projectId, projectName]);

  const selected = useMemo(() => document.placed.find(item => item.id === selectedId) ?? null, [document.placed, selectedId]);
  const cuttingPreferences = document.cuttingPreferences ?? defaultCuttingPreferences;
  async function createProject() {
    try {
      const name = projects.length === 0 ? "Mi primer mueble" : `Proyecto ${projects.length + 1}`;
      const project = await projectApi.create(name, createStarterDocument());
      setProjects(current => [project, ...current]);
      setProjectId(project.id);
      setProjectName(project.name);
      replaceDocument(project.data);
      setCutMaterialId(project.data.materials[0]?.id ?? "");
      setSelectedId(null);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo crear el proyecto.");
    }
  }

  function selectProject(id: string) {
    const project = projects.find(item => item.id === id);
    if (!project) return;
    setProjectId(project.id);
    setProjectName(project.name);
    replaceDocument(project.data);
    setCutMaterialId(project.data.materials[0]?.id ?? "");
    setSelectedId(null);
  }

  function selectFurniture(id: string) {
    if (!projectDocument.furniture.some(item => item.id === id)) return;
    updateProjectDocument(current => current.activeFurnitureId === id
      ? current
      : { ...current, activeFurnitureId: id }, false);
    setSelectedId(null);
    setGroupingSelection([]);
    setDuplicateGroupId(null);
    setDuplicateError("");
  }

  function addFurniture() {
    if (projectDocument.furniture.length >= 100) return;
    let number = projectDocument.furniture.length + 1;
    while (projectDocument.furniture.some(item => item.name === `Mueble ${number}`)) number += 1;
    const furniture: FurnitureDocument = {
      id: crypto.randomUUID(),
      name: `Mueble ${number}`,
      pieces: [],
      placed: [],
      assemblyArea: defaultAssemblyArea,
    };
    updateProjectDocument(current => ({
      ...current,
      furniture: [...current.furniture, furniture],
      activeFurnitureId: furniture.id,
    }));
    setSelectedId(null);
    setGroupingSelection([]);
    setDuplicateGroupId(null);
  }

  function renameFurniture(name: string) {
    if (!activeFurniture) return;
    updateProjectDocument(current => ({
      ...current,
      furniture: current.furniture.map(item => item.id === current.activeFurnitureId ? { ...item, name } : item),
    }), false);
  }

  function deleteFurniture() {
    if (!activeFurniture || projectDocument.furniture.length <= 1) return;
    if (!window.confirm(`¿Eliminar "${activeFurniture.name}" y sus cortes permanentemente?`)) return;
    const remaining = projectDocument.furniture.filter(item => item.id !== activeFurniture.id);
    const nextActive = remaining[0];
    if (!nextActive) return;
    updateProjectDocument(current => ({
      ...current,
      furniture: remaining,
      activeFurnitureId: nextActive.id,
    }));
    setSelectedId(null);
    setGroupingSelection([]);
    setDuplicateGroupId(null);
    setDuplicateError("");
  }

  async function deleteCurrentProject() {
    if (!projectId || !window.confirm(`¿Eliminar "${projectName}" permanentemente?`)) return;
    try {
      await projectApi.remove(projectId);
      const remaining = projects.filter(project => project.id !== projectId);
      setProjects(remaining);
      setProjectId(null);
      setSelectedId(null);
      if (remaining[0]) selectProject(remaining[0].id);
      else {
        const project = await projectApi.create("Mi primer mueble", createStarterDocument());
        setProjects([project]);
        setProjectId(project.id);
        setProjectName(project.name);
        replaceDocument(project.data);
        setCutMaterialId(project.data.materials[0]?.id ?? "");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo eliminar el proyecto.");
    }
  }

  function addMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const type = String(form.get("type") ?? "Tablero") as Material["type"];
    const width = Number(form.get("width"));
    const depth = Number(form.get("depth"));
    const thickness = Number(form.get("thickness"));
    const quantity = Number(form.get("quantity"));
    if (!name || [width, depth, thickness, quantity].some(value => !Number.isSafeInteger(value) || value <= 0)) {
      setError("Usa un nombre y dimensiones enteras mayores que cero.");
      return;
    }
    if (quantity > 100000) {
      setError("La cantidad no puede superar 100000 unidades.");
      return;
    }
    const colors: Record<Material["type"], string> = { Tablero: "#d8d0bd", Madera: "#c9925e", Metal: "#879493", Otro: "#a995bb" };
    const material: Material = { id: crypto.randomUUID(), name, type, width, depth, thickness, quantity, color: colors[type] };
    const existing = documentRef.current.materials.find(candidate => areMaterialsIdentical(candidate, material));
    if (existing && existing.quantity + quantity > 100000) {
      setError("La cantidad total de este material no puede superar 100000 unidades.");
      return;
    }
    updateDocument(current => ({ ...current, materials: addMaterialToInventory(current.materials, material) }));
    setCutMaterialId(existing?.id ?? material.id);
    event.currentTarget.reset();
    setError("");
  }

  function deleteMaterial(id: string) {
    const material = documentRef.current.materials.find(candidate => candidate.id === id);
    if (!material) return;
    if (documentRef.current.furniture.some(item => item.pieces.some(piece => piece.materialId === id))) {
      setError(`No se puede eliminar «${material.name}» porque tiene cortes asociados.`);
      return;
    }

    updateDocument(current => ({
      ...current,
      materials: current.materials.filter(candidate => candidate.id !== id),
    }));
    setCutMaterialId(current => current === id
      ? documentRef.current.materials.find(candidate => candidate.id !== id)?.id ?? ""
      : current);
    setStockUnitByMaterial(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setError("");
  }

  function deleteCut(id: string) {
    if (document.pieces.find(piece => piece.id === id)?.cutNumber !== undefined) return;
    updateDocument(current => ({ ...current, pieces: current.pieces.filter(piece => piece.id !== id) }));
  }

  function commitCut(cut: CutRequest) {
    const material = document.materials.find(item => item.id === cut.materialId);
    if (!material || cut.stockUnit > material.quantity || !cutFitsMaterial(cut, material)) {
      setError("El corte debe quedar dentro de una unidad disponible del material.");
      return;
    }
    const sheetCuts = getCutsOnStockUnit(allPieces, cut.materialId, cut.stockUnit);
    if (cutOverlapsExisting(cut, sheetCuts, cuttingPreferences.kerf)) {
      setError("El corte se cruza con otro o no deja espacio para la sierra.");
      return;
    }

    const number = nextCutNumber(allPieces);
    const piece: CutPiece = {
      id: crypto.randomUUID(),
      name: `Corte #${number}`,
      materialId: material.id,
      width: cut.width,
      depth: cut.depth,
      thickness: material.thickness,
      color: material.color,
      placed: true,
      cutNumber: number,
      stockUnit: cut.stockUnit,
      cutX: cut.x,
      cutY: cut.y,
      cutKerf: cuttingPreferences.kerf,
    };
    const x = Math.min(100_000, document.placed.reduce((rightmost, item) => {
      return Math.max(rightmost, item.x + placedFootprintWidth(item, document.pieces) + 100);
    }, 0));
    const placedPiece: PlacedPiece = {
      id: crypto.randomUUID(),
      kind: "cut",
      sourceId: piece.id,
      x,
      y: 0,
      z: 0,
      color: piece.color,
    };
    updateDocument(current => ({
      ...current,
      pieces: [...current.pieces, piece],
      placed: [...current.placed, placedPiece],
    }));
    setSelectedId(placedPiece.id);
    setError("");
  }

  function optimizeCuts() {
    setError("");
    const optimizedById = new Map<string, CutPiece>();
    const firstSheetByMaterial: Record<string, number> = {};
    let optimizedSheetCount = 0;

    for (const material of document.materials) {
      const materialPieces = allPieces.filter(piece => piece.materialId === material.id);
      if (materialPieces.length === 0) continue;

      const optimized = optimizeMaterialCuts(material, materialPieces, cuttingPreferences);
      if (!optimized) {
        setError(`No se pudieron acomodar todos los cortes de «${material.name}» con el inventario actual; no se cambió ningún corte.`);
        return;
      }

      const sheets = [...new Set(optimized.map(piece => piece.stockUnit))]
        .filter((sheet): sheet is number => sheet !== undefined)
        .sort((first, second) => first - second);
      const currentlyUsed = getStockUnitStatus(material, materialPieces, undefined, cuttingPreferences).used;
      if (sheets.length > currentlyUsed) {
        setError(`El optimizador necesitaría más láminas de «${material.name}» que el acomodo actual; no se cambió ningún corte.`);
        return;
      }
      if (sheets.length === 0) {
        setError(`No se pudo determinar una lámina para los cortes de «${material.name}».`);
        return;
      }

      firstSheetByMaterial[material.id] = sheets[0];
      optimizedSheetCount += sheets.length;
      optimized.forEach(piece => optimizedById.set(piece.id, piece));
    }

    if (optimizedById.size !== allPieces.length) {
      setError("Hay cortes asociados a materiales que no están en el inventario; no se cambió ningún corte.");
      return;
    }

    const changed = allPieces.some(piece => {
      const optimized = optimizedById.get(piece.id);
      return !optimized
        || piece.stockUnit !== optimized.stockUnit
        || piece.cutX !== optimized.cutX
        || piece.cutY !== optimized.cutY
        || piece.cutRotated !== optimized.cutRotated
        || piece.cutKerf !== optimized.cutKerf;
    });
    if (!changed) {
      setStockUnitByMaterial(current => ({ ...current, ...firstSheetByMaterial }));
      setError("Los cortes ya coinciden con el acomodo calculado.");
      return;
    }

    const currentlyUsedSheets = document.materials.reduce(
      (total, material) => total + getStockUnitStatus(material, allPieces, undefined, cuttingPreferences).used,
      0,
    );
    if (!window.confirm(
      `Se reorganizarán los cortes de todos los muebles. El uso estimado pasará de ${currentlyUsedSheets} a ${optimizedSheetCount} láminas. Las dimensiones y la cantidad de cortes no cambiarán. Puedes deshacerlo con Ctrl+Z. ¿Continuar?`,
    )) return;

    updateProjectDocument(current => ({
      ...current,
      furniture: current.furniture.map(item => ({
        ...item,
        pieces: item.pieces.map(piece => optimizedById.get(piece.id) ?? piece),
      })),
    }));
    setStockUnitByMaterial(current => ({ ...current, ...firstSheetByMaterial }));
  }

  function moveCut(id: string, x: number, y: number, cutRotated: boolean) {
    const current = documentRef.current;
    const owner = current.furniture.find(item => item.pieces.some(candidate => candidate.id === id));
    const piece = owner?.pieces.find(candidate => candidate.id === id);
    const material = piece && current.materials.find(candidate => candidate.id === piece.materialId);
    if (!piece || !material || piece.stockUnit === undefined || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)) {
      setError("No se pudo mover el corte porque ya no está disponible en esta lámina.");
      return;
    }

    const movedPiece = { ...piece, cutX: x, cutY: y, cutRotated };
    const allPieces = current.furniture.flatMap(item => item.pieces);
    const preferences = current.cuttingPreferences ?? defaultCuttingPreferences;
    if (!canPlaceCutOnStockUnit(movedPiece, material, allPieces, piece.stockUnit, x, y, preferences.kerf)) {
      setError("No se movió el corte: debe quedar dentro de la lámina y sin solaparse con otros cortes.");
      return;
    }

    if (piece.cutX === x && piece.cutY === y && piece.cutRotated === cutRotated) return;
    updateProjectDocument(document => ({
      ...document,
      furniture: document.furniture.map(item => item.id === owner?.id
        ? {
            ...item,
            pieces: item.pieces.map(candidate =>
              candidate.id === id ? movedPiece : candidate,
            ),
          }
        : item),
    }));
    setError("");
  }

  function transferCut(id: string, stockUnit: number, x: number, y: number, cutRotated: boolean) {
    const current = documentRef.current;
    const owner = current.furniture.find(item => item.pieces.some(candidate => candidate.id === id));
    const piece = owner?.pieces.find(candidate => candidate.id === id);
    const material = piece && current.materials.find(candidate => candidate.id === piece.materialId);
    const allPieces = current.furniture.flatMap(item => item.pieces);
    const preferences = current.cuttingPreferences ?? defaultCuttingPreferences;
    if (!piece || !owner || !material
      || !canTransferCutToStockUnit(
        { ...piece, cutRotated },
        material,
        allPieces,
        stockUnit,
        x,
        y,
        preferences.kerf,
      )) {
      setError("No se movió el corte: elige otra unidad con espacio suficiente y sin solapamientos.");
      return;
    }

    updateProjectDocument(document => ({
      ...document,
      furniture: document.furniture.map(item => item.id === owner.id
        ? {
            ...item,
            pieces: item.pieces.map(candidate =>
              candidate.id === id ? { ...candidate, stockUnit, cutX: x, cutY: y, cutRotated } : candidate,
            ),
          }
        : item),
    }));
    setStockUnitByMaterial(currentUnits => ({ ...currentUnits, [material.id]: stockUnit }));
    setError("");
  }

  const handleDropPiece = useCallback((pieceId: string, x: number, y: number) => {
    const piece = document.pieces.find(item => item.id === pieceId && !item.placed);
    if (!piece) return;
    const item: PlacedPiece = { id: crypto.randomUUID(), kind: "cut", sourceId: piece.id, x, y, z: 0, color: piece.color };
    const boxes = getAssemblySnapBoxes([...document.placed, item], document.pieces);
    const placement = snapAssemblyPosition(item.id, { x, y, z: 0 }, boxes);
    const placedItem = { ...item, ...placement };
    if (hasAssemblyCollision(item.id, boxes.map(box => box.id === item.id ? { ...box, x: placedItem.x, y: placedItem.y, z: placedItem.z } : box))) {
      setError("No hay espacio libre para colocar la pieza sin atravesar otra.");
      return;
    }
    updateDocument(current => ({
      ...current,
      pieces: current.pieces.map(candidate => candidate.id === piece.id ? { ...candidate, placed: true } : candidate),
      placed: [...current.placed, placedItem],
    }));
    setSelectedId(placedItem.id);
    setError("");
  }, [document.pieces, document.placed, updateDocument]);

  function addHardware(kind: HardwareKind) {
    const model = hardwareLibrary.find(item => item.kind === kind);
    if (!model) return;
    const x = document.placed.reduce((rightmost, placed) => {
      return Math.max(rightmost, placed.x + placedFootprintWidth(placed, document.pieces));
    }, 0) + 200;
    const item: PlacedPiece = {
      id: crypto.randomUUID(), kind: "hardware", hardwareKind: model.kind, name: model.name,
      width: model.width, depth: model.depth, height: model.height, color: model.color, x, y: 0, z: 0,
    };
    updateDocument(current => ({ ...current, placed: [...current.placed, item] }));
    setSelectedId(item.id);
  }

  function updatePosition(axis: "x" | "y" | "z", value: number) {
    if (!selected || !Number.isFinite(value)) return;
    const safeValue = Math.min(100_000, Math.max(0, value));
    const requested = { x: selected.x, y: selected.y, z: selected.z, [axis]: safeValue };
    const placement = snapAssemblyPosition(selected.id, requested, getAssemblySnapBoxes(document.placed, document.pieces));
    if (placement.blocked) setError("La pieza llegó al límite de otra; no se permite atravesarla.");
    updateDocument(current => ({
      ...current,
      placed: movePlacedGroup(current.placed, selected.id, placement),
    }));
  }

  function updateRotation(axis: "x" | "y" | "z", value: number) {
    if (!selected || !Number.isFinite(value)) return;
    const safeValue = Math.min(360, Math.max(-360, value));
    const rotated = document.placed.map(item => item.id === selected.id
      ? { ...item, rotation: { x: 0, y: 0, z: 0, ...item.rotation, [axis]: safeValue } }
      : item);
    if (selected.kind === "cut" && hasAssemblyCollision(selected.id, getAssemblySnapBoxes(rotated, document.pieces))) {
      setError("Ese giro atravesaría otra pieza. Ajusta la posición o el ángulo.");
      return;
    }
    updateDocument(current => ({
      ...current,
      placed: rotated,
    }));
    setError("");
  }

  function movePlaced(id: string, x: number, y: number, z: number, recordHistory: boolean) {
    const safeX = Number.isFinite(x) ? Math.min(100_000, Math.max(0, x)) : 0;
    const safeY = Number.isFinite(y) ? Math.min(100_000, Math.max(0, y)) : 0;
    const safeZ = Number.isFinite(z) ? Math.min(100_000, Math.max(0, z)) : 0;
    updateDocument(current => {
      const placed = movePlacedGroup(current.placed, id, { x: safeX, y: safeY, z: safeZ });
      return placed === current.placed ? current : { ...current, placed };
    }, recordHistory);
  }

  function groupPlaced(ids: string[]) {
    if (ids.length < 2) return;
    const groupId = crypto.randomUUID();
    const selectedIds = new Set(ids);
    updateDocument(current => ({
      ...current,
      placed: current.placed.map(item => selectedIds.has(item.id) ? { ...item, groupId } : item),
    }));
    setSelectedId(ids[0]);
    setGroupingSelection([]);
  }

  function toggleGroupingSelection(id: string) {
    setGroupingSelection(current => current.includes(id)
      ? current.filter(selected => selected !== id)
      : [...current, id]);
  }

  function getDuplicateRequirements(groupId: string): DuplicateMaterialRequirement[] {
    const requirements = new Map<string, DuplicateMaterialRequirement>();
    let order = 0;
    for (const item of document.placed.filter(candidate => candidate.groupId === groupId && candidate.kind === "cut")) {
      const piece = document.pieces.find(candidate => candidate.id === item.sourceId);
      if (!piece) continue;
      const requirement = requirements.get(piece.materialId) ?? {
        sourceMaterialId: piece.materialId,
        sourceMaterialName: document.materials.find(material => material.id === piece.materialId)?.name ?? "Material sin inventario",
        thickness: piece.thickness,
        pieces: [],
      };
      requirement.pieces.push({ order: order++, width: piece.width, depth: piece.depth });
      requirements.set(piece.materialId, requirement);
    }
    return [...requirements.values()];
  }

  function duplicateGroup(groupId: string, assignments: Record<string, string>, reportErrors = false) {
    const fail = (message: string) => {
      setDuplicateError(message);
      if (reportErrors) setError(message);
    };
    const members = document.placed.filter(item => item.groupId === groupId);
    if (members.length < 2) {
      fail("El conjunto ya no está disponible para duplicar.");
      return;
    }

    const copiedPieces: CutPiece[] = [];
    const copiedPieceByPlacedId = new Map<string, CutPiece>();
    const plannedPiecesById = new Map<string, CutPiece>();
    let cutNumber = nextCutNumber(allPieces);
    for (const item of members) {
      if (item.kind !== "cut") continue;
      const sourcePiece = document.pieces.find(piece => piece.id === item.sourceId);
      if (!sourcePiece) {
        fail("No se encontró el corte original de una pieza.");
        return;
      }
      const material = document.materials.find(candidate => candidate.id === assignments[sourcePiece.materialId]);
      if (!material || material.thickness !== sourcePiece.thickness) {
        fail("Selecciona un material de inventario con el mismo espesor para cada tipo de pieza.");
        return;
      }
      const copy: CutPiece = {
        ...sourcePiece,
        id: crypto.randomUUID(),
        name: `Copia de ${sourcePiece.name}`,
        materialId: material.id,
        thickness: material.thickness,
        color: material.color,
        placed: true,
        cutNumber: cutNumber++,
        stockUnit: undefined,
        cutX: undefined,
        cutY: undefined,
        cutKerf: undefined,
      };
      copiedPieces.push(copy);
      copiedPieceByPlacedId.set(item.id, copy);
    }

    for (const material of document.materials) {
      const additions = copiedPieces.filter(piece => piece.materialId === material.id);
      if (additions.length === 0) continue;
      const plannedPieces = planCutsInInventory(material, allPieces, additions, cuttingPreferences);
      if (!plannedPieces) {
        fail(`No hay material suficiente de «${material.name}» para los cortes duplicados.`);
        return;
      }
      for (const piece of plannedPieces) plannedPiecesById.set(piece.id, piece);
    }

    const minGroupX = Math.min(...members.map(item => item.x));
    const sceneRight = document.placed.reduce(
      (right, item) => Math.max(right, item.x + placedFootprintWidth(item, document.pieces)),
      0,
    );
    const offsetX = sceneRight + 100 - minGroupX;
    const copyRight = Math.max(...members.map(item =>
      item.x + offsetX + placedFootprintWidth(item, document.pieces),
    ));
    if (copyRight > 100_000) {
      fail("No hay espacio suficiente en el plano para colocar el conjunto duplicado.");
      return;
    }

    const newGroupId = crypto.randomUUID();
    const copiedPlaced = members.map(item => {
      const copy: PlacedPiece = {
        ...item,
        id: crypto.randomUUID(),
        groupId: newGroupId,
        x: item.x + offsetX,
      };
      const copiedPiece = copiedPieceByPlacedId.get(item.id);
      return copiedPiece
        ? { ...copy, sourceId: copiedPiece.id, color: copiedPiece.color }
        : copy;
    });
    const materializedExistingPieces = allPieces.map(piece => plannedPiecesById.get(piece.id) ?? piece);
    const materializedCopiedPieces = copiedPieces.map(piece => plannedPiecesById.get(piece.id) ?? piece);
    const inventoryPieces = [...materializedExistingPieces, ...materializedCopiedPieces];
    const allPlaced = [...document.placed, ...copiedPlaced];
    const newBoxes = getAssemblySnapBoxes(allPlaced, inventoryPieces);
    if (copiedPlaced.some(item => hasAssemblyCollision(item.id, newBoxes))) {
      fail("No se pudo colocar el conjunto sin atravesar otras piezas.");
      return;
    }

    updateProjectDocument(current => ({
      ...current,
      furniture: current.furniture.map(item => ({
        ...item,
        pieces: [
          ...item.pieces.map(piece => plannedPiecesById.get(piece.id) ?? piece),
          ...(item.id === current.activeFurnitureId ? materializedCopiedPieces : []),
        ],
        placed: item.id === current.activeFurnitureId ? [...item.placed, ...copiedPlaced] : item.placed,
      })),
    }));
    setSelectedId(copiedPlaced[0].id);
    setGroupingSelection([]);
    setDuplicateGroupId(null);
    setDuplicateError("");
    setError("");
  }

  function openDuplicateGroup(groupId: string) {
    setDuplicateError("");
    const members = document.placed.filter(item => item.groupId === groupId);
    const requirements = getDuplicateRequirements(groupId);
    if (members.some(item => item.kind === "cut") && !requirements.length) {
      setError("No se encontró el corte original de las piezas del conjunto.");
      return;
    }
    if (!requirements.length) {
      duplicateGroup(groupId, {}, true);
      return;
    }
    setDuplicateGroupId(groupId);
  }

  function ungroupPlaced(groupId: string) {
    updateDocument(current => ({
      ...current,
      placed: current.placed.map(item => {
        if (item.groupId !== groupId) return item;
        return { ...item, groupId: undefined };
      }),
    }));
  }

  const removePlaced = useCallback((item: PlacedPiece) => {
    const currentFurniture = documentRef.current.furniture.find(candidate =>
      candidate.id === documentRef.current.activeFurnitureId,
    );
    const returnedCut = item.kind === "cut"
      ? currentFurniture?.pieces.find(piece => piece.id === item.sourceId)
      : undefined;
    if (returnedCut) {
      setCutMaterialId(returnedCut.materialId);
      setStockUnitByMaterial(current => ({
        ...current,
        [returnedCut.materialId]: returnedCut.stockUnit ?? 1,
      }));
      setCuttingOpen(true);
    }
    updateDocument(current => ({
      ...current,
      pieces: item.kind === "cut"
        ? current.pieces.filter(piece => piece.id !== item.sourceId)
        : current.pieces,
      placed: current.placed.filter(candidate => candidate.id !== item.id),
    }));
    setSelectedId(null);
    setGroupingSelection(current => current.filter(id => id !== item.id));
  }, [updateDocument]);

  const unplaceCut = useCallback((item: PlacedPiece) => {
    if (item.kind !== "cut") return;
    if (!item.sourceId) {
      setError("No se pudo descolocar la pieza porque no tiene un corte asociado.");
      return;
    }
    const currentFurniture = documentRef.current.furniture.find(candidate =>
      candidate.id === documentRef.current.activeFurnitureId,
    );
    if (!currentFurniture?.pieces.some(piece => piece.id === item.sourceId)
      || !currentFurniture.placed.some(candidate => candidate.id === item.id)) {
      setError("No se pudo descolocar la pieza porque su corte original no está disponible.");
      return;
    }

    updateDocument(current => {
      const remainingPlaced = current.placed.filter(candidate => candidate.id !== item.id);
      const remainingGroupCount = item.groupId
        ? remainingPlaced.filter(candidate => candidate.groupId === item.groupId).length
        : 0;
      const placed = item.groupId && remainingGroupCount < 2
        ? remainingPlaced.map(candidate => candidate.groupId === item.groupId
            ? { ...candidate, groupId: undefined }
            : candidate)
        : remainingPlaced;
      return {
        ...current,
        pieces: current.pieces.map(piece =>
          piece.id === item.sourceId ? { ...piece, placed: false } : piece,
        ),
        placed,
      };
    });
    setSelectedId(null);
    setGroupingSelection(current => current.filter(id => id !== item.id));
    setError("");
  }, [updateDocument]);

  useEffect(() => {
    function handleDeleteKey(event: KeyboardEvent) {
      if (event.key !== "Delete" || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || !selected) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']"))) return;
      event.preventDefault();
      removePlaced(selected);
    }

    window.addEventListener("keydown", handleDeleteKey);
    return () => window.removeEventListener("keydown", handleDeleteKey);
  }, [removePlaced, selected]);

  function clearScene() {
    if (document.placed.length === 0) return;
    const returnedCuts = document.placed
      .filter(item => item.kind === "cut")
      .map(item => document.pieces.find(piece => piece.id === item.sourceId))
      .filter((piece): piece is CutPiece => piece !== undefined);
    const returnedCutIds = new Set(returnedCuts.map(piece => piece.id));
    const firstReturnedCut = returnedCuts[0];
    if (firstReturnedCut) {
      setCutMaterialId(firstReturnedCut.materialId);
      setStockUnitByMaterial(current => ({
        ...current,
        [firstReturnedCut.materialId]: firstReturnedCut.stockUnit ?? 1,
      }));
      setCuttingOpen(true);
    }
    updateDocument(current => ({
      ...current,
      pieces: current.pieces.filter(piece => !returnedCutIds.has(piece.id)),
      placed: [],
    }));
    setSelectedId(null);
    setGroupingSelection([]);
  }

  async function signOut() {
    try {
      const result = await authClient.signOut();
      if (result.error) setError(result.error.message ?? "No se pudo cerrar la sesión.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo conectar con el servidor.");
    }
  }

  function exportProject() {
    const reportWindow = window.open("", "_blank");
    if (!reportWindow) {
      setError("Permite ventanas emergentes para abrir el informe de exportación.");
      return;
    }
    reportWindow.opener = null;
    reportWindow.document.open();
    reportWindow.document.write(buildProjectExportHtml({
      name: projectName,
      materials: projectDocument.materials,
      furniture: projectDocument.furniture,
    }));
    reportWindow.document.close();
    reportWindow.focus();
    setError("");
  }

  if (loading) return <main className="loading-screen">Cargando tus proyectos…</main>;
  if (error && !projectId) return <main className="loading-screen error-text">{error}</main>;
  if (!projectId) return (
    <main className="welcome-project">
      <div className="auth-card">
        <div className="brand"><div className="brand-mark">T</div><div><div className="brand-name">tablero</div><div className="brand-sub">Diseño de muebles a tu medida</div></div></div>
        <h1>Tu primer proyecto</h1>
        <p className="auth-intro">Crea un espacio para organizar materiales, cortes y el ensamblaje 3D de tu mueble.</p>
        <button className="primary-btn" onClick={() => void createProject()}>Crear mi primer mueble</button>
      </div>
    </main>
  );

  const duplicateRequirements = duplicateGroupId ? getDuplicateRequirements(duplicateGroupId) : [];
  const duplicateDefaults = Object.fromEntries(duplicateRequirements.map(requirement => {
    const material = document.materials.find(candidate =>
      candidate.id === requirement.sourceMaterialId && candidate.thickness === requirement.thickness,
    ) ?? document.materials.find(candidate => candidate.thickness === requirement.thickness);
    return [requirement.sourceMaterialId, material?.id ?? ""];
  }));

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark">T</div>
          <div><div className="brand-name">tablero</div><div className="brand-sub">Diseño de muebles a tu medida</div></div>
        </div>
        <div className="header-right">
          <button className="secondary-btn history-btn" onClick={undo} disabled={!canUndo} title="Deshacer último cambio (Ctrl+Z / ⌘Z)" aria-label="Deshacer último cambio">↶ <span>Deshacer</span></button>
          <button className="secondary-btn history-btn" onClick={redo} disabled={!canRedo} title="Rehacer último cambio (Ctrl+Y / Ctrl+Shift+Z)" aria-label="Rehacer último cambio">↷ <span>Rehacer</span></button>
          <span className={`save-state ${saving === "error" ? "save-error" : ""}`}>
            {saving === "saving" ? "Guardando…" : saving === "error" ? "Error al guardar" : "Guardado"}
          </span>
          <select className="project-select" value={projectId} onChange={event => selectProject(event.target.value)} aria-label="Proyecto actual">
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <button className="user-button" title={userName}>{userName.slice(0, 1).toUpperCase()}</button>
          <button className="secondary-btn signout-btn" onClick={signOut}>Salir</button>
        </div>
      </header>
      <main className="layout">
        <aside className="sidebar left-sidebar">
          <div className="sidebar-heading">
            <div className="eyebrow">Taller</div>
            <div className="sidebar-title">{tab === "help" ? "Guía del taller" : "Materiales y piezas"}</div>
          </div>
          <div className="tabs" role="tablist" aria-label="Secciones del taller">
            {(["materials", "cuts", "hardware", "help"] as const).map(item => (
              <button key={item} className={`tab ${tab === item ? "active" : ""}`} onClick={() => setTab(item)} role="tab" aria-selected={tab === item}>
                {item === "materials" ? "Materiales" : item === "cuts" ? "Cortes" : item === "hardware" ? "Herrajes" : "Ayuda"}
              </button>
            ))}
          </div>
          {tab === "materials" && <MaterialsPanel materials={document.materials} pieces={allPieces} preferences={cuttingPreferences} selectedMaterialId={cutMaterialId} onSelectMaterial={setCutMaterialId} onAddMaterial={addMaterial} />}
          {tab === "cuts" && <CutsPanel pieces={document.pieces} onDeleteCut={deleteCut} />}
          {tab === "hardware" && <HardwarePanel onAddHardware={addHardware} />}
          {tab === "help" && <HelpPanel />}
        </aside>
        <section className="workspace">
          <div className="workspace-top">
            <div>
              <div className="eyebrow">Espacio de trabajo</div>
              <input className="project-name" aria-label="Nombre del proyecto" value={projectName} maxLength={100} onChange={event => setProjectName(event.target.value)} />
              <div className="workspace-subtitle">Dimensiona el material arriba y arma el mueble en 3D abajo.</div>
            </div>
            <div className="toolbar">
              <button className="secondary-btn" onClick={exportProject}>Exportar</button>
              <button className="secondary-btn" onClick={createProject}>＋ Proyecto</button>
              <button className="secondary-btn" onClick={deleteCurrentProject}>Eliminar proyecto</button>
            </div>
          </div>
          <div className="furniture-toolbar">
            <label>
              <span>Mueble</span>
              <select value={projectDocument.activeFurnitureId} onChange={event => selectFurniture(event.target.value)}>
                {projectDocument.furniture.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="furniture-name-field">
              <span>Nombre</span>
              <input
                key={activeFurniture?.id}
                defaultValue={activeFurniture?.name ?? ""}
                maxLength={100}
                onBlur={event => {
                  const name = event.currentTarget.value.trim();
                  if (name) renameFurniture(name);
                  else event.currentTarget.value = activeFurniture?.name ?? "";
                }}
              />
            </label>
            <button
              type="button"
              className="secondary-btn"
              onClick={addFurniture}
              disabled={projectDocument.furniture.length >= 100}
              title="Máximo 100 muebles por proyecto"
            >＋ Mueble</button>
            <button
              type="button"
              className="secondary-btn"
              onClick={deleteFurniture}
              disabled={projectDocument.furniture.length <= 1}
            >Eliminar mueble</button>
          </div>
          {error && <div className="inline-error" role="alert">{error}<button onClick={() => setError("")} aria-label="Cerrar">×</button></div>}
          <CuttingWorkbench
            materials={document.materials}
            pieces={allPieces}
            selectedMaterialId={cutMaterialId}
            preferences={cuttingPreferences}
            stockUnitByMaterial={stockUnitByMaterial}
            open={cuttingOpen}
            onToggle={() => setCuttingOpen(open => !open)}
            onSelectMaterial={setCutMaterialId}
            onDeleteMaterial={deleteMaterial}
            onStockUnitChange={(materialId, unit) => setStockUnitByMaterial(current => ({ ...current, [materialId]: unit }))}
            onChangePreferences={preferences => updateDocument(current => ({ ...current, cuttingPreferences: preferences }))}
            onOptimizeCuts={optimizeCuts}
            onCommitCut={commitCut}
            onMoveCut={moveCut}
            onTransferCut={transferCut}
          />
          <section className="assembly-workspace">
            <header className="assembly-workspace-header">
              <div>
                <div className="eyebrow">Ensamblaje</div>
                <strong>Área de ensamblaje 3D</strong>
                <span>Las piezas confirmadas desde el banco de corte se agregan aquí.</span>
              </div>
              <button className="secondary-btn" onClick={clearScene}>Limpiar plano</button>
            </header>
            <div className="canvas-wrap">
              <SceneCanvas
                pieces={document.pieces}
                placed={document.placed}
                selectedId={selectedId}
                groupingSelection={groupingSelection}
                onSelect={setSelectedId}
                onToggleGroupingSelection={toggleGroupingSelection}
                onDropPiece={handleDropPiece}
                onMovePlaced={movePlaced}
              />
              {document.placed.length === 0 && (
                <div className="empty-state"><div className="empty-icon">◇</div><strong>Tu plano está listo</strong><span>Confirma un corte o agrega herrajes para comenzar.</span></div>
              )}
            </div>
            <div className="canvas-footer"><span>Dimensiones en mm</span></div>
          </section>
        </section>
        <AssemblyPanel
          placed={document.placed}
          pieces={document.pieces}
          selectedId={selectedId}
          groupingSelection={groupingSelection}
          onSelect={setSelectedId}
          onToggleGroupingSelection={toggleGroupingSelection}
          onClearGroupingSelection={() => setGroupingSelection([])}
          onRemove={removePlaced}
          onUnplaceCut={unplaceCut}
          onGroup={groupPlaced}
          onUngroup={ungroupPlaced}
          onDuplicateGroup={openDuplicateGroup}
          onPositionChange={updatePosition}
          onRotationChange={updateRotation}
        />
      </main>
      {duplicateGroupId && (
        <DuplicateGroupDialog
          key={duplicateGroupId}
          requirements={duplicateRequirements}
          materials={document.materials}
          existingPieces={allPieces}
          preferences={cuttingPreferences}
          defaultAssignments={duplicateDefaults}
          error={duplicateError}
          onCancel={() => {
            setDuplicateGroupId(null);
            setDuplicateError("");
          }}
          onConfirm={assignments => duplicateGroup(duplicateGroupId, assignments)}
        />
      )}
    </div>
  );
}
