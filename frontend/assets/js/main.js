(function () {
  "use strict";

  var MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  var DAYS = ["ma", "di", "wo", "do", "vr", "za", "zo"];
  var euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  // Whole euros without decimals, other amounts with cents.
  function euroShort(n) { return n % 1 ? euro.format(n) : euro.format(n).replace(/,00$/, ""); }

  /* ---------- date helpers ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var r = new Date(d); r.setDate(r.getDate() + n); return r; }
  function today() { var t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); }
  function nice(d) { return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); }

  /* ---------- backend ---------- */
  function api(method, path, body) {
    return fetch(window.API_URL + path, {
      method: method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    }).catch(function () {
      throw new Error("Er is geen verbinding met de server. Probeer het later opnieuw.");
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || "Er ging iets mis. Probeer het later opnieuw.");
        return data;
      });
    });
  }

  /* ---------- parts that work without the backend ---------- */
  var minDate = iso(today());
  document.querySelectorAll('input[type="date"]').forEach(function (i) { i.min = minDate; });
  document.getElementById("year").textContent = new Date().getFullYear();

  /* ---------- photos ---------- */
  Object.keys(window.PHOTOS).forEach(function (key) {
    var src = window.PHOTOS[key];
    if (!src) return;
    document.querySelectorAll(".ph-" + key).forEach(function (el) {
      el.style.backgroundImage = 'url("' + src + '")';
      el.classList.add("has-img");
    });
  });

  /* ---------- lightbox ---------- */
  var lb = document.getElementById("lightbox");
  var lbPhoto = lb.querySelector(".lb-photo");
  document.querySelectorAll(".gallery .photo").forEach(function (p) {
    p.addEventListener("click", function () {
      lbPhoto.className = p.className + " lb-photo";
      lbPhoto.style.backgroundImage = p.style.backgroundImage;
      lbPhoto.innerHTML = '<span class="photo-label">' + p.dataset.caption + "</span>";
      lb.hidden = false;
    });
  });
  function closeLb() { lb.hidden = true; }
  lb.addEventListener("click", function (e) { if (e.target === lb || e.target.classList.contains("lb-close")) closeLb(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeLb(); });

  /* ---------- mobile nav ---------- */
  var toggle = document.querySelector(".nav-toggle");
  var links = document.querySelector(".nav-links");
  toggle.addEventListener("click", function () {
    var open = links.classList.toggle("open");
    toggle.setAttribute("aria-expanded", open);
  });
  links.addEventListener("click", function (e) {
    if (e.target.tagName === "A") { links.classList.remove("open"); toggle.setAttribute("aria-expanded", false); }
  });

  /* ---------- header shadow ---------- */
  var header = document.querySelector(".site-header");
  window.addEventListener("scroll", function () { header.classList.toggle("scrolled", window.scrollY > 20); }, { passive: true });

  /* ---------- everything based on prices and availability ---------- */
  function start(C) {
    C.minNights = C.defaultSeason.minNights;
    if (C.test) document.body.insertAdjacentHTML("afterbegin", '<div class="test-banner">TESTOMGEVING – aanvragen zijn niet echt</div>');

    function seasonFor(d) {
      var md = pad(d.getMonth() + 1) + "-" + pad(d.getDate());
      for (var i = 0; i < C.seasons.length; i++) {
        var s = C.seasons[i];
        var inside = s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to;
        if (inside) return s;
      }
      return C.defaultSeason;
    }

    function isBooked(d) {
      var s = iso(d);
      return C.booked.some(function (b) { return s >= b.from && s < b.to; });
    }

    function rangeFree(a, b) {
      for (var d = new Date(a); d < b; d = addDays(d, 1)) if (isBooked(d)) return false;
      return true;
    }

    /* ---------- quote ---------- */
    function quote(arrival, departure, guests) {
      var nights = Math.round((departure - arrival) / 864e5);
      if (nights <= 0) return { error: "De vertrekdatum moet na de aankomstdatum liggen." };
      if (arrival < today()) return { error: "De aankomstdatum ligt in het verleden." };
      var min = seasonFor(arrival).minNights;
      if (nights < min) return { error: "In deze periode verblijf je minimaal " + min + " nachten." };
      if (!rangeFree(arrival, departure)) return { error: "Helaas, het huis is in (een deel van) deze periode al bezet." };

      var stay = 0;
      for (var d = new Date(arrival); d < departure; d = addDays(d, 1)) stay += seasonFor(d).pricePerNight;
      var tax = C.touristTax * guests * nights;
      return { nights: nights, stay: stay, cleaning: C.cleaningFee, tax: tax, total: stay + C.cleaningFee + tax };
    }

    function quoteHtml(q, arrival, departure, guests) {
      if (q.error) return '<p class="error">' + q.error + "</p>";
      return (
        "<h3>" + nice(arrival) + " – " + nice(departure) + "</h3>" +
        "<dl>" +
        "<dt>" + q.nights + " nachten</dt><dd>" + euro.format(q.stay) + "</dd>" +
        "<dt>Schoonmaakkosten</dt><dd>" + euro.format(q.cleaning) + "</dd>" +
        "<dt>Toeristenbelasting (" + guests + " pers.)</dt><dd>" + euro.format(q.tax) + "</dd>" +
        '<dt class="total">Totaal</dt><dd class="total">' + euro.format(q.total) + "</dd>" +
        "</dl>" +
        '<a href="#contact" class="btn">Deze periode aanvragen</a>'
      );
    }

    /* ---------- fill config values ---------- */
    document.querySelectorAll("[data-config]").forEach(function (el) {
      var v = C[el.getAttribute("data-config")];
      if (v !== undefined) el.textContent = v;
    });
    document.querySelectorAll("[data-config-email]").forEach(function (el) {
      el.hidden = !C.email;
      el.querySelector("a").href = "mailto:" + C.email;
    });
    document.querySelectorAll('select[name="guests"]').forEach(function (sel) {
      for (var i = 1; i <= C.maxGuests; i++) {
        var o = document.createElement("option");
        o.value = i; o.textContent = i + (i === 1 ? " gast" : " gasten");
        if (i === 2) o.defaultSelected = true;
        sel.appendChild(o);
      }
    });

    /* ---------- price cards ---------- */
    var seen = {};
    var cards = [C.defaultSeason].concat(C.seasons).filter(function (s) {
      if (seen[s.name]) return false;
      seen[s.name] = true; return true;
    });
    cards.sort(function (a, b) { return a.pricePerNight - b.pricePerNight; });
    var periods = function (name) {
      return C.seasons.filter(function (s) { return s.name === name; }).map(function (s) {
        var f = s.from.split("-"), t = s.to.split("-");
        return +f[1] + " " + MONTHS[+f[0] - 1].slice(0, 3) + " – " + +t[1] + " " + MONTHS[+t[0] - 1].slice(0, 3);
      }).join("<br>") || "Overige periodes";
    };
    document.getElementById("priceCards").innerHTML = cards.map(function (s, i) {
      return '<article class="price-card' + (i === cards.length - 1 ? " featured" : "") + '">' +
        "<h3>" + esc(s.name) + "</h3>" +
        '<p class="period">' + periods(s.name) + "</p>" +
        '<p class="amount">' + euroShort(s.pricePerNight) + "<small>/nacht</small></p>" +
        "<p>Minimaal " + s.minNights + " nachten</p>" +
        "</article>";
    }).join("");
    document.getElementById("priceNote").textContent =
      "Schoonmaakkosten " + euro.format(C.cleaningFee) + " per verblijf · toeristenbelasting " +
      euro.format(C.touristTax) + " p.p.p.n. · linnengoed en handdoeken inbegrepen.";

    /* ---------- calendar ---------- */
    var calEl = document.getElementById("calendar");
    var summaryEl = document.getElementById("summary");
    var view = new Date(today().getFullYear(), today().getMonth(), 1);
    var sel = { a: null, b: null };

    function renderMonth(first) {
      var html = '<div class="month"><h3>' + MONTHS[first.getMonth()] + " " + first.getFullYear() + "</h3><div class=\"grid\">";
      DAYS.forEach(function (d) { html += '<span class="dow">' + d + "</span>"; });
      var offset = (first.getDay() + 6) % 7;
      for (var i = 0; i < offset; i++) html += "<span></span>";
      var t = today();
      for (var d = new Date(first); d.getMonth() === first.getMonth(); d = addDays(d, 1)) {
        var cls = ["day"], s = iso(d);
        var past = d < t;
        if (past) cls.push("past");
        else if (isBooked(d)) cls.push("booked");
        if (sel.a && s === iso(sel.a)) cls.push("sel", "sel-start");
        if (sel.b && s === iso(sel.b)) cls.push("sel", "sel-end");
        if (sel.a && sel.b && d > sel.a && d < sel.b) cls.push("in-range");
        html += '<button type="button" class="' + cls.join(" ") + '" data-date="' + s + '"' +
          (past ? " disabled" : "") + ">" + d.getDate() + "</button>";
      }
      return html + "</div></div>";
    }

    function renderCalendar() {
      calEl.innerHTML = renderMonth(view) + renderMonth(new Date(view.getFullYear(), view.getMonth() + 1, 1));
      document.getElementById("calPrev").disabled = view <= new Date(today().getFullYear(), today().getMonth(), 1);
    }

    function showSummary() {
      if (!sel.a || !sel.b) {
        summaryEl.hidden = !sel.a;
        if (sel.a) summaryEl.innerHTML = "<p>Aankomst: <strong>" + nice(sel.a) + "</strong>. Kies nu je vertrekdatum.</p>";
        return;
      }
      var guests = +document.querySelector('#bookingForm select[name="guests"]').value;
      summaryEl.hidden = false;
      summaryEl.innerHTML = quoteHtml(quote(sel.a, sel.b, guests), sel.a, sel.b, guests);
      var f = document.getElementById("bookingForm");
      f.arrival.value = iso(sel.a);
      f.departure.value = iso(sel.b);
      updateFormTotal();
    }

    calEl.addEventListener("click", function (e) {
      var btn = e.target.closest(".day");
      if (!btn || btn.disabled) return;
      var d = parse(btn.dataset.date);
      if (!sel.a || sel.b || d <= sel.a) {
        if (isBooked(d)) return;
        sel = { a: d, b: null };
      } else {
        sel.b = d;
      }
      renderCalendar();
      showSummary();
    });

    document.getElementById("calPrev").addEventListener("click", function () {
      view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderCalendar();
    });
    document.getElementById("calNext").addEventListener("click", function () {
      view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderCalendar();
    });
    renderCalendar();

    /* ---------- quick book (hero) ---------- */
    document.getElementById("quickBook").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      sel = { a: parse(f.arrival.value), b: parse(f.departure.value) };
      view = new Date(sel.a.getFullYear(), sel.a.getMonth(), 1);
      document.querySelector('#bookingForm select[name="guests"]').value = f.guests.value;
      renderCalendar();
      showSummary();
      document.getElementById("beschikbaarheid").scrollIntoView({ behavior: "smooth" });
    });

    /* ---------- booking form ---------- */
    var form = document.getElementById("bookingForm");
    var totalEl = document.getElementById("formTotal");
    var msgEl = document.getElementById("formMsg");

    function formQuote() {
      if (!form.arrival.value || !form.departure.value) return null;
      return quote(parse(form.arrival.value), parse(form.departure.value), +form.guests.value);
    }
    function updateFormTotal() {
      var q = formQuote();
      totalEl.textContent = !q ? "" : q.error ? q.error : "Indicatie: " + q.nights + " nachten, totaal " + euro.format(q.total);
      totalEl.classList.toggle("error", !!(q && q.error));
    }
    ["arrival", "departure", "guests"].forEach(function (n) { form[n].addEventListener("change", updateFormTotal); });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = formQuote();
      if (q && q.error) { msgEl.textContent = q.error; return; }
      var button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      msgEl.textContent = "Je aanvraag wordt verstuurd…";
      api("POST", "/v1/bookings", {
        name: form.name.value, email: form.email.value, phone: form.phone.value, message: form.message.value,
        arrival: form.arrival.value, departure: form.departure.value, guests: +form.guests.value, website: form.website.value
      }).then(function (r) {
        form.reset();
        updateFormTotal();
        msgEl.textContent = "Bedankt! Je aanvraag is ontvangen. Je referentie is " + r.reference + ".";
      }).catch(function (err) {
        msgEl.textContent = err.message;
      }).then(function () { button.disabled = false; });
    });
  }

  // Keeps the forms from being sent before the prices are known.
  document.querySelectorAll("form").forEach(function (f) { f.addEventListener("submit", function (e) { e.preventDefault(); }); });
  api("GET", "/v1/site").then(start).catch(function (err) {
    console.error(err);
    var text = "Prijzen en beschikbaarheid zijn nu niet te laden. Probeer het later opnieuw.";
    document.getElementById("priceNote").textContent = text;
    document.getElementById("calendar").textContent = text;
    document.getElementById("formMsg").textContent = text;
    document.querySelectorAll('form button, .cal-nav').forEach(function (b) { b.disabled = true; });
  });
})();
