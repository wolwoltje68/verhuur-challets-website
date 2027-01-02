<?php
declare(strict_types=1);

const MAX_NIGHTS = 60;

function parse_date(mixed $value): ?DateTimeImmutable
{
    if (!is_string($value)) {
        return null;
    }
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    return $date && $date->format('Y-m-d') === $value ? $date : null;
}

/** First matching season wins; a season may run past New Year (from > to). */
function season_for(array $settings, DateTimeImmutable $date): array
{
    $day = $date->format('m-d');
    foreach ($settings['seasons'] as $season) {
        $inside = $season['from'] <= $season['to']
            ? $day >= $season['from'] && $day <= $season['to']
            : $day >= $season['from'] || $day <= $season['to'];
        if ($inside) {
            return $season;
        }
    }
    return $settings['defaultSeason'];
}

/** Calculates a stay in cents, or throws ApiError with a message for the visitor. */
function quote(array $settings, DateTimeImmutable $arrival, DateTimeImmutable $departure, int $guests): array
{
    $nights = (int) $arrival->diff($departure)->format('%r%a');
    if ($nights <= 0) {
        throw new ApiError(422, 'De vertrekdatum moet na de aankomstdatum liggen.');
    }
    if ($arrival < today()) {
        throw new ApiError(422, 'De aankomstdatum ligt in het verleden.');
    }
    if ($nights > MAX_NIGHTS || $arrival > today()->modify('+2 years')) {
        throw new ApiError(422, 'Je kunt maximaal ' . MAX_NIGHTS . ' nachten en 2 jaar vooruit boeken.');
    }
    if ($guests < 1 || $guests > $settings['maxGuests']) {
        throw new ApiError(422, 'Het huis is geschikt voor maximaal ' . $settings['maxGuests'] . ' gasten.');
    }
    $season = season_for($settings, $arrival);
    if ($nights < $season['minNights']) {
        throw new ApiError(422, 'In deze periode verblijf je minimaal ' . $season['minNights'] . ' nachten.');
    }

    $stay = 0;
    for ($day = $arrival; $day < $departure; $day = $day->modify('+1 day')) {
        $stay += (int) round(season_for($settings, $day)['pricePerNight'] * 100);
    }
    $cleaning = (int) round($settings['cleaningFee'] * 100);
    $tax = (int) round($settings['touristTax'] * 100) * $guests * $nights;

    return ['nights' => $nights, 'stay' => $stay, 'cleaning' => $cleaning, 'tax' => $tax, 'total' => $stay + $cleaning + $tax];
}
