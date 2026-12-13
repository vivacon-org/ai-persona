import { useEffect, useState } from "react";
import { api } from "../../../client/api";
import { useBusy, Panel } from "../../../client/components";
import type { TabProps } from "../../../client/App";

/** Her profile: name, look, style, voice, rules. Gemini reads it for every prompt and caption. */
export function PersonaPanel({ notify, active }: Pick<TabProps, "notify" | "active">) {
  const [saved, setSaved] = useState<{ text: string; name: string | null } | null>(null);
  const [text, setText] = useState("");
  const [busy, run] = useBusy();
  useEffect(() => {
    if (active && !saved) api<{ text: string; name: string | null }>("/api/persona").then((p) => { setSaved(p); setText(p.text); }).catch((e) => notify(e.message, "error"));
  }, [active]);
  const dirty = !!saved && text !== saved.text;
  const save = () => run("save", async () => {
    const p = await api<{ text: string; name: string | null }>("/api/persona", { method: "PUT", json: { text } });
    setSaved(p);
    setText(p.text);
    notify(p.name ? `Persona saved (${p.name})` : "Persona saved. Tip: add a line \"Name: …\" so prompts use her name.");
  }, (m) => notify(m, "error"));
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "persona.md" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Panel id="persona" title="Persona" keepExtra extra={<>
      {dirty && <span className="small error-text">not saved</span>}
      {saved?.name && <span className="badge published">{saved.name}</span>}
    </>}>
      <p className="muted small">Her name, look, style, voice and rules. Gemini reads this for every prompt and caption. Changes are used at once.</p>
      <textarea className="persona-text" rows={14} spellCheck={false} value={text} placeholder={"- Name: …\n- Age: …\n- Style: …\n- Voice: …"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); if (dirty) save(); } }} />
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
