const DAY = 86400000,
  offset = 19800000;
export const dateKey = (ms) => new Date(ms + offset).toISOString().slice(0, 10);
export const start = (day) => Date.parse(day + "T00:00:00+05:30");
export function range(mode, now, from, to) {
  const today = start(dateKey(now)),
    ym = dateKey(now).slice(0, 7),
    first = start(ym + "-01");
  const end = today + DAY;
  if (mode === "month") return [first, end];
  if (mode === "past")
    return [start(dateKey(first - DAY).slice(0, 7) + "-01"), first];
  if (mode === "custom" && start(from) <= start(to) && start(to) <= today)
    return [start(from), start(to) + DAY];
  return [
    end - ({ 7: 7, 30: 30, yesterday: 2 }[mode] || 1) * DAY,
    mode === "yesterday" ? today : end,
  ];
}
export function prior([a, b], mode) {
  if (mode === "past" || mode === "month") {
    const prev = start(dateKey(a - DAY).slice(0, 7) + "-01");
    return [prev, mode === "past" ? a : Math.min(a, prev + b - a)];
  }
  return [a - (b - a), a];
}
