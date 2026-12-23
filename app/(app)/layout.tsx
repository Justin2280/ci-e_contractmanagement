import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import Link from "next/link";
import { MobielMenu } from "@/components/app/mobiel-menu";
import { Zijbalk } from "@/components/app/zijbalk";
import { MENU_COOKIE } from "@/lib/menu-cookie";
import { Logo } from "@/components/app/logo";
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

  // De menubalk links is smal (alleen iconen) tot de gebruiker hem uitklapt; die keuze staat in een cookie.
  const menuOpen = (await cookies()).get(MENU_COOKIE)?.value === "open";

  const uitloggen = async () => {
    "use server";
    await signOut({ redirectTo: "/login" });
  };

  const voet = (
    <div className="space-y-2 px-3 pt-6 text-xs text-muted-foreground">
      <div className="truncate" title={user.email}>
        {user.naam ?? user.email}
      </div>
      <form action={uitloggen}>
        <Button variant="ghost" size="sm" type="submit" className="h-7 px-2">
          Uitloggen
        </Button>
      </form>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#inhoud" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow">
        Naar de inhoud
      </a>
      {/* Brede schermen: donkere balk over de volle breedte met het logo, rechts de gebruiker. */}
      <header className="sticky top-0 z-40 hidden h-14 shrink-0 items-center gap-3 bg-topbar px-4 text-topbar-foreground md:flex">
        <Link href="/" className="flex items-center gap-3 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/60">
          <Logo className="h-8 w-9 shrink-0" />
          <span className="font-heading text-lg font-semibold tracking-tight">Contractbeheer</span>
          <span className="text-xs text-topbar-foreground/60">CI-Engineers</span>
        </Link>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="max-w-64 truncate text-topbar-foreground/80" title={user.email}>
            {user.naam ?? user.email}
          </span>
          <form action={uitloggen}>
            <Button variant="ghost" size="sm" type="submit" className="text-topbar-foreground hover:bg-white/10 hover:text-topbar-foreground">
              Uitloggen
            </Button>
          </form>
        </div>
      </header>
      <MobielMenu badges={badges} voet={voet} />
      <div className="flex min-w-0 flex-1">
        <Zijbalk badges={badges} beginOpen={menuOpen} />
        <main id="inhoud" className="min-w-0 flex-1 p-4 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
