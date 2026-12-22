import { useState } from "react";
import { addMemes } from "../../actions";
import { preparePicture, type ReadyPicture } from "../../pictures";
import { Dialog } from "../../ui/dialog";
import { Form, useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";
import { DropArea } from "../../ui/picture";
import { toast } from "../../ui/toast";

type Chosen = ReadyPicture & { preview: string };
/** Adds one meme for each picture. A picture that is in the club leaves the list, so a second try sends only the rest. */
export function MemeForm({ onClose }: { onClose: () => void }) {
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const { busy, problem, run } = useWork();
  const choose = (files: File[]) =>
    run(async () => {
      const read = await Promise.allSettled(files.map(preparePicture));
      const ready = read.flatMap((each) => (each.status === "fulfilled" ? [each.value] : []));
      setChosen((before) => [...before, ...ready.map((picture) => ({ ...picture, preview: URL.createObjectURL(picture.file) }))]);
      const failed = read.find((each) => each.status === "rejected");
      if (failed) throw failed.reason; // The others stay.
    });
  const save = async () => {
    const all = chosen;
    await addMemes(all, (count) => setChosen(all.slice(count)));
    toast(all.length === 1 ? "Meme added" : `${all.length} memes added`, { tone: "success" });
    onClose();
  };
  return (
    <Dialog title="Add New Meme" onClose={onClose}>
      <Form
        submit={chosen.length > 1 ? `Add ${chosen.length} Memes` : "Add Meme"}
        missing={busy ? "Reading the pictures…" : chosen.length === 0 ? "Choose a picture" : null}
        onSubmit={save}
      >
        <DropArea label="Meme Images" hint="Click to select images or drag & drop" multiple onFiles={choose} />
        <Problem error={problem} />
        <div className="previews">
          {chosen.map((picture) => (
            <figure key={picture.preview}>
              <img src={picture.preview} alt="Chosen meme" />
              <button type="button" className="close" aria-label="Leave out this picture" onClick={() => setChosen(chosen.filter((each) => each !== picture))}>×</button>
            </figure>
          ))}
        </div>
      </Form>
    </Dialog>
  );
}
