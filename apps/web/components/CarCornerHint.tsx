/**
 * Top-down schematic of a car with the 4 capture positions and viewing arrows.
 * Critical for UX — users would otherwise upload 4 shots from the same angle.
 */
export function CarCornerHint() {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-black/10 bg-white p-4 text-sm dark:border-white/10 dark:bg-white/5">
      <svg
        viewBox="0 0 200 140"
        role="img"
        aria-label="Diagram of camera positions around a car"
        className="h-28 w-40 shrink-0"
      >
        {/* car body (top-down) */}
        <rect
          x="65"
          y="35"
          width="70"
          height="70"
          rx="14"
          ry="14"
          fill="currentColor"
          opacity="0.1"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        {/* windshield/rear hint */}
        <line x1="75" y1="55" x2="125" y2="55" stroke="currentColor" strokeWidth="1" opacity="0.4" />
        <line x1="75" y1="85" x2="125" y2="85" stroke="currentColor" strokeWidth="1" opacity="0.4" />
        {/* "FRONT" label */}
        <text x="100" y="29" fontSize="7" textAnchor="middle" fill="currentColor" opacity="0.6">
          FRONT
        </text>
        <text x="100" y="118" fontSize="7" textAnchor="middle" fill="currentColor" opacity="0.6">
          REAR
        </text>

        {/* 4 camera positions */}
        {[
          { cx: 35, cy: 25, label: 'FL', x: 22, y: 18 },
          { cx: 165, cy: 25, label: 'FR', x: 168, y: 18 },
          { cx: 35, cy: 115, label: 'RL', x: 22, y: 128 },
          { cx: 165, cy: 115, label: 'RR', x: 168, y: 128 },
        ].map((p) => (
          <g key={p.label}>
            <circle cx={p.cx} cy={p.cy} r="5" fill="#2563eb" />
            <text
              x={p.x}
              y={p.y}
              fontSize="8"
              fontWeight="700"
              fill="currentColor"
              textAnchor={p.cx > 100 ? 'start' : 'end'}
            >
              {p.label}
            </text>
            {/* arrow pointing inward to car center */}
            <line
              x1={p.cx}
              y1={p.cy}
              x2={100}
              y2={70}
              stroke="#2563eb"
              strokeWidth="1"
              strokeDasharray="2 2"
              opacity="0.4"
            />
          </g>
        ))}
      </svg>

      <div className="text-xs leading-snug opacity-80">
        <p className="font-medium opacity-100">Stand at each of the 4 corners</p>
        <p className="mt-1">
          Aim toward the car so the whole vehicle fills the frame. Use the same
          height and same time of day for all 4 shots.
        </p>
      </div>
    </div>
  );
}
