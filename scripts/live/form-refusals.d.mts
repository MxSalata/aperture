export function formRefusals(
  operations: Record<string, unknown>,
  forms: Record<string, { created?: boolean; body?: unknown }[]>,
): string[];
