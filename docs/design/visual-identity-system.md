# Shadowroot OS — Enterprise Command-Centre Visual Identity System

## 1. Color Palette Tokens

| Token | Hex | Usage |
| --- | --- | --- |
| **Obsidian** | `#080B10` | Primary application & canvas background |
| **Graphite** | `#121820` | Elevated panels, sidebar, top command bar, cards |
| **Steel** | `#26313D` | Structural hairlines, card borders, geometric rings |
| **Emerald** | `#00D9A0` | Primary verified action, security posture active, RLS/MFA verified |
| **Intelligence Blue** | `#38BDF8` | Analytical highlights, identifiers, AI telemetry accents |
| **Platinum** | `#E8EDF2` | Primary headings and high-contrast interface typography |

## 2. Typography Stack (`next/font/google`, bundled at build time)

- **Headings**: `Space Grotesk` (`--font-heading`)
- **Interface Text**: `Inter` (`--font-sans`)
- **Technical Identifiers / Metrics / Timestamps**: `JetBrains Mono` (`--font-mono`)

## 3. Proprietary Geometric Visual Assets (`apps/web/src/components/visuals/`)

- **`SystemGridBackground`**: Subtle `#26313D` coordinate grid with soft Obsidian-to-Graphite radial vignette.
- **`IntelligenceCore`**: Concentric Steel orbital arcs, faceted icosahedral lattice, and controlled Emerald/Intelligence Blue core pulse (`size="sm" | "md" | "lg"`).
- **`SecurityRadar`**: Continuous radial sweep synchronized strictly with live PostgreSQL `FORCE RLS`, tenant MFA policy, and Sprint 1 runtime-lock posture.
- **`AgentGlyph`**: Bespoke geometric identity emblems for proposed archetypes (`Atlas`, `Sentinel`, `Oracle`, `Nexus`, `Ledger`, `Vector`) plus deterministic fallback geometry for tenant-registered agents.
- **`IntelligenceNetwork`**: Live topology map linking active tenant departments and registered agents across the RLS Core Bus without fabricated numbers.
- **`CommandPalette`** (`Ctrl+K` / `Cmd+K`) & **`SpotlightCard`**: Accessible keyboard navigation and subtle pointer spotlight depth, honoring `@media (prefers-reduced-motion: reduce)`.
