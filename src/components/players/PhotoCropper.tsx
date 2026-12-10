import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Trash2 } from "lucide-react";

/** Tamaño final y límite de la foto guardada en la hoja (una celda admite 50.000 caracteres) */
export const PHOTO_SIZE = 320;
export const PHOTO_MAX_CHARS = 40000;

const VIEW = 240; // lado del recuadro de recorte en pantalla (px)

interface Img {
  el: HTMLImageElement;
  w: number;
  h: number;
}

/**
 * Elegir/arrastrar una foto (o hacerla con la cámara en el móvil), recortarla en cuadrado
 * moviéndola y con zoom, y devolverla como JPEG de 320×320 que ocupe < 40.000 caracteres.
 */
export function PhotoCropper({
  current,
  onChange,
}: {
  /** Foto actual (data URL o URL) para la vista previa */
  current: string;
  /** data URL nueva, "" para quitarla */
  onChange: (dataUrl: string) => void;
}) {
  const [img, setImg] = useState<Img | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 }); // desplazamiento del centro (px de pantalla)
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  // Escala para que la imagen cubra el recuadro con zoom 1
  const base = img ? VIEW / Math.min(img.w, img.h) : 1;
  const scale = base * zoom;
  const dispW = img ? img.w * scale : 0;
  const dispH = img ? img.h * scale : 0;

  const clamp = (p: { x: number; y: number }, w = dispW, h = dispH) => ({
    x: Math.max(-(w - VIEW) / 2, Math.min((w - VIEW) / 2, p.x)),
    y: Math.max(-(h - VIEW) / 2, Math.min((h - VIEW) / 2, p.y)),
  });

  useEffect(() => {
    setPos((p) => clamp(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, img]);

  async function load(file: File | undefined) {
    setError("");
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("El archivo no es una imagen.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("La imagen pesa más de 25 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const el = new Image();
      el.src = url;
      await el.decode();
      setImg({ el, w: el.naturalWidth, h: el.naturalHeight });
      setZoom(1);
      setPos({ x: 0, y: 0 });
    } catch {
      setError("No se pudo abrir la imagen (prueba con JPG o PNG).");
      URL.revokeObjectURL(url);
    }
  }

  /** Recorte → JPEG 320×320; baja la calidad (y si hace falta el tamaño) hasta que quepa */
  function render(): string | null {
    if (!img) return null;
    // Recuadro visible en coordenadas de la imagen original
    const side = VIEW / scale;
    const cx = img.w / 2 - pos.x / scale;
    const cy = img.h / 2 - pos.y / scale;
    for (const size of [PHOTO_SIZE, 256, 200]) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img.el, cx - side / 2, cy - side / 2, side, side, 0, 0, size, size);
      for (const q of [0.86, 0.78, 0.7, 0.6, 0.5, 0.42]) {
        const data = canvas.toDataURL("image/jpeg", q);
        if (data.length <= PHOTO_MAX_CHARS) return data;
      }
    }
    return null;
  }

  function accept() {
    const data = render();
    if (!data) {
      setError(
        "La foto no cabe en la hoja ni con la calidad mínima. Prueba con otra o recórtala más.",
      );
      return;
    }
    onChange(data);
    setImg(null);
  }

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 5;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      setPos((p) => clamp({ x: p.x + m[0], y: p.y + m[1] }));
    } else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, z + 0.1));
    else if (e.key === "-") setZoom((z) => Math.max(1, z - 0.1));
  };

  return (
    <div className="space-y-2" data-testid="photo-cropper">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Elegir foto"
        onChange={(e) => {
          void load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        aria-label="Hacer foto"
        onChange={(e) => {
          void load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {img ? (
        <div className="space-y-2">
          <div
            role="img"
            aria-label="Recorte de la foto: arrastra para moverla, flechas del teclado o + y −"
            tabIndex={0}
            onKeyDown={onKey}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => (dragRef.current = null)}
            onPointerCancel={() => (dragRef.current = null)}
            onWheel={(e) => setZoom((z) => Math.max(1, Math.min(4, z - e.deltaY / 500)))}
            className="relative overflow-hidden rounded-lg border bg-muted cursor-grab active:cursor-grabbing touch-none mx-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            style={{ width: VIEW, height: VIEW }}
          >
            <img
              src={img.el.src}
              alt=""
              draggable={false}
              className="absolute max-w-none select-none pointer-events-none"
              style={{
                width: dispW,
                height: dispH,
                left: (VIEW - dispW) / 2 + pos.x,
                top: (VIEW - dispH) / 2 + pos.y,
              }}
            />
            <div className="absolute inset-0 rounded-full ring-[999px] ring-black/35 pointer-events-none" />
          </div>
          <label className="flex items-center gap-2 text-xs mx-auto" style={{ width: VIEW }}>
            Zoom
            <input
              type="range"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              aria-label="Zoom de la foto"
              className="flex-1 accent-[color:var(--primary)]"
            />
          </label>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setImg(null)}
              className="px-3 py-1.5 rounded-md border text-sm hover:bg-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={accept}
              className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-sm font-medium"
            >
              Usar esta foto
            </button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            void load(e.dataTransfer.files?.[0]);
          }}
          className={`flex items-center gap-4 rounded-lg border border-dashed p-3 ${drag ? "border-primary bg-primary/5" : ""}`}
        >
          <div className="size-20 shrink-0 rounded-full overflow-hidden bg-muted flex items-center justify-center text-xs text-muted-foreground">
            {current ? (
              <img src={current} alt="Foto actual" className="size-full object-cover" />
            ) : (
              "Sin foto"
            )}
          </div>
          <div className="space-y-1.5 text-xs">
            <p className="text-muted-foreground">Arrastra una foto aquí o:</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border hover:bg-muted"
              >
                <ImagePlus className="size-3.5" /> {current ? "Cambiar foto" : "Elegir foto"}
              </button>
              <button
                type="button"
                onClick={() => camRef.current?.click()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border hover:bg-muted md:hidden"
              >
                <Camera className="size-3.5" /> Cámara
              </button>
              {current && (
                <button
                  type="button"
                  onClick={() => onChange("")}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-3.5" /> Quitar
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
