import { useEffect, useRef } from "react";
import type { Story } from "../shared/types.ts";
import { Luma } from "./visuals.tsx";

const COLORS = ["#ef6a4a", "#f5b942", "#1aa58f", "#3dabd6", "#8f86d8", "#e36aa2", "#67b35a"];

export function Celebration({ story, onNext }: { story: Story; onNext: () => void }) {
  const burst = story.celebration === "perfect" || story.celebration === "set" || story.celebration === "level" || story.celebration === "program";
  const mood = story.celebration === "review" ? "calm" : story.celebration === "done" ? "happy" : "cheer";
  return (
    <div className={`overlay celebrate-${story.celebration ?? "done"}`} role="dialog" aria-modal="true">
      {burst && <Confetti />}
      <div className="card celebrate-card">
        <Luma mood={mood} />
        <h2>{story.title}</h2>
        <p>{story.body}</p>
        <button type="button" className="btn primary big" onClick={onNext}>
          Seguir
        </button>
      </div>
    </div>
  );
}

export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    const pieces = Array.from({ length: 90 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.4,
      r: 4 + Math.random() * 6,
      v: 2.2 + Math.random() * 3.4,
      spin: Math.random() * 0.2,
      a: Math.random() * Math.PI,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    }));
    let frame = 0;
    let raf = 0;
    const tick = () => {
      frame += 1;
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const piece of pieces) {
        piece.y += piece.v;
        piece.x += Math.sin(frame / 12 + piece.a) * 0.8;
        piece.a += piece.spin;
        context.save();
        context.translate(piece.x, piece.y);
        context.rotate(piece.a);
        context.fillStyle = piece.color;
        context.fillRect(-piece.r, -piece.r / 2, piece.r * 2, piece.r);
        context.restore();
      }
      if (frame < 160) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} className="confetti" aria-hidden="true" />;
}
