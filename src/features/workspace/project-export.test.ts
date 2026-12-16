import { describe, expect, it } from "vitest";
import { buildProjectExportHtml } from "./project-export";
import type { FurnitureDocument, Material } from "./types";

const material: Material = {
  id: "material-1",
  name: "Melamina <blanca>",
  type: "Tablero",
  width: 2440,
  depth: 1830,
  thickness: 18,
  quantity: 2,
  color: "#e7e2d5",
};

const furniture: FurnitureDocument = {
  id: "cabinet",
  name: "Gabinete",
  pieces: [{
    id: "cut-1",
    name: "Costado & lateral",
    materialId: material.id,
    width: 600,
    depth: 400,
    thickness: 18,
    color: "#e7e2d5",
    placed: true,
    cutNumber: 3,
    stockUnit: 2,
    cutX: 120,
    cutY: 210,
  }],
  placed: [],
  assemblyArea: { width: 3000, depth: 2000 },
};

describe("project export report", () => {
  it("includes material inventory, furniture cut dimensions, and positioned sheet diagrams", () => {
    const secondFurniture: FurnitureDocument = {
      id: "desk",
      name: "Escritorio",
      pieces: [{
        ...furniture.pieces[0],
        id: "cut-2",
        name: "Cubierta",
        width: 1200,
        depth: 600,
        cutNumber: 4,
        cutX: 800,
        cutY: 100,
      }],
      placed: [],
      assemblyArea: { width: 3000, depth: 2000 },
    };
    const html = buildProjectExportHtml({
      name: "Cocina",
      materials: [material],
      furniture: [furniture, secondFurniture],
    });

    expect(html).toContain("Materiales del proyecto");
    expect(html).toContain("Cortes y dimensiones por mueble");
    expect(html).toContain("Gabinete");
    expect(html).toContain("Escritorio");
    expect(html).toContain("600 × 400 × 18 mm");
    expect(html).toContain("viewBox=\"0 0 2440 1830\"");
    expect(html).toContain("x=\"120\" y=\"210\" width=\"600\" height=\"400\"");
    expect(html).toContain("x=\"800\" y=\"100\" width=\"1200\" height=\"600\"");
    expect(html).toContain('class="cut-dimensions"');
    expect(html).toContain('stroke-dasharray="21 14"');
    expect(html).toContain(">600</text>");
    expect(html).toContain(">400</text>");
    expect(html).toContain("Dimensiones en milímetros (mm)");
    expect(html).toContain("Lámina 2");
  });

  it("draws the rotated footprint while preserving the original cut dimensions in its list", () => {
    const rotated = {
      ...furniture,
      pieces: [{ ...furniture.pieces[0], width: 400, depth: 600, cutRotated: true }],
    };
    const html = buildProjectExportHtml({ name: "Cocina", materials: [material], furniture: [rotated] });

    expect(html).toContain("400 × 600 × 18 mm");
    expect(html).toContain("x=\"120\" y=\"210\" width=\"600\" height=\"400\"");
    expect(html).toContain(">600</text>");
    expect(html).toContain(">400</text>");
  });

  it("includes orthographic blueprints and labels for assembled cuts and hardware", () => {
    const assembled: FurnitureDocument = {
      ...furniture,
      placed: [
        { id: "placed-cut", kind: "cut", sourceId: "cut-1", x: 0, y: 0, z: 0, color: "#e7e2d5" },
        { id: "placed-hardware", kind: "hardware", name: "Pata", width: 50, depth: 50, height: 80, color: "#879493", x: 650, y: 0, z: 0 },
      ],
    };
    const html = buildProjectExportHtml({ name: "Cocina", materials: [material], furniture: [assembled] });

    expect(html).toContain("Plano del mueble ensamblado");
    expect(html).toContain("Planta · X/Y");
    expect(html).toContain("Frente · X/Z");
    expect(html).toContain("Lateral · Y/Z");
    expect(html).toContain("Dimensiones generales: ancho");
    expect(html).toContain("<polygon");
    expect(html).toContain("Pata");
  });

  it("keeps an unplaced cut in the sheet report but omits it from the assembly blueprint", () => {
    const looseCut = {
      ...furniture.pieces[0],
      id: "cut-2",
      name: "Cajón",
      width: 700,
      depth: 300,
      cutNumber: 4,
      cutX: 800,
      cutY: 100,
      placed: false,
    };
    const partialAssembly: FurnitureDocument = {
      ...furniture,
      pieces: [furniture.pieces[0], looseCut],
      placed: [{ id: "placed-cut", kind: "cut", sourceId: "cut-1", x: 0, y: 0, z: 0, color: "#e7e2d5" }],
    };
    const html = buildProjectExportHtml({ name: "Cocina", materials: [material], furniture: [partialAssembly] });
    const blueprint = html.match(/<div class="blueprint-section">[\s\S]*?<\/div>\s*<table>/)?.[0] ?? "";

    expect(blueprint).toContain("#3");
    expect(blueprint).not.toContain("Cajón");
    expect(html).toContain("Cajón");
    expect(html).toContain('x="800" y="100" width="700" height="300"');
  });

  it("escapes user-provided project, material, and part names in the report", () => {
    const html = buildProjectExportHtml({
      name: "<script>alert(1)</script>",
      materials: [material],
      furniture: [furniture],
    });

    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Melamina &lt;blanca&gt;");
    expect(html).toContain("Costado &amp; lateral");
    expect(html).not.toContain("<script>alert(1)</script>");
  });
});
