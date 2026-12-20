/**
 * Modelling state with a discriminated union instead of independent boolean flags.
 */

// ANTI-PATTERN: which combinations of these three booleans are actually
// valid? Nothing stops `{ isLoading: true, isError: true, data: {...} }`,
// a combination that shouldn't be reachable but compiles fine.
export interface RequestStateBad {
  isLoading: boolean;
  isError: boolean;
  data?: unknown;
  error?: string;
}

// RECOMMENDED: the union only allows the combinations that make sense.
// Accessing `.data` or `.error` outside the matching branch is a compile
// error, and a `switch` on `status` gets exhaustiveness checking (see
// "Exhaustive Checks with never").
export type RequestState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; error: string };

export function describe(state: RequestState<string[]>): string {
  switch (state.status) {
    case "idle":
      return "not started";
    case "loading":
      return "loading...";
    case "success":
      return `${state.data.length} items`; // `data` exists only in this branch
    case "error":
      return `failed: ${state.error}`;
  }
}

// @ts-expect-error the union rules out a "successful" state without data
export const impossible: RequestState<string[]> = { status: "success" };
