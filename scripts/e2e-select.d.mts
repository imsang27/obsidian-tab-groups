// Types for e2e-select.mjs, so the unit test (tests/e2e-select.test.ts) can import it
export const SOURCES: Record<string, string[]>;
export function selectSpecs(changed: string[]): 'all' | string[];
