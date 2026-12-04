import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AVATARS } from "../shared/types.ts";
import { ApiError, api } from "./api.ts";
import { MuteButton } from "./practice.tsx";
import { loadDigitModel } from "./recognize.ts";
import { Avatar, Luma, Meter, avatarLabel } from "./visuals.tsx";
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

  async function leave() {
    await api("/api/logout", { method: "POST", body: { scope: "child" } });
    navigate("/");
  }

  if (!home && !error) {
    return (
      <main className="shell">
        <div className="card center">
          <Luma />
          <p>Un momento…</p>
        </div>
      </main>
    );
  }
  if (!home) {
    return (
      <main className="shell">
        <div className="card center">
          <p>{error}</p>
          <button className="btn" onClick={() => navigate("/")}>
            Volver
          </button>
        </div>
      </main>
    );
  }

  const minutes = Math.round(home.daily.seconds / 60);
  const goalMet = home.daily.done >= home.daily.target && !home.resume;
  const phase = home.position.phase;

  return (
    <main className="shell">
      <header className="top">
        <button type="button" className="btn tiny" onClick={() => void leave()}>
          Cambiar
        </button>
        <strong>Tutor</strong>
        <MuteButton />
      </header>
      <section className="home-layout">
        <div className="card center hero-card">
          <Avatar id={home.avatar} className="huge" />
          <p className="kicker">Nivel {home.position.level}</p>
          <h1>Hola, {home.name}</h1>
          <p className="stars-total">★ {home.stars}</p>
        </div>
        <div className="card">
          <h2>{home.levelTitle}</h2>
          <p>{phase === "practice" ? home.setLabel : phase === "level_test" ? "Toca la prueba de nivel." : "Has terminado los niveles que hay ahora."}</p>
          {phase === "practice" && home.position.setAttempt > 1 && <p className="soft">Otra vuelta de este grupo.</p>}
          {phase === "practice" && (
            <p>
              Grupo {home.position.setIndex + 1} de 20 · hoja {Math.min(10, home.position.nextSheet + 1)} de 10
            </p>
          )}
          <Meter value={home.levelProgress.done} max={home.levelProgress.total} label={`${home.levelProgress.done} de 200 hojas del nivel`} />
          <p className="sub">
            {home.levelProgress.done} de 200 hojas de este nivel
          </p>
          <p>
            Hoy {home.daily.done} de {home.daily.target} hojas · {minutes} min
          </p>
          {goalMet && phase === "practice" && <p className="banner">Por hoy ya está. Si quieres, puedes hacer una más.</p>}
          {phase === "level_test" ? (
            <button type="button" className="btn primary big" onClick={() => navigate(`/nino/${home.id}/prueba`)}>
              Hacer la prueba
            </button>
          ) : phase === "complete" ? (
            <button
              type="button"
              className="btn primary big"
              onClick={() => {
                void api("/api/child/review", { method: "POST" }).then(() => navigate(`/nino/${home.id}/hoja`));
              }}
            >
              Seguir repasando
            </button>
          ) : (
            <button type="button" className="btn primary big" onClick={() => navigate(`/nino/${home.id}/hoja`)}>
              {home.resume ? "Seguir la hoja" : goalMet ? "Una hoja más" : "Empezar"}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
