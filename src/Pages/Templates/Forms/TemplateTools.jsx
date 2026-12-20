import { useCallback, useRef, useState } from "react";
import { CirclePlus } from "@gravity-ui/icons";

export function useGraphicsEditor(setForm) {
  const ref = useRef(null);
  const [pending, setPending] = useState(0);
  const track = useCallback(started => setPending(count => Math.max(0, count + (started ? 1 : -1))), []);
  const change = useCallback(update => setForm(current => ({
    ...current, GraphicsLink: update(current.GraphicsLink)
  })), [setForm]);
  return { ref, pending, track, change };
}

export function TemplateTools({editor, count, disabled, error, saving, editing}) {
  return <div className="gl-tools">
    <div>
      <button type="button" onClick={e=>e.currentTarget.closest("form").scrollIntoView({block:"start"})}>Details</button>
      <button type="button" onClick={()=>editor.ref.current?.show()}>Graphics ({count})</button>
      <button type="button" className="gl-add" aria-label="Add a graphics link" disabled={disabled} onClick={()=>editor.ref.current?.add()}><CirclePlus width={16}/>Add link</button>
      <button type="submit" className="gl-save" disabled={disabled}>{saving ? "Saving…" : editor.pending ? "Uploading…" : editing ? "Save changes" : "Save template"}</button>
      {editing && <button type="submit" name="afterSave" value="notify" className="gl-review" disabled={disabled}>Save &amp; notify</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
