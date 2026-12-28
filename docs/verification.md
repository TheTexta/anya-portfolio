# Verification and release decisions

Round 12 applies to public pages, private editing, and shared integrations. The
[coverage report](design-coverage.md) separates evidence for each requirement
from the checks still needed for release.

## Requirements

| ID | Acceptance criteria |
|---|---|
| VERIFY-001 | Keep a permanent ID for each decision. Record retirement and supersession explicitly. Preserve wording history in Git. |
| VERIFY-002 | Track lifecycle, implementation, automated results, human acceptance, and exceptions independently. Derive totals from these records. |
| VERIFY-003 | Validate the registry in CI. Reject duplicate, missing, or unclassified IDs, invalid relationships, and stale specification, component, or test references. |
| VERIFY-004 | PRODUCT owns intent. DESIGN owns shared conventions. Component specifications own acceptance criteria. The registry owns identity and relationships. Generate coverage and review lists. Keep decision authority in AGENTS. Enforce mechanical rules in code. |
| VERIFY-005 | Automate measurable behaviour at the lowest practical layer. Use database tests for persistence, browsers for layout, and real synthetic media for playback. |
| VERIFY-006 | Assert observable outcomes. Reserve structural checks for contracts such as shared source integrity. An annotation alone supplies no evidence. |
| VERIFY-007 | Show that each reproducible defect fails before the fix and passes afterwards. Keep the regression. Demonstrate each new enforcement rule against a violation where practical. |
| VERIFY-008 | Reuse deterministic, isolated fixtures for typical, extreme, empty, unavailable, withdrawn, conflicting, and failed content. Use synthetic or authorised local material. |

## Responsive and visual verification

| ID | Acceptance criteria |
|---|---|
| VERIFY-009 | Test relevant layouts at 320, 375, 390, 430, 639, 640, 641, 768, 1023, 1024, 1025, 1280, 1440, 1920, and 2560 CSS pixels. Test container boundaries independently, including 304px, 440px, and 36rem. |
| VERIFY-010 | Check 200% text size, 400% equivalent zoom, fallback fonts, short landscapes, rotation, safe areas, and extreme content. Keep every action reachable and visible. |
| VERIFY-011 | Run compatible automated checks in Chromium. Exercise critical navigation, layout, editing, and media in WebKit and critical navigation, keyboard, and layout in Firefox. Check iOS, Android, and hybrid input on physical devices. |
| VERIFY-012 | Gate release on reviewed baselines for homepage states, navigation, selected work, directory, projects, player, Contact, loading, empty and error states, and CMS workflows. |
| VERIFY-013 | Capture 390px, 768px, and 1440px references. Add 320px, 640px, 1024px, or wider references for meaningful differences. Use geometry assertions at other boundaries. |
| VERIFY-014 | Pin the environment, browser, fonts, fixtures, and scale. Measure repeated renders before setting local tolerances. Assert geometry and colours independently. A failed check cannot justify widening a tolerance. |
| VERIFY-015 | Keep all seven artwork references. Fix the seed, time, viewport, resolution, scroll, and pointer for comparisons. Exercise randomness, live motion, GPU, and fallback separately. |
| VERIFY-016 | Obtain owner approval for new and changed baselines with paired captures, affected IDs, and reasons. Routine verification must never replace a baseline. |
| VERIFY-017 | Check initial, intermediate, reversed, interrupted, and settled motion. Control time or progress where possible. Record perceived timing for human review. |
| VERIFY-018 | Verify keyboard, pointer, and touch separately and during input changes. Include focus, cancellation, Escape priority, native modifiers, and Back. |
| VERIFY-019 | Run the isolated player suite in CI. Verify native HLS on a compatible runner and retain Linux cleanup checks. Report unsupported capabilities as unverified. |
| VERIFY-020 | Map canonical ownership, consumers, flags, and verification commands. Verify affected sites and relevant unaffected consumers. Check byte identity for shared copies. |

## Safety and performance

| ID | Acceptance criteria |
|---|---|
| VERIFY-021 | Audit representative public and CMS states automatically. Also check keyboard, names, contrast, focus geometry, and screen readers. Separate public and editor policies. |
| VERIFY-022 | Limit exceptions to their recorded criterion, surface, and state. Record impact, decision, approval, and reconsideration conditions. Continue measuring accepted limitations. |
| VERIFY-023 | Block release on publication, access, withdrawal, recovery, deletion, or compatibility failures. Check permitted transitions in editor journeys, APIs, and database calls. Require [committed film delivery](work-publishing.md#committed-film-delivery-verify-023) for every public playback request, including during failed cleanup. |
| VERIFY-024 | Exercise simultaneous saves, publication conflicts, résumé changes, media removal, and history restoration through independent connections to isolated PostgreSQL. Keep PGlite for isolated logic. |
| VERIFY-025 | Target public 75th percentile LCP ≤ 2.5s, INP ≤ 200ms, and CLS ≤ 0.1 with sufficient field data. Establish separate public and CMS lab budgets after measuring repeated runs on recorded hardware, software, workload, and rendering mode. |
| VERIFY-026 | Target 60fps on capable desktops. Measure frame times, sustained rendering, startup, scrolling, and resource use. Verify adaptive resolution, suspension, and context recovery. Separate software rendering from physical GPU evidence. |
| VERIFY-027 | Preserve initial failures and distinguish flaky, failed, skipped, blocked, and passed results. Quarantine requires cause, owner, substitute evidence, and expiry. Keep privacy and integrity checks mandatory. |
| VERIFY-028 | Inventory eligible files including unexecuted sources. Separate Node, browser, and requirement coverage. Establish repeatable baselines and require justification for reductions. |

## Decisions and release

| ID | Acceptance criteria |
|---|---|
| VERIFY-029 | Run focused development checks, then local diagnostics, unit and database tests, and an offline build. Isolate CI jobs for browser, player, accessibility, visual, and traceability checks. Verify compatibility, concurrency, and human acceptance before release. Verify the live revision after an authorised deployment. |
| VERIFY-030 | Derive release eligibility. Block failed, flaky, missing, or skipped required evidence, unapproved differences, exceeded budgets, incompatible rollbacks, unresolved safety or accessibility defects, and pending approvals. Only scoped approved alternatives can satisfy a missing check. |
| VERIFY-031 | Require independent review of material visual, shared, publishing, persistence, migration, permission, private delivery, and verification changes. Ask for a concrete failure case and supporting evidence. |
| VERIFY-032 | Agents may implement approved decisions and correct regressions. Obtain owner approval before changing direction, interaction models, editorial ownership, architecture, requirement lifecycle, exceptions, baselines, or release rules. |
| VERIFY-033 | Generate each phase report for an exact snapshot. Include lifecycle, implementation, checks, approvals, exceptions, gaps, visuals, performance, migrations, and local, CI, and live evidence. |
| VERIFY-034 | Generate the outstanding checklist by surface. Record reviewer, revision, environment, result, and evidence separately. Invalidate acceptance after relevant changes. |
