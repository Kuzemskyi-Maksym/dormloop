import type { Status } from "@/lib/transition";

const RING = 2 * Math.PI * 43;

/** The machine door: the rim is the timer, the water level says what is going on inside. */
export function Porthole({ status, left, progress, unit }: { status: Status; left: number; progress: number; unit: string }) {
  const color = { free: "var(--color-free)", busy: "var(--color-water)", done: "var(--color-wait)", broken: "var(--color-off)" }[status];
  const pale = { free: "var(--color-free-pale)", busy: "#eef3ff", done: "var(--color-wait-pale)", broken: "var(--color-enamel)" }[status];
  return (
    <svg viewBox="0 0 100 100" className="size-24 shrink-0" aria-hidden="true">
      <clipPath id="drum">
        <circle cx="50" cy="50" r="35" />
      </clipPath>
      <circle cx="50" cy="50" r="43" fill="none" stroke="var(--color-line)" strokeWidth="7" />
      <circle
        cx="50"
        cy="50"
        r="43"
        fill="none"
        stroke={color}
        strokeWidth="7"
        strokeDasharray={status === "busy" ? `${RING * (1 - progress)} ${RING}` : status === "broken" ? "6 7" : undefined}
        transform="rotate(-90 50 50)"
      />
      <circle cx="50" cy="50" r="35" fill={pale} />
      {status === "busy" && (
        <>
          <g clipPath="url(#drum)">
            <path className="slosh" d="M0 66q10-7 20 0t20 0 20 0 20 0 20 0 20 0 20 0v40H0z" fill="#a9c1fb" />
          </g>
          <text x="50" y="54" textAnchor="middle" fontSize="25" fontWeight="600" fill="var(--color-ink)" fontFamily="var(--font-display)">
            {left}
          </text>
          <text x="50" y="69" textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--color-ink)">
            {unit}
          </text>
        </>
      )}
      {status === "free" && <path d="M35 51l11 11 20-23" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />}
      {status === "done" && (
        <path
          d="M39 33l-14 9 6 10 5-3v20h28V49l5 3 6-10-14-9q-11 9-22 0z"
          fill={color}
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {status === "broken" && <path d="M38 38l24 24M62 38L38 62" stroke={color} strokeWidth="7" strokeLinecap="round" />}
    </svg>
  );
}
