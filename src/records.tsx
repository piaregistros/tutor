import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "./api.ts";

interface RecordSheet {
  day: string;
  level: string;
  number: number;
  score: number;
  errors: number;
  seconds: number;
}

interface RecordDay {
  day: string;
  minutes: number;
  sheets: RecordSheet[];
}

interface Records {
  name: string;
  level: string;
  threshold: number;
  totalSheets: number;
  sessions: { day: string; minutes: number; seconds: number; sheetsDone: number }[];
  sheets: RecordSheet[];
}

export function RecordsPage() {
  return <StudyScreen mode="grid" />;
}

export function HistoryPage() {
  return <StudyScreen mode="list" />;
}

function StudyScreen({ mode }: { mode: "grid" | "list" }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<Records | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Records>("/api/child/records")
      .then(setData)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "No se ha podido abrir."));
  }, []);

  const days = data ? groupDays(data) : [];

  return (
    <main className="studio records">
      <header className="studio-bar home-bar">
        <button type="button" className="bar-back" onClick={() => navigate(`/nino/${id}`)}>
          ‹
        </button>
        <div className="studio-brand">{mode === "grid" ? "Registro de estudio" : "Historial"}</div>
        <div className="record-switch">
          <Link className={mode === "grid" ? "on" : ""} to={`/nino/${id}/registro`}>
            Registro
          </Link>
          <Link className={mode === "list" ? "on" : ""} to={`/nino/${id}/historial`}>
            Historial
          </Link>
        </div>
      </header>
      {error && <p className="form-error">{error}</p>}
      {data && (
        <section className="record-body">
          <div className="record-summary">
            <span>{data.level}</span>
            <strong>{data.totalSheets}</strong>
            <em>hojas</em>
          </div>
          {mode === "grid" ? (
            <div className="record-grid">
              <div className="record-head">
                <span>Fecha</span>
                <span>Tiempo</span>
              </div>
              {days.length === 0 && <p className="studio-note">Todavía no hay hojas corregidas.</p>}
              {days.map((day) => (
                <div className="record-row" key={day.day}>
                  <span className="record-date">{formatDay(day.day)}</span>
                  <span className="record-min">{day.minutes > 0 ? `${day.minutes} min` : ""}</span>
                  <div className="record-sheets">
                    {day.sheets.map((sheet) => (
                      <div key={`${sheet.level}${sheet.number}`} className={sheet.errors > data.threshold ? "score-box low" : "score-box"}>
                        <b>{sheet.number}</b>
                        <em>{sheet.score}</em>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <ul className="history-list">
              {data.sheets.length === 0 && <li>Todavía no hay hojas corregidas.</li>}
              {[...data.sheets].reverse().map((sheet) => (
                <li key={`${sheet.day}${sheet.level}${sheet.number}`}>
                  <span>{formatDay(sheet.day)}</span>
                  <strong>
                    {sheet.level}
                    {sheet.number}
                  </strong>
                  <em className={sheet.errors > data.threshold ? "low" : ""}>{sheet.score}</em>
                  <span>{sheet.seconds > 0 ? `${Math.max(1, Math.round(sheet.seconds / 60))} min` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}

function groupDays(data: Records): RecordDay[] {
  const byDay = new Map<string, RecordDay>();
  for (const session of data.sessions) {
    byDay.set(session.day, { day: session.day, minutes: session.minutes, sheets: [] });
  }
  for (const sheet of data.sheets) {
    const day = byDay.get(sheet.day) ?? { day: sheet.day, minutes: 0, sheets: [] };
    day.sheets.push(sheet);
    byDay.set(sheet.day, day);
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}

function formatDay(day: string): string {
  const [year, month, date] = day.split("-");
  if (!year || !month || !date) return day;
  return `${Number(month)}/${Number(date)}`;
}
