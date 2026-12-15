import { notFound, redirect } from "next/navigation";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { getFutureBlueprintBySlug } from "@/lib/domain-services";

const LIVE_SPRINT2_MODULES: Readonly<Record<string, string>> = {
  "command-centre": "/dashboard/command-centre",
  "security-centre": "/dashboard/security-centre",
  projects: "/dashboard/projects",
  clients: "/dashboard/clients",
  engineering: "/dashboard/engineering",
  knowledge: "/dashboard/knowledge",
  reports: "/dashboard/reports",
  integrations: "/dashboard/integrations",
};

export default async function FutureModuleSpecificationPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const liveRoute = LIVE_SPRINT2_MODULES[slug];
  if (liveRoute) {
    redirect(liveRoute);
  }
  const blueprint = getFutureBlueprintBySlug(slug);
  if (!blueprint) {
    notFound();
  }

  return (
    <div>
      <PageHeader
        eyebrow={`Navigation Architecture · ${blueprint.phase}`}
        title={blueprint.name}
        description={blueprint.summary}
        actions={<Badge tone="amber">Not Activated in Sprint 1</Badge>}
      />

      <Panel
        title="Architectural Module Specification"
        subtitle={`Bounded domain module: packages/core/${blueprint.ownerModule}`}
      >
        <p className="mb-4 text-xs leading-relaxed text-slate-300">
          This route reserves the navigation architecture for{" "}
          <strong>{blueprint.name}</strong> without displaying fabricated
          telemetry or mock data. Operational implementation begins in{" "}
          <strong>{blueprint.phase}</strong> after Sprint 1 acceptance and human
          sign-off.
        </p>
        <p className="mb-2 text-xs font-semibold text-slate-200">
          Planned Security & Isolation Controls:
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-400">
          {blueprint.securityControls.map((control) => (
            <li key={control}>{control}</li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
