import { describe, expect, it } from "vitest";
import { projectDocumentSchema } from "./validation";
import { normalizeProjectDocument } from "./types";

const validDocument = {
  version: 1,
  materials: [{
    id: "material-1",
    name: "Melamina",
    type: "Tablero",
    width: 2440,
    depth: 1830,
    thickness: 18,
    quantity: 2,
    color: "#e7e2d5",
  }],
  pieces: [],
  placed: [],
};

describe("project document validation", () => {
  it("accepts a valid versioned project", () => {
    expect(projectDocumentSchema.safeParse(validDocument).success).toBe(true);
  });

  it("migrates an existing single-furniture project without losing its cuts", () => {
    const parsed = projectDocumentSchema.parse({
      ...validDocument,
      pieces: [{
        id: "cut-1",
        name: "Costado",
        materialId: "material-1",
        width: 600,
        depth: 400,
        thickness: 18,
        color: "#e7e2d5",
        placed: false,
      }],
    });
    const migrated = normalizeProjectDocument(parsed);

    expect(migrated.version).toBe(2);
    expect(migrated.furniture).toHaveLength(1);
    expect(migrated.furniture[0].pieces[0].name).toBe("Costado");
    expect(migrated.activeFurnitureId).toBe(migrated.furniture[0].id);
  });

  it("accepts multiple independently stored furnitures sharing project materials", () => {
    const multiFurniture = {
      version: 2,
      materials: validDocument.materials,
      activeFurnitureId: "wardrobe",
      furniture: [
        { id: "wardrobe", name: "Armario", pieces: [], placed: [], assemblyArea: { width: 3000, depth: 2000 } },
        { id: "desk", name: "Escritorio", pieces: [], placed: [], assemblyArea: { width: 3000, depth: 2000 } },
      ],
    };

    expect(projectDocumentSchema.safeParse(multiFurniture).success).toBe(true);
    expect(projectDocumentSchema.safeParse({
      ...multiFurniture,
      activeFurnitureId: "missing",
    }).success).toBe(false);
  });

  it("accepts saved cutting preferences and rejects an excessive kerf", () => {
    const withPreferences = {
      ...validDocument,
      cuttingPreferences: { kerf: 3, allowRotation: false },
    };
    expect(projectDocumentSchema.safeParse(withPreferences).success).toBe(true);
    expect(projectDocumentSchema.safeParse({
      ...withPreferences,
      cuttingPreferences: { kerf: 26, allowRotation: true },
    }).success).toBe(false);
  });

  it("rejects non-positive material dimensions", () => {
    const invalid = {
      ...validDocument,
      materials: [{ ...validDocument.materials[0], width: 0 }],
    };
    expect(projectDocumentSchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects negative placement coordinates", () => {
    const invalid = {
      ...validDocument,
      placed: [{ id: "piece-1", kind: "hardware", color: "#b58b5a", x: 0, y: -1, z: 0 }],
    };
    expect(projectDocumentSchema.safeParse(invalid).success).toBe(false);
  });

  it("accepts decimal placement coordinates", () => {
    const decimalCoordinates = {
      ...validDocument,
      placed: [{ id: "piece-1", kind: "hardware", color: "#b58b5a", x: 12.5, y: 20.25, z: 0.1 }],
    };

    expect(projectDocumentSchema.safeParse(decimalCoordinates).success).toBe(true);
  });

  it("accepts bounded assembly dimensions and per-axis rotation angles", () => {
    const configured = {
      ...validDocument,
      assemblyArea: { width: 3000, depth: 2000 },
      placed: [{
        id: "piece-1",
        kind: "hardware",
        color: "#b58b5a",
        x: 0,
        y: 0,
        z: 0,
        rotation: { x: 90, y: -15, z: 0 },
      }],
    };

    expect(projectDocumentSchema.safeParse(configured).success).toBe(true);
    expect(projectDocumentSchema.safeParse({
      ...configured,
      placed: [{ ...configured.placed[0], rotation: { x: 361, y: 0, z: 0 } }],
    }).success).toBe(false);
  });

  it("accepts grouped placed items", () => {
    const grouped = {
      ...validDocument,
      placed: [
        { id: "piece-1", kind: "hardware", color: "#b58b5a", x: 0, y: 0, z: 0, groupId: "drawer-1" },
        { id: "piece-2", kind: "hardware", color: "#b58b5a", x: 100, y: 0, z: 0, groupId: "drawer-1" },
      ],
    };

    expect(projectDocumentSchema.safeParse(grouped).success).toBe(true);
    expect(projectDocumentSchema.safeParse({
      ...grouped,
      placed: [{ ...grouped.placed[0], groupId: "" }],
    }).success).toBe(false);
  });

  it("accepts numbered physical cuts with sheet coordinates", () => {
    const withCut = {
      ...validDocument,
      pieces: [{
        id: "cut-1",
        name: "Pieza 1",
        materialId: "material-1",
        width: 1220,
        depth: 300,
        thickness: 18,
        color: "#e7e2d5",
        placed: true,
        cutNumber: 1,
        stockUnit: 2,
        cutX: 100,
        cutY: 200,
        cutRotated: true,
        cutKerf: 3,
      }],
    };

    expect(projectDocumentSchema.safeParse(withCut).success).toBe(true);
    expect(projectDocumentSchema.safeParse({
      ...withCut,
      pieces: [{ ...withCut.pieces[0], cutX: -1 }],
    }).success).toBe(false);
    expect(projectDocumentSchema.safeParse({
      ...withCut,
      pieces: [{ ...withCut.pieces[0], cutX: 100.5 }],
    }).success).toBe(false);
    expect(projectDocumentSchema.safeParse({
      ...withCut,
      pieces: [{ ...withCut.pieces[0], cutKerf: 26 }],
    }).success).toBe(false);
  });
});
