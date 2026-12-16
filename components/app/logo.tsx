import { useId } from "react";

/**
 * Beeldmerk van CI-Engineers: de zeshoek met "CI". Nagetekend, omdat het logo van de site een witte achtergrond heeft
 * en daardoor niet op de donkere balk past.
 */
export function Logo({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 64 56" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E30614" />
          <stop offset="1" stopColor="#FF7A14" />
        </linearGradient>
      </defs>
      <polygon points="17,3 47,3 61,28 47,53 17,53 3,28" fill="#15171a" stroke={`url(#${id})`} strokeWidth="4.5" strokeLinejoin="round" />
      <text x="32" y="37" textAnchor="middle" fontSize="24" fontWeight="700" fill="#fff" style={{ fontFamily: "var(--font-space-grotesk), sans-serif" }}>
        CI
      </text>
    </svg>
  );
}
