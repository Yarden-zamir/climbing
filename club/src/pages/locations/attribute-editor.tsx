import { useState } from "react";
import { sameWords } from "../../model/club";
import type { Attribute } from "../../model/rows";

type AttributeEditorProps = { offered: string[]; attributes: Attribute[]; onChange: (attributes: Attribute[]) => void };
/** What is worth knowing about a place, such as `Shade: Morning` or just `Kids`. */
export function AttributeEditor({ offered, attributes, onChange }: AttributeEditorProps) {
  const [text, setText] = useState("");
  const names = [...new Set([...offered, ...attributes.map(({ key }) => key)])];
  const toggle = (name: string) =>
    onChange(attributes.some(({ key }) => key === name) ? attributes.filter(({ key }) => key !== name) : [...attributes, { key: name, value: "" }]);
  const add = () => {
    const [key = "", ...rest] = text.split(":");
    const name = names.find((each) => sameWords(each, key)) ?? key.trim();
    if (!name) return;
    onChange([...attributes.filter((each) => each.key !== name), { key: name, value: rest.join(":").trim() }]);
    setText("");
  };
  return (
    <fieldset className="attribute-editor">
      <legend>Edit Attributes</legend>
      <div className="chips">
        {names.map((name) => (
          <button key={name} type="button" className="chip" aria-pressed={attributes.some(({ key }) => key === name)} onClick={() => toggle(name)}>{name}</button>
        ))}
      </div>
      {attributes.map((attribute) => (
        <label key={attribute.key} className="attribute-value">
          {attribute.key}
          <input
            placeholder="Value, if there is one"
            maxLength={100}
            value={attribute.value}
            onChange={(event) => onChange(attributes.map((each) => (each === attribute ? { ...each, value: event.target.value } : each)))}
          />
        </label>
      ))}
      <div className="add-row">
        <input
          aria-label="New attribute"
          placeholder='New attribute, such as "sport routes" or "sport routes:26"'
          maxLength={200}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), add())}
        />
        <button type="button" className="button" onClick={add}>Add</button>
      </div>
    </fieldset>
  );
}
