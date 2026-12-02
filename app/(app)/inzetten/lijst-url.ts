/** Link naar de lijst Inzetten met de gegeven parameters; lege waarden vallen weg. */
export function inzettenHref(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  return qs.size ? `/inzetten?${qs}` : "/inzetten";
}
