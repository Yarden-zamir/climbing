import emojiData from "emoji-picker-element-data/en/emojibase/data.json?url";
import Picker from "emoji-picker-element/picker";
import { useEffect, useRef } from "react";

/** Every emoji, with a search. The list comes from this site and not from a server of somebody else. */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(onPick);
  latest.current = onPick;
  useEffect(() => {
    const picker = new Picker({ dataSource: emojiData });
    picker.classList.add("dark");
    picker.addEventListener("emoji-click", ({ detail }) => detail.unicode && latest.current(detail.unicode));
    box.current!.append(picker);
    return () => picker.remove();
  }, []);
  return <div ref={box} />;
}
