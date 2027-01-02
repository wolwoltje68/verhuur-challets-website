// Controleert de backend van begin tot eind. Alleen tegen een lege lokale database:
//   docker compose -f dev/docker-compose.yml down -v
//   docker compose -f dev/docker-compose.yml up -d --build
//   node dev/test.mjs
import assert from "node:assert/strict";

const API = "http://localhost:8102", SITE = "http://localhost:8101", ADMIN = "http://localhost:8103";
const KEY = "alleen-lokaal-sleutel", LOGIN = { email: "beheer@example.com", password: "lokaal-testwachtwoord" };
let cookie = "";

async function call(method, path, body, { origin = ADMIN, auth = true, type = "application/json" } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(origin && { Origin: origin }), ...(body && { "Content-Type": type }), ...(auth && cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}
const year = new Date().getFullYear() + 1;
const book = (arrival, departure, extra = {}) => call("POST", "/v1/bookings",
  { name: "Test Gast", email: "gast@example.com", phone: "", message: "<b>hoi</b> é", guests: 4, website: "", arrival, departure, ...extra }, { origin: SITE, auth: false });
async function check(name, work) { await work(); console.log("ok  " + name); }

for (let i = 0; i < 30; i++) { try { if ((await call("GET", "/v1/site")).status === 200) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

await check("publieke gegevens, zonder persoonsgegevens", async () => {
  const r = await call("GET", "/v1/site", null, { origin: SITE });
  assert.equal(r.status, 200);
  assert.equal(r.body.booked.length, 2);
  assert.deepEqual(Object.keys(r.body.booked[0]), ["from", "to"]);
  assert.ok(!("notifyEmail" in r.body));
  assert.equal(r.headers.get("access-control-allow-origin"), SITE);
  assert.equal(r.headers.get("access-control-allow-credentials"), null);
});
await check("andere websites krijgen geen toegang", async () => {
  assert.equal((await call("GET", "/v1/site", null, { origin: "https://evil.example" })).headers.get("access-control-allow-origin"), null);
  assert.equal((await call("POST", "/v1/admin/login", LOGIN, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call("POST", "/v1/admin/login", LOGIN, { origin: SITE })).status, 403);
  assert.equal((await call("POST", "/v1/admin/login", LOGIN, { origin: null })).status, 403);
  assert.equal((await call("POST", "/v1/admin/login", LOGIN, { type: "text/plain" })).status, 415);
});
await check("beheer is dicht zonder login", async () => {
  for (const [m, p] of [["GET", "bookings"], ["GET", "blocks"], ["GET", "settings"], ["PUT", "settings"], ["DELETE", "bookings/0123456789abcdef"]])
    assert.equal((await call(m, "/v1/admin/" + p)).status, 401, p);
});
await check("beheerder aanmaken kan alleen met de sleutel, en maar een keer", async () => {
  assert.equal((await call("GET", "/v1/admin/status")).body.needsSetup, true);
  assert.equal((await call("POST", "/v1/admin/setup", { ...LOGIN, key: "fout" })).status, 403);
  assert.equal((await call("POST", "/v1/admin/setup", { ...LOGIN, password: "kort", key: KEY })).status, 422);
  const r = await call("POST", "/v1/admin/setup", { ...LOGIN, key: KEY });
  assert.equal(r.status, 200);
  const set = r.headers.get("set-cookie");
  for (const flag of ["__Host-verhuur=", "secure", "HttpOnly", "SameSite=Strict"]) assert.ok(set.includes(flag), flag);
  assert.equal((await call("POST", "/v1/admin/setup", { ...LOGIN, key: KEY })).status, 409);
});
await check("inloggen en uitloggen", async () => {
  assert.equal((await call("POST", "/v1/admin/login", { ...LOGIN, password: "fout" })).status, 401);
  const r = await call("POST", "/v1/admin/login", LOGIN);
  cookie = r.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("GET", "/v1/admin/status")).body.email, LOGIN.email);
  assert.equal((await call("POST", "/v1/admin/logout", {})).status, 200);
  assert.equal((await call("GET", "/v1/admin/bookings")).status, 401);
  cookie = (await call("POST", "/v1/admin/login", LOGIN)).headers.get("set-cookie").split(";")[0];
});

let id;
await check("aanvraag: prijs van de server, over een seizoensgrens", async () => {
  // 29-30 juni (2 x 135) + 1-3 juli (3 x 165) + 85 schoonmaak + 2,50 x 4 gasten x 5 nachten
  const r = await book(`${year}-06-29`, `${year}-07-04`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.totalCents, (270 + 495 + 85 + 50) * 100);
  const [b] = (await call("GET", "/v1/admin/bookings")).body;
  assert.equal(b.status, "nieuw");
  assert.equal(b.message, "<b>hoi</b> é");
  id = b.id;
});
await check("bevestigen blokkeert de periode; aansluitend boeken mag", async () => {
  assert.equal((await call("PATCH", "/v1/admin/bookings/" + id, { status: "bevestigd" })).status, 200);
  assert.ok((await call("GET", "/v1/site")).body.booked.some((p) => p.from === `${year}-06-29`));
  assert.equal((await book(`${year}-07-03`, `${year}-07-10`)).status, 409);
  assert.equal((await book(`${year}-07-04`, `${year}-07-10`)).status, 200);
  assert.equal((await call("POST", "/v1/admin/blocks", { from: `${year}-06-30`, to: `${year}-07-01`, note: "" })).status, 409);
});
await check("ongeldige aanvragen worden geweigerd", async () => {
  for (const [a, d, x] of [["2020-01-01", "2020-01-08"], [`${year}-02-30`, `${year}-03-05`], [`${year}-11-05`, `${year}-11-01`],
    [`${year}-08-01`, `${year}-08-03`], [`${year}-11-01`, `${year}-11-05`, { guests: 7 }], [`${year}-11-01`, `${year}-11-05`, { email: "fout" }]]) assert.equal((await book(a, d, x)).status, 422);
});
await check("te veel aanvragen achter elkaar worden geremd", async () => {
  for (let i = 0; i < 3; i++) assert.equal((await book(`${year}-11-01`, `${year}-11-05`)).status, 200);
  assert.equal((await book(`${year}-11-01`, `${year}-11-05`)).status, 429);
});
await check("onzichtbaar veld houdt bots tegen zonder iets op te slaan", async () => {
  const before = (await call("GET", "/v1/admin/bookings")).body.length;
  assert.equal((await book(`${year}-11-01`, `${year}-11-05`, { website: "spam" })).body.reference, "OK");
  assert.equal((await call("GET", "/v1/admin/bookings")).body.length, before);
});
await check("instellingen: opslaan, controleren en direct zichtbaar", async () => {
  const s = (await call("GET", "/v1/admin/settings")).body;
  assert.equal((await call("PUT", "/v1/admin/settings", { ...s, cleaningFee: -1 })).status, 422);
  assert.equal((await call("PUT", "/v1/admin/settings", { ...s, seasons: [{ ...s.seasons[0], from: "02-31" }] })).status, 422);
  assert.equal((await call("PUT", "/v1/admin/settings", { ...s, cleaningFee: 92.5 })).status, 200);
  assert.equal((await call("GET", "/v1/site")).body.cleaningFee, 92.5);
  await call("PUT", "/v1/admin/settings", s);
});
await check("blokkeren en vrijgeven", async () => {
  assert.equal((await call("POST", "/v1/admin/blocks", { from: `${year}-10-05`, to: `${year}-10-05`, note: "" })).status, 422);
  assert.equal((await call("POST", "/v1/admin/blocks", { from: `${year}-10-05`, to: `${year}-10-09`, note: "onderhoud" })).status, 200);
  const b = (await call("GET", "/v1/admin/blocks")).body.find((x) => x.note === "onderhoud");
  assert.equal((await call("DELETE", "/v1/admin/blocks/" + b.id)).status, 200);
});
await check("aanvraag verwijderen", async () => {
  await call("DELETE", "/v1/admin/bookings/" + id);
  assert.ok(!(await call("GET", "/v1/admin/bookings")).body.some((b) => b.id === id));
});
await check("wachtwoord raden wordt geremd", async () => {
  let status;
  for (let i = 0; i < 9; i++) status = (await call("POST", "/v1/admin/login", { ...LOGIN, password: "fout" })).status;
  assert.equal(status, 429);
});
console.log("Alles geslaagd");
