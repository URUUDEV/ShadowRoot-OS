export function IntelligenceNetwork({
  departments,
  agents,
}: {
  departments: Array<{ id: string; code: string; name: string }>;
  agents: Array<{
    id: string;
    agentId: string;
    name: string;
    autonomyLevel: string;
    isRuntimeEnabled: boolean;
  }>;
}) {
  const deptNodes = departments.slice(0, 4);
  const agentNodes = agents.slice(0, 4);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr] lg:items-center">
      {/* Left column: Active Departments */}
      <div className="space-y-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
          Departments ({departments.length})
        </p>
        {deptNodes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#26313D] bg-[#080B10] px-3 py-3 text-xs text-slate-400">
            No active departments registered yet.
          </div>
        ) : (
          deptNodes.map((dept) => (
            <div
              key={dept.id}
              className="flex items-center justify-between rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs"
            >
              <span className="font-medium text-[#E8EDF2]">{dept.name}</span>
              <span className="font-mono text-[11px] text-[#38BDF8]">
                {dept.code}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Center Core & Bus */}
      <div className="flex flex-col items-center justify-center px-2 py-2">
        <svg viewBox="0 0 120 120" className="h-24 w-24" fill="none" aria-hidden="true">
          <circle
            cx="60"
            cy="60"
            r="52"
            stroke="#26313D"
            strokeWidth="1"
            strokeDasharray="3 5"
            className="sr-orbit-slow"
          />
          <circle cx="60" cy="60" r="36" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.2" />
          <polygon
            points="60,34 82,47 82,73 60,86 38,73 38,47"
            fill="#121820"
            stroke="#00D9A0"
            strokeWidth="1.5"
          />
          <circle cx="60" cy="60" r="5" fill="#00D9A0" className="sr-pulse-dot" />
        </svg>
        <span className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#00D9A0]">
          RLS Core Bus
        </span>
      </div>

      {/* Right column: Registered Agents */}
      <div className="space-y-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
          AI Workforce ({agents.length})
        </p>
        {agentNodes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#26313D] bg-[#080B10] px-3 py-3 text-xs text-slate-400">
            No agent identities registered yet.
          </div>
        ) : (
          agentNodes.map((agent) => (
            <div
              key={agent.id}
              className="flex items-center justify-between rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs"
            >
              <div>
                <span className="font-medium text-[#E8EDF2]">{agent.name}</span>
                <span className="ml-2 font-mono text-[11px] text-slate-400">
                  {agent.agentId}
                </span>
              </div>
              <span
                className={`font-mono text-[11px] ${
                  agent.isRuntimeEnabled ? "text-[#00D9A0]" : "text-slate-400"
                }`}
              >
                {agent.autonomyLevel} ·{" "}
                {agent.isRuntimeEnabled ? "ACTIVE" : "STANDBY"}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
