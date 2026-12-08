import ImageUploadInput from "../../../Utils/Imageuploadinput";
import { FieldLabel, inputCls } from "../GraphicsLinkRow";
import { uid } from "../Constant";

const blankEntry = (id) => ({ id, name: "", nameDesignUrl: "", achievementDesignUrl: "" });
const initialEntries = [blankEntry("first")];
const designFields = [
  { key: "nameDesignUrl", label: "Name Design", folder: "name-design" },
  { key: "achievementDesignUrl", label: "Achievement Design", folder: "achievement-design" },
];

export function achievementUploadPending(form) {
  return form.SelectType === "Achievements_B" &&
    Boolean(form.achievementEntries?.some((entry) => entry.pendingUploads > 0));
}

export function templateWithSavedAchievements(form) {
  const { achievementEntries, ...fields } = form;
  if (fields.SelectType !== "Achievements_B" || !achievementEntries) return fields;
  const entries = achievementEntries
    .filter((entry) => entry.name.trim() || entry.nameDesignUrl || entry.achievementDesignUrl)
    .map(({ id, name, nameDesignUrl, achievementDesignUrl }) => ({
      id, name: name.trim(), nameDesignUrl, achievementDesignUrl,
    }));
  return { ...fields, achievementEntries: entries };
}

export default function AchievementEntries({ entries = initialEntries, setForm, templateId }) {
  function updateEntries(transform) {
    setForm((previous) => ({
      ...previous,
      achievementEntries: transform(previous.achievementEntries ?? initialEntries),
    }));
  }

  function updateEntry(id, transform) {
    updateEntries((rows) => rows.map((row) => row.id === id ? transform(row) : row));
  }

  function addEntry() {
    const entry = blankEntry(uid());
    updateEntries((rows) => [...rows, entry]);
  }

  return (
    <section className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5 space-y-4">
      <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Achievement Entries</h2>
      {entries.map((entry, index) => (
        <fieldset key={entry.id} className="min-w-0 space-y-3 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
          <legend className="px-1 text-sm font-medium">Achievement {index + 1}</legend>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name of Achievement</span>
            <input className={inputCls} type="text" value={entry.name}
              onChange={(event) => {
                const name = event.target.value;
                updateEntry(entry.id, (row) => ({ ...row, name }));
              }} />
          </label>
          {designFields.map(({ key, label, folder }) => (
            <div key={key} className="space-y-1.5">
              <FieldLabel>{label}</FieldLabel>
              <ImageUploadInput value={entry[key]} provider="r2"
                placeholder={`Paste URL or upload ${label.toLowerCase()}`}
                storagePath={`templates/${templateId}/achievements/${entry.id}/${folder}`}
                onChange={(url) => updateEntry(entry.id, (row) => ({ ...row, [key]: url }))}
                onUploadStateChange={(busy) => updateEntry(entry.id, (row) => ({
                  ...row, pendingUploads: (row.pendingUploads || 0) + (busy ? 1 : -1),
                }))} />
            </div>
          ))}
          <button type="button" className="text-sm text-red-600" aria-label={`Delete achievement ${index + 1}`}
            onClick={() => updateEntries((rows) => rows.filter((row) => row.id !== entry.id))}>
            Delete achievement
          </button>
        </fieldset>
      ))}
      <button type="button" className="text-sm font-semibold text-violet-600" onClick={addEntry}>
        + Add achievement
      </button>
    </section>
  );
}
