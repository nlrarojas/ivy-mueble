"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Workspace } from "@/features/workspace/Workspace";

export function AuthGate() {
  const { data: session, isPending, error } = authClient.useSession();

  if (isPending) return <main className="loading-screen">Cargando tu espacio de trabajo…</main>;
  if (error) return <main className="loading-screen error-text">No se pudo verificar la sesión. Comprueba PostgreSQL y sus migraciones, y vuelve a cargar.</main>;
  if (!session) return <AuthForm />;

  return <Workspace userName={session.user.name} />;
}

function AuthForm() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const result = mode === "sign-up"
        ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
        : await authClient.signIn.email({ email: email.trim(), password });

      if (result.error) {
        setError(result.error.message ?? "No se pudo completar la solicitud.");
        return;
      }
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo conectar con el servidor.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand">
          <div className="brand-mark">T</div>
          <div><div className="brand-name">tablero</div><div className="brand-sub">Diseño de muebles a tu medida</div></div>
        </div>
        <h1>{mode === "sign-in" ? "Bienvenido de vuelta" : "Crea tu cuenta"}</h1>
        <p className="auth-intro">Guarda y diseña tus proyectos de muebles.</p>
        <form onSubmit={submit}>
          {mode === "sign-up" && (
            <label className="field"><span>Nombre</span><input autoComplete="name" required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
          )}
          <label className="field"><span>Correo electrónico</span><input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
          <label className="field"><span>Contraseña</span><input type="password" autoComplete={mode === "sign-up" ? "new-password" : "current-password"} minLength={8} required value={password} onChange={event => setPassword(event.target.value)} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-btn" disabled={submitting}>{submitting ? "Un momento…" : mode === "sign-in" ? "Iniciar sesión" : "Crear cuenta"}</button>
        </form>
        <p className="auth-switch">
          {mode === "sign-in" ? "¿No tienes cuenta?" : "¿Ya tienes cuenta?"}{" "}
          <button onClick={() => { setMode(mode === "sign-in" ? "sign-up" : "sign-in"); setError(""); }}>
            {mode === "sign-in" ? "Regístrate" : "Inicia sesión"}
          </button>
        </p>
      </section>
    </main>
  );
}
