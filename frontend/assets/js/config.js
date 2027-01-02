/*
 * Prijzen, bezette periodes en gegevens van het huis staan in de database.
 * Je past ze aan op de beheerpagina, niet hier.
 */

// example.nl -> api.example.nl, en name.example.nl (testsite) -> api-name.example.nl
window.API_URL = (function () {
  var host = location.hostname.replace(/^www\./, "");
  if (host === "localhost") return "http://localhost:8102";
  return "https://" + (host.split(".").length > 2 ? "api-" : "api.") + host;
})();

// Eigen foto's: zet bestanden in assets/img/ en vul het pad in,
// bijv. living: "assets/img/woonkamer.jpg". Leeg = illustratie.
window.PHOTOS = {
  living: "",
  exterior: "",
  kitchen: "",
  bedroom: "",
  garden: "",
  bath: "",
  area: ""
};
