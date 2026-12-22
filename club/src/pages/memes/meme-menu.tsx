import { deleteMeme } from "../../actions";
import { mayChange } from "../../model/access";
import type { Kept, Meme } from "../../model/rows";
import { ask, Dialog } from "../../ui/dialog";
import { useWork } from "../../ui/form";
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
      {problem && <p className="problem" role="alert">{problem}</p>}
    </Dialog>
  );
}

const asFiles = (meme: Meme) =>
  Promise.all(
    meme.pictures.map(async ({ url }, index) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("The picture did not load.");
      const blob = await response.blob();
      return new File([blob], `climbing-meme-${index + 1}.${blob.type.split("/")[1]}`, { type: blob.type });
    }),
  );

async function download(meme: Meme) {
  for (const file of await asFiles(meme)) {
    const href = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href, download: file.name }).click();
    URL.revokeObjectURL(href);
  }
}

/** Shares the pictures themselves, or their address where the browser shares no files. */
async function share(meme: Meme) {
  const files = await asFiles(meme);
  const url = new URL(meme.pictures[0]!.url, location.origin).href;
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
