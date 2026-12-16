import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createProjectSchema } from "@/features/workspace/validation";

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  const rows = await prisma.project.findMany({
    where: { ownerId: session.user.id },
    select: { id: true, name: true, data: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return NextResponse.json(rows);
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo de la solicitud no es JSON válido." }, { status: 400 });
  }

  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "El proyecto contiene datos inválidos." }, { status: 400 });
  }

  const project = await prisma.project.create({
    data: {
      ownerId: session.user.id,
      name: parsed.data.name,
      data: parsed.data.data,
    },
    select: { id: true, name: true, data: true, updatedAt: true },
  });

  return NextResponse.json(project, { status: 201 });
}
