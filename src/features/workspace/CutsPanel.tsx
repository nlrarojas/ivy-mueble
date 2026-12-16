"use client";

import { formatDimension } from "./format";
import type { CutPiece } from "./types";

type Props = {
  pieces: CutPiece[];
  onDeleteCut: (id: string) => void;
};

export function CutsPanel({ pieces, onDeleteCut }: Props) {
  return (
    <div className="panel-content">
      <p className="section-label">Piezas obtenidas de los cortes</p>
      <div className="object-list">
        {pieces.map(piece => (
          <div
            key={piece.id}
            className="object-card"
            draggable={!piece.placed}
            title={!piece.placed ? "Arrastra al plano 3D para colocar esta pieza" : undefined}
            onDragStart={event => {
              if (piece.placed) return;
              event.dataTransfer.setData("text/plain", piece.id);
              event.dataTransfer.effectAllowed = "move";
            }}
          >
            <span className="object-color" style={{ background: piece.color }} />
            <span className="card-main">
              <span className="card-title">{piece.cutNumber ? `Corte #${piece.cutNumber} · ` : ""}{piece.name}</span>
              <span className="card-detail">
                {formatDimension(piece.width)} × {formatDimension(piece.depth)} × {formatDimension(piece.thickness)} mm
                {piece.placed ? " · En ensamblaje" : ""}
              </span>
            </span>
            {!piece.cutNumber && (
              <button
                className="icon-btn"
                type="button"
                title="Eliminar corte sin registro de lámina"
                aria-label={`Eliminar ${piece.name}`}
                onClick={() => onDeleteCut(piece.id)}
              >×</button>
            )}
          </div>
        ))}
        {pieces.length === 0 && <div className="selection-empty">Los cortes que confirmes aparecerán aquí.</div>}
      </div>
    </div>
  );
}
