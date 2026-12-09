import { notFound } from "next/navigation";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { getFutureBlueprintBySlug } from "@/lib/domain-services";

export default async function FutureModuleSpecificationPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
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
