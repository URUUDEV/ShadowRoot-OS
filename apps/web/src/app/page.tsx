import {
  Activity,
  ArrowRight,
  Bot,
  Code2,
  Landmark,
  Radar,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import BlurText from "@/components/react-bits/blur-text";
import BorderGlow from "@/components/react-bits/border-glow";
import Magnet from "@/components/react-bits/magnet";
import ShinyText from "@/components/react-bits/shiny-text";
import StatusMark from "@/components/react-bits/status-mark";
import { Badge, StatusIndicator } from "@/components/ui/primitives";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { AgentGlyph } from "@/components/visuals/agent-glyph";
import { IntelligenceCore } from "@/components/visuals/intelligence-core";
import { SystemGridBackground } from "@/components/visuals/system-grid-background";

const ARCHITECTURE_PILLARS = [
  {
    title: "Shadowroot Intelligence Core",
    subtitle: "Controlled Multi-Agent Governance",
    description:
      "L1–L4 autonomy levels, immutable version snapshots, and human-only permission boundaries enforced at both API and SQL layers.",
  },
  {
    title: "Connected Enterprise",
    subtitle: "Unified Departmental Operations",
    description:
      "Departments, tasks, approvals, and website intake briefs flow across one modular monolith without brittle microservice drift.",
  },
  {
    title: "Security Architecture",
    subtitle: "PostgreSQL FORCE RLS + AAL2 MFA",
    description:
      "Strict tenant isolation per transaction, separate application vs. worker database roles, and fail-closed AI privacy routing.",
  },
  {
    title: "AI Workforce",
    subtitle: "Auditable Specialist Identities",
    description:
      "Every agent binds to an accountable human supervisor, evaluation scorecard, and mandatory human approval on critical actions.",
  },
] as const;

const PROPOSED_AGENTS = [
  {
    name: "Atlas",
    department: "Engineering",
    level: "L2",
    mandate: "Architecture reviews, test readiness & deployment verification",
  },
  {
    name: "Sentinel",
    department: "Cybersecurity",
    level: "L4",
    mandate: "Threat triage, vulnerability custody & defensive posture",
  },
  {
    name: "Oracle",
    department: "Intelligence",
    level: "L1",
    mandate: "Research synthesis, knowledge retrieval & posture briefings",
  },
  {
    name: "Nexus",
    department: "Executive",
    level: "L2",
    mandate: "Cross-department alignment & executive priority routing",
  },
  {
    name: "Ledger",
    department: "Finance",
    level: "L1",
    mandate: "Budget governance, cloud unit economics & invoice checks",
  },
  {
    name: "Vector",
    department: "Operations",
    level: "L3",
    mandate: "Task orchestration, SLA tracking & intake classification",
  },
] as const;

const DEPARTMENTS = [
  {
    title: "Executive Command Centre",
    description: "Strategic decisions, company posture and operational oversight.",
    icon: Activity,
  },
  {
    title: "Software Engineering",
    description: "Development pipelines, architecture, testing and deployments.",
    icon: Code2,
  },
  {
    title: "Cybersecurity Operations",
    description: "Threat intelligence, vulnerability management and defensive security.",
    icon: ShieldCheck,
  },
  {
    title: "Finance and Administration",
    description: "Revenue, expenses, budgets and financial oversight.",
    icon: Landmark,
  },
  {
    title: "Research and Intelligence",
    description: "Market research, knowledge management and discovery.",
    icon: Radar,
  },
  {
    title: "AI Workforce Management",
    description: "Agent identities, permissions, assignments and performance.",
    icon: Bot,
  },
] as const;

export default function HomePage() {
  const env = process.env.NEXT_PUBLIC_APP_ENV ?? "development";

  return (
    <div className="relative min-h-screen bg-[#080B10] text-[#E8EDF2]">
      <SystemGridBackground />

      <header className="border-b border-[#26313D]/80 bg-[#080B10]/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <IntelligenceCore size="sm" active={false} />
            <div>
              <span className="font-heading text-sm font-semibold tracking-tight text-[#E8EDF2]">
                SHADOWROOT OS
              </span>
              <span className="ml-2.5 hidden font-mono text-[11px] text-slate-400 sm:inline">
                Enterprise Intelligence System
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge tone="blue">{env}</Badge>
            <Link
              href="/login"
              className="rounded-lg border border-[#26313D] bg-[#121820] px-3.5 py-1.5 text-xs font-medium text-[#E8EDF2] transition-colors hover:border-[#38BDF8]/60 hover:text-[#38BDF8]"
            >
              Operator Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-14 sm:py-20">
        {/* Hero */}
        <section className="grid items-center gap-12 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <Badge tone="emerald">Shadowroot Security Technology</Badge>
              <StatusIndicator
                label="Sprint 1 Controlled Autonomy Foundation"
                tone="emerald"
                pulse
              />
            </div>

            <h1 className="font-heading text-4xl font-semibold tracking-tight text-[#E8EDF2] sm:text-5xl lg:text-[52px] lg:leading-[1.08]">
              <BlurText
                text="Intelligence, security, precision and control in one command plane."
                animateBy="words"
                direction="bottom"
                delay={40}
                stepDuration={0.28}
                blur={6}
                distance={14}
                trigger="load"
                color="#E8EDF2"
              />
            </h1>

            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-400">
              Shadowroot OS is an enterprise multi-tenant operating system
              uniting cybersecurity operations, software engineering, and
              human-governed AI workforce registries under database-enforced
              isolation.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Magnet
                padding={44}
                magnetStrength={5}
                maxOffset={6}
                tilt={0}
                scale={1.01}
              >
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#00D9A0] px-5 py-2.5 text-sm font-semibold text-[#080B10] transition-colors hover:bg-[#00D9A0]/90"
                >
                  <span>Open Command Centre</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Magnet>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-lg border border-[#26313D] bg-[#121820] px-5 py-2.5 text-sm font-medium text-[#E8EDF2] transition-colors hover:border-[#38BDF8]/60 hover:text-[#38BDF8]"
              >
                <span>Authenticate (Supabase + MFA)</span>
              </Link>
            </div>
          </div>

          <BorderGlow
            backgroundColor="#121820"
            borderRadius={16}
            glowColor="165 100 43"
            colors={["#00D9A0", "#38BDF8", "#1E293B"]}
            glowIntensity={0.42}
            glowRadius={22}
            fillOpacity={0.06}
            className="w-full"
          >
            <div className="flex flex-col items-center justify-center p-8">
              <IntelligenceCore size="lg" active />
              <div className="mt-4 flex items-center gap-2 font-mono text-[11px] text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                <ShinyText
                  text="SHADOWROOT INTELLIGENCE CORE · SPRINT 1 LOCKED"
                  color="#94A3B8"
                  shineColor="#E8EDF2"
                  speed={5}
                  shineWidth={26}
                  glow={0}
                />
              </div>
            </div>
          </BorderGlow>
        </section>

        {/* Core Architecture Pillars */}
        <section className="mt-20">
          <div className="mb-6 flex items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#38BDF8]">
                System Architecture
              </p>
              <h2 className="mt-1 font-heading text-2xl font-semibold text-[#E8EDF2]">
                Engineered for verifiable enterprise control
              </h2>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ARCHITECTURE_PILLARS.map((pillar) => (
              <SpotlightCard key={pillar.title} className="p-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#00D9A0]">
                  {pillar.subtitle}
                </p>
                <h3 className="mt-2 font-heading text-base font-semibold text-[#E8EDF2]">
                  {pillar.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  {pillar.description}
                </p>
              </SpotlightCard>
            ))}
          </div>
        </section>

        {/* Proposed AI Workforce Visual Identities */}
        <section className="mt-20">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#00D9A0]">
                AI Workforce Design System
              </p>
              <h2 className="mt-1 font-heading text-2xl font-semibold text-[#E8EDF2]">
                Proposed Agent Visual Identities
              </h2>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
              <StatusMark status="pending" size={16} color="#00D9A0" />
              <span>
                Illustrative roster identities · Autonomous execution remains locked in Sprint 1
              </span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PROPOSED_AGENTS.map((agent) => (
              <SpotlightCard key={agent.name} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <AgentGlyph
                      name={agent.name}
                      role={agent.department}
                      active={false}
                      size="md"
                    />
                    <div>
                      <h3 className="font-heading text-base font-semibold text-[#E8EDF2]">
                        {agent.name}
                      </h3>
                      <p className="font-mono text-[11px] text-[#38BDF8]">
                        {agent.department}
                      </p>
                    </div>
                  </div>
                  <Badge tone={agent.level === "L4" ? "rose" : "neutral"}>
                    {agent.level} · STANDBY
                  </Badge>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  {agent.mandate}
                </p>
              </SpotlightCard>
            ))}
          </div>
        </section>

        {/* Department Workspaces */}
        <section className="mt-20">
          <div className="mb-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#38BDF8]">
              Department Architecture
            </p>
            <h2 className="mt-1 font-heading text-2xl font-semibold text-[#E8EDF2]">
              Six interconnected operational domains
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {DEPARTMENTS.map((dept) => {
              const Icon = dept.icon;
              return (
                <SpotlightCard key={dept.title} className="p-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#26313D] bg-[#080B10] text-[#00D9A0]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <h3 className="font-heading text-sm font-semibold text-[#E8EDF2]">
                      {dept.title}
                    </h3>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-400">
                    {dept.description}
                  </p>
                </SpotlightCard>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
