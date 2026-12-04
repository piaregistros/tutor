import { levelTitle } from "./levels.ts";
import type { SetTransition, TestTransition } from "./progression.ts";
import type { Story } from "./types.ts";

export function repeatBody(reason: "errors" | "time" | "errors-and-time" | "advance" | "incomplete"): string {
  if (reason === "time") {
    return "La hoja está hecha. Repetimos el grupo con hojas nuevas para hacerlo con más soltura.";
  }
  if (reason === "errors") {
    return "Repetimos el grupo con hojas nuevas, para dejar los fallos más pequeños.";
  }
  return "Repetimos el grupo con hojas nuevas: un poco más de práctica y listo.";
}

export function practiceStory(input: {
  firstPerfect: boolean;
  transition: SetTransition | null;
  reason?: "errors" | "time" | "errors-and-time" | "advance" | "incomplete";
}): Story {
  const { transition, firstPerfect } = input;
  if (transition?.type === "next-level") {
    return {
      title: "¡Nivel nuevo!",
      body: `Ahora empieza ${levelTitle(transition.level)}.`,
      celebration: "level",
    };
  }
  if (transition?.type === "program-complete") {
    return {
      title: "¡Qué recorrido!",
      body: "Has terminado los niveles que Tutor tiene ahora. Se puede seguir repasando.",
      celebration: "program",
    };
  }
  if (transition?.type === "level-test") {
    return {
      title: "¡Grupo superado!",
      body: "Has terminado el nivel. Ahora toca la prueba, con calma.",
      celebration: "set",
    };
  }
  if (transition?.type === "next-set") {
    return {
      title: "¡Grupo superado!",
      body: `Pasas al grupo ${transition.setIndex + 1}.`,
      celebration: "set",
    };
  }
  if (transition?.type === "repeat") {
    return {
      title: firstPerfect ? "¡Hoja perfecta!" : "¡Hoja lista!",
      body: repeatBody(input.reason ?? "errors"),
      celebration: firstPerfect ? "perfect" : "done",
    };
  }
  if (firstPerfect) {
    return {
      title: "¡Perfecto!",
      body: "Toda la hoja bien a la primera.",
      celebration: "perfect",
    };
  }
  return {
    title: "¡Hoja lista!",
    body: "Ya está corregida.",
    celebration: "done",
  };
}

export function testStory(transition: TestTransition): Story {
  if (transition.type === "review") {
    return {
      title: "Seguimos practicando",
      body: "Repasamos los últimos grupos de este nivel y luego lo volvemos a intentar.",
      celebration: "review",
    };
  }
  if (transition.type === "program-complete") {
    return {
      title: "¡Qué recorrido!",
      body: "Has terminado los niveles que Tutor tiene ahora. Se puede seguir repasando.",
      celebration: "program",
    };
  }
  return {
    title: "¡Nivel nuevo!",
    body: `La prueba está superada. Ahora empieza ${levelTitle(transition.level)}.`,
    celebration: "level",
  };
}
