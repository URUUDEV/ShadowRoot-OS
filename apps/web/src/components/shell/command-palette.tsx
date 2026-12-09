"use client";

import { ArrowRight, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

export interface CommandRouteItem {
  label: string;
  href: string;
  group: string;
  sprint1: boolean;
}

export function CommandPalette({
  items,
}: {
  items: ReadonlyArray<CommandRouteItem>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  function navigateTo(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-[#38BDF8]/60 hover:text-[#E8EDF2]"
      >
        <Search className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
        <span className="hidden sm:inline">Command Search</span>
        <kbd className="rounded border border-[#26313D] bg-[#121820] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command Centre Search"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-24 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-[#26313D] bg-[#121820] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-[#26313D] px-4 py-3">
              <Search className="h-4 w-4 text-[#00D9A0]" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSelectedIndex((i) =>
                      filtered.length === 0 ? 0 : (i + 1) % filtered.length
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSelectedIndex((i) =>
                      filtered.length === 0
                        ? 0
                        : (i - 1 + filtered.length) % filtered.length
                    );
                  } else if (e.key === "Enter" && filtered[selectedIndex]) {
                    e.preventDefault();
                    navigateTo(filtered[selectedIndex]!.href);
                  }
                }}
                placeholder="Jump to module, workspace, or governance view..."
                className="w-full bg-transparent text-sm text-[#E8EDF2] placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Close command palette"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#080B10] hover:text-[#E8EDF2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="max-h-80 divide-y divide-[#26313D]/60 overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <li className="px-4 py-8 text-center text-xs text-slate-400">
                  No matching Shadowroot OS modules found.
                </li>
              ) : (
                filtered.map((item, idx) => {
                  const active = idx === selectedIndex;
                  return (
                    <li key={item.href}>
                      <button
                        type="button"
                        onClick={() => navigateTo(item.href)}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs transition-colors ${
                          active
                            ? "bg-[#080B10] text-[#E8EDF2]"
                            : "text-slate-300 hover:bg-[#080B10]/60"
                        }`}
                      >
                        <div>
                          <span className="font-medium">{item.label}</span>
                          <span className="ml-2 font-mono text-[10px] text-slate-400">
                            {item.group}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {!item.sprint1 && (
                            <span className="rounded border border-[#26313D] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              SPEC
                            </span>
                          )}
                          <ArrowRight
                            className={`h-3.5 w-3.5 ${
                              active ? "text-[#00D9A0]" : "text-slate-500"
                            }`}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
