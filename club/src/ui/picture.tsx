import { useRef, useState, type PointerEvent, type WheelEvent } from "react";
import type { ClubClimber } from "../model/club";
import { draw, openPicture, pictureUrl, type ReadyPicture } from "../pictures";
import { Dialog } from "./dialog";
import { useWork } from "./form";
import { Problem } from "./problem";

type FaceProps = { climber: Pick<ClubClimber, "name" | "face" | "isNew">; className?: string };
/** The face of a climber, or the initials. */
export function Face({ climber: { name, face, isNew }, className = "" }: FaceProps) {
  const classes = `face ${isNew ? "new" : ""} ${className}`;
  if (face) return <img className={classes} src={pictureUrl(face)} alt={name} loading="lazy" draggable={false} />;
  const initials = name.split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase());
  return <span className={classes} role="img" aria-label={name}>{initials}</span>;
}

const FACE_SIZE = 400;

/** A field for one face: choose or drop a picture, cut out a square, see the result. */
export function FaceField({ face, onChange }: { face: string | null; onChange: (picture: ReadyPicture) => void }) {
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [preview, setPreview] = useState(face);
  const { problem, run } = useWork();
  const open = (file: File | undefined) => file && run(async () => setImage(await openPicture(file)));
  return (
    <div className="field">
      <DropArea label="Profile Image" hint="Click to select image or drag & drop" onFiles={(files) => open(files[0])}>
        {preview && <img className="face large" src={preview} alt="The chosen face" />}
      </DropArea>
      <Problem error={problem} />
      {image && (
        <CropDialog
          image={image}
          onClose={() => setImage(null)}
          onDone={(file) => {
            setImage(null);
            setPreview(URL.createObjectURL(file));
            onChange({ file, width: FACE_SIZE, height: FACE_SIZE });
          }}
        />
      )}
    </div>
  );
}

type DropAreaProps = { label: string; hint: string; multiple?: boolean; onFiles: (files: File[]) => void; children?: React.ReactNode };
export function DropArea({ label, hint, multiple = false, onFiles, children }: DropAreaProps) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`drop-area ${over ? "over" : ""}`}
      onDragOver={(event) => (event.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onFiles([...event.dataTransfer.files]);
      }}
    >
      <strong>{label}</strong>
      {children ?? null}
      <span className="hint">📷 {hint}</span>
      <input
        type="file"
        accept="image/*"
        multiple={multiple}
        aria-label={label}
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = ""; // The same file may come again after a "Cancel".
        }}
      />
    </label>
  );
}

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function CropDialog({ image, onClose, onDone }: { image: ImageBitmap; onClose: () => void; onDone: (file: Blob) => void }) {
  const shortest = Math.min(image.width, image.height);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: image.width / 2, y: image.height / 2 });
  const [url] = useState(() => drawPreview(image));
  const { busy, problem, run } = useWork();

  const side = shortest / zoom;
  const x = between(center.x - side / 2, 0, image.width - side);
  const y = between(center.y - side / 2, 0, image.height - side);
  const last = useRef({ x: 0, y: 0 });
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return; // A second finger would make the picture jump.
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = { x: event.clientX, y: event.clientY };
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const pixels = side / event.currentTarget.clientWidth;
    const { x: beforeX, y: beforeY } = last.current;
    last.current = { x: event.clientX, y: event.clientY };
    setCenter({ x: x + side / 2 - (event.clientX - beforeX) * pixels, y: y + side / 2 - (event.clientY - beforeY) * pixels });
  };
  const wheel = (event: WheelEvent) => setZoom(between(zoom * Math.exp(-event.deltaY / 500), 1, 5));
  return (
    <Dialog title="Crop Profile Image" onClose={onClose}>
      <div
        className="crop"
        onPointerDown={press}
        onPointerMove={drag}
        onWheel={wheel}
      >
        <img
          src={url}
          alt=""
          draggable={false}
          style={{
            width: `${(image.width / side) * 100}%`,
            left: `${(-x / side) * 100}%`,
            top: `${(-y / side) * 100}%`,
          }}
        />
      </div>
      <label className="zoom">
        Zoom
        <input type="range" min="1" max="5" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
      </label>
      <Problem error={problem} />
      <div className="actions">
        <button type="button" className="button" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => run(async () => onDone(await draw(image, { x, y, width: side, height: side }, FACE_SIZE, FACE_SIZE)))}
        >
          Crop & Use
        </button>
      </div>
    </Dialog>
  );
}

function drawPreview(image: ImageBitmap): string {
  const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: image.width * scale, height: image.height * scale });
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
}
