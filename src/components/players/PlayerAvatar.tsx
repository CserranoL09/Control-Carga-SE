import { useState } from "react";
import { getPlayerPhoto } from "@/lib/player-photos";
import { usePlayerRegistry } from "@/lib/player-registry";

/** Foto del jugador (o sus iniciales), redonda */
export function PlayerAvatar({
  name,
  size = 48,
  className = "",
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  usePlayerRegistry();
  const [failed, setFailed] = useState<string | null>(null);
  const src = getPlayerPhoto(name);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <div
      className={`shrink-0 rounded-full overflow-hidden bg-muted flex items-center justify-center font-semibold text-muted-foreground ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {src && failed !== src ? (
        <img
          src={src}
          alt={name}
          className="size-full object-cover"
          onError={() => setFailed(src)}
        />
      ) : (
        initials
      )}
    </div>
  );
}
