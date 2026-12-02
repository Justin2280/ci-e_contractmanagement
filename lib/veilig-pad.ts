/**
 * Een doorstuuradres (bv. `callbackUrl`) alleen accepteren als het een pad binnen de app is:
 * het begint met precies één `/`, niet met `//` of `/\`, en bevat geen backslashes of
 * stuurtekens (browsers halen tabs en regeleinden uit een URL, waardoor `/\t/x` `//x` wordt).
 * Al het andere wordt `/`.
 */
export function veiligPad(url: string | undefined | null): string {
  if (!url || !url.startsWith("/") || url.startsWith("//")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(url)) return "/";
  return url;
}
