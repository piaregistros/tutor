export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatMinuteSpan(minSec: number, maxSec: number): string {
  const fmt = (sec: number) =>
    new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(sec / 60);
  return `${fmt(minSec)}–${fmt(maxSec)} min`;
}

export function formatMinutes(seconds: number): string {
  const minutes = seconds / 60;
  return `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(minutes)} min`;
}
