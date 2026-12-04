import type { PublicProblem } from "../shared/types.ts";
import { fieldId } from "../shared/types.ts";
import { InkPad, useInk } from "./ink.tsx";
import { speak } from "./speech.ts";
import { DotField, SpeakerIcon } from "./visuals.tsx";

const SYMBOL: Record<string, string> = { "+": "+", "-": "−", "*": "×", "/": "÷" };

export function ProblemView({ problem, index, stamp }: { problem: PublicProblem; index?: number; stamp: string }) {
  return (
    <article className="problem" id={`problem-${problem.id}`}>
      <header className="problem-head">
        {index != null && <span className="bubble">{index + 1}</span>}
        <div>
          <strong>{problem.prompt}</strong>
          {problem.showWord && <div className="word">{problem.showWord}</div>}
        </div>
        <button type="button" className="icon-btn" aria-label="Escuchar" onClick={() => speak(problem.speech)}>
          <SpeakerIcon />
        </button>
      </header>
      <ProblemBody problem={problem} stamp={stamp} />
    </article>
  );
}

function ProblemBody({ problem, stamp }: { problem: PublicProblem; stamp: string }) {
  if (problem.kind === "count" && problem.dots) {
    return (
      <>
        <DotField group={problem.dots} large />
        <Choices problem={problem} />
      </>
    );
  }
  if (problem.kind === "groups" && problem.groups) return <GroupChoices problem={problem} />;
  if (problem.layout === "long-multiply" && problem.rows) return <LongMultiply problem={problem} stamp={stamp} />;
  if (problem.layout === "long-division" && problem.longDivision) return <LongDivision problem={problem} stamp={stamp} />;
  if (problem.kind === "fraction" && problem.fraction) return <FractionProblem problem={problem} stamp={stamp} />;
  if (problem.kind === "operation") return <Operation problem={problem} stamp={stamp} />;
  if (problem.kind === "missing" && problem.sequence) {
    return (
      <>
        <div className="sequence">
          {problem.sequence.map((value, index) =>
            value == null ? (
              problem.interaction === "write" ? (
                <InkPad key={index} id={problem.id} digits={problem.boxDigits ?? 2} stamp={stamp} />
              ) : (
                <span key={index} className="chip missing">
                  ?
                </span>
              )
            ) : (
              <span key={index} className="chip">
                {value}
              </span>
            ),
          )}
        </div>
        {problem.interaction === "choice" && <Choices problem={problem} />}
      </>
    );
  }
  if (problem.kind === "grid" && problem.grid) {
    return (
      <>
        <table className="num-grid">
          <tbody>
            {problem.grid.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex}>
                    {cell == null ? (
                      problem.interaction === "write" ? (
                        <InkPad id={problem.id} digits={problem.boxDigits ?? 2} stamp={stamp} />
                      ) : (
                        <span className="chip missing">?</span>
                      )
                    ) : (
                      cell
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {problem.interaction === "choice" && <Choices problem={problem} />}
      </>
    );
  }
  if (problem.interaction === "choice") return <Choices problem={problem} />;
  return <InkPad id={problem.id} digits={problem.boxDigits ?? 2} stamp={stamp} />;
}

function digitsFor(problem: PublicProblem, key: string): number {
  return problem.parts?.find((part) => part.key === key)?.boxDigits ?? problem.boxDigits ?? 2;
}

function LongMultiply({ problem, stamp }: { problem: PublicProblem; stamp: string }) {
  return (
    <div className="long-multiply">
      {(problem.rows ?? []).map((row, index) => {
        if (row.kind === "line") return <div key={index} className="v-line" />;
        if (row.kind === "slot" && row.slot) {
          return (
            <div key={index} className="lm-slot" style={{ marginRight: `${(row.indent ?? 0) * 22}px` }}>
              <InkPad id={fieldId(problem.id, row.slot)} digits={digitsFor(problem, row.slot)} stamp={stamp} />
            </div>
          );
        }
        return (
          <div key={index} className="lm-text">
            {row.op && <span className="op">{row.op}</span>}
            {row.text}
          </div>
        );
      })}
    </div>
  );
}

function LongDivision({ problem, stamp }: { problem: PublicProblem; stamp: string }) {
  const work = problem.longDivision;
  if (!work) return null;
  return (
    <div className="long-div">
      <div className="ld-q">
        <InkPad id={fieldId(problem.id, work.quotientSlot)} digits={digitsFor(problem, work.quotientSlot)} stamp={stamp} />
      </div>
      <div className="ld-main">
        <div className="ld-divisor">{work.divisor}</div>
        <div className="ld-work">
          <div className="ld-dividend">{work.dividend}</div>
          {work.steps.map((step) => (
            <div key={step.productSlot} className="ld-step">
              <InkPad id={fieldId(problem.id, step.productSlot)} digits={digitsFor(problem, step.productSlot)} stamp={stamp} />
              <div className="v-line" />
              {step.shown != null && <div className="ld-shown">{step.shown}</div>}
            </div>
          ))}
          <div className="ld-rem">
            <span>resto</span>
            <InkPad id={fieldId(problem.id, work.remainderSlot)} digits={digitsFor(problem, work.remainderSlot)} stamp={stamp} />
          </div>
        </div>
      </div>
    </div>
  );
}

function FractionProblem({ problem, stamp }: { problem: PublicProblem; stamp: string }) {
  const view = problem.fraction;
  if (!view) return null;
  const symbol = view.operator ? SYMBOL[view.operator] : "";
  return (
    <div className="fraction-row">
      <Stacked num={view.left.num} den={view.left.den} />
      {view.right && symbol && (
        <>
          <span className="op">{symbol}</span>
          <Stacked num={view.right.num} den={view.right.den} />
        </>
      )}
      <span className="op">=</span>
      <span className="stacked answer">
        <InkPad id={fieldId(problem.id, "num")} digits={digitsFor(problem, "num")} stamp={stamp} />
        <span className="frac-bar" />
        <InkPad id={fieldId(problem.id, "den")} digits={digitsFor(problem, "den")} stamp={stamp} />
      </span>
    </div>
  );
}

function Stacked({ num, den }: { num: number; den: number }) {
  return (
    <span className="stacked">
      <b>{num}</b>
      <span className="frac-bar" />
      <b>{den}</b>
    </span>
  );
}

function Operation({ problem, stamp }: { problem: PublicProblem; stamp: string }) {
  const symbol = SYMBOL[problem.operator ?? "+"] ?? "+";
  const pad = <InkPad id={problem.id} digits={problem.boxDigits ?? 2} stamp={stamp} />;
  if (problem.layout === "vertical") {
    const width = Math.max(String(problem.a ?? "").length, String(problem.b ?? "").length);
    return (
      <div className="vertical-sum">
        <div>{String(problem.a).padStart(width, " ")}</div>
        <div>
          <span className="op">{symbol}</span>
          {String(problem.b).padStart(width, " ")}
        </div>
        <div className="v-line" />
        {pad}
      </div>
    );
  }
  return (
    <div className="equation">
      <span>{problem.a}</span>
      <span className="op">{symbol}</span>
      <span>{problem.b}</span>
      <span>=</span>
      {pad}
    </div>
  );
}

function Choices({ problem }: { problem: PublicProblem }) {
  const ink = useInk();
  const selected = ink.values[problem.id];
  const locked = ink.locked.has(problem.id);
  return (
    <div className="choices">
      {(problem.choices ?? []).map((choice) => (
        <button
          key={choice}
          type="button"
          className={selected === choice ? "choice on" : "choice"}
          disabled={locked}
          onClick={() => {
            ink.setValue(problem.id, choice);
            navigator.vibrate?.(12);
          }}
        >
          {choice}
        </button>
      ))}
    </div>
  );
}

function GroupChoices({ problem }: { problem: PublicProblem }) {
  const ink = useInk();
  const selected = ink.values[problem.id];
  const locked = ink.locked.has(problem.id);
  return (
    <div className="group-choices">
      {(problem.groups ?? []).map((group) => (
        <button
          key={`${group.shape}-${group.count}-${group.spots[0]?.x ?? 0}`}
          type="button"
          className={selected === group.count ? "group-choice on" : "group-choice"}
          disabled={locked}
          onClick={() => ink.setValue(problem.id, group.count)}
        >
          <DotField group={group} />
        </button>
      ))}
    </div>
  );
}
