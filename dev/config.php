<?php
// Alleen voor de lokale ontwikkelomgeving in Docker.
return [
    'db_host' => 'db',
    'db_name' => 'verhuur',
    'db_user' => 'verhuur',
    'db_password' => 'alleen-lokaal',
    'setup_key' => 'alleen-lokaal-sleutel',
    'test' => true,
    'site_origins' => ['http://localhost:8101'],
    'admin_origin' => 'http://localhost:8103',
];
