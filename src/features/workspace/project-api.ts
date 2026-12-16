import type { ProjectDocument, ProjectSummary } from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : "No se pudo completar la solicitud.";
    throw new Error(message);
  }

  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const projectApi = {
  list: () => request<ProjectSummary[]>("/api/projects"),
  create: (name: string, data: ProjectDocument) =>
    request<ProjectSummary>("/api/projects", { method: "POST", body: JSON.stringify({ name, data }) }),
  update: (id: string, name: string, data: ProjectDocument) =>
    request<ProjectSummary>(`/api/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name, data }) }),
  remove: (id: string) =>
    request<void>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
