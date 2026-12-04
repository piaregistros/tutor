import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatClock, formatMinuteSpan } from "../shared/format.ts";
import { IMPLEMENTED_LEVELS, LEVELS, levelTitle } from "../shared/levels.ts";
import type { LevelCode, SctBand } from "../shared/types.ts";
import { AVATARS } from "../shared/types.ts";
import { ApiError, api } from "./api.ts";
import { InkPad, InkProvider, PinPad, type InkApi } from "./ink.tsx";
import { Avatar, Luma } from "./visuals.tsx";

interface OverviewChild {
  id: number;
  name: string;
  avatar: string;
  hasPin: boolean;
  position: { level: string; setIndex: number; nextSheet: number; phase: string; setAttempt: number; placementDone: boolean };
  levelTitle: string;
  setLabel: string;
  stars: number;
  todaySheets: number;
  todaySeconds: number;
  lastDay: string | null;
}

interface Settings {
  sheetsPerDay: number;
  errorThreshold: number;
  sct: Partial<Record<LevelCode, SctBand[]>>;
  levelTest: Partial<Record<LevelCode, { maxSec: number; maxErrors: number }>>;
}

interface HistorySheet {
  id: number;
  day: string;
  level: string;
  setIndex: number;
  sheetIndex: number;
  kind: string;
  attempt: number;
  firstCorrect: number;
  firstTotal: number;
  firstMs: number | null;
  correctionMs: number;
  stars: number | null;
  passed: boolean | null;
}

interface ChildDetail {
  id: number;
  name: string;
  avatar: string;
  hasPin: boolean;
  position: OverviewChild["position"];
  settings: Settings;
  stars: number;
  sheets: HistorySheet[];
  sessions: { day: string; durationMs: number; sheetsDone: number }[];
  setResults: { level: string; set_index: number; attempt: number; avg_errors: number; avg_time_sec: number; advanced: number; reason: string; created_at: string }[];
}

export function ParentPage() {
  const [pin, setPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [children, setChildren] = useState<OverviewChild[] | null>(null);

  function load() {
    api<{ children: OverviewChild[] }>("/api/parent/overview")
      .then((data) => {
        setPin(false);
        setChildren(data.children);
      })
      .catch((reason: unknown) => {
        if (reason instanceof ApiError && reason.status === 401) setPin(true);
        else setError(reason instanceof Error ? reason.message : "No se ha podido abrir.");
      });
  }

  useEffect(load, []);

  async function login(code: string) {
    setError(null);
    try {
      await api("/api/login/parent", { method: "POST", body: { pin: code } });
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "PIN incorrecto.");
    }
  }

  if (pin || (!children && !error)) {
    if (pin) return <PinPad title="Zona familia" text="El PIN de cuatro números." error={error} onSubmit={(code) => void login(code)} />;
    return (
      <main className="shell">
        <div className="card center">
          <Luma />
          <p>Un momento…</p>
        </div>
      </main>
    );
  }
  if (!children) {
    return (
      <main className="shell">
        <div className="card center">
          <p>{error}</p>
          <button className="btn" onClick={load}>Reintentar</button>
        </div>
      </main>
    );
  }
  return <Overview children={children} reload={load} />;
}

function Overview({ children, reload }: { children: OverviewChild[]; reload: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("luna");
  const [message, setMessage] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");

  return (
    <main className="shell parent">
      <header className="top">
        <div>
          <p className="kicker">Tutor</p>
          <h1>Zona familia</h1>
        </div>
        <div className="row">
          <Link className="btn" to="/familia/letra">Probar la letra</Link>
          <button
            type="button"
            className="btn"
            onClick={() => {
              void api("/api/logout", { method: "POST", body: { scope: "parent" } }).then(() => navigate("/"));
            }}
          >
            Salir
          </button>
        </div>
      </header>
      <div className="parent-grid">
        {children.map((child) => (
          <Link key={child.id} className="card person-link" to={`/familia/nino/${child.id}`}>
            <Avatar id={child.avatar} />
            <div>
              <strong>{child.name}</strong>
              <p>
                Nivel {child.position.level} · {child.levelTitle}
              </p>
              <p className="sub">
                {child.position.phase === "level_test"
                  ? "Prueba de nivel"
                  : child.position.phase === "complete"
                    ? "Niveles actuales terminados"
                    : `Grupo ${child.position.setIndex + 1} · hoja ${child.position.nextSheet + 1}`}
              </p>
              <p>
                ★ {child.stars} · hoy {child.todaySheets} {child.todaySheets === 1 ? "hoja" : "hojas"} · {Math.round(child.todaySeconds / 60)} min
              </p>
            </div>
          </Link>
        ))}
        {children.length === 0 && <p>Todavía no hay perfiles.</p>}
      </div>
      <section className="card">
        <h2>Añadir</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void api("/api/parent/children", { method: "POST", body: { name, avatar } })
              .then(() => {
                setName("");
                setMessage("Perfil creado. La primera vez hará la prueba de inicio.");
                reload();
              })
              .catch((reason: unknown) => setMessage(reason instanceof Error ? reason.message : "No se ha podido crear."));
          }}
        >
          <label>
            Nombre
            <input className="big-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Laura" />
          </label>
          <div className="avatar-grid compact">
            {AVATARS.map((item) => (
              <button key={item.id} type="button" className={avatar === item.id ? "avatar-btn on" : "avatar-btn"} onClick={() => setAvatar(item.id)}>
                <Avatar id={item.id} />
              </button>
            ))}
          </div>
          <button className="btn primary" disabled={!name.trim()}>Añadir perfil</button>
        </form>
        {message && <p>{message}</p>}
      </section>
      <section className="card">
        <h2>Cambiar el PIN de la familia</h2>
        <form
          className="split"
          onSubmit={(event) => {
            event.preventDefault();
            void api("/api/parent/pin", { method: "POST", body: { current, next } })
              .then(() => {
                setCurrent("");
                setNext("");
                setMessage("PIN cambiado.");
              })
              .catch((reason: unknown) => setMessage(reason instanceof Error ? reason.message : "No se ha podido cambiar."));
          }}
        >
          <label>
            PIN actual
            <input className="big-input" inputMode="numeric" maxLength={4} value={current} onChange={(event) => setCurrent(event.target.value)} />
          </label>
          <label>
            PIN nuevo
            <input className="big-input" inputMode="numeric" maxLength={4} value={next} onChange={(event) => setNext(event.target.value)} />
          </label>
          <button className="btn">Guardar PIN</button>
        </form>
      </section>
    </main>
  );
}

export function ChildAdmin() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<ChildDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("sol");
  const [pin, setPin] = useState("");
  const [jumpLevel, setJumpLevel] = useState<LevelCode>("6A");
  const [jumpSet, setJumpSet] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [month, setMonth] = useState(() => new Date());

  function load() {
    api<ChildDetail>(`/api/parent/children/${id}`)
      .then((data) => {
        setDetail(data);
        setSettings(data.settings);
        setName(data.name);
        setAvatar(data.avatar);
        setJumpLevel(data.position.level as LevelCode);
        setJumpSet(data.position.setIndex);
      })
      .catch((reason: unknown) => {
        if (reason instanceof ApiError && reason.status === 401) navigate("/familia");
        else setError(reason instanceof Error ? reason.message : "No se ha podido abrir.");
      });
  }

  useEffect(load, [id, navigate]);

  async function move(body: Record<string, unknown>) {
    setNote(null);
    try {
      await api(`/api/parent/children/${id}/move`, { method: "POST", body });
      setNote("Hecho.");
      load();
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "No se ha podido mover.");
    }
  }

  if (!detail || !settings) {
    return (
      <main className="shell">
        <div className="card center">
          {error ? <p>{error}</p> : <p>Un momento…</p>}
        </div>
      </main>
    );
  }

  const days = groupDays(detail);
  const recent = days.slice(-14);

  return (
    <main className="shell parent">
      <header className="top">
        <Link className="btn tiny" to="/familia">Familia</Link>
        <h1>{detail.name}</h1>
        <a className="btn" href={`/api/parent/export?childId=${detail.id}&format=json`}>JSON</a>
      </header>
      <section className="card hero-admin">
        <Avatar id={detail.avatar} className="huge" />
        <div>
          <p className="kicker">Nivel {detail.position.level} · {levelTitle(detail.position.level as LevelCode)}</p>
          <h2>
            {detail.position.phase === "level_test"
              ? "Prueba de nivel"
              : detail.position.phase === "complete"
                ? "Niveles actuales terminados"
                : `Grupo ${detail.position.setIndex + 1} · hoja ${detail.position.nextSheet + 1}`}
          </h2>
          <p>{detail.position.setAttempt > 1 ? `Vuelta ${detail.position.setAttempt} de este grupo. ` : ""}★ {detail.stars}</p>
          <div className="row wrap">
            <Confirm label="Repetir grupo" onYes={() => void move({ action: "repeat" })} />
            <Confirm label="Siguiente grupo" onYes={() => void move({ action: "skip" })} />
            <Confirm label="Grupo anterior" onYes={() => void move({ action: "back" })} />
          </div>
          <div className="split">
            <label>
              Ir al nivel
              <select value={jumpLevel} onChange={(event) => setJumpLevel(event.target.value as LevelCode)}>
                {IMPLEMENTED_LEVELS.map((code) => (
                  <option key={code} value={code}>{code} · {levelTitle(code)}</option>
                ))}
              </select>
            </label>
            <label>
              Grupo
              <select value={jumpSet} onChange={(event) => setJumpSet(Number(event.target.value))}>
                {Array.from({ length: 20 }, (_, index) => (
                  <option key={index} value={index}>Grupo {index + 1}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn primary" onClick={() => void move({ action: "jump", level: jumpLevel, setIndex: jumpSet })}>
              Ir
            </button>
          </div>
          {note && <p>{note}</p>}
        </div>
      </section>

      <section className="card">
        <div className="row spread">
          <h2>Días de práctica</h2>
          <div className="row">
            <button type="button" className="btn tiny" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>←</button>
            <span>{month.toLocaleDateString("es-ES", { month: "long", year: "numeric" })}</span>
            <button type="button" className="btn tiny" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>→</button>
          </div>
        </div>
        <Calendar month={month} sessions={detail.sessions} />
      </section>

      <section className="two">
        <article className="card">
          <h2>Hojas por día</h2>
          {recent.length === 0 ? <p>Cuando haya unas cuantas hojas, verás la evolución.</p> : <DayBars points={recent} />}
        </article>
        <article className="card">
          <h2>Fallos a la primera</h2>
          {detail.sheets.length === 0 ? <p>Todavía no hay hojas.</p> : <p>Media: {averageErrors(detail.sheets)}</p>}
          {detail.sheets.length > 0 && <ErrorLine sheets={[...detail.sheets].reverse().slice(-20)} />}
        </article>
      </section>

      <section className="card">
        <div className="row spread">
          <h2>Historial</h2>
          <a className="btn tiny" href={`/api/parent/export?childId=${detail.id}&format=csv`}>CSV</a>
        </div>
        {detail.sheets.length === 0 ? (
          <p>Todavía no hay hojas. Cuando empiece la práctica, aparecerán aquí.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Nivel</th>
                  <th>Grupo</th>
                  <th>Hoja</th>
                  <th>Errores</th>
                  <th>Tiempo</th>
                  <th>Corrección</th>
                  <th>Estrellas</th>
                  <th>Vuelta</th>
                </tr>
              </thead>
              <tbody>
                {detail.sheets.map((sheet) => (
                  <tr key={sheet.id}>
                    <td>{formatDay(sheet.day)}</td>
                    <td>{sheet.level}</td>
                    <td>{sheet.kind === "test" ? "Prueba" : sheet.setIndex + 1}</td>
                    <td>{sheet.kind === "test" ? "—" : sheet.sheetIndex + 1}</td>
                    <td>{sheet.firstTotal - sheet.firstCorrect}</td>
                    <td>{formatClock(sheet.firstMs ?? 0)}</td>
                    <td>{formatClock(sheet.correctionMs)}</td>
                    <td>{sheet.stars ?? 0}</td>
                    <td>{sheet.attempt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Ajustes</h2>
        <div className="stepper">
          <span>Hojas al día</span>
          <button type="button" className="btn tiny" onClick={() => setSettings({ ...settings, sheetsPerDay: Math.max(1, settings.sheetsPerDay - 1) })}>−</button>
          <strong>{settings.sheetsPerDay}</strong>
          <button type="button" className="btn tiny" onClick={() => setSettings({ ...settings, sheetsPerDay: Math.min(20, settings.sheetsPerDay + 1) })}>+</button>
        </div>
        <label>
          Fallos medios para pasar de grupo
          <input
            className="big-input"
            type="number"
            min={0}
            max={10}
            step={0.5}
            value={settings.errorThreshold}
            onChange={(event) => setSettings({ ...settings, errorThreshold: Number(event.target.value) })}
          />
        </label>
        <p className="sub">Si el tiempo medio se pasa del máximo, el grupo se repite con hojas nuevas. Ir más rápido no frena. En 6A y 5A el tiempo no decide.</p>
        {IMPLEMENTED_LEVELS.map((code) => (
          <details key={code} open={code === detail.position.level}>
            <summary>{code} · {levelTitle(code)}</summary>
            {(settings.sct[code] ?? []).length === 0 && <p>En este nivel el tiempo no decide.</p>}
            {(settings.sct[code] ?? []).map((band) => (
              <div key={band.id} className="band">
                <span>{band.label}</span>
                <label>
                  Mín
                  <input
                    type="number"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={band.minSec / 60}
                    onChange={(event) => updateBand(setSettings, settings, code, band.id, "minSec", Math.round(Number(event.target.value) * 60))}
                  />
                </label>
                <label>
                  Máx
                  <input
                    type="number"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={band.maxSec / 60}
                    onChange={(event) => updateBand(setSettings, settings, code, band.id, "maxSec", Math.round(Number(event.target.value) * 60))}
                  />
                </label>
                <em>{formatMinuteSpan(band.minSec, band.maxSec)}</em>
              </div>
            ))}
            {settings.levelTest[code] && (
              <div className="band">
                <span>Prueba de nivel</span>
                <label>
                  Minutos
                  <input
                    type="number"
                    min={1}
                    max={60}
                    step={1}
                    value={Math.round(settings.levelTest[code]!.maxSec / 60)}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        levelTest: {
                          ...settings.levelTest,
                          [code]: { ...settings.levelTest[code]!, maxSec: Number(event.target.value) * 60 },
                        },
                      })
                    }
                  />
                </label>
                <label>
                  Fallos máx.
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={1}
                    value={settings.levelTest[code]!.maxErrors}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        levelTest: {
                          ...settings.levelTest,
                          [code]: { ...settings.levelTest[code]!, maxErrors: Number(event.target.value) },
                        },
                      })
                    }
                  />
                </label>
              </div>
            )}
          </details>
        ))}
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            void api(`/api/parent/children/${id}`, { method: "PUT", body: { settings } })
              .then(() => setNote("Ajustes guardados."))
              .catch((reason: unknown) => setNote(reason instanceof Error ? reason.message : "No se ha podido guardar."));
          }}
        >
          Guardar ajustes
        </button>
      </section>

      <section className="card">
        <h2>Perfil</h2>
        <label>
          Nombre
          <input className="big-input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="avatar-grid compact">
          {AVATARS.map((item) => (
            <button key={item.id} type="button" className={avatar === item.id ? "avatar-btn on" : "avatar-btn"} onClick={() => setAvatar(item.id)}>
              <Avatar id={item.id} />
            </button>
          ))}
        </div>
        <label>
          PIN del niño o niña, si quieres uno
          <input className="big-input" inputMode="numeric" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value)} placeholder={detail.hasPin ? "Ya tiene PIN" : "Sin PIN"} />
        </label>
        <div className="row wrap">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              void api(`/api/parent/children/${id}`, {
                method: "PUT",
                body: { name, avatar, pin: pin.length === 4 ? pin : undefined },
              })
                .then(() => {
                  setPin("");
                  setNote("Perfil guardado.");
                  load();
                })
                .catch((reason: unknown) => setNote(reason instanceof Error ? reason.message : "No se ha podido guardar."));
            }}
          >
            Guardar perfil
          </button>
          {detail.hasPin && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                void api(`/api/parent/children/${id}`, { method: "PUT", body: { clearPin: true } }).then(() => {
                  setNote("PIN quitado.");
                  load();
                });
              }}
            >
              Quitar PIN
            </button>
          )}
        </div>
        <DeleteName
          name={detail.name}
          onDelete={(typed) => {
            void api(`/api/parent/children/${id}/delete`, { method: "POST", body: { name: typed } })
              .then(() => navigate("/familia"))
              .catch((reason: unknown) => setNote(reason instanceof Error ? reason.message : "No se ha podido borrar."));
          }}
        />
      </section>
      <p className="sub">Los niveles que faltan por ahora: {LEVELS.filter((level) => !level.implemented).map((level) => level.code).join(", ")}.</p>
    </main>
  );
}

function Confirm({ label, onYes }: { label: string; onYes: () => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm">
      <span>¿Seguro?</span>
      <button type="button" className="btn primary" onClick={onYes}>Sí</button>
      <button type="button" className="btn" onClick={() => setOpen(false)}>No</button>
    </span>
  );
}

function DeleteName({ name, onDelete }: { name: string; onDelete: (typed: string) => void }) {
  const [typed, setTyped] = useState("");
  return (
    <form
      className="danger-zone"
      onSubmit={(event) => {
        event.preventDefault();
        onDelete(typed);
      }}
    >
      <h3>Borrar perfil</h3>
      <p>Escribe {name} para borrar el perfil y su historial.</p>
      <input className="big-input" value={typed} onChange={(event) => setTyped(event.target.value)} />
      <button className="btn danger" disabled={typed !== name}>Borrar</button>
    </form>
  );
}

function updateBand(
  setSettings: (value: Settings) => void,
  settings: Settings,
  level: LevelCode,
  id: string,
  key: "minSec" | "maxSec",
  seconds: number,
) {
  setSettings({
    ...settings,
    sct: {
      ...settings.sct,
      [level]: (settings.sct[level] ?? []).map((band) => (band.id === id ? { ...band, [key]: seconds } : band)),
    },
  });
}

function Calendar({ month, sessions }: { month: Date; sessions: { day: string; sheetsDone: number }[] }) {
  const counts = new Map(sessions.map((session) => [session.day, session.sheetsDone]));
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = (first.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: start + days }, (_, index) => index - start + 1);
  return (
    <div className="calendar">
      {["L", "M", "X", "J", "V", "S", "D"].map((label) => (
        <span key={label} className="dow">{label}</span>
      ))}
      {cells.map((day, index) => {
        if (day < 1) return <span key={`e${index}`} />;
        const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const count = counts.get(key) ?? 0;
        const tone = count === 0 ? "empty" : count < 3 ? "some" : count < 8 ? "many" : "full";
        return (
          <span key={key} className={`day ${tone}`} title={`${count} hojas`}>
            {day}
          </span>
        );
      })}
    </div>
  );
}

function DayBars({ points }: { points: { day: string; sheets: number }[] }) {
  const max = Math.max(1, ...points.map((point) => point.sheets));
  return (
    <svg className="chart" viewBox={`0 0 ${points.length * 18} 90`} role="img" aria-label="Hojas por día">
      {points.map((point, index) => {
        const height = (point.sheets / max) * 70;
        return <rect key={point.day} x={index * 18 + 3} y={80 - height} width="12" height={height} rx="4" fill="#1aa58f" />;
      })}
    </svg>
  );
}

function ErrorLine({ sheets }: { sheets: HistorySheet[] }) {
  const values = sheets.map((sheet) => sheet.firstTotal - sheet.firstCorrect);
  const max = Math.max(1, ...values);
  const step = values.length < 2 ? 160 : 160 / (values.length - 1);
  const line = values.map((value, index) => `${index * step},${70 - (value / max) * 60}`).join(" ");
  return (
    <svg className="chart" viewBox="0 0 160 80" role="img" aria-label="Fallos a la primera">
      <polyline points={line} fill="none" stroke="#ef6a4a" strokeWidth="3" />
    </svg>
  );
}

function groupDays(detail: ChildDetail): { day: string; sheets: number }[] {
  const map = new Map<string, number>();
  for (const session of detail.sessions) map.set(session.day, session.sheetsDone);
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, sheets]) => ({ day, sheets }));
}

function averageErrors(sheets: HistorySheet[]): string {
  const practice = sheets.filter((sheet) => sheet.kind === "practice" && sheet.firstTotal > 0);
  if (practice.length === 0) return "0";
  const mean = practice.reduce((sum, sheet) => sum + (sheet.firstTotal - sheet.firstCorrect), 0) / practice.length;
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }).format(mean);
}

function formatDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

export function InkLab() {
  const [values, setValues] = useState<Record<string, number | null>>({ demo: null });
  const ink = useMemo<InkApi>(
    () => ({
      activeId: "demo",
      focus: () => undefined,
      activeDigits: 4,
      values,
      setValue: (id, value) => setValues({ [id]: value }),
      locked: new Set(),
    }),
    [values],
  );
  return (
    <main className="shell">
      <Link className="btn tiny" to="/familia">Familia</Link>
      <section className="card center">
        <Luma />
        <h1>Probar la letra</h1>
        <p>Escribe un número con el lápiz. Debajo aparece lo que ve Tutor. Si no convence, bórralo y escríbelo otra vez.</p>
        <InkProvider value={ink}>
          <InkPad id="demo" digits={4} stamp="lab" />
          <p className="seen">Veo {values.demo ?? "…"}</p>
        </InkProvider>
      </section>
    </main>
  );
}
