import { useId } from "react";
import "./PopupFrequency.css";

const choices = [
  { id: "every_open", title: "Every app open", detail: "Show again when the customer reopens the app." },
  { id: "once", title: "Show once", detail: "After a tap or dismissal, hide on this device." },
];

export function frequencyLabel(value) {
  return choices[value === "every_open" ? 0 : 1].title;
}

export default function PopupFrequency({ value, disabled, onChange }) {
  const group = useId();
  return (
    <div className="popup-frequency" role="group" aria-labelledby={group}>
      <div id={group} className="popup-frequency__heading">How often to show</div>
      <div className="popup-frequency__options">
        {choices.map(({ id, title, detail }) => (
          <button
            key={id}
            type="button"
            aria-label={title}
            aria-pressed={id === (value === "every_open" ? value : "once")}
            onClick={() => onChange(id)}
            disabled={disabled}
          >
            <span aria-hidden="true" className="popup-frequency__dot" />
            <span><strong>{title}</strong><small>{detail}</small></span>
          </button>
        ))}
      </div>
    </div>
  );
}
