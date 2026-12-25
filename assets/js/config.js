/*
 * ==========================================================
 *  INSTELLINGEN VAN DE WEBSITE
 *  Pas hier gegevens, prijzen en bezette data aan.
 *  Na een push naar GitHub zet Plesk de wijziging live.
 * ==========================================================
 */
window.SITE_CONFIG = {
  email: "info@myholidayhome.nl",
  location: "Nederland",

  maxGuests: 6,
  bedrooms: 3,
  bathrooms: 2,
  size: 110,          // m²
  checkIn: "15:00",
  checkOut: "10:00",
  minNights: 2,

  cleaningFee: 85,    // eenmalig per verblijf
  touristTaxPerPersonPerNight: 2.5,

  // Seizoenen: prijs per nacht. Data in formaat MM-DD (geldt elk jaar).
  // De eerste periode die past wordt gebruikt; anders geldt "Laagseizoen".
  seasons: [
    { name: "Hoogseizoen", from: "07-01", to: "08-31", pricePerNight: 165, minNights: 5 },
    { name: "Middenseizoen", from: "04-01", to: "06-30", pricePerNight: 135, minNights: 3 },
    { name: "Middenseizoen", from: "09-01", to: "10-31", pricePerNight: 135, minNights: 3 },
    { name: "Feestdagen", from: "12-20", to: "12-31", pricePerNight: 150, minNights: 4 }
  ],
  defaultSeason: { name: "Laagseizoen", pricePerNight: 110, minNights: 2 },

  // Bezette periodes (aankomst t/m vertrekdag, formaat JJJJ-MM-DD).
  // De vertrekdag is weer vrij als aankomstdag voor de volgende gast.
  booked: [
    { from: "2027-01-02", to: "2027-01-06" },
    { from: "2027-02-12", to: "2027-02-19" },
    { from: "2027-04-16", to: "2027-04-21" }
  ],

  // Eigen foto's: zet bestanden in assets/img/ en vul het pad in,
  // bijv. living: "assets/img/woonkamer.jpg". Leeg = illustratie.
  photos: {
    living: "",
    exterior: "",
    kitchen: "",
    bedroom: "",
    garden: "",
    bath: "",
    area: ""
  }
};
