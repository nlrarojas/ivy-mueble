"use client";

import { useMemo, useState } from "react";
import { planDuplicateSheetAssignments } from "./assembly-duplication";
import { getStockUnitStatus } from "./stock-units";
import type { CuttingPreferences } from "./cutting-optimizer";
import type { CutPiece, Material } from "./types";

export type DuplicateMaterialRequirement = {
  sourceMaterialId: string;
  sourceMaterialName: string;
  thickness: number;
  pieces: Array<{ order: number; width: number; depth: number }>;
};

type Props = {
  requirements: DuplicateMaterialRequirement[];
  materials: Material[];
  existingPieces: CutPiece[];
  preferences: CuttingPreferences;
  defaultAssignments: Record<string, string>;
  error: string;
  onCancel: () => void;
  onConfirm: (assignments: Record<string, string>) => void;
};

export function DuplicateGroupDialog({
  requirements,
  materials,
  existingPieces,
  preferences,
  defaultAssignments,
  error,
  onCancel,
  onConfirm,
}: Props) {
  const canChooseSource = requirements.every(requirement =>
    materials.some(material => material.thickness === requirement.thickness),
  );
  const [assignments, setAssignments] = useState(defaultAssignments);
  const sheetPlan = useMemo(() => planDuplicateSheetAssignments(
    materials,
    existingPieces,
    requirements.flatMap(requirement => {
      const materialId = assignments[requirement.sourceMaterialId];
      return materialId
        ? requirement.pieces.map(piece => ({ ...piece, sourceMaterialId: requirement.sourceMaterialId, materialId }))
        : [];
    }),
    preferences,
  ), [assignments, existingPieces, materials, preferences, requirements]);

  return (
    <div
      className="assembly-dialog-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onCancel();
      }}
      onKeyDown={event => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <section className="assembly-dialog" role="dialog" aria-modal="true" aria-labelledby="duplicate-group-title">
        <h2 id="duplicate-group-title">Duplicar conjunto</h2>
        <p>Selecciona el material de inventario para cada tipo de pieza. Se conservará el espesor del original y se comprobará que haya material suficiente.</p>
        <form
          onSubmit={event => {
            event.preventDefault();
            onConfirm(assignments);
          }}
        >
          <div className="duplicate-material-list">
            {requirements.map((requirement, index) => {
              const compatibleMaterials = materials.filter(material => material.thickness === requirement.thickness);
              return (
                <label className="field" key={requirement.sourceMaterialId}>
                  <span>{requirement.sourceMaterialName} · {requirement.pieces.length} piezas · {requirement.thickness} mm</span>
                  <select
                    value={assignments[requirement.sourceMaterialId] ?? ""}
                    required
                    onChange={event => {
                      setAssignments(current => ({ ...current, [requirement.sourceMaterialId]: event.target.value }));
                    }}
                    autoFocus={index === 0}
                  >
                    <option value="">Selecciona un material</option>
                    {compatibleMaterials.map(material => {
                      const stock = getStockUnitStatus(material, existingPieces, undefined, preferences);
                      return (
                        <option key={material.id} value={material.id}>
                          {material.name} · {material.width} × {material.depth} mm · {stock.available} unidades libres
                        </option>
                      );
                    })}
                  </select>
                  {assignments[requirement.sourceMaterialId] && (
                    <span className={`duplicate-sheet-preview${sheetPlan.unavailableSourceMaterials.includes(requirement.sourceMaterialId) ? " unavailable" : ""}`} aria-live="polite">
                      {sheetPlan.unavailableSourceMaterials.includes(requirement.sourceMaterialId)
                        ? "No hay espacio suficiente en las láminas disponibles."
                        : `Usará ${sheetPlan.sheetsBySourceMaterial[requirement.sourceMaterialId].length > 1 ? "las láminas" : "la lámina"} ${sheetPlan.sheetsBySourceMaterial[requirement.sourceMaterialId].join(", ")}.`}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          {!canChooseSource && <p className="duplicate-dialog-error" role="alert">No hay material compatible con el espesor de todas las piezas.</p>}
          {error && <p className="duplicate-dialog-error" role="alert">{error}</p>}
          <div className="assembly-dialog-actions">
            <button type="button" className="secondary-btn" onClick={onCancel}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={!canChooseSource}>Duplicar conjunto</button>
          </div>
        </form>
      </section>
    </div>
  );
}
