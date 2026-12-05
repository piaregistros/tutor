import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AVATARS } from "../shared/types.ts";
import { ApiError, api } from "./api.ts";
import { loadDigitModel } from "./recognize.ts";
import { Avatar, Luma, avatarLabel } from "./visuals.tsx";
import { PinPad } from "./ink.tsx";

interface PickerChild {
  id: number;
  name: string;
  avatar: string;
  hasPin: boolean;
}

interface HomeData {
  id: number;
  name: string;
  avatar: string;
  position: {
    level: string;
    setIndex: number;
    nextSheet: number;
    phase: "practice" | "level_test" | "complete";
    setAttempt: number;
    placementDone: boolean;
  };
  levelTitle: string;
  setLabel: string;
  stars: number;
  daily: { done: number; target: number; seconds: number };
  levelProgress: { done: number; total: number };
  resume: boolean;
  sheetNumber: number;
  packetFrom: number;
  packetTo: number;
  pendingCorrection: boolean;
  errorThreshold: number;
  family: { id: number; name: string; hasPin: boolean }[];
}

export function GatePage() {
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [children, setChildren] = useState<PickerChild[]>([]);
  const [error, setError] = useState<string | null>(null);

  function reload() {
    api<{ needsSetup: boolean; children: PickerChild[] }>("/api/bootstrap")
      .then((data) => {
        setNeedsSetup(data.needsSetup);
        setChildren(data.children);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Sin conexión."));
  }

  useEffect(reload, []);
  if (needsSetup == null && !error) {
    return (
      <main className="shell">
        <div className="card center">
          <Luma />
          <p>Un momento…</p>
        </div>
      </main>
    );
  }
  if (error) {
    return (
      <main className="shell">
        <div className="card center">
          <Luma mood="think" />
          <p>{error}</p>
          <button className="btn" onClick={reload}>
            Reintentar
          </button>
        </div>
      </main>
    );
  }
  if (needsSetup) return <Setup />;
  return <Picker children={children} />;
}

function Setup() {
  const navigate = useNavigate();
  const [step, setStep] = useState<"pin" | "repeat" | "child">("pin");
  const [first, setFirst] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("sol");
  const [busy, setBusy] = useState(false);

  if (step === "pin") {
    return (
      <PinPad
        key="crear"
        title="El PIN de la familia"
        text="Cuatro números. Lo pedirá la zona familia."
        onSubmit={(pin) => {
          setFirst(pin);
          setStep("repeat");
        }}
      />
    );
  }
  if (step === "repeat") {
    return (
      <PinPad
        key="repetir"
        title="Repite el PIN"
        error={error}
        onSubmit={(pin) => {
          if (pin !== first) {
            setError("No coincide. Empezamos otra vez.");
            setStep("pin");
            return;
          }
          setError(null);
          setStep("child");
        }}
      />
    );
  }
  return (
    <main className="shell narrow">
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          api<{ childId: number }>("/api/setup", { method: "POST", body: { pin: first, name, avatar } })
            .then((data) => navigate(`/nino/${data.childId}`))
            .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "No se ha podido crear."))
            .finally(() => setBusy(false));
        }}
      >
        <Luma />
        <h1>¿Quién empieza?</h1>
        <label>
          Nombre
          <input className="big-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Álvaro" autoComplete="off" />
        </label>
        <div className="avatar-grid">
          {AVATARS.map((item) => (
            <button key={item.id} type="button" className={avatar === item.id ? "avatar-btn on" : "avatar-btn"} onClick={() => setAvatar(item.id)}>
              <Avatar id={item.id} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        {error && <p className="form-error">{error}</p>}
        <button className="btn primary big" disabled={busy || name.trim().length === 0}>
          Empezar
        </button>
      </form>
    </main>
  );
}

function Picker({ children }: { children: PickerChild[] }) {
  const navigate = useNavigate();
  const [pending, setPending] = useState<PickerChild | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function enter(child: PickerChild, pin?: string) {
    setError(null);
    try {
      await api("/api/login/child", { method: "POST", body: { childId: child.id, pin: pin ?? "" } });
      navigate(`/nino/${child.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se ha podido entrar.");
    }
  }

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          <Luma />
          <div>
            <p className="kicker">Tutor</p>
            <h1>¿Quién practica?</h1>
          </div>
        </div>
        <a className="btn" href="/familia">
          Familia
        </a>
      </header>
      {children.length === 0 && <p>Todavía no hay nadie. Entra en Familia para añadir un perfil.</p>}
      <div className="picker">
        {children.map((child) => (
          <button key={child.id} type="button" className="person" onClick={() => (child.hasPin ? setPending(child) : void enter(child))}>
            <Avatar id={child.avatar} />
            <strong>{child.name}</strong>
            <span>{avatarLabel(child.avatar)}</span>
          </button>
        ))}
      </div>
      {pending && (
        <div className="overlay">
          <div>
            <PinPad title={pending.name} text="Escribe tu PIN." error={error} onSubmit={(pin) => void enter(pending, pin)} />
            <button type="button" className="btn" onClick={() => { setPending(null); setError(null); }}>
              Volver
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

export function ChildHomePage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [home, setHome] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState<HomeData["family"][number] | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    void loadDigitModel().catch(() => undefined);
    api<HomeData>("/api/child/home")
      .then((data) => {
        if (String(data.id) !== id) {
          navigate(`/nino/${data.id}`, { replace: true });
          return;
        }
        if (!data.position.placementDone) {
          navigate(`/nino/${data.id}/colocacion`, { replace: true });
          return;
        }
        setHome(data);
      })
      .catch((reason: unknown) => {
        if (reason instanceof ApiError && reason.status === 401) navigate("/", { replace: true });
        else setError(reason instanceof Error ? reason.message : "No se ha podido abrir.");
      });
  }, [id, navigate]);

  async function enter(child: HomeData["family"][number], pin?: string) {
    setPinError(null);
    try {
      await api("/api/login/child", { method: "POST", body: { childId: child.id, pin: pin ?? "" } });
      setMenu(false);
      setPending(null);
      navigate(`/nino/${child.id}`);
    } catch (reason) {
      setPinError(reason instanceof Error ? reason.message : "No se ha podido entrar.");
    }
  }

  if (!home && !error) {
    return (
      <main className="studio">
        <p className="studio-wait">Un momento…</p>
      </main>
    );
  }
  if (!home) {
    return (
      <main className="studio">
        <p>{error}</p>
        <button className="start-btn" onClick={() => navigate("/")}>
          Volver
        </button>
      </main>
    );
  }

  const phase = home.position.phase;
  const message = home.pendingCorrection
    ? "Hay hojas por corregir."
    : phase === "level_test"
      ? "Toca la prueba de nivel."
      : phase === "complete"
        ? "Has terminado los niveles que hay ahora."
        : `Hay hojas nuevas (${home.position.level}${home.packetFrom} - ${home.position.level}${home.packetTo})`;
  const ratio = home.levelProgress.total === 0 ? 0 : home.levelProgress.done / home.levelProgress.total;

  return (
    <main className="studio">
      <header className="studio-bar home-bar">
        <div className="studio-brand">Tutor</div>
        <button type="button" className="name-btn" onClick={() => setMenu((open) => !open)}>
          {home.name}
          <span aria-hidden="true">▾</span>
        </button>
        {menu && (
          <div className="name-menu">
            {home.family.map((child) => (
              <button
                key={child.id}
                type="button"
                className={child.id === home.id ? "on" : ""}
                onClick={() => {
                  if (child.id === home.id) setMenu(false);
                  else if (child.hasPin) setPending(child);
                  else void enter(child);
                }}
              >
                {child.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                void api("/api/logout", { method: "POST", body: { scope: "child" } }).then(() => navigate("/"));
              }}
            >
              Cambiar
            </button>
          </div>
        )}
      </header>
      <section className="studio-home">
        <ProgressRing level={home.position.level} sheet={phase === "level_test" ? "Prueba" : String(home.sheetNumber)} ratio={ratio} />
        <p className={home.pendingCorrection ? "studio-note warn" : "studio-note"}>{message}</p>
        {phase === "practice" && home.position.setAttempt > 1 && <p className="studio-note">Otra vuelta de este grupo.</p>}
        {phase === "level_test" ? (
          <button type="button" className="start-btn" onClick={() => navigate(`/nino/${home.id}/prueba`)}>
            Empezar
          </button>
        ) : phase === "complete" ? (
          <button
            type="button"
            className="start-btn"
            onClick={() => {
              void api("/api/child/review", { method: "POST" }).then(() => navigate(`/nino/${home.id}/hoja`));
            }}
          >
            Empezar
          </button>
        ) : (
          <button type="button" className="start-btn" onClick={() => navigate(`/nino/${home.id}/hoja`)}>
            <span className="pencil" aria-hidden="true">✎</span>
            {home.resume ? "Seguir" : "Empezar"}
          </button>
        )}
        <div className="pill-row">
          <Link className="pill" to={`/nino/${home.id}/registro`}>
            Registro de estudio
          </Link>
          <Link className="pill" to={`/nino/${home.id}/historial`}>
            Historial
          </Link>
        </div>
      </section>
      {pending && (
        <div className="overlay">
          <div>
            <PinPad title={pending.name} text="Escribe tu PIN." error={pinError} onSubmit={(pin) => void enter(pending, pin)} />
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPending(null);
                setPinError(null);
              }}
            >
              Volver
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function ProgressRing({ level, sheet, ratio }: { level: string; sheet: string; ratio: number }) {
  const radius = 86;
  const turn = 2 * Math.PI * radius;
  const dash = turn * Math.min(1, Math.max(0.04, ratio));
  const angle = -Math.PI / 2 + Math.min(1, Math.max(0, ratio)) * Math.PI * 2;
  const dotX = 120 + Math.cos(angle) * radius;
  const dotY = 120 + Math.sin(angle) * radius;
  return (
    <div className="ring-wrap" aria-label={`${level} ${sheet}`}>
      <svg viewBox="0 0 240 240">
        <circle className="ring-track" cx="120" cy="120" r={radius} />
        <circle className="ring-value" cx="120" cy="120" r={radius} strokeDasharray={`${dash} ${turn - dash}`} />
        <circle className="ring-dot" cx={dotX} cy={dotY} r="7" />
      </svg>
      <div className="ring-label">
        <span>{level}</span>
        <strong>{sheet}</strong>
      </div>
    </div>
  );
}
