import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useBusy, Panel } from "@/shared/components/components";
import type { TabProps } from "@/shared/types/tab";

/** Her profile: name, look, style, voice, rules. Gemini reads it for every prompt and caption. */
export function PersonaPanel({ notify, active }: Pick<TabProps, "notify" | "active">) {
  const [saved, setSaved] = useState<{ text: string; name: string | null } | null>(null);
  const [text, setText] = useState("");
  const [busy, run] = useBusy();
  useEffect(() => {
    if (active && !saved) api<{ text: string; name: string | null }>("/api/persona").then((persona) => { setSaved(persona); setText(persona.text); }).catch((error) => notify(error.message, "error"));
  }, [active]);
  const dirty = !!saved && text !== saved.text;
  const save = () => run("save", async () => {
    const persona = await api<{ text: string; name: string | null }>("/api/persona", { method: "PUT", json: { text } });
    setSaved(persona);
    setText(persona.text);
    notify(persona.name ? `Persona saved (${persona.name})` : "Persona saved. Tip: add a line \"Name: …\" so prompts use her name.");
  }, (message) => notify(message, "error"));
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "persona.md" });
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Panel id="persona" title="Persona" keepExtra extra={<>
      {dirty && <span className="small error-text">not saved</span>}
      {saved?.name && <span className="badge published">{saved.name}</span>}
    </>}>
      <p className="muted small">Her name, look, style, voice and rules. Gemini reads this for every prompt and caption. Changes are used at once.</p>
      <textarea className="persona-text" rows={14} spellCheck={false} value={text} placeholder={"- Name: …\n- Age: …\n- Style: …\n- Voice: …"}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "s") { event.preventDefault(); if (dirty) save(); } }} />
      <div className="row">
        <span className="small muted">{text.length.toLocaleString()} / 20,000 characters{dirty ? " · not saved" : ""}</span>
        <span className="grow" />
        <button type="button" disabled={!text} onClick={download}>Download .md</button>
        <button type="button" disabled={!dirty || !!busy} onClick={() => setText(saved!.text)}>Undo changes</button>
        <button className="primary" disabled={!dirty || !!busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </Panel>
  );
}
