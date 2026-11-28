const parts = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
}).formatToParts(new Date());
const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
const today = `${date.year}-${date.month}-${date.day}`;

const version = new URL(import.meta.url).search;
function asset(name) {
  const url = new URL(name, import.meta.url);
  url.search = version;
  return url;
}

const [{ default: mount }, weather] = await Promise.all([
  import(asset("./app.mjs").href),
  fetch(asset("./weather.json")).then(response => response.ok ? response.json() : []).catch(() => []),
]);
const messages = JSON.parse(document.getElementById("orchard-messages").textContent);
const share = {
  url: document.querySelector('link[rel="canonical"]').href,
  qr: asset("./share-qr.png").href,
};

mount({ parentElement: document, data: [today, weather, null, messages, share] });
