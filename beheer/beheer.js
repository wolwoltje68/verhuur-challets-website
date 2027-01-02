(function () {
  "use strict";

  // beheer.example.nl -> api.example.nl, and beheer-name.example.nl -> api-name.example.nl
  const API = location.hostname === "localhost" ? "http://localhost:8102" : "https://" + location.hostname.replace(/^beheer/, "api");
  const $ = (id) => document.getElementById(id);
  const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
  const TABS = ["bookings", "blocks", "settings"];
  const ACTIONS = { nieuw: ["bevestigd", "afgewezen"], bevestigd: ["geannuleerd"], afgewezen: ["nieuw"], geannuleerd: ["nieuw"] };
  const LABELS = { bevestigd: "Bevestigen", afgewezen: "Afwijzen", geannuleerd: "Annuleren", nieuw: "Terugzetten naar nieuw" };

  /* Builds elements with textContent, so text from visitors is never run as HTML. */
  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null));
    return node;
  }
  function date(value) {
    return new Date(value + "T12:00:00").toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
  }
  function say(text, error) {
    $("message").textContent = text;
    $("message").className = error ? "error" : "";
    $("message").hidden = !text;
  }

  async function api(method, path, body) {
    let res;
    try {
      res = await fetch(API + "/v1/admin/" + path, {
        method,
        credentials: "include",
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error("Er is geen verbinding met de backend.");
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== "login") showOnly("login");
    if (!res.ok) throw new Error(data.error || "Er ging iets mis.");
    return data;
  }

  /* Runs an action once at a time and shows its error, if any. */
  async function act(button, work) {
    if (button) button.disabled = true;
    say("");
    try { await work(); } catch (e) { say(e.message, true); } finally { if (button) button.disabled = false; }
  }
  function onSubmit(id, work) {
    $(id).addEventListener("submit", (e) => {
      e.preventDefault();
      act(e.submitter, () => work(e.target));
    });
  }

  function showOnly(id) {
    ["login", "setup", ...TABS].forEach((name) => { $(name).hidden = name !== id; });
    $("nav").hidden = !TABS.includes(id);
    document.querySelectorAll("[data-tab]").forEach((b) => {
      if (b.dataset.tab === id) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
  }
  async function open(tab) {
    await { bookings: loadBookings, blocks: loadBlocks, settings: loadSettings }[tab]();
    showOnly(tab);
  }

  /* ---------- bookings ---------- */
  async function loadBookings() {
    const list = await api("GET", "bookings");
    $("bookingList").replaceChildren(...(list.length ? list.map(bookingCard) : [el("p", { textContent: "Er zijn nog geen aanvragen." })]));
  }
  function bookingCard(b) {
    const mail = el("a", { href: "mailto:" + encodeURIComponent(b.email) + "?subject=" + encodeURIComponent("Je aanvraag " + b.reference), textContent: b.email });
    const buttons = ACTIONS[b.status].map((status) => el("button", {
      type: "button",
      textContent: LABELS[status],
      className: status === "bevestigd" ? "primary" : "",
      onclick: (e) => act(e.target, async () => {
        await api("PATCH", "bookings/" + b.id, { status });
        await loadBookings();
        say(b.reference + " is nu " + status + ". De gast krijgt hierover geen automatische mail.");
      }),
    }));
    buttons.push(el("button", {
      type: "button",
      textContent: "Verwijderen",
      className: "danger",
      onclick: (e) => {
        if (!confirm("Aanvraag " + b.reference + " van " + b.name + " definitief verwijderen?")) return;
        act(e.target, async () => { await api("DELETE", "bookings/" + b.id); await loadBookings(); });
      },
    }));
    return el("article", { className: "card item" },
      el("h3", {}, date(b.arrival) + " – " + date(b.departure), el("span", { className: "tag " + b.status, textContent: b.status })),
      el("p", {}, b.name + " · ", mail, b.phone ? " · " + b.phone : ""),
      el("p", { textContent: b.nights + " nachten, " + b.guests + (b.guests === 1 ? " gast" : " gasten") + ", totaal " + euro.format(b.total_cents / 100) }),
      b.message ? el("p", { className: "message", textContent: b.message }) : null,
      el("p", { className: "meta", textContent: b.reference + " · ontvangen " + b.created_at.slice(0, 16) + (b.notified ? "" : " · geen meldingsmail verstuurd") }),
      el("div", { className: "actions" }, ...buttons));
  }

  /* ---------- blocked periods ---------- */
  async function loadBlocks() {
    const list = await api("GET", "blocks");
    $("blockList").replaceChildren(...(list.length ? list.map((b) => el("article", { className: "card item" },
      el("h3", { textContent: date(b.from) + " – " + date(b.to) }),
      b.note ? el("p", { textContent: b.note }) : null,
      el("div", { className: "actions" }, el("button", {
        type: "button",
        className: "danger",
        textContent: "Vrijgeven",
        onclick: (e) => act(e.target, async () => { await api("DELETE", "blocks/" + b.id); await loadBlocks(); }),
      })))) : [el("p", { textContent: "Er zijn geen geblokkeerde periodes." })]));
  }
  onSubmit("blockForm", async (f) => {
    await api("POST", "blocks", { from: f.from.value, to: f.to.value, note: f.note.value });
    f.reset();
    await loadBlocks();
    say("De periode is geblokkeerd.");
  });

  /* ---------- settings ---------- */
  function seasonRow(season, rest) {
    const field = (label, props) => el("label", {}, label, el("input", { required: true, ...props }));
    // Stored as MM-DD, shown as DD-MM.
    const day = (name, value) => field(name === "from" ? "Van (dd-mm)" : "Tot en met (dd-mm)", { name, pattern: "\\d{1,2}-\\d{1,2}", value: value.split("-").reverse().join("-") });
    const row = el("div", { className: "season" },
      field("Naam", { name: "name", maxLength: 40, value: season.name }),
      ...(rest ? [el("span", { className: "rest", textContent: "Alle overige dagen" })] : [day("from", season.from), day("to", season.to)]),
      field("Per nacht (€)", { name: "pricePerNight", type: "number", min: 1, max: 10000, step: "0.01", value: season.pricePerNight }),
      field("Min. nachten", { name: "minNights", type: "number", min: 1, max: 60, value: season.minNights }),
      rest ? null : el("button", { type: "button", className: "danger", textContent: "Weg", onclick: () => row.remove() }));
    return row;
  }
  function readSeason(row) {
    const value = (name) => row.querySelector('[name="' + name + '"]')?.value;
    const day = (name) => value(name)?.split("-").map((p) => p.padStart(2, "0")).reverse().join("-");
    return { name: value("name"), from: day("from"), to: day("to"), pricePerNight: +value("pricePerNight"), minNights: +value("minNights") };
  }
  const fields = () => [...$("settings").querySelectorAll("input")].filter((i) => !i.closest("#seasons"));

  async function loadSettings() {
    const s = await api("GET", "settings");
    fields().forEach((i) => { i.value = s[i.name]; });
    $("seasons").replaceChildren(...s.seasons.map((x) => seasonRow(x, false)), seasonRow(s.defaultSeason, true));
  }
  $("addSeason").addEventListener("click", () => {
    $("seasons").lastElementChild.before(seasonRow({ name: "", from: "", to: "", pricePerNight: "", minNights: 2 }, false));
  });
  onSubmit("settings", async () => {
    const body = Object.fromEntries(fields().map((i) => [i.name, i.type === "number" ? +i.value : i.value]));
    const rows = [...$("seasons").children].map(readSeason);
    body.defaultSeason = rows.pop();
    body.seasons = rows;
    await api("PUT", "settings", body);
    say("De instellingen zijn opgeslagen en staan direct op de website.");
  });

  /* ---------- session ---------- */
  const signIn = (path) => async (f) => {
    await api("POST", path, Object.fromEntries(new FormData(f)));
    f.reset();
    await open("bookings");
  };
  onSubmit("login", signIn("login"));
  onSubmit("setup", signIn("setup"));
  $("logout").addEventListener("click", (e) => act(e.target, async () => { await api("POST", "logout", {}); showOnly("login"); }));
  document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => act(b, () => open(b.dataset.tab))));

  act(null, async () => {
    const status = await api("GET", "status");
    $("testBanner").hidden = !status.test;
    if (status.needsSetup) showOnly("setup"); else if (status.email) await open("bookings"); else showOnly("login");
  });
})();
