import { deleteMeme } from "../../actions";
import { reach } from "../../errors";
import { mayChange } from "../../model/access";
import type { Kept, Meme } from "../../model/rows";
import { pictureUrl } from "../../pictures";
import { ask, Dialog } from "../../ui/dialog";
import { useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";
import { toast } from "../../ui/toast";
import { useVisitor } from "../../visitor";

export function MemeMenu({ meme, onClose }: { meme: Kept<Meme>; onClose: () => void }) {
  const visitor = useVisitor();
  const { busy, problem, run } = useWork();
  const act = (work: () => Promise<unknown>) => () => run(async () => (await work(), onClose()));
  const remove = async () => {
    const text = "Are you sure you want to delete this meme? This action cannot be undone.";
    if (!(await ask({ title: "Delete meme", text, yes: "Delete", danger: true }))) return;
    await deleteMeme(meme);
    toast("Meme deleted", { tone: "success" });
  };
  return (
    <Dialog title="Meme" className="menu-dialog" onClose={onClose}>
      <button disabled={busy} onClick={act(() => download(meme))}>💾 Download</button>
      <button disabled={busy} onClick={act(() => share(meme))}>📤 Share</button>
      {mayChange(visitor, meme) && <button className="danger" disabled={busy} onClick={act(remove)}>🗑️ Delete</button>}
      <Problem error={problem} />
    </Dialog>
  );
}

const asFiles = (meme: Meme) =>
  Promise.all(
    meme.pictures.map(async (picture, index) => {
      const response = await reach(() => fetch(pictureUrl(picture)));
      if (!response.ok) throw new Error("The picture did not load.");
      const blob = await response.blob();
      return new File([blob], `climbing-meme-${index + 1}.${blob.type.split("/")[1]}`, { type: blob.type });
    }),
  );

/** A slow download still reads the file long after the click. */
const DOWNLOAD_MS = 10 * 60_000;
async function download(meme: Meme) {
  for (const file of await asFiles(meme)) {
    const href = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(href), DOWNLOAD_MS);
  }
}

/** Shares the pictures themselves, or their address where the browser shares no files. */
async function share(meme: Meme) {
  const files = await asFiles(meme);
  const url = new URL(pictureUrl(meme.pictures[0]!), location.origin).href;
  try {
    if (navigator.canShare?.({ files })) return await navigator.share({ files });
    if (typeof navigator.share === "function") return await navigator.share({ url });
  } catch (error) {
    if ((error as Error).name === "AbortError") return; // Somebody closed the share sheet.
    throw error;
  }
  await navigator.clipboard.writeText(url);
  toast("Link copied to clipboard", { tone: "success" });
}
