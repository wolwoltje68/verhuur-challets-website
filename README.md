# My Holiday Home

Statische website (HTML/CSS/JS) voor de verhuur van een vakantiehuis, gehost op Cloud86 (Plesk) via Git-deployment.

## Aanpassen

Bijna alles staat in [`assets/js/config.js`](assets/js/config.js):

- **Contact**: e-mailadres en locatie
- **Het huis**: aantal gasten, slaapkamers, badkamers, m², in-/uitchecktijden
- **Prijzen**: seizoenen met prijs per nacht en minimum aantal nachten, schoonmaakkosten, toeristenbelasting
- **Bezette periodes**: lijst `booked` — de kalender en prijsberekening houden hier rekening mee
- **Foto's**: zet foto's in `assets/img/` en vul het pad in bij `photos`

Teksten (beschrijving, faciliteiten, FAQ) staan in [`index.html`](index.html).

## Reserveringen

Het formulier opent het e-mailprogramma van de bezoeker met een ingevulde aanvraag (inclusief prijsindicatie) gericht aan het e-mailadres uit `config.js`.

## Live zetten

Push naar de `main` branch op GitHub. Een webhook op GitHub laat Plesk de wijziging direct ophalen en publiceren in `/httpdocs`.
Gebeurt dat niet, klik dan in Plesk bij *Git* op **Nu pull uitvoeren**.
