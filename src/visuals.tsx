import type { DotGroup, DotShape } from "../shared/types.ts";
import { AVATARS, type AvatarId } from "../shared/types.ts";

const FILLS = ["#ef6a4a", "#f5b942", "#1aa58f", "#3dabd6", "#8f86d8", "#e36aa2"];

export function Luma({ mood = "happy" }: { mood?: "happy" | "think" | "cheer" | "calm" }) {
  const mouth =
    mood === "cheer"
      ? "M30 50 Q44 64 58 50"
      : mood === "think"
        ? "M32 54 H56"
        : mood === "calm"
          ? "M32 52 Q44 58 56 52"
          : "M30 50 Q44 62 58 50";
  return (
    <svg className={`luma mood-${mood}`} viewBox="0 0 88 88" aria-hidden="true">
      <circle cx="44" cy="42" r="30" fill="#f6c453" />
      <circle cx="44" cy="42" r="30" fill="none" stroke="#243044" strokeWidth="3" />
      <circle cx="33" cy="38" r="3.4" fill="#243044" />
      <circle cx="53" cy="38" r="3.4" fill="#243044" />
      <circle cx="30" cy="46" r="4" fill="#f3a089" opacity="0.9" />
      <circle cx="56" cy="46" r="4" fill="#f3a089" opacity="0.9" />
      <path d={mouth} fill="none" stroke="#243044" strokeWidth="3" strokeLinecap="round" />
      <g transform="translate(60 58) rotate(28)">
        <rect x="0" y="0" width="18" height="6" rx="1.5" fill="#ef6a4a" stroke="#243044" strokeWidth="1.6" />
        <polygon points="18,0 25,3 18,6" fill="#f6c453" stroke="#243044" strokeWidth="1.6" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

export function Avatar({ id, className = "" }: { id: string; className?: string }) {
  const common = { viewBox: "0 0 80 80", className: `avatar ${className}`, "aria-hidden": true as const };
  if (id === "luna") {
    return (
      <svg {...common}>
        <circle cx="40" cy="40" r="34" fill="#e7e4fb" />
        <path d="M48 16 a22 22 0 1 0 12 38 a18 18 0 1 1 -12 -38z" fill="#7e8ce0" />
      </svg>
    );
  }
  if (id === "zorro") {
    return (
      <svg {...common}>
        <circle cx="40" cy="44" r="26" fill="#f26b4a" />
        <path d="M18 30 L28 14 L36 32 Z M62 30 L52 14 L44 32 Z" fill="#f26b4a" />
        <ellipse cx="40" cy="50" rx="12" ry="9" fill="#fff6ea" />
        <circle cx="33" cy="42" r="3" fill="#243044" />
        <circle cx="47" cy="42" r="3" fill="#243044" />
      </svg>
    );
  }
  if (id === "buho") {
    return (
      <svg {...common}>
        <circle cx="40" cy="44" r="26" fill="#c9844a" />
        <circle cx="30" cy="40" r="10" fill="#fff6ea" />
        <circle cx="50" cy="40" r="10" fill="#fff6ea" />
        <circle cx="30" cy="40" r="4" fill="#243044" />
        <circle cx="50" cy="40" r="4" fill="#243044" />
        <path d="M36 50 L40 56 L44 50 Z" fill="#ef6a4a" />
      </svg>
    );
  }
  if (id === "rana") {
    return (
      <svg {...common}>
        <circle cx="28" cy="28" r="12" fill="#3cb371" />
        <circle cx="52" cy="28" r="12" fill="#3cb371" />
        <ellipse cx="40" cy="48" rx="24" ry="18" fill="#67b35a" />
        <circle cx="28" cy="28" r="4" fill="#243044" />
        <circle cx="52" cy="28" r="4" fill="#243044" />
      </svg>
    );
  }
  if (id === "oso") {
    return (
      <svg {...common}>
        <circle cx="22" cy="24" r="12" fill="#c4844a" />
        <circle cx="58" cy="24" r="12" fill="#c4844a" />
        <circle cx="40" cy="44" r="24" fill="#d79a5c" />
        <ellipse cx="40" cy="50" rx="10" ry="8" fill="#fff6ea" />
        <circle cx="32" cy="40" r="3" fill="#243044" />
        <circle cx="48" cy="40" r="3" fill="#243044" />
      </svg>
    );
  }
  if (id === "pez") {
    return (
      <svg {...common}>
        <ellipse cx="38" cy="40" rx="22" ry="16" fill="#3dabd6" />
        <path d="M58 40 L74 26 L70 40 L74 54 Z" fill="#2b93bd" />
        <circle cx="28" cy="36" r="3" fill="#243044" />
      </svg>
    );
  }
  if (id === "cohete") {
    return (
      <svg {...common}>
        <path d="M40 10 L52 42 L40 38 L28 42 Z" fill="#e36aa2" />
        <rect x="32" y="38" width="16" height="18" rx="6" fill="#8f86d8" />
        <circle cx="40" cy="46" r="4" fill="#fff6ea" />
        <path d="M32 56 L24 68 L36 58 Z M48 56 L56 68 L44 58 Z" fill="#f5b942" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="40" cy="40" r="28" fill="#f5b942" />
      <circle cx="30" cy="36" r="3" fill="#243044" />
      <circle cx="50" cy="36" r="3" fill="#243044" />
      <path d="M28 46 Q40 58 52 46" fill="none" stroke="#243044" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function avatarLabel(id: string): string {
  return AVATARS.find((avatar) => avatar.id === id)?.label ?? "Dibujo";
}

export function isKnownAvatar(id: string): id is AvatarId {
  return AVATARS.some((avatar) => avatar.id === id);
}

export function ShapeGlyph({ shape, color }: { shape: DotShape; color: number }) {
  const fill = FILLS[color % FILLS.length];
  if (shape === "star") {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <polygon points="20,3 24.5,14.5 37,15.2 27.5,23 30.8,35.2 20,28.4 9.2,35.2 12.5,23 3,15.2 15.5,14.5" fill={fill} />
      </svg>
    );
  }
  if (shape === "heart") {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M20 34 C8 24 8 14 15 12 C18.5 11 20 15 20 15 C20 15 21.5 11 25 12 C32 14 32 24 20 34Z" fill={fill} />
      </svg>
    );
  }
  if (shape === "flower") {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="10" r="6" fill={fill} />
        <circle cx="31" cy="18" r="6" fill={fill} />
        <circle cx="27" cy="30" r="6" fill={fill} />
        <circle cx="13" cy="30" r="6" fill={fill} />
        <circle cx="9" cy="18" r="6" fill={fill} />
        <circle cx="20" cy="20" r="5" fill="#fff6ea" />
      </svg>
    );
  }
  if (shape === "diamond") {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <polygon points="20,4 36,20 20,36 4,20" fill={fill} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="14" fill={fill} />
    </svg>
  );
}

export function DotField({ group, large = false }: { group: DotGroup; large?: boolean }) {
  return (
    <div className={large ? "dot-field large" : "dot-field"}>
      {group.spots.map((spot, index) => (
        <span key={`${spot.x}-${spot.y}-${index}`} className="dot" style={{ left: `${spot.x}%`, top: `${spot.y}%` }}>
          <ShapeGlyph shape={group.shape} color={spot.color} />
        </span>
      ))}
    </div>
  );
}

export function Stars({ count }: { count: number }) {
  const full = Math.max(0, Math.min(3, count));
  return (
    <span className="star-row" aria-label={`${full} de 3 estrellas`}>
      {"★".repeat(full)}
      {"☆".repeat(3 - full)}
    </span>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const width = max <= 0 ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="meter" role="img" aria-label={label}>
      <span style={{ width: `${width}%` }} />
    </div>
  );
}

export function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="speaker">
      <path d="M4 9 H8 L13 5 V19 L8 15 H4 Z" fill="currentColor" />
      <path d="M16 9 Q19 12 16 15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
