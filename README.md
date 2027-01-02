# My Holiday Home

Website, backend en beheerpagina voor de verhuur van een vakantiehuis, gehost op Cloud86 (Plesk).

| Map | Inhoud | Live adres |
|---|---|---|
| `frontend/` | Website (HTML/CSS/JS) | `myholidayhome.nl` |
| `backend/` | API in PHP 8.3 met MySQL/MariaDB; alleen `backend/public/` is via internet bereikbaar | `api.myholidayhome.nl` |
| `beheer/` | Beheerpagina: aanvragen, geblokkeerde periodes, prijzen | `beheer.myholidayhome.nl` |
| `dev/` | Lokale omgeving en tests (Docker) | – |

Een testomgeving `<naam>.domein` gebruikt `api-<naam>.domein` en `beheer-<naam>.domein`. De code leidt die adressen zelf af.

## Branches

- `test` → testomgeving, met een eigen database
- `main` → live website

Wijzigingen gaan eerst naar `test` en na controle naar `main`. Plesk publiceert elke push automatisch.

## Aanpassen

Prijzen, seizoenen, bezette periodes en gegevens van het huis pas je aan op de beheerpagina.
Foto's zet je in `frontend/assets/img/`, met het pad in `frontend/assets/js/config.js`. Teksten staan in `frontend/index.html`.

## Instellen op de server

1. Maak in Plesk een database met een gebruiker.
2. Kopieer `backend/config.example.php` naar de map **naast** de repositorymap, als `config-<mapnaam>.php`, en vul het in.
3. Open de beheerpagina en maak met de `setup_key` de beheerder aan. De tabellen ontstaan vanzelf.

**Zet nooit wachtwoorden of klantgegevens in deze repository: hij is openbaar.**

## Lokaal draaien en testen

```
docker compose -f dev/docker-compose.yml down -v
docker compose -f dev/docker-compose.yml up -d --build
node dev/test.mjs
```

Website op http://localhost:8101, backend op poort 8102, beheer op poort 8103. De test heeft een lege database nodig; `down -v` wist de lokale database.
