export function SecurityRadar({
  rlsEnforced,
  mfaRequired,
  runtimeLocked,
}: {
  rlsEnforced: boolean;
  mfaRequired: boolean;
  runtimeLocked: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-36 w-36 shrink-0" aria-hidden="true">
        <svg viewBox="0 0 160 160" className="h-full w-full" fill="none">
          <defs>
            <linearGradient id="sr-radar-grad" x1="80" y1="80" x2="145" y2="35" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#00D9A0" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#00D9A0" stopOpacity="0" />
            </linearGradient>
          </defs>

          <circle cx="80" cy="80" r="70" fill="#080B10" stroke="#26313D" strokeWidth="1.2" />
          <circle cx="80" cy="80" r="50" stroke="#26313D" strokeWidth="1" strokeDasharray="3 3" />
          <circle cx="80" cy="80" r="30" stroke="#26313D" strokeWidth="1" />
          <line x1="10" y1="80" x2="150" y2="80" stroke="#26313D" strokeWidth="0.9" />
          <line x1="80" y1="10" x2="80" y2="150" stroke="#26313D" strokeWidth="0.9" />

          {/* Sweeping scan sector */}
          <g className="sr-radar-sweep">
            <path d="M80 80 L80 10 A70 70 0 0 1 139 42 Z" fill="url(#sr-radar-grad)" />
            <line x1="80" y1="80" x2="80" y2="10" stroke="#00D9A0" strokeWidth="1.5" />
          </g>

          {/* Verified control nodes */}
          <circle cx="112" cy="48" r="3.5" fill={rlsEnforced ? "#00D9A0" : "#F59E0B"} />
          <circle cx="52" cy="54" r="3.5" fill={mfaRequired ? "#00D9A0" : "#F59E0B"} />
          <circle cx="106" cy="112" r="3.5" fill={runtimeLocked ? "#38BDF8" : "#00D9A0"} />
          <circle cx="80" cy="80" r="4" fill="#E8EDF2" />
        </svg>
      </div>

      <dl className="grid flex-1 gap-2.5 text-xs">
        <div className="flex items-center justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2">
          <dt className="text-slate-400">PostgreSQL FORCE RLS</dt>
          <dd className="font-mono font-medium text-[#00D9A0]">
            {rlsEnforced ? "ACTIVE" : "DISABLED"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2">
          <dt className="text-slate-400">Privileged MFA Policy</dt>
          <dd
            className={`font-mono font-medium ${
              mfaRequired ? "text-[#00D9A0]" : "text-amber-300"
            }`}
          >
            {mfaRequired ? "AAL2 REQUIRED" : "OPTIONAL"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2">
          <dt className="text-slate-400">Autonomous Tool Runtime</dt>
          <dd className="font-mono font-medium text-[#38BDF8]">
            {runtimeLocked ? "LOCKED (SPRINT 1)" : "CONTROLLED"}
          </dd>
        </div>
      </dl>
    </div>
  );
}
