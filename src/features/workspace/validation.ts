import { z } from "zod";

const dimension = z.number().int().positive().max(100_000);
const coordinate = z.number().int().nonnegative().max(100_000);
const placementCoordinate = z.number().finite().nonnegative().max(100_000);

const materialSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  type: z.enum(["Tablero", "Madera", "Metal", "Otro"]),
  width: dimension,
  depth: dimension,
  thickness: dimension,
  quantity: z.number().int().nonnegative().max(100_000),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

const pieceSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  materialId: z.string().min(1).max(100),
  width: dimension,
  depth: dimension,
  thickness: dimension,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  placed: z.boolean(),
  cutNumber: z.number().int().positive().max(100_000).optional(),
  stockUnit: z.number().int().positive().max(100_000).optional(),
  cutX: coordinate.optional(),
  cutY: coordinate.optional(),
  cutRotated: z.boolean().optional(),
  cutKerf: z.number().min(0).max(25).optional(),
});

const placedSchema = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum(["cut", "hardware"]),
  sourceId: z.string().max(100).optional(),
  hardwareKind: z.string().max(40).optional(),
  groupId: z.string().min(1).max(100).optional(),
  name: z.string().max(100).optional(),
  width: dimension.optional(),
  depth: dimension.optional(),
  thickness: dimension.optional(),
  height: dimension.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  x: placementCoordinate,
  y: placementCoordinate,
  z: placementCoordinate,
  rotation: z.object({
    x: z.number().finite().min(-360).max(360),
    y: z.number().finite().min(-360).max(360),
    z: z.number().finite().min(-360).max(360),
  }).optional(),
});

const assemblyAreaSchema = z.object({
  width: dimension,
  depth: dimension,
}).optional();

const cuttingPreferencesSchema = z.object({
  kerf: z.number().min(0).max(25),
  allowRotation: z.boolean(),
}).optional();

const legacyProjectDocumentSchema = z.object({
  version: z.literal(1),
  materials: z.array(materialSchema).max(500),
  pieces: z.array(pieceSchema).max(2_000),
  placed: z.array(placedSchema).max(2_000),
  assemblyArea: assemblyAreaSchema,
  cuttingPreferences: cuttingPreferencesSchema,
});

const furnitureSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  pieces: z.array(pieceSchema).max(2_000),
  placed: z.array(placedSchema).max(2_000),
  assemblyArea: z.object({
    width: dimension,
    depth: dimension,
  }),
});

const multiFurnitureProjectDocumentSchema = z.object({
  version: z.literal(2),
  materials: z.array(materialSchema).max(500),
  furniture: z.array(furnitureSchema).min(1).max(100),
  activeFurnitureId: z.string().min(1).max(100),
  cuttingPreferences: cuttingPreferencesSchema,
})
  .refine(document => document.furniture.some(item => item.id === document.activeFurnitureId))
  .refine(document => new Set(document.furniture.map(item => item.id)).size === document.furniture.length)
  .refine(document => document.furniture.reduce((total, item) => total + item.pieces.length, 0) <= 2_000)
  .refine(document => document.furniture.reduce((total, item) => total + item.placed.length, 0) <= 2_000);

export const projectDocumentSchema = z.union([
  legacyProjectDocumentSchema,
  multiFurnitureProjectDocumentSchema,
]);

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  data: projectDocumentSchema,
});

export const updateProjectSchema = createProjectSchema;
