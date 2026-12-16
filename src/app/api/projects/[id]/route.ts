import { NextResponse } from "next/server";
import { updateProjectSchema } from "@/features/workspace/validation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo de la solicitud no es JSON válido." }, { status: 400 });
  }

  const parsed = updateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "El proyecto contiene datos inválidos." }, { status: 400 });
  }

  const { id } = await context.params;
  const updated = await prisma.project.updateMany({
    where: { id, ownerId: session.user.id },
    data: { name: parsed.data.name, data: parsed.data.data },
  });

  if (!updated.count) return NextResponse.json({ error: "No se encontró el proyecto." }, { status: 404 });
  const project = await prisma.project.findFirst({
    where: { id, ownerId: session.user.id },
    select: { id: true, name: true, data: true, updatedAt: true },
  });
  if (!project) return NextResponse.json({ error: "No se encontró el proyecto." }, { status: 404 });
  return NextResponse.json(project);
}

export async function DELETE(request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  const { id } = await context.params;
  const deleted = await prisma.project.deleteMany({ where: { id, ownerId: session.user.id } });
  if (!deleted.count) return NextResponse.json({ error: "No se encontró el proyecto." }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
