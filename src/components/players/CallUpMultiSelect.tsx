import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { StoredCallUp } from "@/lib/store";

/** Elegir varias convocatorias ([] = todas) */
export function CallUpMultiSelect({
  callUps,
  value,
  onChange,
  label = "Convocatorias",
}: {
  callUps: StoredCallUp[];
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
}) {
  const sorted = [...callUps].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const text =
    value.length === 0
      ? "Todas las convocatorias"
      : value.length === 1
        ? (callUps.find((c) => c.id === value[0])?.name ?? "1 convocatoria")
        : `${value.length} convocatorias`;
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="h-9 max-w-[240px] rounded-lg border bg-background px-2 text-sm flex items-center gap-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <span className="truncate">{text}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1 max-h-80 overflow-y-auto">
        <button
          type="button"
          onClick={() => onChange([])}
          className="w-full text-left text-xs px-2 py-1.5 rounded hover:bg-muted text-muted-foreground"
        >
          Todas
        </button>
        {sorted.map((c) => (
          <label
            key={c.id}
            className="flex items-start gap-2 px-2 py-1.5 rounded hover:bg-muted text-sm cursor-pointer"
          >
            <input
              type="checkbox"
              className="mt-1"
              checked={value.includes(c.id)}
              onChange={() => toggle(c.id)}
            />
            <span>
              {c.name}
              <span className="block text-[11px] text-muted-foreground">
                {c.startDate} → {c.endDate}
              </span>
            </span>
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}
