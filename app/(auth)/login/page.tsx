import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { getCurrentUser } from "@/lib/auth/current-user";
import { veiligPad } from "@/lib/veilig-pad";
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
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Contractbeheer</CardTitle>
          <CardDescription>Log in met je CI-Engineers Microsoft-account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {geenToegang ? (
            <p className="text-sm text-destructive">Je account heeft geen toegang (meer) tot Contractbeheer. Neem contact op met de beheerder.</p>
          ) : error ? (
            <p className="text-sm text-destructive">
              Inloggen mislukt of geen toegang ({error}). Neem contact op met de beheerder.
            </p>
          ) : null}
          <form
            action={async () => {
              "use server";
              await signIn("microsoft-entra-id", { redirectTo: callbackUrl });
            }}
          >
            <Button type="submit" className="w-full">
              Inloggen met Microsoft
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
