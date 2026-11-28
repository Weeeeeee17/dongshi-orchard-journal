import mount from "./app.mjs";

const parts = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
}).formatToParts(new Date());
const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
const today = `${date.year}-${date.month}-${date.day}`;

const weather = await fetch(new URL("./weather.json", import.meta.url))
  .then(response => response.ok ? response.json() : [])
  .catch(() => []);

mount({ parentElement: document, data: [today, weather, null] });
