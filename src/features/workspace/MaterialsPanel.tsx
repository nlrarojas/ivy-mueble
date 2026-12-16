"use client";

import { useRef, type FormEvent } from "react";
import { formatDimension, freeMaterialUnits } from "./format";
import type { CuttingPreferences } from "./cutting-optimizer";
import type { CutPiece, Material } from "./types";

type Props = {
  materials: Material[];
  pieces: CutPiece[];
  preferences: CuttingPreferences;
  selectedMaterialId: string;
  onSelectMaterial: (id: string) => void;
  onAddMaterial: (event: FormEvent<HTMLFormElement>) => void;
};

export function MaterialsPanel({ materials, pieces, preferences, selectedMaterialId, onSelectMaterial, onAddMaterial }: Props) {
  const formRef = useRef<HTMLFormElement>(null);

  function selectMaterial(material: Material) {
    onSelectMaterial(material.id);
    const form = formRef.current;
    if (!form) return;

    const values: Record<string, string> = {
      name: material.name,
      type: material.type,
      quantity: "1",
      width: String(material.width),
      depth: String(material.depth),
      thickness: String(material.thickness),
    };
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value;
    }
  }

  return (
    <div className="panel-content">
      <p className="section-label">Materia prima disponible</p>
      <div className="material-list">
        {materials.map(material => (
          <button type="button" key={material.id} className={`material-card ${selectedMaterialId === material.id ? "selected" : ""}`} onClick={() => selectMaterial(material)}>
            <span className="swatch" style={{ background: material.color }} />
            <span className="card-main"><span className="material-type">{material.type}</span><span className="card-title">{material.name}</span><span className="card-detail">{formatDimension(material.width)} × {formatDimension(material.depth)} × {formatDimension(material.thickness)} mm</span></span>
            <span className="stock-pill">{formatDimension(freeMaterialUnits(material, pieces, preferences))} u.</span>
          </button>
        ))}
        {materials.length === 0 && <div className="selection-empty">Agrega materia prima para registrar cortes.</div>}
      </div>
      <div className="divider" />
      <p className="section-label">Agregar material</p>
      <form ref={formRef} onSubmit={onAddMaterial}>
        <label className="field"><span>Nombre</span><input name="name" required maxLength={100} defaultValue="Melamina roble" /></label>
        <div className="row">
          <label className="field"><span>Tipo</span><select name="type" defaultValue="Tablero"><option>Tablero</option><option>Madera</option><option>Metal</option><option>Otro</option></select></label>
          <label className="field"><span>Unidades</span><input name="quantity" type="number" min="1" max="100000" step="1" defaultValue="2" required /></label>
        </div>
        <div className="row three">
          <label className="field"><span>Ancho</span><input name="width" type="number" min="1" defaultValue="2440" required /></label>
          <label className="field"><span>Fondo</span><input name="depth" type="number" min="1" defaultValue="1830" required /></label>
          <label className="field"><span>Espesor</span><input name="thickness" type="number" min="1" defaultValue="18" required /></label>
        </div>
        <p className="unit-hint">Dimensiones en milímetros (mm)</p>
        <button className="primary-btn">＋ Agregar al inventario</button>
      </form>
    </div>
  );
}
