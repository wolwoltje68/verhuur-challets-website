<?php
declare(strict_types=1);

const SCHEMA = [
    'CREATE TABLE IF NOT EXISTS settings (
        id TINYINT NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        updated_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS bookings (
        id CHAR(16) NOT NULL PRIMARY KEY,
        reference VARCHAR(12) NOT NULL UNIQUE,
        status VARCHAR(12) NOT NULL,
        arrival DATE NOT NULL,
        departure DATE NOT NULL,
        guests TINYINT UNSIGNED NOT NULL,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL,
        phone VARCHAR(40) NOT NULL,
        message TEXT NOT NULL,
        nights SMALLINT UNSIGNED NOT NULL,
        stay_cents INT UNSIGNED NOT NULL,
        cleaning_cents INT UNSIGNED NOT NULL,
        tax_cents INT UNSIGNED NOT NULL,
        total_cents INT UNSIGNED NOT NULL,
        notified TINYINT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        KEY period (status, arrival, departure)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS blocks (
        id CHAR(16) NOT NULL PRIMARY KEY,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        note VARCHAR(200) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS admins (
        id TINYINT NOT NULL PRIMARY KEY,
        email VARCHAR(190) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS sessions (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        admin_id TINYINT NOT NULL,
        expires_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS attempts (
        bucket CHAR(64) NOT NULL,
        created_at DATETIME NOT NULL,
        KEY bucket_time (bucket, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
];

const DEFAULT_SETTINGS = [
    'email' => '',
    'notifyEmail' => '',
    'location' => 'Nederland',
    'maxGuests' => 6,
    'bedrooms' => 3,
    'bathrooms' => 2,
    'size' => 110,
    'checkIn' => '15:00',
    'checkOut' => '10:00',
    'cleaningFee' => 85.0,
    'touristTax' => 2.5,
    'defaultSeason' => ['name' => 'Laagseizoen', 'pricePerNight' => 110.0, 'minNights' => 2],
    'seasons' => [
        ['name' => 'Hoogseizoen', 'from' => '07-01', 'to' => '08-31', 'pricePerNight' => 165.0, 'minNights' => 5],
        ['name' => 'Middenseizoen', 'from' => '04-01', 'to' => '06-30', 'pricePerNight' => 135.0, 'minNights' => 3],
        ['name' => 'Middenseizoen', 'from' => '09-01', 'to' => '10-31', 'pricePerNight' => 135.0, 'minNights' => 3],
        ['name' => 'Feestdagen', 'from' => '12-20', 'to' => '12-31', 'pricePerNight' => 150.0, 'minNights' => 4],
    ],
];

function migrate(PDO $db, bool $demo): void
{
    foreach (SCHEMA as $sql) {
        $db->exec($sql);
    }
    $insert = $db->prepare('INSERT IGNORE INTO settings (id, data, updated_at) VALUES (1, ?, ?)');
    $insert->execute([json_encode(DEFAULT_SETTINGS, JSON_THROW_ON_ERROR), now()]);

    // Only the request that created the settings row adds the demo periods.
    if ($insert->rowCount() === 1 && $demo) {
        $block = $db->prepare('INSERT INTO blocks (id, start_date, end_date, note) VALUES (?, ?, ?, ?)');
        foreach ([[14, 18], [40, 47]] as [$from, $to]) {
            $block->execute([new_id(), today()->modify("+$from days")->format('Y-m-d'), today()->modify("+$to days")->format('Y-m-d'), 'Voorbeeld (testgegevens)']);
        }
    }
}
