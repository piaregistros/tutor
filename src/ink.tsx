import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { recognizeCanvas } from "./recognize.ts";

export interface InkApi {
  activeId: string | null;
  focus: (id: string, digits: number) => void;
  activeDigits: number;
  values: Record<string, number | null>;
  setValue: (id: string, value: number | null) => void;
  locked: Set<string>;
}

const InkContext = createContext<InkApi | null>(null);

export function InkProvider({ value, children }: { value: InkApi; children: ReactNode }) {
  return <InkContext.Provider value={value}>{children}</InkContext.Provider>;
}

export function useInk(): InkApi {
  const value = useContext(InkContext);
  if (!value) throw new Error("Falta el modo de respuesta");
  return value;
}

export function InkPad({ id, digits, stamp, bare = false }: { id: string; digits: number; stamp: string; bare?: boolean }) {
  const ink = useInk();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  const timer = useRef<number | null>(null);
  const [hint, setHint] = useState<number | null>(null);
  const [unsure, setUnsure] = useState(false);
  const locked = ink.locked.has(id);
  const value = ink.values[id];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    prepare(canvas);
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setHint(null);
    setUnsure(false);
  }, [bare ? id : stamp]);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function schedule() {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      recognizeCanvas(canvas, digits)
        .then((result) => {
          setHint(result.guess);
          setUnsure(result.value == null && result.guess != null);
          ink.setValue(id, result.guess);
        })
        .catch(() => {
          setHint(null);
          setUnsure(true);
        });
    }, 280);
  }

  function clear() {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    setHint(null);
    setUnsure(false);
    ink.setValue(id, null);
  }

  const ghost = hint ?? value;
  if (locked && !bare) {
    return (
      <div className="ink locked">
        <div className="ink-face good">{value ?? ""}</div>
        <span className="recog good">Bien</span>
      </div>
    );
  }

  return (
    <div className={bare ? "ink ink-free" : "ink"} style={{ ["--digits" as string]: digits }}>
      <canvas
        ref={canvasRef}
        className="ink-canvas"
        aria-label="Escribe el número"
        onPointerDown={(event) => {
          if (locked) return;
          if (event.pointerType === "touch" && event.width > 42) return;
          event.preventDefault();
          ink.focus(id, digits);
          const canvas = canvasRef.current;
          if (!canvas) return;
          canvas.setPointerCapture(event.pointerId);
          const here = point(event);
          moved.current = false;
          drawing.current = { pointer: event.pointerId, ...here };
          const context = canvas.getContext("2d");
          if (!context) return;
          context.strokeStyle = "#243044";
          context.lineCap = "round";
          context.lineJoin = "round";
          context.lineWidth = Math.max(bare ? 8 : 12, canvas.height * (bare ? 0.055 : 0.075) + (event.pressure || 0.4) * (bare ? 2 : 4));
          context.beginPath();
          context.moveTo(here.x, here.y);
        }}
        onPointerMove={(event) => {
          const current = drawing.current;
          const canvas = canvasRef.current;
          if (!current || current.pointer !== event.pointerId || !canvas) return;
          const here = point(event);
          if (Math.hypot(here.x - current.x, here.y - current.y) > 2) moved.current = true;
          const context = canvas.getContext("2d");
          if (!context) return;
          context.lineTo(here.x, here.y);
          context.stroke();
          drawing.current = { pointer: event.pointerId, ...here };
        }}
        onPointerUp={(event) => {
          if (drawing.current?.pointer !== event.pointerId) return;
          drawing.current = null;
          if (!moved.current) {
            clear();
            return;
          }
          schedule();
        }}
        onPointerCancel={() => {
          drawing.current = null;
        }}
      />
      {bare ? (
        ghost != null && (
          <button type="button" className={unsure ? "ghost-read unsure" : "ghost-read"} onClick={clear}>
            {ghost}
          </button>
        )
      ) : (
        <div className="ink-tools">
          {hint != null && value == null ? (
            <button type="button" className="recog unsure" onClick={() => ink.setValue(id, hint)}>
              ¿{hint}?
            </button>
          ) : (
            <span className="recog">{value ?? ""}</span>
          )}
          <button type="button" className="text-btn" onClick={clear}>
            Borrar
          </button>
          {unsure && value == null && <span className="tiny">Si no es, bórralo y escríbelo otra vez</span>}
        </div>
      )}
    </div>
  );
}

export function ScratchPad({ stamp }: { stamp: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ pointer: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    prepare(canvas);
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  }, [stamp]);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  return (
    <canvas
      ref={canvasRef}
      className="scratch"
      aria-label="Espacio para hacer la cuenta"
      onPointerDown={(event) => {
        if (event.pointerType === "touch" && event.width > 42) return;
        event.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.setPointerCapture(event.pointerId);
        const here = point(event);
        drawing.current = { pointer: event.pointerId, ...here };
        const context = canvas.getContext("2d");
        if (!context) return;
        context.strokeStyle = "#243044";
        context.lineCap = "round";
        context.lineJoin = "round";
        context.lineWidth = Math.max(6, canvas.height * 0.035);
        context.beginPath();
        context.moveTo(here.x, here.y);
      }}
      onPointerMove={(event) => {
        const current = drawing.current;
        const canvas = canvasRef.current;
        if (!current || current.pointer !== event.pointerId || !canvas) return;
        const here = point(event);
        const context = canvas.getContext("2d");
        if (!context) return;
        context.lineTo(here.x, here.y);
        context.stroke();
        drawing.current = { pointer: event.pointerId, ...here };
      }}
      onPointerUp={() => {
        drawing.current = null;
      }}
      onPointerCancel={() => {
        drawing.current = null;
      }}
    />
  );
}

function prepare(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(40, Math.round((rect.width || 160) * dpr));
  const height = Math.max(40, Math.round((rect.height || 92) * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

export function PinPad({
  title,
  text,
  error,
  onSubmit,
}: {
  title: string;
  text?: string;
  error?: string | null;
  onSubmit: (pin: string) => void;
}) {
  const [pin, setPin] = useState("");
  useEffect(() => {
    if (error) setPin("");
  }, [error]);
  function press(key: string) {
    if (key === "back") {
      setPin((current) => current.slice(0, -1));
      return;
    }
    const next = (pin + key).slice(0, 4);
    setPin(next);
    if (next.length === 4) onSubmit(next);
  }
  return (
    <div className="pin-card card">
      <h1>{title}</h1>
      {text && <p>{text}</p>}
      <div className="pin-dots" aria-label="PIN">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={index < pin.length ? "on" : ""} />
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="keypad static">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0"].map((key) => (
          <button key={key} type="button" className="key" onClick={() => press(key)}>
            {key === "back" ? "⌫" : key}
          </button>
        ))}
      </div>
    </div>
  );
}
