/** Every picture that goes into the club, and every size that comes out of it. */
import type { Picture } from "./model/rows";
import { deleteUpload, upload } from "./site";

const LONGEST_SIDE = 1600;
const QUALITY = 0.85;

/** Opens a chosen file, or explains why it is no picture for the club. */
export async function openPicture(file: File): Promise<ImageBitmap> {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} is no picture.`);
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error(`This browser cannot read ${file.name}. Use a JPEG, PNG, WebP or GIF file.`);
  }
}

type Cut = { x: number; y: number; width: number; height: number };
/**
 * Draws a part of a picture at a new size and packs it as WebP, or as JPEG where the browser writes no WebP. Only the
 * pixels go in: a photo of a phone also says where it was taken, and everybody can open the club.
 */
export async function draw(image: ImageBitmap, cut: Cut, width: number, height: number): Promise<Blob> {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d")!;
  context.drawImage(image, cut.x, cut.y, cut.width, cut.height, 0, 0, width, height);
  const pack = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, QUALITY));
  const webp = await pack("image/webp");
  if (webp?.type === "image/webp") return webp;
  // A JPEG has no transparency. Without this, it becomes black.
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  const packed = await pack("image/jpeg");
  if (!packed) throw new Error("This browser could not prepare the picture.");
  return packed;
}

export type ReadyPicture = { file: Blob; width: number; height: number };
/** Makes a photo of a phone small enough to share. A GIF stays as it is, because it may move. */
export async function preparePicture(file: File): Promise<ReadyPicture> {
  const image = await openPicture(file);
  if (await isGif(file)) return { file: file.slice(0, file.size, "image/gif"), width: image.width, height: image.height };
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
  const [width, height] = [Math.round(image.width * scale), Math.round(image.height * scale)];
  const whole = { x: 0, y: 0, width: image.width, height: image.height };
  return { file: await draw(image, whole, width, height), width, height };
}

/** Looks at the content: the browser takes the type from the name, and a photo can have any name. */
const isGif = async (file: File) => (await file.slice(0, 4).text()) === "GIF8";

/**
 * Uploads a picture and saves the row that shows it. When the row cannot be saved, the picture goes away again. The site
 * keeps a picture that a row uses, so this never removes one that did get saved.
 */
export async function withPicture<T>(ready: ReadyPicture, name: string, save: (picture: Picture) => Promise<T>): Promise<T> {
  const { file, width, height } = ready;
  const picture = { upload: await upload(file, `${name}.${file.type.split("/")[1]}`), width, height };
  try {
    return await save(picture);
  } catch (error) {
    await discard(picture);
    throw error;
  }
}

/** Removes a picture that no row shows any more. A picture that stays behind costs a little space and harms nobody. */
export async function discard(picture: Picture | null): Promise<void> {
  if (!picture) return;
  await deleteUpload(picture.upload).catch((error: unknown) => console.warn("An unused picture stayed behind.", error));
}

export const pictureUrl = ({ upload }: Picture) => `/_kitshn/uploads/${upload}`;

/** The address of a Google Photos cover that is `size` pixels on its longest side. */
export const coverAt = (cover: string, size: number) => `${cover.replace(/=[^/]*$/, "")}=s${size}-rw`;
