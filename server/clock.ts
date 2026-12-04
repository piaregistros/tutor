let clock = () => Date.now();

export function now(): number {
  return clock();
}

export function nowIso(): string {
  return new Date(clock()).toISOString();
}

export function setClock(next: () => number): void {
  clock = next;
}

export function dayKey(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(clock()));
}
