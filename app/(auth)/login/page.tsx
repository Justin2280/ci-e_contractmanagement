import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { getCurrentUser } from "@/lib/auth/current-user";
import { veiligPad } from "@/lib/veilig-pad";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Inloggen" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  // Alleen een pad binnen de app: geen open redirect naar een ander domein.
  const callbackUrl = veiligPad(typeof params.callbackUrl === "string" ? params.callbackUrl : undefined);
  const error = typeof params.error === "string" ? params.error : undefined;

  // Alleen doorsturen als de gebruiker ook echt toegang heeft; met een geldige sessie maar
  // ingetrokken toegang (niet actief / niet in ALLOWED_EMAILS) zou dat een redirect-lus geven.
  const user = await getCurrentUser();
  if (user) redirect(callbackUrl);
  const session = process.env.AUTH_DEV_BYPASS_EMAIL && process.env.NODE_ENV !== "production" ? null : await auth();
  const geenToegang = Boolean(session?.user);

  return (
    // Zelfde donkere kleur als de balk bovenaan de app, met één witte kaart en de oranje streep van de actieve tab.
    <main className="flex flex-1 items-center justify-center bg-topbar p-4 sm:p-6">
      <Card className="w-full max-w-sm border-t-[3px] border-brand [--card-spacing:--spacing(6)]">
        <CardHeader>
          <Logo className="mb-3 h-12 w-14" />
          <CardTitle className="text-xl">Contractbeheer</CardTitle>
          <CardDescription>Log in met je CI-Engineers Microsoft-account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {geenToegang ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950">Je account heeft geen toegang (meer) tot Contractbeheer. Neem contact op met de beheerder.</p>
          ) : error ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950">
              Inloggen mislukt of geen toegang ({error}). Neem contact op met de beheerder.
            </p>
          ) : null}
          <form
            action={async () => {
              "use server";
              await signIn("microsoft-entra-id", { redirectTo: callbackUrl });
            }}
          >
            <Button type="submit" size="lg" className="w-full">
              Inloggen met Microsoft
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
