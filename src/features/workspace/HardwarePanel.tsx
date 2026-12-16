"use client";

import { hardwareLibrary, type HardwareKind } from "./hardware";
import { formatDimension } from "./format";

type Props = { onAddHardware: (kind: HardwareKind) => void };

export function HardwarePanel({ onAddHardware }: Props) {
  return (
    <div className="panel-content">
      <p className="section-label">Biblioteca de herrajes</p>
      <p className="unit-hint hardware-intro">Agrega accesorios esquemáticos al plano y ajústalos desde sus propiedades. Los rieles se agregan individualmente; coloca uno a cada lado del cajón.</p>
      {hardwareLibrary.map(item => (
        <div className="hardware-card" key={item.kind}>
          <span className="hardware-icon">{item.icon}</span>
          <span className="card-main">
            <span className="card-title">{item.name}</span>
            <span className="card-detail">
              {item.kind.startsWith("telescopicSlide")
                ? `Largo ${formatDimension(item.width / 10)} cm · sección ${formatDimension(item.depth)} × ${formatDimension(item.height)} mm`
                : item.kind === "concealedHinge"
                  ? `Cazoleta Ø35 mm · ${formatDimension(item.width)} × ${formatDimension(item.depth)} × ${formatDimension(item.height)} mm`
                : `${formatDimension(item.width)} × ${formatDimension(item.depth)} × ${formatDimension(item.height)} mm`}
            </span>
          </span>
          <button className="secondary-btn" onClick={() => onAddHardware(item.kind)}>Agregar</button>
        </div>
      ))}
    </div>
  );
}
