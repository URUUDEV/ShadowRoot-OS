import type { ReactNode } from "react";

export type BadgeTone =
  | "neutral"
  | "blue"
  | "cyan"
  | "emerald"
  | "amber"
  | "rose";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "border-[#26313D] bg-[#080B10] text-slate-300",
  blue: "border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8]",
  cyan: "border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8]",
  emerald: "border-[#00D9A0]/40 bg-[#00D9A0]/10 text-[#00D9A0]",
  amber: "border-amber-500/40 bg-amber-950/60 text-amber-300",
  rose: "border-rose-500/40 bg-rose-950/60 text-rose-300",
};

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: BadgeTone;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

export function StatusIndicator({
  label,
  tone = "emerald",
  pulse = false,
}: {
  label: string;
  tone?: "cyan" | "emerald" | "amber" | "rose";
  pulse?: boolean;
}) {
  const dotColor =
    tone === "emerald"
      ? "bg-[#00D9A0]"
      : tone === "amber"
        ? "bg-amber-400"
        : tone === "rose"
          ? "bg-rose-400"
          : "bg-[#38BDF8]";

  return (
    <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium text-slate-300">
      <span
        className={`h-2 w-2 rounded-full ${dotColor} ${
          pulse ? "sr-pulse-dot" : ""
        }`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}

export function Panel({
  title,
  subtitle,
  action,
  className = "",
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`rounded-xl border border-[#26313D] bg-[#121820] shadow-[0_1px_0_0_rgba(232,237,242,0.03)] ${className}`}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#26313D] px-5 py-4">
          <div>
            {title && (
              <h2 className="font-heading text-sm font-semibold tracking-tight text-[#E8EDF2]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
            )}
          </div>
          {action}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-[#26313D] pb-5">
      <div>
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#00D9A0]">
          {eyebrow}
        </p>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-[#E8EDF2]">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-[#26313D] bg-[#080B10] px-6 py-10 text-center">
      <p className="text-sm font-medium text-[#E8EDF2]">{title}</p>
      <p className="mt-1 text-xs text-slate-400">{description}</p>
    </div>
  );
}
