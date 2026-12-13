import type { PortfolioRecord } from "./content";
import { HttpError } from "./http.server";

export const PUBLIC_COPY_MAX_AGE_MS = 5 * 60 * 1000;

// Only transport failures and backend 5xx responses may use the public prose.
// Missing rows, denied access and invalid content must instead fail closed.
export class PortfolioOutage extends HttpError {
  constructor() {
    super(503, "The portfolio is temporarily unavailable.");
  }
}

export function createPublicCopyLoader(read: () => Promise<PortfolioRecord>, now = () => performance.now()) {
  let snapshot: { scope: string; record: PortfolioRecord; observedAt: number } | undefined;
  let generation = 0;

  function invalidate() {
    snapshot = undefined;
    generation++;
  }

  return {
    invalidate,
    async load(scope: string): Promise<PortfolioRecord> {
      if (snapshot?.scope !== scope) invalidate();
      const attempt = ++generation;
      const observedAt = now();
      try {
        // Always revalidate: this is outage-only fallback, not a fresh-read cache.
        const record = await read();
        if (attempt === generation) {
          snapshot = {
            scope, observedAt,
            record: {
              revision: record.revision, updated_at: record.updated_at,
              document: {
                version: 1,
                segments: record.document.segments.map(({ text }) => ({ text })),
                links: [],
              },
            },
          };
        }
        return record;
      } catch (error) {
        if (!(error instanceof PortfolioOutage)) {
          invalidate();
          throw error;
        }
        const age = snapshot ? now() - snapshot.observedAt : Infinity;
        if (snapshot?.scope === scope && age >= 0 && age < PUBLIC_COPY_MAX_AGE_MS) {
          // Never lend callers the retained object or refresh its timestamp.
          return structuredClone(snapshot.record);
        }
        invalidate();
        throw error;
      }
    },
  };
}
