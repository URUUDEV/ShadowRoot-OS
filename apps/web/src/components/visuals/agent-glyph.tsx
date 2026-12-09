export type KnownAgentArchetype =
  | "atlas"
  | "sentinel"
  | "oracle"
  | "nexus"
  | "ledger"
  | "vector";

function detectArchetype(name: string, role?: string): KnownAgentArchetype {
  const normalized = `${name} ${role ?? ""}`.toLowerCase();
  if (normalized.includes("atlas") || normalized.includes("engineer")) return "atlas";
  if (normalized.includes("sentinel") || normalized.includes("cyber") || normalized.includes("security")) return "sentinel";
  if (normalized.includes("oracle") || normalized.includes("intel") || normalized.includes("research")) return "oracle";
  if (normalized.includes("nexus") || normalized.includes("exec")) return "nexus";
  if (normalized.includes("ledger") || normalized.includes("finance")) return "ledger";
  if (normalized.includes("vector") || normalized.includes("ops")) return "vector";

  const archetypes: KnownAgentArchetype[] = [
    "atlas",
    "sentinel",
    "oracle",
    "nexus",
    "ledger",
    "vector",
  ];
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return archetypes[hash % archetypes.length] ?? "atlas";
}

export function AgentGlyph({
  name,
  role,
  active = false,
  size = "md",
}: {
  name: string;
  role?: string;
  active?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const archetype = detectArchetype(name, role);
  const accent =
    archetype === "sentinel" || archetype === "nexus" ? "#00D9A0" : "#38BDF8";
  const boxSize =
    size === "sm" ? "h-9 w-9" : size === "lg" ? "h-14 w-14" : "h-11 w-11";

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center rounded-xl border border-[#26313D] bg-[#080B10] ${boxSize}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" className="h-4/5 w-4/5" fill="none">
        <rect
          x="4"
          y="4"
          width="40"
          height="40"
          rx="10"
          stroke="#26313D"
          strokeWidth="1.2"
        />

        {archetype === "atlas" && (
          <>
            <polygon
              points="24,10 36,17 36,31 24,38 12,31 12,17"
              stroke={accent}
              strokeWidth="1.6"
            />
            <polyline points="17,22 24,17 31,22" stroke="#E8EDF2" strokeWidth="1.5" />
            <line x1="24" y1="17" x2="24" y2="33" stroke="#E8EDF2" strokeWidth="1.5" />
          </>
        )}

        {archetype === "sentinel" && (
          <>
            <path
              d="M24 10 L35 15 V24 C35 31 29.5 36 24 38 C18.5 36 13 31 13 24 V15 Z"
              stroke={accent}
              strokeWidth="1.6"
            />
            <circle cx="24" cy="23" r="4.5" stroke="#E8EDF2" strokeWidth="1.5" />
            <circle cx="24" cy="23" r="1.5" fill={accent} />
          </>
        )}

        {archetype === "oracle" && (
          <>
            <circle cx="24" cy="24" r="11" stroke={accent} strokeWidth="1.5" />
            <ellipse cx="24" cy="24" rx="11" ry="5" stroke="#E8EDF2" strokeWidth="1.3" />
            <circle cx="24" cy="24" r="2.2" fill={accent} />
          </>
        )}

        {archetype === "nexus" && (
          <>
            <circle cx="24" cy="24" r="4" fill={accent} />
            <circle cx="14" cy="14" r="2.5" stroke="#E8EDF2" strokeWidth="1.4" />
            <circle cx="34" cy="14" r="2.5" stroke="#E8EDF2" strokeWidth="1.4" />
            <circle cx="14" cy="34" r="2.5" stroke="#E8EDF2" strokeWidth="1.4" />
            <circle cx="34" cy="34" r="2.5" stroke="#E8EDF2" strokeWidth="1.4" />
            <line x1="16" y1="16" x2="21" y2="21" stroke={accent} strokeWidth="1.4" />
            <line x1="32" y1="16" x2="27" y2="21" stroke={accent} strokeWidth="1.4" />
            <line x1="16" y1="32" x2="21" y2="27" stroke={accent} strokeWidth="1.4" />
            <line x1="32" y1="32" x2="27" y2="27" stroke={accent} strokeWidth="1.4" />
          </>
        )}

        {archetype === "ledger" && (
          <>
            <rect x="13" y="25" width="4" height="10" rx="1" fill="#E8EDF2" />
            <rect x="22" y="19" width="4" height="16" rx="1" fill={accent} />
            <rect x="31" y="13" width="4" height="22" rx="1" fill="#E8EDF2" />
          </>
        )}

        {archetype === "vector" && (
          <>
            <path d="M13 33 L24 12 L35 33" stroke={accent} strokeWidth="1.7" strokeLinejoin="round" />
            <line x1="17" y1="26" x2="31" y2="26" stroke="#E8EDF2" strokeWidth="1.5" />
            <circle cx="24" cy="12" r="2.2" fill="#E8EDF2" />
          </>
        )}
      </svg>

      {active && (
        <span
          className="sr-pulse-dot absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#121820] bg-[#00D9A0]"
        />
      )}
    </div>
  );
}
