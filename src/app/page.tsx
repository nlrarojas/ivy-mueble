import { AuthGate } from "@/features/auth/AuthGate";

export default function Home() {
  return <AuthGate />;
}
