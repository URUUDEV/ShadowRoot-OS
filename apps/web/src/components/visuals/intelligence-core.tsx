export function IntelligenceCore({
  size = "md",
  active = true,
}: {
  size?: "sm" | "md" | "lg";
  active?: boolean;
}) {
  const dimensions =
    size === "sm"
      ? "h-8 w-8"
      : size === "lg"
        ? "h-64 w-64 sm:h-72 sm:w-72"
        : "h-36 w-36";

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${dimensions}`}
      aria-hidden="true"
    >
      {size !== "sm" && (
        <div
          className={`absolute inset-4 rounded-full blur-2xl ${
            active ? "sr-breathe" : ""
          }`}
          style={{
            background:
              "radial-gradient(circle, rgba(0,217,160,0.18) 0%, rgba(56,189,248,0.12) 48%, transparent 75%)",
          }}
        />
      )}

      <svg
        viewBox="0 0 200 200"
        className="relative h-full w-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Outer precision coordinate ring */}
        <circle
          cx="100"
          cy="100"
          r="92"
          stroke="#26313D"
          strokeWidth="1.25"
          strokeDasharray="4 6"
          className={active ? "sr-orbit-slow" : ""}
        />

        {/* Secondary orbital arc */}
        <g className={active ? "sr-orbit-reverse" : ""}>
          <circle
            cx="100"
            cy="100"
            r="74"
            stroke="#26313D"
            strokeWidth="1"
          />
          <path
            d="M100 26 A74 74 0 0 1 168 71"
            stroke="#38BDF8"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M100 174 A74 74 0 0 1 32 129"
            stroke="#00D9A0"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </g>

        {/* Inner hexagonal containment frame */}
        <polygon
          points="100,44 148,72 148,128 100,156 52,128 52,72"
          fill="#121820"
          fillOpacity="0.85"
          stroke="#26313D"
          strokeWidth="1.5"
        />

        {/* Faceted icosahedral lattice */}
        <polygon
          points="100,58 136,100 100,142 64,100"
          stroke="#38BDF8"
          strokeOpacity="0.55"
          strokeWidth="1.2"
        />
        <line
          x1="100"
          y1="44"
          x2="100"
          y2="156"
          stroke="#26313D"
          strokeWidth="1"
        />
        <line
          x1="52"
          y1="72"
          x2="148"
          y2="128"
          stroke="#26313D"
          strokeWidth="1"
        />
        <line
          x1="148"
          y1="72"
          x2="52"
          y2="128"
          stroke="#26313D"
          strokeWidth="1"
        />

        {/* Core energy node */}
        <circle
          cx="100"
          cy="100"
          r="14"
          fill="#080B10"
          stroke="#00D9A0"
          strokeWidth="2"
        />
        <circle
          cx="100"
          cy="100"
          r="5"
          fill="#00D9A0"
          className={active ? "sr-pulse-dot" : ""}
        />
      </svg>
    </div>
  );
}
