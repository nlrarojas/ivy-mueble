import { getPlacedBoxCorners } from "./assembly-geometry";
import { getCutRectangle } from "./cutting-layout";
import { formatDimension, placedDimensions } from "./format";
import type { CutPiece, FurnitureDocument, Material } from "./types";

type ExportCut = CutPiece & { furnitureName: string };
type Point2D = { x: number; y: number };
type BlueprintPoint = { x: number; y: number; z: number };
type BlueprintPart = {
  label: string;
  name: string;
  color: string;
  width: number;
  depth: number;
  thickness: number;
  corners: BlueprintPoint[];
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function formatStockUnit(piece: CutPiece) {
  return piece.stockUnit === undefined ? "Sin asignar" : `Lámina ${piece.stockUnit}`;
}

function convexHull(points: Point2D[]) {
  const sorted = [...points].sort((first, second) => first.x - second.x || first.y - second.y);
  const cross = (origin: Point2D, first: Point2D, second: Point2D) =>
    (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x);
  const lower: Point2D[] = [];
  const upper: Point2D[] = [];

  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  for (const point of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function makeBlueprintView(
  parts: BlueprintPart[],
  title: string,
  horizontalAxis: keyof BlueprintPoint,
  verticalAxis: keyof BlueprintPoint,
) {
  const projections = parts.map(part => ({
    part,
    points: convexHull(part.corners.map(corner => ({ x: corner[horizontalAxis], y: corner[verticalAxis] }))),
  }));
  const points = projections.flatMap(projection => projection.points);
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const point of points) {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  }
  const rangeX = Math.max(1, bounds.maxX - bounds.minX);
  const rangeY = Math.max(1, bounds.maxY - bounds.minY);
  const padding = Math.max(30, Math.max(rangeX, rangeY) * 0.08);
  const width = rangeX + padding * 2;
  const height = rangeY + padding * 2;
  const polygons = projections.map(({ part, points: hull }) => {
    const mapped = hull.map(point => ({
      x: point.x - bounds.minX + padding,
      y: bounds.maxY - point.y + padding,
    }));
    const polygonPoints = mapped.map(point => `${point.x},${point.y}`).join(" ");
    const minX = Math.min(...mapped.map(point => point.x));
    const maxX = Math.max(...mapped.map(point => point.x));
    const minY = Math.min(...mapped.map(point => point.y));
    const maxY = Math.max(...mapped.map(point => point.y));
    const label = Math.min(maxX - minX, maxY - minY) >= 45
      ? `<text x="${(minX + maxX) / 2}" y="${(minY + maxY) / 2}" text-anchor="middle" dominant-baseline="middle" font-size="24" font-weight="700" fill="#243d48">${escapeHtml(part.label)}</text>`
      : "";
    return `
      <g>
        <title>${escapeHtml(`${part.label} · ${part.name} · ${formatDimension(part.width)} × ${formatDimension(part.depth)} × ${formatDimension(part.thickness)} mm`)}</title>
        <polygon points="${polygonPoints}" fill="${escapeHtml(part.color)}" fill-opacity="0.4" stroke="#30434a" stroke-width="2" />
        ${label}
      </g>
    `;
  }).join("");

  return `
    <article class="blueprint-card">
      <h4>${escapeHtml(title)}</h4>
      <svg class="blueprint-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(`${title} del mueble`)}">
        <rect width="${width}" height="${height}" fill="#f7fafb" />
        ${polygons}
      </svg>
    </article>
  `;
}

function makeFurnitureBlueprint(furniture: FurnitureDocument) {
  let partNumber = 0;
  let hardwareNumber = 0;
  const parts = furniture.placed.flatMap(item => {
    const dimensions = placedDimensions(item, furniture.pieces);
    if (!dimensions) return [];
    const source = item.kind === "cut" ? furniture.pieces.find(piece => piece.id === item.sourceId) : undefined;
    const label = source
      ? source.cutNumber === undefined ? `P${++partNumber}` : `#${source.cutNumber}`
      : `H${++hardwareNumber}`;
    const corners = getPlacedBoxCorners(
      item,
      { width: dimensions.width, depth: dimensions.depth, thickness: dimensions.thickness },
      item.kind === "hardware",
    ).map(({ x, y, z }) => ({ x, y, z }));
    return [{ ...dimensions, label, corners }];
  });

  if (parts.length === 0) return `<p class="empty">No hay piezas colocadas; los cortes disponibles permanecen en la lista y los planos de lámina.</p>`;

  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const corner of parts.flatMap(part => part.corners)) {
    bounds.minX = Math.min(bounds.minX, corner.x);
    bounds.maxX = Math.max(bounds.maxX, corner.x);
    bounds.minY = Math.min(bounds.minY, corner.y);
    bounds.maxY = Math.max(bounds.maxY, corner.y);
    bounds.minZ = Math.min(bounds.minZ, corner.z);
    bounds.maxZ = Math.max(bounds.maxZ, corner.z);
  }
  const legend = parts.map(part => `
    <div><strong>${escapeHtml(part.label)}</strong> ${escapeHtml(part.name)} · ${formatDimension(part.width)} × ${formatDimension(part.depth)} × ${formatDimension(part.thickness)} mm</div>
  `).join("");
  const views = [
    makeBlueprintView(parts, "Planta · X/Y", "x", "z"),
    makeBlueprintView(parts, "Frente · X/Z", "x", "y"),
    makeBlueprintView(parts, "Lateral · Y/Z", "z", "y"),
  ].join("");

  return `
    <div class="blueprint-section">
      <p class="blueprint-overall">Dimensiones generales: ancho ${formatDimension(bounds.maxX - bounds.minX)} mm · fondo ${formatDimension(bounds.maxZ - bounds.minZ)} mm · alto ${formatDimension(bounds.maxY - bounds.minY)} mm</p>
      <div class="blueprint-grid">${views}</div>
      <div class="blueprint-legend">${legend}</div>
    </div>
  `;
}

function makeSheetSvg(material: Material, stockUnit: number, pieces: ExportCut[]) {
  const cuts = pieces.flatMap(piece => {
    const rectangle = getCutRectangle(piece);
    if (!rectangle) return [];
    const label = piece.cutNumber === undefined ? piece.name : `#${piece.cutNumber}`;
    const minDimension = Math.min(rectangle.width, rectangle.depth);
    const horizontalLabel = formatDimension(rectangle.width);
    const verticalLabel = formatDimension(rectangle.depth);
    const fontSize = Math.max(8, Math.min(
      42,
      minDimension * 0.22,
      rectangle.width / (horizontalLabel.length * 0.58),
      rectangle.depth / (verticalLabel.length * 0.58),
    ));
    const horizontalY = rectangle.y + rectangle.depth / 3;
    const verticalX = rectangle.x + rectangle.width * 2 / 3;
    const insetX = Math.min(fontSize / 2, rectangle.width / 4);
    const insetY = Math.min(fontSize / 2, rectangle.depth / 4);
    const horizontalStart = rectangle.x + insetX;
    const horizontalEnd = rectangle.x + rectangle.width - insetX;
    const verticalStart = rectangle.y + insetY;
    const verticalEnd = rectangle.y + rectangle.depth - insetY;
    const tickSize = Math.max(2, fontSize / 3);
    return [`
      <g>
        <title>${escapeHtml(`${label} · ${piece.name} · ${formatDimension(rectangle.width)} × ${formatDimension(rectangle.depth)} mm`)}</title>
        <rect x="${rectangle.x}" y="${rectangle.y}" width="${rectangle.width}" height="${rectangle.depth}" fill="${escapeHtml(piece.color)}" fill-opacity="0.82" stroke="#39443b" stroke-width="${Math.max(3, Math.min(material.width, material.depth) / 500)}" />
        <g class="cut-dimensions" fill="none" stroke="#263d46" stroke-width="${Math.max(1.5, fontSize / 12)}">
          <g stroke-dasharray="${Math.max(4, fontSize / 2)} ${Math.max(3, fontSize / 3)}">
            <line x1="${horizontalStart}" y1="${horizontalY}" x2="${horizontalEnd}" y2="${horizontalY}" />
            <line x1="${horizontalStart}" y1="${horizontalY - tickSize}" x2="${horizontalStart}" y2="${horizontalY + tickSize}" />
            <line x1="${horizontalEnd}" y1="${horizontalY - tickSize}" x2="${horizontalEnd}" y2="${horizontalY + tickSize}" />
            <line x1="${verticalX}" y1="${verticalStart}" x2="${verticalX}" y2="${verticalEnd}" />
            <line x1="${verticalX - tickSize}" y1="${verticalStart}" x2="${verticalX + tickSize}" y2="${verticalStart}" />
            <line x1="${verticalX - tickSize}" y1="${verticalEnd}" x2="${verticalX + tickSize}" y2="${verticalEnd}" />
          </g>
        </g>
        <text x="${rectangle.x + rectangle.width / 2}" y="${horizontalY}" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" font-weight="700" fill="#263d46" paint-order="stroke" stroke="#fff" stroke-width="${Math.max(3, fontSize / 3)}">${escapeHtml(horizontalLabel)}</text>
        <text transform="translate(${verticalX} ${rectangle.y + rectangle.depth / 2}) rotate(-90)" text-anchor="middle" dominant-baseline="middle" font-size="${fontSize}" font-weight="700" fill="#263d46" paint-order="stroke" stroke="#fff" stroke-width="${Math.max(3, fontSize / 3)}">${escapeHtml(verticalLabel)}</text>
      </g>
    `];
  }).join("");

  return `
    <article class="sheet-card">
      <h3>${escapeHtml(material.name)} · Lámina ${stockUnit}</h3>
      <p>${formatDimension(material.width)} × ${formatDimension(material.depth)} mm · ${pieces.length} cortes</p>
      <svg class="sheet-svg" viewBox="0 0 ${material.width} ${material.depth}" role="img" aria-label="${escapeHtml(`Distribución de cortes en ${material.name}, lámina ${stockUnit}`)}">
        <rect width="${material.width}" height="${material.depth}" fill="${escapeHtml(material.color)}" stroke="#596156" stroke-width="${Math.max(4, Math.min(material.width, material.depth) / 300)}" />
        ${cuts}
      </svg>
      <p class="sheet-dimension-legend">Dimensiones en milímetros (mm)</p>
    </article>
  `;
}

export function buildProjectExportHtml(project: {
  name: string;
  materials: Material[];
  furniture: FurnitureDocument[];
}) {
  const allPieces = project.furniture.flatMap(furniture =>
    furniture.pieces.map(piece => ({ ...piece, furnitureName: furniture.name })),
  );
  const materialById = new Map(project.materials.map(material => [material.id, material]));
  const materialRows = project.materials.map(material => `
    <tr>
      <td><span class="swatch" style="background:${escapeHtml(material.color)}"></span>${escapeHtml(material.name)}</td>
      <td>${escapeHtml(material.type)}</td>
      <td>${formatDimension(material.width)} × ${formatDimension(material.depth)} × ${formatDimension(material.thickness)} mm</td>
      <td>${formatDimension(material.quantity)}</td>
    </tr>
  `).join("");
  const furnitureSections = project.furniture.map(furniture => {
    const rows = furniture.pieces.map(piece => {
      const materialName = materialById.get(piece.materialId)?.name ?? "Material no disponible";
      return `
        <tr>
          <td>${piece.cutNumber === undefined ? "—" : `#${piece.cutNumber}`}</td>
          <td>${escapeHtml(piece.name)}</td>
          <td>${escapeHtml(materialName)}</td>
          <td>${formatDimension(piece.width)} × ${formatDimension(piece.depth)} × ${formatDimension(piece.thickness)} mm</td>
          <td>${escapeHtml(formatStockUnit(piece))}</td>
        </tr>
      `;
    }).join("");
    return `
      <section class="furniture-section">
        <h3>${escapeHtml(furniture.name)}</h3>
        <h4>Plano del mueble ensamblado</h4>
        ${makeFurnitureBlueprint(furniture)}
        <table>
          <thead><tr><th>Corte</th><th>Pieza</th><th>Material</th><th>Dimensiones</th><th>Ubicación</th></tr></thead>
          <tbody>${rows || `<tr><td colspan="5" class="empty">Este mueble todavía no tiene cortes.</td></tr>`}</tbody>
        </table>
      </section>
    `;
  }).join("");
  const sheets = project.materials.flatMap(material => {
    const materialPieces = allPieces.filter(piece =>
      piece.materialId === material.id && piece.stockUnit !== undefined && getCutRectangle(piece),
    );
    const stockUnits = [...new Set(materialPieces.map(piece => piece.stockUnit!))].sort((a, b) => a - b);
    return stockUnits.map(stockUnit => makeSheetSvg(
      material,
      stockUnit,
      materialPieces.filter(piece => piece.stockUnit === stockUnit),
    ));
  }).join("");

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Resultados · ${escapeHtml(project.name)}</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; color: #29332c; background: #f4f3ef; font: 14px/1.45 Arial, sans-serif; }
      main { max-width: 1050px; margin: 0 auto; padding: 28px; background: #fff; }
      h1 { margin: 0; font-size: 26px; }
      h2 { margin: 28px 0 12px; padding-bottom: 6px; border-bottom: 1px solid #dcded8; font-size: 19px; }
      h3 { margin: 0 0 8px; font-size: 15px; }
      .subtitle, .sheet-card p { color: #667068; font-size: 12px; }
      .report-actions { position: sticky; top: 0; display: flex; justify-content: flex-end; padding: 10px 0; background: #fff; }
      button { padding: 9px 14px; border: 0; border-radius: 6px; color: #fff; background: #376d4c; font-weight: 700; cursor: pointer; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { padding: 8px; border-bottom: 1px solid #e6e7e3; text-align: left; vertical-align: top; }
      th { color: #59645b; background: #f5f6f3; font-size: 10px; text-transform: uppercase; }
      .swatch { display: inline-block; width: 11px; height: 11px; margin-right: 7px; border: 1px solid #8a9089; vertical-align: -1px; }
      .furniture-section { margin: 16px 0 22px; }
      .blueprint-section { margin: 0 0 16px; }
      .blueprint-section .blueprint-overall { margin: 0 0 8px; color: #53636a; font-size: 11px; }
      .blueprint-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 8px; }
      .blueprint-card { min-width: 0; padding: 7px; border: 1px solid #cbd6da; break-inside: avoid; }
      .blueprint-card h4 { margin: 0 0 5px; color: #40545c; font-size: 10px; }
      .blueprint-svg { display: block; width: 100%; max-height: 85mm; }
      .blueprint-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; color: #53636a; font-size: 9px; }
      .blueprint-legend strong { color: #263d46; }
      .empty { color: #777; font-style: italic; }
      .sheet-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 14px; }
      .sheet-card { padding: 12px; border: 1px solid #dcded8; border-radius: 7px; break-inside: avoid; }
      .sheet-card p { margin: 0 0 9px; }
      .sheet-svg { display: block; width: 100%; max-height: 180mm; background: #f4f3ef; }
      .sheet-card .sheet-dimension-legend { margin: 8px 0 0; color: #263d46; font-size: 11px; font-weight: 700; }
      @media print {
        body { background: #fff; }
        main { max-width: none; padding: 0; }
        .report-actions { display: none; }
        h2 { break-after: avoid; }
        .furniture-section, .sheet-card { break-inside: avoid; }
        .blueprint-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .sheet-grid { grid-template-columns: 1fr; }
      }
      @media screen and (max-width: 600px) {
        main { padding: 16px; }
        .blueprint-grid { grid-template-columns: 1fr; }
        .sheet-grid { grid-template-columns: 1fr; }
        table { font-size: 10px; }
        th, td { padding: 6px 4px; }
      }
    </style>
  </head>
  <body>
    <main>
      <div class="report-actions"><button type="button" id="print-report">Imprimir o guardar como PDF</button></div>
      <h1>${escapeHtml(project.name)}</h1>
      <p class="subtitle">Materiales compartidos, cortes por mueble y distribución por lámina · Generado ${escapeHtml(new Date().toLocaleString("es-MX"))}</p>
      <section>
        <h2>Materiales del proyecto</h2>
        <table>
          <thead><tr><th>Material</th><th>Tipo</th><th>Dimensiones de unidad</th><th>Unidades</th></tr></thead>
          <tbody>${materialRows || `<tr><td colspan="4" class="empty">No hay materiales registrados.</td></tr>`}</tbody>
        </table>
      </section>
      <section>
        <h2>Cortes y dimensiones por mueble</h2>
        ${furnitureSections}
      </section>
      <section>
        <h2>Dibujos de corte por lámina</h2>
        <div class="sheet-grid">${sheets || `<p class="empty">Todavía no hay cortes ubicados en láminas.</p>`}</div>
      </section>
    </main>
    <script>
      document.getElementById("print-report").addEventListener("click", () => window.print());
    </script>
  </body>
</html>`;
}
