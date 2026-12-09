"use client";

import { useEffect, useState } from "react";
import CursorGrid from "@/components/react-bits/cursor-grid";

export function SystemGridBackground() {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) =>
      setReducedMotion(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#080B10]"
    >
      <div
        className="absolute inset-0 opacity-[0.2]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #26313D 1px, transparent 1px), linear-gradient(to bottom, #26313D 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      {!reducedMotion && (
        <CursorGrid
          cellSize={48}
          gridStyle="lines"
          gridColor="#26313D"
          color="#38BDF8"
          gridOpacity={0.22}
          maxOpacity={0.26}
          fillOpacity={0.04}
          radius={180}
          spotlight={0.12}
          clickPulse={false}
          ambient={0}
          intro={false}
          className="absolute inset-0"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 0%, rgba(56, 189, 248, 0.08) 0%, rgba(0, 217, 160, 0.04) 28%, rgba(8, 11, 16, 0.94) 72%)",
        }}
      />
    </div>
  );
}
