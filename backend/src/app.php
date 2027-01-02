<?php
declare(strict_types=1);

date_default_timezone_set('Europe/Amsterdam');

require __DIR__ . '/schema.php';
require __DIR__ . '/pricing.php';

const SESSION_HOURS = 12;
const STATUSES = ['nieuw', 'bevestigd', 'afgewezen', 'geannuleerd'];

final class ApiError extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

/* ---------- helpers ---------- */

function now(): string
{
    return date('Y-m-d H:i:s');
}

function today(): DateTimeImmutable
{
    // Same zone as parse_date(), so only calendar days are compared.
    return new DateTimeImmutable('today');
}

function new_id(): string
{
    return bin2hex(random_bytes(8));
}

/**
 * The configuration holds passwords and therefore lives next to the repository
 * folder, never in it: <folder>/../config-<folder name>.php
 */
function config(): array
{
    static $config = null;
    if ($config === null) {
        $root = dirname(__DIR__, 2);
        $file = getenv('VERHUUR_CONFIG') ?: dirname($root) . '/config-' . basename($root) . '.php';
        if (!is_file($file)) {
            throw new ApiError(503, 'De backend is nog niet ingesteld: het configuratiebestand ontbreekt.');
        }
        $config = (require $file) + site_origins();
        if (strlen((string) ($config['setup_key'] ?? '')) < 16) {
            throw new ApiError(503, 'De backend is nog niet ingesteld: setup_key moet minstens 16 tekens zijn.');
        }
    }
    return $config;
}

/** api.example.nl serves example.nl; api-name.example.nl serves name.example.nl (a test site). */
function site_origins(): array
{
    $host = strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]);
    if (preg_match('/^api-([a-z0-9-]+)\.(.+)$/', $host, $m)) {
        return ['test' => true, 'site_origins' => ["https://$m[1].$m[2]"], 'admin_origin' => "https://beheer-$m[1].$m[2]"];
    }
    $domain = preg_replace('/^api\./', '', $host);
    return ['test' => false, 'site_origins' => ["https://$domain", "https://www.$domain"], 'admin_origin' => "https://beheer.$domain"];
}

function db(): PDO
{
    static $db = null;
    if ($db === null) {
        $c = config();
        $db = new PDO(
            sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $c['db_host'] ?? 'localhost', $c['db_name']),
            $c['db_user'],
            $c['db_password'],
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false],
        );
        try {
            $ready = $db->query('SELECT 1 FROM settings WHERE id = 1')->fetchColumn();
        } catch (PDOException $e) {
            if ($e->getCode() !== '42S02') { // table does not exist
                throw $e;
            }
            $ready = false;
        }
        if (!$ready) {
            migrate($db, $c['test']);
        }
    }
    return $db;
}

function run(string $sql, array $params = []): PDOStatement
{
    $statement = db()->prepare($sql);
    $statement->execute($params);
    return $statement;
}

/** Runs $work while holding a lock, so two requests can never book the same period. */
function locked(callable $work): mixed
{
    $db = db();
    $db->beginTransaction();
    try {
        $db->query('SELECT id FROM settings WHERE id = 1 FOR UPDATE')->fetchAll();
        $result = $work();
        $db->commit();
        return $result;
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

function settings(): array
{
    return json_decode(run('SELECT data FROM settings WHERE id = 1')->fetchColumn(), true, 32, JSON_THROW_ON_ERROR);
}

function text(array $input, string $key, int $max, bool $required = false): string
{
    $value = $input[$key] ?? '';
    if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
        throw new ApiError(422, "Het veld '$key' is ongeldig.");
    }
    $value = trim($value);
    if ($required && $value === '') {
        throw new ApiError(422, "Het veld '$key' is verplicht.");
    }
    if (mb_strlen($value) > $max) {
        throw new ApiError(422, "Het veld '$key' is te lang.");
    }
    return $value;
}

function email(array $input, string $key, bool $required): string
{
    $value = text($input, $key, 190, $required);
    if ($value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
        throw new ApiError(422, 'Vul een geldig e-mailadres in.');
    }
    return $value;
}

function number(array $input, string $key, float $min, float $max): float
{
    $value = $input[$key] ?? null;
    if (!is_int($value) && !is_float($value) || $value < $min || $value > $max) {
        throw new ApiError(422, "Het veld '$key' moet een getal van $min tot $max zijn.");
    }
    return round((float) $value, 2);
}

/** Counts an attempt and refuses when there were too many. Stores no IP address, only a keyed hash. */
function throttle(string $action, int $max, int $minutes): void
{
    $bucket = hash_hmac('sha256', $action . '|' . ($_SERVER['REMOTE_ADDR'] ?? ''), config()['setup_key']);
    run('DELETE FROM attempts WHERE created_at < ?', [date('Y-m-d H:i:s', time() - 86400)]);
    $since = date('Y-m-d H:i:s', time() - $minutes * 60);
    if ((int) run('SELECT COUNT(*) FROM attempts WHERE bucket = ? AND created_at > ?', [$bucket, $since])->fetchColumn() >= $max) {
        throw new ApiError(429, 'Te veel pogingen. Probeer het later opnieuw.');
    }
    run('INSERT INTO attempts (bucket, created_at) VALUES (?, ?)', [$bucket, now()]);
}

/* ---------- availability ---------- */

/** Periods run from the arrival day up to, but not including, the departure day. */
function is_taken(string $arrival, string $departure, string $exceptBooking = ''): bool
{
    return (bool) run(
        "SELECT EXISTS (SELECT 1 FROM bookings WHERE status = 'bevestigd' AND id <> ? AND arrival < ? AND departure > ?)
             OR EXISTS (SELECT 1 FROM blocks WHERE start_date < ? AND end_date > ?)",
        [$exceptBooking, $departure, $arrival, $departure, $arrival],
    )->fetchColumn();
}

/* ---------- public endpoints ---------- */

function get_site(): array
{
    $settings = settings();
    unset($settings['notifyEmail']);
    $settings['booked'] = run(
        "SELECT arrival AS `from`, departure AS `to` FROM bookings WHERE status = 'bevestigd' AND departure > ?
         UNION SELECT start_date, end_date FROM blocks WHERE end_date > ? ORDER BY 1",
        [today()->format('Y-m-d'), today()->format('Y-m-d')],
    )->fetchAll();
    $settings['test'] = config()['test'];
    return $settings;
}

function post_booking(array $input): array
{
    // Hidden field that people never see: only bots fill it in.
    if (text($input, 'website', 200) !== '') {
        return ['reference' => 'OK'];
    }

    $arrival = parse_date($input['arrival'] ?? null);
    $departure = parse_date($input['departure'] ?? null);
    if (!$arrival || !$departure) {
        throw new ApiError(422, 'Kies een geldige aankomst- en vertrekdatum.');
    }
    $booking = [
        'id' => new_id(),
        'reference' => 'MH-' . strtoupper(bin2hex(random_bytes(4))),
        'arrival' => $arrival->format('Y-m-d'),
        'departure' => $departure->format('Y-m-d'),
        'guests' => (int) number($input, 'guests', 1, 50),
        'name' => text($input, 'name', 120, true),
        'email' => email($input, 'email', true),
        'phone' => text($input, 'phone', 40),
        'message' => text($input, 'message', 3000),
    ];
    $settings = settings();
    $price = quote($settings, $arrival, $departure, $booking['guests']);

    if (is_taken($booking['arrival'], $booking['departure'])) {
        throw new ApiError(409, 'Helaas, het huis is in (een deel van) deze periode al bezet.');
    }
    throttle('booking', 5, 60);
    run(
        "INSERT INTO bookings (id, reference, status, arrival, departure, guests, name, email, phone, message,
            nights, stay_cents, cleaning_cents, tax_cents, total_cents, created_at, updated_at)
         VALUES (?, ?, 'nieuw', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [...array_values($booking), $price['nights'], $price['stay'], $price['cleaning'], $price['tax'], $price['total'], now(), now()],
    );
    if (notify_owner($settings, $booking, $price)) {
        run('UPDATE bookings SET notified = 1 WHERE id = ?', [$booking['id']]);
    }
    return ['reference' => $booking['reference'], 'nights' => $price['nights'], 'totalCents' => $price['total']];
}

/** The request is already stored, so a mail problem never loses it. */
function notify_owner(array $settings, array $booking, array $price): bool
{
    if ($settings['notifyEmail'] === '') {
        return false;
    }
    $host = preg_replace('#^https://#', '', config()['site_origins'][0]);
    $body = "Nieuwe reserveringsaanvraag {$booking['reference']}\n\n"
        . "Periode: {$booking['arrival']} t/m {$booking['departure']} ({$price['nights']} nachten)\n"
        . "Gasten: {$booking['guests']}\n"
        . 'Totaal: EUR ' . number_format($price['total'] / 100, 2, ',', '.') . "\n\n"
        . "Naam: {$booking['name']}\nE-mail: {$booking['email']}\nTelefoon: {$booking['phone']}\n\n{$booking['message']}\n\n"
        . 'Beheren: ' . config()['admin_origin'] . "\n";
    $subject = (config()['test'] ? '[TEST] ' : '') . "Reserveringsaanvraag {$booking['reference']}";
    return @mail($settings['notifyEmail'], $subject, $body, [
        'From' => "website@$host",
        'Reply-To' => $booking['email'],
        'Content-Type' => 'text/plain; charset=utf-8',
    ]);
}

/* ---------- admin: session ---------- */

function session_cookie(string $token, int $expires): void
{
    setcookie('__Host-verhuur', $token, ['expires' => $expires, 'path' => '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);
}

function start_session(int $adminId): void
{
    $token = bin2hex(random_bytes(32));
    $expires = time() + SESSION_HOURS * 3600;
    run('DELETE FROM sessions WHERE expires_at < ?', [now()]);
    run('INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES (?, ?, ?)', [hash('sha256', $token), $adminId, date('Y-m-d H:i:s', $expires)]);
    session_cookie($token, $expires);
}

function current_admin(): ?array
{
    $token = $_COOKIE['__Host-verhuur'] ?? '';
    if (!is_string($token) || $token === '') {
        return null;
    }
    return run(
        'SELECT a.id, a.email FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?',
        [hash('sha256', $token), now()],
    )->fetch() ?: null;
}

function admin_status(): array
{
    return [
        'needsSetup' => !run('SELECT 1 FROM admins')->fetchColumn(),
        'email' => current_admin()['email'] ?? null,
        'test' => config()['test'],
    ];
}

/** Creates the one admin account. Only works once, and only with the key from the server configuration. */
function admin_setup(array $input): array
{
    throttle('setup', 10, 15);
    if (!hash_equals(config()['setup_key'], text($input, 'key', 200, true))) {
        throw new ApiError(403, 'De installatiesleutel klopt niet.');
    }
    $email = email($input, 'email', true);
    $password = is_string($input['password'] ?? null) ? $input['password'] : '';
    if (strlen($password) < 12 || strlen($password) > 72) {
        throw new ApiError(422, 'Kies een wachtwoord van 12 tot 72 tekens.');
    }
    $created = run('INSERT IGNORE INTO admins (id, email, password_hash, created_at) VALUES (1, ?, ?, ?)', [$email, password_hash($password, PASSWORD_DEFAULT), now()]);
    if ($created->rowCount() !== 1) {
        throw new ApiError(409, 'Er is al een beheerder.');
    }
    start_session(1);
    return admin_status_for($email);
}

function admin_login(array $input): array
{
    throttle('login', 8, 15);
    $admin = run('SELECT id, email, password_hash FROM admins WHERE email = ?', [text($input, 'email', 190, true)])->fetch();
    $password = is_string($input['password'] ?? null) ? $input['password'] : '';
    // Always verify a hash, so the response time does not reveal whether the address exists.
    $hash = $admin['password_hash'] ?? '$2y$10$cAqGhx3G/rgwyix6gK7ySuzhK8JZr1eMTUJDycfB6LSehi8MiRVT2';
    if (!password_verify($password, $hash) || !$admin) {
        throw new ApiError(401, 'E-mailadres of wachtwoord klopt niet.');
    }
    start_session((int) $admin['id']);
    return admin_status_for($admin['email']);
}

function admin_status_for(string $email): array
{
    return ['needsSetup' => false, 'email' => $email, 'test' => config()['test']];
}

function admin_logout(): array
{
    run('DELETE FROM sessions WHERE token_hash = ?', [hash('sha256', (string) ($_COOKIE['__Host-verhuur'] ?? ''))]);
    session_cookie('', 1);
    return ['ok' => true];
}

/* ---------- admin: data ---------- */

function list_bookings(): array
{
    return run("SELECT * FROM bookings ORDER BY status = 'nieuw' DESC, arrival DESC LIMIT 500")->fetchAll();
}

function update_booking(string $id, array $input): array
{
    $status = text($input, 'status', 12, true);
    if (!in_array($status, STATUSES, true)) {
        throw new ApiError(422, 'Onbekende status.');
    }
    return locked(function () use ($id, $status): array {
        $booking = run('SELECT * FROM bookings WHERE id = ?', [$id])->fetch();
        if (!$booking) {
            throw new ApiError(404, 'Deze aanvraag bestaat niet meer.');
        }
        if ($status === 'bevestigd' && is_taken($booking['arrival'], $booking['departure'], $id)) {
            throw new ApiError(409, 'Deze periode overlapt met een bevestigde boeking of een geblokkeerde periode.');
        }
        run('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?', [$status, now(), $id]);
        return ['ok' => true];
    });
}

function add_block(array $input): array
{
    $from = parse_date($input['from'] ?? null);
    $to = parse_date($input['to'] ?? null);
    if (!$from || !$to || $to <= $from) {
        throw new ApiError(422, 'Kies een begin- en einddatum; de einddatum moet later zijn.');
    }
    $note = text($input, 'note', 200);
    return locked(function () use ($from, $to, $note): array {
        if (is_taken($from->format('Y-m-d'), $to->format('Y-m-d'))) {
            throw new ApiError(409, 'In deze periode is het huis al bezet of geblokkeerd.');
        }
        run('INSERT INTO blocks (id, start_date, end_date, note) VALUES (?, ?, ?, ?)', [new_id(), $from->format('Y-m-d'), $to->format('Y-m-d'), $note]);
        return ['ok' => true];
    });
}

function save_settings(array $input): array
{
    $season = function (mixed $row, bool $dated): array {
        if (!is_array($row)) {
            throw new ApiError(422, 'Een seizoen is ongeldig.');
        }
        $clean = ['name' => text($row, 'name', 40, true)];
        if ($dated) {
            foreach (['from', 'to'] as $key) {
                $value = text($row, $key, 5, true);
                if (!preg_match('/^(\d\d)-(\d\d)$/', $value, $m) || !checkdate((int) $m[1], (int) $m[2], 2024)) {
                    throw new ApiError(422, "Vul bij seizoen '{$clean['name']}' geldige datums in.");
                }
                $clean[$key] = $value;
            }
        }
        $clean['pricePerNight'] = number($row, 'pricePerNight', 1, 10000);
        $clean['minNights'] = (int) number($row, 'minNights', 1, MAX_NIGHTS);
        return $clean;
    };
    $time = function (string $key) use ($input): string {
        $value = text($input, $key, 5, true);
        if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value)) {
            throw new ApiError(422, 'Vul tijden in als 15:00.');
        }
        return $value;
    };
    $seasons = $input['seasons'] ?? null;
    if (!is_array($seasons) || !array_is_list($seasons) || count($seasons) > 20) {
        throw new ApiError(422, 'De seizoenen zijn ongeldig.');
    }
    $clean = [
        'email' => email($input, 'email', false),
        'notifyEmail' => email($input, 'notifyEmail', false),
        'location' => text($input, 'location', 120),
        'maxGuests' => (int) number($input, 'maxGuests', 1, 50),
        'bedrooms' => (int) number($input, 'bedrooms', 0, 50),
        'bathrooms' => (int) number($input, 'bathrooms', 0, 50),
        'size' => (int) number($input, 'size', 1, 5000),
        'checkIn' => $time('checkIn'),
        'checkOut' => $time('checkOut'),
        'cleaningFee' => number($input, 'cleaningFee', 0, 10000),
        'touristTax' => number($input, 'touristTax', 0, 100),
        'defaultSeason' => $season($input['defaultSeason'] ?? null, false),
        'seasons' => array_map(fn ($row) => $season($row, true), $seasons),
    ];
    run('UPDATE settings SET data = ?, updated_at = ? WHERE id = 1', [json_encode($clean, JSON_THROW_ON_ERROR), now()]);
    return $clean;
}

/* ---------- routing ---------- */

function request_body(): array
{
    if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
        throw new ApiError(415, 'Stuur de gegevens als JSON.');
    }
    $raw = (string) file_get_contents('php://input', false, null, 0, 65537);
    $body = strlen($raw) <= 65536 ? json_decode($raw, true, 16) : null;
    if (!is_array($body)) {
        throw new ApiError(400, 'De gegevens zijn onleesbaar.');
    }
    return $body;
}

function route(string $method, string $path, string $origin): array
{
    if (!str_starts_with($path, '/v1/admin/')) {
        return match ("$method $path") {
            'GET /v1/site' => get_site(),
            'POST /v1/bookings' => post_booking(request_body()),
            default => throw new ApiError(404, 'Onbekend adres.'),
        };
    }

    // Blocks requests that other websites make with the admin's cookie.
    if ($method !== 'GET' && $origin !== config()['admin_origin']) {
        throw new ApiError(403, 'Deze actie mag alleen vanaf de beheerpagina.');
    }
    switch ("$method $path") {
        case 'GET /v1/admin/status':
            return admin_status();
        case 'POST /v1/admin/setup':
            return admin_setup(request_body());
        case 'POST /v1/admin/login':
            return admin_login(request_body());
    }

    if (!current_admin()) {
        throw new ApiError(401, 'Log opnieuw in.');
    }
    if (preg_match('#^/v1/admin/(bookings|blocks)/([0-9a-f]{16})$#', $path, $m)) {
        if ($method === 'PATCH' && $m[1] === 'bookings') {
            return update_booking($m[2], request_body());
        }
        if ($method === 'DELETE') {
            run($m[1] === 'bookings' ? 'DELETE FROM bookings WHERE id = ?' : 'DELETE FROM blocks WHERE id = ?', [$m[2]]);
            return ['ok' => true];
        }
    }
    return match ("$method $path") {
        'POST /v1/admin/logout' => admin_logout(),
        'GET /v1/admin/bookings' => list_bookings(),
        'GET /v1/admin/blocks' => run('SELECT id, start_date AS `from`, end_date AS `to`, note FROM blocks ORDER BY start_date')->fetchAll(),
        'POST /v1/admin/blocks' => add_block(request_body()),
        'GET /v1/admin/settings' => settings(),
        'PUT /v1/admin/settings' => save_settings(request_body()),
        default => throw new ApiError(404, 'Onbekend adres.'),
    };
}

function handle_request(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('Vary: Origin');
    $method = $_SERVER['REQUEST_METHOD'];
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';

    try {
        $allowed = [...config()['site_origins'], config()['admin_origin']];
        if (in_array($origin, $allowed, true)) {
            header("Access-Control-Allow-Origin: $origin");
            if ($origin === config()['admin_origin']) {
                header('Access-Control-Allow-Credentials: true');
            }
        }
        if ($method === 'OPTIONS') {
            header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE');
            header('Access-Control-Allow-Headers: Content-Type');
            header('Access-Control-Max-Age: 600');
            http_response_code(204);
            return;
        }
        $result = route($method, (string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), $origin);
        http_response_code(200);
    } catch (ApiError $e) {
        http_response_code($e->status);
        $result = ['error' => $e->getMessage()];
    } catch (Throwable $e) {
        // Details go to the server log only; they may contain data about the database.
        error_log('verhuur-api: ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
        http_response_code(500);
        $result = ['error' => 'Er ging iets mis op de server. Probeer het later opnieuw.'];
    }
    echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
}
