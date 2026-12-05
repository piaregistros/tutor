import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { pointsFor } from "../shared/grading.ts";
import { describeSet, IMPLEMENTED_LEVELS, levelTitle } from "../shared/levels.ts";
import { fieldId, type LevelCode, type PublicProblem, type PublicSheet, type Story, type SubmitResponse } from "../shared/types.ts";
import { ApiError, api } from "./api.ts";
import { playChime, setSound, soundOn } from "./audio.ts";
import { Confetti } from "./celebrate.tsx";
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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [story, setStory] = useState<Story | null>(null);
  const [burst, setBurst] = useState(false);
  const [leave, setLeave] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [side, setSide] = useState(0);
  const [markedView, setMarkedView] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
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
    if (resetCursor) {
      const perSide = next.perSide || Math.max(1, Math.ceil(next.problems.length / 2));
      const firstWrong = next.problems.findIndex((problem) => next.wrongIds.includes(problem.id));
      setSide(next.status === "correcting" && firstWrong >= perSide ? 1 : 0);
      setMarkedView(next.status !== "active");
    }
    phaseStart.current = performance.now();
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
      setMarkedView(true);
      if (result.completed && result.story) {
        setStory(result.story);
        setBurst(result.firstPerfect || result.story.celebration === "perfect" || result.story.celebration === "set" || result.story.celebration === "level" || result.story.celebration === "program");
        playChime(result.story.celebration);
        applySheet(result.sheet, false);
      } else {
        applySheet(result.sheet, true);
        setNote(null);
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

  const perSide = sheet.perSide || Math.max(1, Math.ceil(sheet.problems.length / 2));
  const absolute = sheet.absoluteNumber || (sheet.setIndex < 0 ? 0 : sheet.setIndex * 10 + sheet.sheetIndex + 1);
  const packetStart = Math.floor((Math.max(1, absolute) - 1) / 5) * 5 + 1;
  const pages = Array.from({ length: 5 }, (_, index) => packetStart + index).flatMap((number) => [
    { number, side: "a" as const },
    { number, side: "b" as const },
  ]);
  const sideName = side === 0 ? "a" : "b";
  const code = sheet.kind === "test" ? `${sheet.level} prueba` : `${sheet.level}${absolute}${sideName}`;
  const sideProblems = sheet.problems.slice(side * perSide, side * perSide + perSide);
  const showingMark = markedView || sheet.status !== "active";
  const sideWrong = sideProblems.filter((problem) => sheet.wrongIds.includes(problem.id));
  const sideScore = showingMark ? (sideWrong.length === 0 ? 100 : pointsFor(sideWrong.length)) : null;
  const rows = sheet.format === "vertical" || sheet.format === "column" ? Math.max(1, perSide / 2) : 0;
  const other = side === 0 ? 1 : 0;
  const otherProblems = sheet.problems.slice(other * perSide, other * perSide + perSide);
  const sideReady = sideProblems.every((problem) => fieldsOf(problem).filter((field) => !locked.has(field)).every((field) => values[field] != null));
  const otherReady = otherProblems.every((problem) => fieldsOf(problem).filter((field) => !locked.has(field)).every((field) => values[field] != null));

  function goSide(next: number) {
    setSide(next === 0 ? 0 : 1);
    setNote(null);
  }

  return (
    <InkProvider value={apiInk}>
      <main className="studio sheet-studio">
        <header className="studio-bar">
          <button type="button" className="bar-arrow" aria-label="Cara anterior" disabled={side === 0} onClick={() => goSide(0)}>
            ‹
          </button>
          <div className="thumb-row">
            {pages.map((page) => {
              const on = page.number === absolute && page.side === sideName;
              return (
                <button
                  key={`${page.number}${page.side}`}
                  type="button"
                  className={on ? "thumb on" : "thumb"}
                  onClick={() => {
                    if (sheet.kind === "test" || page.number === absolute) goSide(page.side === "a" ? 0 : 1);
                    else setNote(page.number < absolute ? "Esa hoja ya está hecha." : "Termina esta hoja para abrir la siguiente.");
                  }}
                >
                  <span>
                    {sheet.level}
                    {page.number}
                    {page.side}
                  </span>
                </button>
              );
            })}
          </div>
          <button type="button" className="bar-arrow" aria-label="Cara siguiente" disabled={side === 1} onClick={() => goSide(1)}>
            ›
          </button>
          {showingMark && <div className="result-flag">Resultado · {code}</div>}
        </header>
        <div
          className="paper-scroll"
          onPointerDown={(event) => {
            const target = event.target as HTMLElement;
            if (target.closest("canvas, button, a, input")) return;
            swipe.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerUp={(event) => {
            if (!swipe.current) return;
            const dx = event.clientX - swipe.current.x;
            swipe.current = null;
            if (Math.abs(dx) < 56) return;
            goSide(dx < 0 ? 1 : 0);
          }}
        >
          <article className="paper">
            <div className="paper-top">
              <div>
                <div className="paper-code">{code}</div>
                <div className="paper-title">{sheet.paperTitle || sheet.title}</div>
              </div>
              <table className="nota">
                <tbody>
                  <tr>
                    <th>Nota</th>
                    <td>A</td>
                    <td>B</td>
                    <td>C</td>
                    <td>D</td>
                  </tr>
                  <tr>
                    <th>Errores</th>
                    <td>0</td>
                    <td>1–2</td>
                    <td>3–4</td>
                    <td>5+</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="diamond">◆ {sheet.diamond || sheet.instruction}</p>
            {note && <p className="paper-note">{note}</p>}
            {error && <p className="form-error">{error}</p>}
            <div
              className={`paper-exercises format-${sheet.format || "horizontal"}`}
              style={rows > 0 ? { gridTemplateRows: `repeat(${rows}, auto)` } : undefined}
            >
              {sideProblems.map((problem, index) => (
                <ProblemView
                  key={problem.id}
                  problem={problem}
                  index={side * perSide + index}
                  stamp={`${sheet.id}:${problem.id}`}
                  paper
                  marked={showingMark}
                  wrong={sheet.wrongIds.includes(problem.id)}
                />
              ))}
            </div>
            {showingMark && sideScore != null && (
              <div className="mark-layer" aria-hidden="true">
                <div className="mark-score">{sideScore}</div>
                {sideWrong.length === 0 && <div className="mark-ring" />}
              </div>
            )}
          </article>
        </div>
        <button type="button" className="exit-tab" onClick={() => setLeave(true)}>
          Salir
        </button>
        {story ? (
          <button type="button" className="side-tab" onClick={() => navigate(`/nino/${id}`)}>
            Seguir
          </button>
        ) : (
          <button
            type="button"
            className="side-tab"
            disabled={busy || !sideReady || (otherReady && !ready)}
            onClick={() => {
              if (!otherReady) {
                goSide(other);
                return;
              }
              void check();
            }}
          >
            {busy ? "Miro…" : otherReady ? "Corregir" : "Otra cara"}
          </button>
        )}
        {story && (
          <div className="story-toast">
            <strong>{story.title}</strong>
            <p>{story.body}</p>
          </div>
        )}
        {burst && story && <Confetti />}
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
