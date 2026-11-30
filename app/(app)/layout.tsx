import { AppShell } from "@/components/AppShell";

/** Working application (dashboard, prescriptions, patients, follow-ups). The landing page at "/" has its own layout. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
