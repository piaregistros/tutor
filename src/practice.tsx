import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatClock, formatMinuteSpan } from "../shared/format.ts";
import { describeSet, IMPLEMENTED_LEVELS, levelTitle } from "../shared/levels.ts";
import { fieldId, type LevelCode, type PublicProblem, type PublicSheet, type Story, type SubmitResponse } from "../shared/types.ts";
import { ApiError, api } from "./api.ts";
import { playChime, setSound, soundOn } from "./audio.ts";
import { Celebration } from "./celebrate.tsx";
import { InkProvider, PinPad, type InkApi } from "./ink.tsx";
import { ProblemView } from "./problems.tsx";
import { loadDigitModel } from "./recognize.ts";
import { Luma } from "./visuals.tsx";

export function SheetPage() {
  return (
    <Worksheet
      load={() => api<PublicSheet>("/api/child/sheet", { method: "POST" })}
      submit={(sheet, answers, elapsedMs) =>
        api<SubmitResponse>(`/api/child/sheet/${sheet.id}/submit`, { method: "POST", body: { answers, elapsedMs } })
      }
    />
  );
}

export function TestPage() {
  return (
    <Worksheet
      load={() => api<PublicSheet>("/api/child/level-test/start", { method: "POST" })}
      submit={(sheet, answers, elapsedMs) =>
        api<SubmitResponse>(`/api/child/level-test/${sheet.id}/submit`, { method: "POST", body: { answers, elapsedMs } })
      }
    />
  );
}

function Worksheet({
  load,
  submit,
}: {
  load: () => Promise<PublicSheet>;
  submit: (sheet: PublicSheet, answers: { id: string; value: number | null }[], elapsedMs: number) => Promise<SubmitResponse>;
}) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<PublicSheet | null>(null);
  const [values, setValues] = useState<Record<string, number | null>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeDigits, setActiveDigits] = useState(2);
  const [cursor, setCursor] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [story, setStory] = useState<Story | null>(null);
  const [leave, setLeave] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const phaseStart = useRef(performance.now());
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    void loadDigitModel().catch(() => undefined);
    let alive = true;
    loadRef
      .current()
      .then((next) => {
        if (!alive) return;
        applySheet(next, true);
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        if (!sendAway(reason, id, navigate)) setError(reason instanceof Error ? reason.message : "No se ha podido abrir la hoja.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, navigate]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  function applySheet(next: PublicSheet, resetCursor: boolean) {
    const initial: Record<string, number | null> = {};
    for (const problem of next.problems) {
      for (const id of fieldsOf(problem)) {
        const solved = next.solved.find((item) => item.id === id);
        initial[id] = solved ? solved.value : null;
      }
    }
    setSheet(next);
    setValues(initial);
    if (resetCursor) setCursor(0);
    phaseStart.current = performance.now();
    setNow(performance.now());
    const first = next.problems.find((problem) => fieldsOf(problem).some((id) => !next.solved.some((item) => item.id === id)));
    const firstField = first ? fieldsOf(first).find((id) => !next.solved.some((item) => item.id === id)) : undefined;
    if (first && firstField) {
      setActiveId(firstField);
      setActiveDigits(first.parts?.find((part) => fieldId(first.id, part.key) === firstField)?.boxDigits ?? first.boxDigits ?? 2);
    }
  }

  const locked = useMemo(() => new Set(sheet?.solved.map((item) => item.id) ?? []), [sheet]);
  const pendingProblems = sheet
    ? sheet.problems.filter((problem) => (sheet.status === "correcting" ? sheet.wrongIds.includes(problem.id) : true))
    : [];
  const pendingFields = pendingProblems.flatMap((problem) => fieldsOf(problem));
  const focused = Boolean(sheet && sheet.problems.every((problem) => problem.interaction === "choice"));
  const queue = sheet ? sheet.problems.filter((problem) => pendingProblems.some((item) => item.id === problem.id)) : [];
  const ready = pendingFields.length > 0 && pendingFields.every((id) => values[id] != null);

  function update(problemId: string, value: number | null) {
    if (locked.has(problemId)) return;
    setValues((current) => ({ ...current, [problemId]: value }));
  }

  const apiInk: InkApi = {
    activeId,
    focus: (problemId, digits) => {
      setActiveId(problemId);
      setActiveDigits(digits);
    },
    activeDigits,
    values,
    setValue: update,
    locked,
  };

  async function check() {
    if (!sheet || !ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const elapsed = performance.now() - phaseStart.current;
      const answers = pendingFields.map((id) => ({ id, value: values[id] ?? null }));
      const result = await submit(sheet, answers, elapsed);
      if (result.completed && result.story) {
        setStory(result.story);
        playChime(result.story.celebration);
      } else {
        applySheet(result.sheet, true);
        setNote("Casi. Estas las repasamos.");
      }
    } catch (reason) {
      if (!sendAway(reason, id, navigate)) setError(reason instanceof Error ? reason.message : "No se ha podido corregir.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Waiting text="Preparo la hoja…" />;
  if (!sheet) {
    return (
      <main className="shell">
        <div className="card center">
          <Luma mood="think" />
          <p>{error ?? "No hay hoja."}</p>
          <button className="btn" onClick={() => navigate(`/nino/${id}`)}>
            Volver
          </button>
        </div>
      </main>
    );
  }

  const shown = focused ? queue[Math.min(cursor, Math.max(0, queue.length - 1))] : null;
  const elapsed = Math.max(0, now - phaseStart.current);

  return (
    <InkProvider value={apiInk}>
      <main className="shell sheet-page">
        <header className="sheet-top">
          <button type="button" className="btn tiny" onClick={() => setLeave(true)}>
            Salir
          </button>
          <div>
            <strong>
              {sheet.kind === "test" ? "Prueba" : `Grupo ${sheet.setNumber}`} · {sheet.kind === "test" ? sheet.level : `Hoja ${sheet.sheetNumber}`}
            </strong>
            <div className="sub">{sheet.instruction}</div>
          </div>
          <div className="timer">
            <b>{formatClock(elapsed)}</b>
            <span>{sheet.timed ? (sheet.sct ? `Referencia ${formatMinuteSpan(sheet.sct.minSec, sheet.sct.maxSec)}` : "Tiempo") : "Solo para verlo"}</span>
          </div>
        </header>
        {sheet.problems.some((problem) => problem.interaction === "write") && (
          <p className="sub write-hint">Escribe con el lápiz. Si el número no es el tuyo, pulsa Borrar y escríbelo otra vez.</p>
        )}
        {note && <p className="banner">{note}</p>}
        {error && <p className="form-error">{error}</p>}
        {focused && shown ? (
          <ProblemView problem={shown} stamp={stampOf(sheet)} />
        ) : (
          <div className={sheet.problems.some((problem) => problem.layout === "long-multiply" || problem.layout === "long-division" || problem.kind === "fraction") ? "problem-grid single" : "problem-grid"}>
            {sheet.problems.map((problem, index) => (
              <ProblemView key={problem.id} problem={problem} index={index} stamp={stampOf(sheet)} />
            ))}
          </div>
        )}
        <footer className="sheet-bar">
          {focused && (
            <button type="button" className="btn" disabled={cursor === 0} onClick={() => setCursor((value) => Math.max(0, value - 1))}>
              Atrás
            </button>
          )}
          <div className="grow">
            {focused
              ? `${Math.min(cursor + 1, queue.length)} de ${queue.length}`
              : `${pendingProblems.filter((problem) => fieldsOf(problem).every((id) => values[id] != null)).length} de ${pendingProblems.length}`}
          </div>
          {focused && cursor < queue.length - 1 ? (
            <button
              type="button"
              className="btn primary"
              disabled={shown ? values[shown.id] == null : true}
              onClick={() => setCursor((value) => value + 1)}
            >
              Siguiente
            </button>
          ) : (
            <button type="button" className="btn primary" disabled={!ready || busy} onClick={() => void check()}>
              {busy ? "Miro…" : "Comprobar"}
            </button>
          )}
        </footer>
        {leave && (
          <div className="overlay">
            <div className="card">
              <h2>¿Sales de la hoja?</h2>
              <p>Lo que no hayas comprobado se queda sin guardar.</p>
              <div className="row">
                <button type="button" className="btn primary" onClick={() => setLeave(false)}>
                  Seguir aquí
                </button>
                <button type="button" className="btn" onClick={() => navigate(`/nino/${id}`)}>
                  Salir
                </button>
              </div>
            </div>
          </div>
        )}
        {story && <Celebration story={story} onNext={() => navigate(`/nino/${id}`)} />}
      </main>
    </InkProvider>
  );
}

export function PlacementPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [question, setQuestion] = useState<PublicProblem | null>(null);
  const [step, setStep] = useState(1);
  const [adult, setAdult] = useState<AdultProposal | null>(null);
  const [values, setValues] = useState<Record<string, number | null>>({});
  const [activeId, setActiveId] = useState<string | null>("1");
  const [activeDigits, setActiveDigits] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [level, setLevel] = useState<LevelCode>("6A");
  const [setIndex, setSetIndex] = useState(0);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    api<PlacementResponse>("/api/child/placement/start", { method: "POST" })
      .then((result) => {
        if ("done" in result && result.done) navigate(`/nino/${id}`, { replace: true });
        else accept(result);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "No se ha podido empezar."))
      .finally(() => setLoading(false));
  }, [id, navigate]);

  function accept(result: PlacementResponse) {
    if ("needAdult" in result && result.needAdult) {
      setAdult(result);
      setQuestion(null);
      setLevel(result.proposal.level);
      setSetIndex(result.proposal.setIndex);
      return;
    }
    if ("question" in result) {
      setQuestion(result.question);
      setStep(result.step);
      setValues({});
      setActiveId(result.question.id);
      setActiveDigits(result.question.boxDigits ?? 2);
    }
  }

  const ink: InkApi = {
    activeId,
    focus: (problemId, digits) => {
      setActiveId(problemId);
      setActiveDigits(digits);
    },
    activeDigits,
    values,
    setValue: (problemId, value) => setValues({ [problemId]: value }),
    locked: new Set(),
  };

  async function next() {
    if (!question || values[question.id] == null) return;
    setError(null);
    try {
      const result = await api<PlacementResponse>("/api/child/placement/answer", {
        method: "POST",
        body: question.parts?.length
          ? { fields: question.parts.map((part) => ({ key: part.key, value: values[fieldId(question.id, part.key)] ?? null })) }
          : { value: values[question.id] ?? null },
      });
      accept(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se ha podido guardar.");
    }
  }

  async function confirm(pin: string) {
    setPinError(null);
    try {
      await api("/api/child/placement/confirm", { method: "POST", body: { pin, level, setIndex } });
      navigate(`/nino/${id}`);
    } catch (reason) {
      setPinError(reason instanceof Error ? reason.message : "No se ha podido confirmar.");
    }
  }

  if (loading) return <Waiting text="Vamos a ver…" />;
  return (
    <main className="shell">
      <button type="button" className="btn tiny" onClick={() => navigate("/")}>
        Cambiar
      </button>
      {error && <p className="form-error">{error}</p>}
      {question && (
        <InkProvider value={ink}>
          <div className="card">
            <Luma />
            <p className="kicker">Paso {step}</p>
            <h1>Vamos a ver por dónde empezamos</h1>
            <ProblemView problem={question} stamp={`placement-${step}`} />
            {question.interaction === "write" && <p className="sub write-hint">Escríbelo con el lápiz. Si no es, bórralo.</p>}
            <button type="button" className="btn primary big" disabled={!placementReady(question, values)} onClick={() => void next()}>
              Siguiente
            </button>
          </div>
        </InkProvider>
      )}
      {adult && (
        <section className="card">
          <Luma mood="cheer" />
          <p className="kicker">Llama a una persona adulta</p>
          <h1>{adult.proposal.headline}</h1>
          <p>{adult.proposal.detail}</p>
          {adult.scores && adult.scores.length > 0 && (
            <ul className="score-list">
              {adult.scores.map((score) => (
                <li key={score.band}>
                  {score.band}: {score.correct} de {score.total}
                </li>
              ))}
            </ul>
          )}
          <label>
            Nivel
            <select value={level} onChange={(event) => setLevel(event.target.value as LevelCode)}>
              {IMPLEMENTED_LEVELS.map((code) => (
                <option key={code} value={code}>
                  {code} · {levelTitle(code)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Grupo
            <select value={setIndex} onChange={(event) => setSetIndex(Number(event.target.value))}>
              {Array.from({ length: 20 }, (_, index) => (
                <option key={index} value={index}>
                  Grupo {index + 1} · {describeSet(level, index)}
                </option>
              ))}
            </select>
          </label>
          <PinPad title="PIN de la familia" error={pinError} onSubmit={(pin) => void confirm(pin)} />
        </section>
      )}
    </main>
  );
}

function fieldsOf(problem: PublicProblem): string[] {
  if (problem.parts?.length) return problem.parts.map((part) => fieldId(problem.id, part.key));
  return [problem.id];
}

function placementReady(question: PublicProblem, values: Record<string, number | null>): boolean {
  return fieldsOf(question).every((id) => values[id] != null);
}

function Waiting({ text }: { text: string }) {
  return (
    <main className="shell">
      <div className="card center">
        <Luma />
        <p>{text}</p>
      </div>
    </main>
  );
}

function stampOf(sheet: PublicSheet): string {
  return `${sheet.id}:${sheet.status}:${sheet.wrongIds.join(".")}`;
}

function sendAway(reason: unknown, id: string, navigate: ReturnType<typeof useNavigate>): boolean {
  if (!(reason instanceof ApiError)) return false;
  if (reason.code === "placement") navigate(`/nino/${id}/colocacion`, { replace: true });
  else if (reason.code === "level_test") navigate(`/nino/${id}/prueba`, { replace: true });
  else if (reason.code === "complete") navigate(`/nino/${id}`, { replace: true });
  else if (reason.code === "auth") navigate("/", { replace: true });
  else return false;
  return true;
}

type PlacementResponse =
  | { done: true; confirmed: true }
  | { question: PublicProblem; step: number }
  | AdultProposal;

interface AdultProposal {
  needAdult: true;
  proposal: { level: LevelCode; setIndex: number; headline: string; detail: string };
  scores?: { band: string; correct: number; total: number }[];
}

export function MuteButton() {
  const [on, setOn] = useState(soundOn());
  return (
    <button
      type="button"
      className="btn tiny"
      onClick={() => {
        const next = !on;
        setSound(next);
        setOn(next);
        if (next) playChime("done");
      }}
    >
      {on ? "Sonido" : "Silencio"}
    </button>
  );
}
