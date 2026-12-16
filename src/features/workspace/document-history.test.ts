import { describe, expect, it } from "vitest";
import { addUndoSnapshot, redoDocumentHistory, undoDocumentHistory, undoHistoryLimit } from "./document-history";
import { createStarterDocument } from "./types";

describe("addUndoSnapshot", () => {
  it("keeps the newest undo snapshots within the history limit", () => {
    const history = Array.from({ length: undoHistoryLimit }, () => createStarterDocument());
    const newest = createStarterDocument();
    const next = addUndoSnapshot(history, newest);

    expect(next).toHaveLength(undoHistoryLimit);
    expect(next.at(-1)).toBe(newest);
    expect(next[0]).toBe(history[1]);
  });
});

describe("document history navigation", () => {
  it("moves documents between undo and redo stacks", () => {
    const before = createStarterDocument();
    const after = { ...createStarterDocument(), name: "After edit" };
    const undone = undoDocumentHistory([before], [], after);

    expect(undone?.document).toBe(before);
    expect(undone?.undoStack).toEqual([]);
    expect(undone?.redoStack).toEqual([after]);
    if (!undone) throw new Error("Undo should restore the previous document");

    const redone = redoDocumentHistory(undone.undoStack, undone.redoStack, before);
    expect(redone?.document).toBe(after);
    expect(redone?.undoStack).toEqual([before]);
    expect(redone?.redoStack).toEqual([]);
  });

  it("returns no state when the requested history stack is empty", () => {
    const document = createStarterDocument();

    expect(undoDocumentHistory([], [], document)).toBeNull();
    expect(redoDocumentHistory([], [], document)).toBeNull();
  });
});
