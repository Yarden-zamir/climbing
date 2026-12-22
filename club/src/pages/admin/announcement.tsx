import { useState } from "react";
import { announce } from "../../site";
import { ask } from "../../ui/dialog";
import { Field, Form } from "../../ui/form";
import { toast } from "../../ui/toast";

export function Announcement() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const send = async () => {
    const text = `“${title.trim()}” goes to every device that wants system updates.`;
    if (!(await ask({ title: "Send this announcement?", text, yes: "Send" }))) return;
    await announce(title.trim(), body.trim());
    toast("The announcement is on its way", { tone: "success" });
    setTitle("");
    setBody("");
  };
  return (
    <section className="card">
      <h2>Send an announcement</h2>
      <Form submit="📢 Send" missing={title.trim() && body.trim() ? null : "Enter a title and a message"} onSubmit={send}>
        <Field label="Title" value={title} onChange={setTitle} maxLength={120} />
        <Field label="Message" value={body} onChange={setBody} maxLength={240} />
      </Form>
    </section>
  );
}
