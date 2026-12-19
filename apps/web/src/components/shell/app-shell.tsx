"use client";

import {
  Activity,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  CheckSquare,
  Code2,
  FileBarChart,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { createShadowrootBrowserAuthClient } from "@shadowroot/auth/browser";
import { CommandPalette } from "@/components/shell/command-palette";
import { Badge, StatusIndicator } from "@/components/ui/primitives";
import { IntelligenceCore } from "@/components/visuals/intelligence-core";
import { SystemGridBackground } from "@/components/visuals/system-grid-background";

interface NavItem {
  label: string;
  href: string;
  group: "Operations" | "Workforce & Delivery" | "Platform & Governance";
  sprint1: boolean;
  adminOnly?: boolean;
  icon: LucideIcon;
}

export const DASHBOARD_NAV_ITEMS: ReadonlyArray<NavItem> = [
  {
    label: "Personal Desk",
    href: "/dashboard/personal-desk",
    group: "Operations",
    sprint1: true,
    icon: CheckSquare,
  },
  {label:"Client billing",href:"/dashboard/billing",group:"Operations",sprint1:true,icon:Briefcase,adminOnly:true},
  {label:"Commercial catalogue",href:"/dashboard/commercial",group:"Operations",sprint1:true,icon:Briefcase,adminOnly:true},
  {
    label: "Website enquiries",
    href: "/dashboard/website-enquiries",
    group: "Operations",
    sprint1: true,
    icon: Inbox,
  },
  {
    label: "Overview",
    href: "/dashboard",
    group: "Operations",
    sprint1: true,
    icon: LayoutDashboard,
  },
  {
    label: "Command Centre",
    href: "/dashboard/command-centre",
    group: "Operations",
    sprint1: true,
    icon: Activity,
  },
  {
    label: "Security Centre",
    href: "/dashboard/security-centre",
    group: "Operations",
    sprint1: true,
    icon: ShieldAlert,
  },
  {
    label: "Departments",
    href: "/dashboard/departments",
    group: "Workforce & Delivery",
    sprint1: true,
    icon: Building2,
  },
  {
    label: "AI Workforce",
    href: "/dashboard/ai-workforce",
    group: "Workforce & Delivery",
    sprint1: true,
    icon: Bot,
  },
  {
    label: "Tasks",
    href: "/dashboard/tasks",
    group: "Workforce & Delivery",
    sprint1: true,
    icon: CheckSquare,
  },
  {
    label: "Projects",
    href: "/dashboard/projects",
    group: "Workforce & Delivery",
    sprint1: true,
    icon: FolderKanban,
  },
  {
    label: "Clients",
    href: "/dashboard/clients",
    group: "Workforce & Delivery",
    sprint1: true,
    icon: Briefcase,
  },
  {
    label: "Engineering",
    href: "/dashboard/engineering",
    group: "Workforce & Delivery",
    sprint1: true,
    icon: Code2,
  },
  {
    label: "Knowledge",
    href: "/dashboard/knowledge",
    group: "Platform & Governance",
    sprint1: true,
    icon: BookOpen,
  },
  {
    label: "Reports",
    href: "/dashboard/reports",
    group: "Platform & Governance",
    sprint1: true,
    icon: FileBarChart,
  },
  {
    label: "Approvals",
    href: "/dashboard/approvals",
    group: "Platform & Governance",
    sprint1: true,
    icon: ShieldCheck,
  },
  {
    label: "Integrations",
    href: "/dashboard/integrations",
    group: "Platform & Governance",
    sprint1: true,
    icon: Plug,
  },
  {
    label: "Administration",
    href: "/dashboard/administration",
    group: "Platform & Governance",
    sprint1: true,
    icon: Settings2,
  },
];

export interface ShellSessionInfo {
  email: string;
  role: string;
  aal: "aal1" | "aal2";
  activeTenantId: string;
  activeTenantName: string;
  availableTenants: Array<{ tenantId: string; name: string; role: string }>;
}

export function DashboardShell({
  session,
  children,
}: {
  session: ShellSessionInfo;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [switching, setSwitching] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  async function handleTenantChange(tenantId: string) {
    setSwitching(true);
    try {
      await fetch("/api/v1/tenants/current", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });
      router.refresh();
    } finally {
      setSwitching(false);
    }
  }

  async function handleSignOut() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && key) {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl: url,
        supabaseAnonKey: key,
      });
      await supabase.auth.signOut();
    }
    router.push("/login");
    router.refresh();
  }

  const groups: Array<NavItem["group"]> = [
    "Operations",
    "Workforce & Delivery",
    "Platform & Governance",
  ];

  const renderNavContent = (onNavigate?: () => void) => (
    <>
      <div className="flex items-center gap-3 border-b border-[#26313D] px-4 py-4">
        <IntelligenceCore size="sm" active={false} />
        <div>
          <p className="font-heading text-sm font-semibold tracking-tight text-[#E8EDF2]">
            SHADOWROOT OS
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#38BDF8]">
            Intelligence System
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group}>
            <p className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {group}
            </p>
            <ul className="space-y-0.5">
              {DASHBOARD_NAV_ITEMS.filter((i) => i.group === group && (!i.adminOnly || ["owner","admin"].includes(session.role))).map(
                (item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                          active
                            ? "border border-[#00D9A0]/40 bg-[#00D9A0]/10 text-[#00D9A0]"
                            : "text-slate-300 hover:bg-[#080B10]/80 hover:text-[#E8EDF2]"
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon
                            className={`h-3.5 w-3.5 ${
                              active ? "text-[#00D9A0]" : "text-slate-400"
                            }`}
                            aria-hidden="true"
                          />
                          <span>{item.label}</span>
                        </span>
                        {!item.sprint1 && (
                          <span className="rounded border border-[#26313D] bg-[#080B10] px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                            SPEC
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                }
              )}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-[#26313D] p-4">
        <StatusIndicator label="Agent Runtime Locked" tone="cyan" />
      </div>
    </>
  );

  return (
    <div className="relative flex min-h-screen bg-[#080B10] text-[#E8EDF2]">
      <SystemGridBackground />

      <aside
        aria-label="Primary Navigation"
        className="hidden w-64 shrink-0 flex-col border-r border-[#26313D] bg-[#121820]/95 lg:flex"
      >
        {renderNavContent()}
      </aside>

      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            aria-label="Mobile Navigation"
            className="flex h-full w-72 flex-col border-r border-[#26313D] bg-[#121820]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-end border-b border-[#26313D] px-4 py-2">
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileNavOpen(false)}
                className="rounded p-1.5 text-slate-400 hover:text-[#E8EDF2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNavContent(() => setMobileNavOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#26313D] bg-[#121820]/90 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-[#26313D] bg-[#080B10] p-2 text-slate-300 hover:border-[#38BDF8]/50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <label htmlFor="tenant-switcher" className="sr-only">
              Active Tenant
            </label>
            <select
              id="tenant-switcher"
              value={session.activeTenantId}
              disabled={switching || session.availableTenants.length <= 1}
              onChange={(e) => void handleTenantChange(e.target.value)}
              className="rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-1.5 text-xs font-medium text-[#E8EDF2]"
            >
              {session.availableTenants.map((t) => (
                <option key={t.tenantId} value={t.tenantId}>
                  {t.name} ({t.role})
                </option>
              ))}
            </select>
            <Badge tone="blue">{session.role}</Badge>
            <Badge tone={session.aal === "aal2" ? "emerald" : "amber"}>
              {session.aal === "aal2" ? "MFA AAL2" : "AAL1"}
            </Badge>
          </div>

          <div className="flex items-center gap-3">
            <CommandPalette
              items={DASHBOARD_NAV_ITEMS.filter(i=>!i.adminOnly||["owner","admin"].includes(session.role)).map(({ label, href, group, sprint1 }) => ({
                label,
                href,
                group,
                sprint1,
              }))}
            />
            <span className="hidden font-mono text-xs text-slate-400 md:inline">
              {session.email}
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#00D9A0]/50 hover:text-[#00D9A0]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
