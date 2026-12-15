<?php
/**
 * Entrega ao painel todos os registos de uso (CSV), juntando os ficheiros mensais gravados por api/track.php
 * e, se existir, o histórico convertido do WordPress (historico-qsm-eventos.csv).
 * Só responde atrás da senha do painel (.htaccess desta pasta): sem utilizador autenticado, recusa.
 */
declare(strict_types=1);

if (empty($_SERVER['REMOTE_USER']) && empty($_SERVER['REDIRECT_REMOTE_USER']) && empty($_SERVER['PHP_AUTH_USER'])) {
    http_response_code(403);
    exit('Acesso reservado.');
}

$dir = null;
foreach ([dirname(__DIR__, 2) . '/co2nstruct-data', dirname(__DIR__) . '/api/data'] as $c) {
    if (is_dir($c)) { $dir = $c; break; }
}

header('Content-Type: text/csv; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
if ($dir === null) { echo "time_utc,event\n"; exit; }

$files = glob($dir . '/events-*.csv') ?: [];
sort($files);
if (is_file($dir . '/historico-qsm-eventos.csv')) array_unshift($files, $dir . '/historico-qsm-eventos.csv');
foreach ($files as $f) {
    readfile($f);   // cada ficheiro traz o seu cabeçalho; o painel trata disso
    echo "\n";
}
