import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { SidebarNav } from "@/components/app/sidebar-nav";
import { MobielMenu } from "@/components/app/mobiel-menu";
import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { tellingen } from "@/lib/acties/tellingen";
import { todayIso } from "@/lib/format";

// Alle schermen onder (app) vereisen een sessie en databasegegevens; nooit prerenderen
// tijdens `next build` (dat zou zonder DATABASE_URL falen of buildtijd-queries doen).
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Dezelfde tellingen als de tegels op het Dashboard (B-098).
  const t = await tellingen(todayIso());
  const badges = { "/acties": t.openActies, "/inbox": t.mailsTeBeoordelen, "/tevredenheid": t.tevredenheid };

  const voet = (
    <div className="space-y-2 px-3 pt-6 text-xs text-muted-foreground">
      <div className="truncate" title={user.email}>
        {user.naam ?? user.email}
      </div>
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <Button variant="ghost" size="sm" type="submit" className="h-7 px-2">
          Uitloggen
        </Button>
      </form>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <a href="#inhoud" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow">
        Naar de inhoud
      </a>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-r bg-card p-4 md:flex">
        <div className="mb-6 px-3">
          <div className="text-lg font-semibold tracking-tight">Contractbeheer</div>
          <div className="text-xs text-muted-foreground">CI-Engineers</div>
        </div>
        <SidebarNav badges={badges} />
        {voet}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <MobielMenu badges={badges} voet={voet} />
        <main id="inhoud" className="min-w-0 flex-1 p-4 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
