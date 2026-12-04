const KEY = "tutor-sound";

export function soundOn(): boolean {
  return localStorage.getItem(KEY) !== "off";
}

export function setSound(on: boolean): void {
  localStorage.setItem(KEY, on ? "on" : "off");
}

export function playChime(kind: "perfect" | "set" | "level" | "program" | "done" | "review" | null): void {
  if (!kind || kind === "review" || !soundOn()) return;
  const context = new AudioContext();
  const now = context.currentTime;
  const notes =
    kind === "program" || kind === "level"
      ? [523, 659, 784, 1046]
      : kind === "set"
        ? [523, 659, 784]
        : kind === "perfect"
          ? [659, 880, 1175]
          : [523, 659];
  notes.forEach((freq, index) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    const start = now + index * 0.12;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(start);
    osc.stop(start + 0.45);
  });
  window.setTimeout(() => void context.close(), 1800);
}
