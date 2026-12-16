import type { ProjectDocument } from "./types";

export const undoHistoryLimit = 50;

export function addUndoSnapshot(history: ProjectDocument[], document: ProjectDocument) {
  return [...history, document].slice(-undoHistoryLimit);
}

export function undoDocumentHistory(
  undoStack: ProjectDocument[],
  redoStack: ProjectDocument[],
  current: ProjectDocument,
) {
  const document = undoStack[undoStack.length - 1];
  if (!document) return null;
  return {
    document,
    undoStack: undoStack.slice(0, -1),
    redoStack: addUndoSnapshot(redoStack, current),
  };
}

export function redoDocumentHistory(
  undoStack: ProjectDocument[],
  redoStack: ProjectDocument[],
  current: ProjectDocument,
) {
  const document = redoStack[redoStack.length - 1];
  if (!document) return null;
  return {
    document,
    undoStack: addUndoSnapshot(undoStack, current),
    redoStack: redoStack.slice(0, -1),
  };
}
