// The test suite uses only these Node built-ins. Keep their local types narrow.
declare module 'node:test' {
  export function test(name: string, run: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  export function ok(value: unknown, message?: string): asserts value;
  export function equal(actual: unknown, expected: unknown): void;
  export function notEqual(actual: unknown, expected: unknown): void;
  export function deepEqual(actual: unknown, expected: unknown): void;
  export function match(actual: string, expected: RegExp): void;
  export function doesNotMatch(actual: string, expected: RegExp): void;
  export function throws(run: () => unknown, expected: RegExp): void;
}

declare module 'node:fs' {
  export function existsSync(path: URL): boolean;
  export function readFileSync(path: URL, encoding: 'utf8'): string;
  export function readdirSync(path: URL): string[];
}
