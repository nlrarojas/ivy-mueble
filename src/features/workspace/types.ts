export type Material = {
  id: string;
  name: string;
  type: "Tablero" | "Madera" | "Metal" | "Otro";
  width: number;
  depth: number;
  thickness: number;
  quantity: number;
  color: string;
};

export type CutPiece = {
  id: string;
  name: string;
  materialId: string;
  width: number;
  depth: number;
  thickness: number;
  color: string;
  placed: boolean;
  cutNumber?: number;
  stockUnit?: number;
  cutX?: number;
  cutY?: number;
  cutRotated?: boolean;
  cutKerf?: number;
};

export type PlacedPiece = {
  id: string;
  kind: "cut" | "hardware";
  sourceId?: string;
  hardwareKind?: string;
  groupId?: string;
  name?: string;
  width?: number;
  depth?: number;
  thickness?: number;
  height?: number;
  color: string;
  x: number;
  y: number;
  z: number;
  rotation?: { x: number; y: number; z: number };
};

export type AssemblyArea = {
  width: number;
  depth: number;
};

export type FurnitureDocument = {
  id: string;
  name: string;
  pieces: CutPiece[];
  placed: PlacedPiece[];
  assemblyArea: AssemblyArea;
};

export type LegacyProjectDocument = {
  version: 1;
  materials: Material[];
  pieces: CutPiece[];
  placed: PlacedPiece[];
  assemblyArea?: AssemblyArea;
  cuttingPreferences?: {
    kerf: number;
    allowRotation: boolean;
  };
};

export type ProjectDocument = {
  version: 2;
  materials: Material[];
  furniture: FurnitureDocument[];
  activeFurnitureId: string;
  cuttingPreferences?: {
    kerf: number;
    allowRotation: boolean;
  };
};

export type StoredProjectDocument = LegacyProjectDocument | ProjectDocument;
export type ActiveProjectDocument = Omit<ProjectDocument, "furniture" | "activeFurnitureId">
  & Pick<FurnitureDocument, "pieces" | "placed" | "assemblyArea">;

export const defaultAssemblyArea: AssemblyArea = { width: 3000, depth: 2000 };

export type ProjectSummary = {
  id: string;
  name: string;
  data: StoredProjectDocument;
  updatedAt: string;
};

export function normalizeProjectDocument(document: StoredProjectDocument): ProjectDocument {
  if (document.version === 2) return document;
  const furniture: FurnitureDocument = {
    id: crypto.randomUUID(),
    name: "Mueble 1",
    pieces: document.pieces,
    placed: document.placed,
    assemblyArea: document.assemblyArea ?? defaultAssemblyArea,
  };
  return {
    version: 2,
    materials: document.materials,
    furniture: [furniture],
    activeFurnitureId: furniture.id,
    cuttingPreferences: document.cuttingPreferences,
  };
}

export function getActiveFurnitureDocument(document: ProjectDocument): ActiveProjectDocument {
  const active = document.furniture.find(item => item.id === document.activeFurnitureId);
  if (!active) throw new Error("El proyecto debe contener al menos un mueble.");
  return {
    version: document.version,
    materials: document.materials,
    cuttingPreferences: document.cuttingPreferences,
    pieces: active.pieces,
    placed: active.placed,
    assemblyArea: active.assemblyArea,
  };
}

export function createStarterDocument(): ProjectDocument {
  const furniture: FurnitureDocument = {
    id: crypto.randomUUID(),
    name: "Mueble 1",
    pieces: [],
    placed: [],
    assemblyArea: defaultAssemblyArea,
  };
  return {
    version: 2,
    materials: [
      { id: crypto.randomUUID(), name: "Melamina blanca", type: "Tablero", width: 2440, depth: 1830, thickness: 18, quantity: 3, color: "#e7e2d5" },
      { id: crypto.randomUUID(), name: "Madera de pino", type: "Madera", width: 2400, depth: 90, thickness: 19, quantity: 8, color: "#c9925e" },
      { id: crypto.randomUUID(), name: "Perfil de acero", type: "Metal", width: 2000, depth: 30, thickness: 30, quantity: 4, color: "#879493" },
    ],
    furniture: [furniture],
    activeFurnitureId: furniture.id,
    cuttingPreferences: { kerf: 3, allowRotation: true },
  };
}
