"use client";

import { useEffect, useRef, useState } from "react";
import { formatDimension, placedDimensions } from "./format";
import type { CutPiece, PlacedPiece } from "./types";

type Props = {
  placed: PlacedPiece[];
  pieces: CutPiece[];
  selectedId: string | null;
  groupingSelection: string[];
  onSelect: (id: string) => void;
  onToggleGroupingSelection: (id: string) => void;
  onClearGroupingSelection: () => void;
  onRemove: (item: PlacedPiece) => void;
  onUnplaceCut: (item: PlacedPiece) => void;
  onGroup: (ids: string[]) => void;
  onUngroup: (groupId: string) => void;
  onDuplicateGroup: (groupId: string) => void;
  onPositionChange: (axis: "x" | "y" | "z", value: number) => void;
  onRotationChange: (axis: "x" | "y" | "z", value: number) => void;
};

function PositionField({ axis, value, onChange }: {
  axis: "x" | "y" | "z";
  value: number;
  onChange: (axis: "x" | "y" | "z", value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  function commit() {
    const parsed = Number(draft);
    if (!draft.trim() || !Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }

    const bounded = Math.min(100_000, Math.max(0, parsed));
    onChange(axis, bounded);
    setDraft(String(value));
  }

  return (
    <label className="position-field">
      <span>Posición {axis.toUpperCase()}</span>
      <input
        type="number"
        min="0"
        max="100000"
        step="1"
        value={draft}
        onFocus={() => setDraft(String(value))}
        onChange={event => {
          const next = event.target.value;
          setDraft(next);
          if (next.trim() && Number.isFinite(Number(next))) {
            onChange(axis, Math.min(100_000, Math.max(0, Number(next))));
          }
        }}
        onBlur={commit}
      />
    </label>
  );
}

export function AssemblyPanel({ placed, pieces, selectedId, groupingSelection, onSelect, onToggleGroupingSelection, onClearGroupingSelection, onRemove, onUnplaceCut, onGroup, onUngroup, onDuplicateGroup, onPositionChange, onRotationChange }: Props) {
  const objectListRef = useRef<HTMLDivElement>(null);
  const selected = placed.find(item => item.id === selectedId) ?? null;
  const selectedDimensions = selected ? placedDimensions(selected, pieces) : undefined;
  const checkedItems = placed.filter(item => groupingSelection.includes(item.id));
  const selectedGroupIds = new Set(checkedItems.map(item => item.groupId).filter((id): id is string => !!id));
  const groupingItems = placed.filter(item =>
    groupingSelection.includes(item.id) || (!!item.groupId && selectedGroupIds.has(item.groupId)),
  );
  const selectedGroupId = selected?.groupId;
  const groupCount = selected?.groupId ? placed.filter(item => item.groupId === selected.groupId).length : 0;
  const distinctSelections = new Set(groupingItems.map(item => item.groupId ?? `piece:${item.id}`));
  const canGroup = groupingItems.length > 1 && distinctSelections.size > 1;

  useEffect(() => {
    if (!selectedId) return;
    objectListRef.current
      ?.querySelector<HTMLElement>(".object-card.active")
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <aside className="sidebar right-sidebar">
      <div className="sidebar-heading"><div className="eyebrow">Ensamblaje</div><div className="sidebar-title">Piezas en el plano <span className="count">({placed.length})</span></div></div>
      <div className="selection-content">
        <p className="section-label">Elementos colocados</p>
        <div className="group-controls">
          <button
            type="button"
            className="secondary-btn"
            disabled={!canGroup}
            onClick={() => {
              onGroup(groupingItems.map(item => item.id));
              onClearGroupingSelection();
            }}
          >Agrupar{groupingItems.length > 0 ? ` (${groupingItems.length})` : ""}</button>
          {groupingSelection.length > 0 && <button type="button" className="secondary-btn" onClick={onClearGroupingSelection}>Cancelar</button>}
        </div>
        <div className="object-list" ref={objectListRef}>
          {placed.map(item => {
            const dimensions = placedDimensions(item, pieces);
            if (!dimensions) return null;
            const itemGroupCount = item.groupId ? placed.filter(candidate => candidate.groupId === item.groupId).length : 0;
            return <div key={item.id} className={`object-card ${selectedId === item.id ? "active" : ""}`} onClick={event => {
              onSelect(item.id);
              if (event.shiftKey) onToggleGroupingSelection(item.id);
            }}>
              <input
                type="checkbox"
                className="group-select"
                aria-label={`Seleccionar ${dimensions.name} para agrupar`}
                checked={groupingSelection.includes(item.id)}
                onClick={event => event.stopPropagation()}
                onChange={() => onToggleGroupingSelection(item.id)}
              />
              <span className="object-color" style={{ background: item.color }} />
              <span className="card-main"><span className="card-title">{dimensions.name}</span><span className="card-detail">{formatDimension(dimensions.width)} × {formatDimension(dimensions.depth)} × {formatDimension(dimensions.thickness)} mm{itemGroupCount > 1 ? ` · Grupo (${itemGroupCount})` : ""}</span></span>
              <button className="icon-btn" title={item.kind === "cut" ? "Devolver a la lámina" : "Retirar del plano"} aria-label={`${item.kind === "cut" ? "Devolver a la lámina" : "Retirar del plano"}: ${dimensions.name}`} onClick={event => { event.stopPropagation(); onRemove(item); }}>×</button>
            </div>;
          })}
          {placed.length === 0 && <div className="selection-empty">Todavía no hay piezas colocadas.</div>}
        </div>
      </div>
      <div className="properties-pane">
        <p className="section-label">Propiedades de selección</p>
        {!selected || !selectedDimensions ? <div className="selection-empty">Selecciona una pieza para editar su posición y rotación.</div> : (
          <div>
            <div className="selection-title-row">
              <span className="selection-name">{selectedDimensions.name}</span>
              <span className="selection-actions">
                {selected.kind === "cut" && (
                  <button
                    type="button"
                    className="secondary-btn"
                    title="Retirar del ensamblaje sin eliminar el corte"
                    aria-label={`Descolocar ${selectedDimensions.name}`}
                    onClick={() => onUnplaceCut(selected)}
                  >Descolocar</button>
                )}
                <button className="icon-btn" title={selected.kind === "cut" ? "Devolver a la lámina" : "Retirar del plano"} aria-label={`${selected.kind === "cut" ? "Devolver a la lámina" : "Retirar del plano"}: ${selectedDimensions.name}`} onClick={() => onRemove(selected)}>×</button>
              </span>
            </div>
            <div className="selection-meta">{selected.kind === "cut" ? "Pieza de corte" : `Herraje · ${selected.name}`} · {formatDimension(selectedDimensions.width)} × {formatDimension(selectedDimensions.depth)} × {formatDimension(selectedDimensions.thickness)} mm{groupCount > 1 ? ` · Grupo de ${groupCount} piezas` : ""}</div>
            {groupCount > 1 && selectedGroupId && (
              <div className="selected-group-controls">
                <button type="button" className="secondary-btn" onClick={() => onDuplicateGroup(selectedGroupId)}>Duplicar conjunto</button>
                <button type="button" className="secondary-btn" onClick={() => onUngroup(selectedGroupId)}>Separar grupo</button>
              </div>
            )}
            <div className="position-grid">
              {(["x", "y", "z"] as const).map(axis => <PositionField key={`${selected.id}-${axis}`} axis={axis} value={selected[axis]} onChange={onPositionChange} />)}
            </div>
            <p className="unit-hint position-hint">X/Y indican la esquina de la huella rotada en mm; Z indica su altura. {groupCount > 1 ? "Los cambios de posición mueven todo el grupo." : "También puedes arrastrar la pieza."}</p>
            <p className="section-label rotation-label">Giro e inclinación</p>
            <div className="rotation-controls">
              {(["x", "y", "z"] as const).map(axis => (
                <label className="rotation-control" key={axis}>
                  <span className="rotation-control-label">
                    <strong>Eje {axis.toUpperCase()}</strong>
                    <span className="rotation-angle-controls">
                      <input
                        type="number"
                        min="-360"
                        max="360"
                        step="1"
                        value={selected.rotation?.[axis] ?? 0}
                        aria-label={`Grados de rotación del eje ${axis.toUpperCase()}`}
                        onChange={event => onRotationChange(axis, Number(event.target.value))}
                      />
                      <button
                        type="button"
                        className="rotation-zero-btn"
                        aria-label={`Poner el eje ${axis.toUpperCase()} en cero grados`}
                        onClick={() => onRotationChange(axis, 0)}
                      >0°</button>
                    </span>
                  </span>
                  <input
                    className="rotation-slider"
                    type="range"
                    min="-360"
                    max="360"
                    step="1"
                    value={selected.rotation?.[axis] ?? 0}
                    aria-label={`Rotación del eje ${axis.toUpperCase()}`}
                    onChange={event => onRotationChange(axis, Number(event.target.value))}
                  />
                </label>
              ))}
            </div>
            <p className="unit-hint position-hint">X y Z inclinan la pieza; Y la gira sobre el plano.</p>
          </div>
        )}
      </div>
    </aside>
  );
}
