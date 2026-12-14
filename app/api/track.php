<?php
/**
 * Registo anónimo de uso do jogo (para os relatórios do projeto).
 * Guarda uma linha CSV por evento: data/hora, evento, língua, sessão aleatória do jogo, perfil, fase, pontos, esforço, final.
 * Não guarda IP, user agent nem cookies. Sem base de dados: um ficheiro CSV por mês.
 */
declare(strict_types=1);

// Pasta dos dados: de preferência FORA da pasta pública (um nível acima do site).
$candidates = [dirname(__DIR__, 2) . '/co2nstruct-data', __DIR__ . '/data'];
$dir = null;
foreach ($candidates as $c) {
    if ((is_dir($c) || @mkdir($c, 0750, true)) && is_writable($c)) { $dir = $c; break; }
}
if ($dir === __DIR__ . '/data' && !file_exists($dir . '/.htaccess')) {
    @file_put_contents($dir . '/.htaccess', "Require all denied\nDeny from all\n");
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || $dir === null) { http_response_code(204); exit; }
$raw = file_get_contents('php://input', false, null, 0, 2048);
$in = json_decode($raw ?: '', true);
if (!is_array($in)) { http_response_code(204); exit; }

$events = ['start', 'phase_end', 'game_end'];
$langs = ['en', 'pt-pt', 'es', 'it', 'de', 'da', 'el'];
$num = static fn($v, $min, $max) => is_numeric($v) && $v >= $min && $v <= $max ? round((float)$v, 1) : '';

$row = [
    gmdate('Y-m-d\TH:i:s\Z'),
    in_array($in['event'] ?? '', $events, true) ? $in['event'] : 'unknown',
    in_array($in['lang'] ?? '', $langs, true) ? $in['lang'] : '',
    preg_match('/^[a-z0-9]{4,12}$/', (string)($in['sid'] ?? '')) ? $in['sid'] : '',
    $num($in['profile'] ?? '', 0, 9),
    $num($in['phase'] ?? '', 1, 3),
    $num($in['points'] ?? '', 0, 400),
    $num($in['total'] ?? '', 0, 400),
    $num($in['effort'] ?? '', 0, 400),
    $num($in['remaining'] ?? '', 0, 400),
    $num($in['ending'] ?? '', 0, 9),
];
if ($row[1] === 'unknown') { http_response_code(204); exit; }

$file = $dir . '/events-' . gmdate('Y-m') . '.csv';
$new = !file_exists($file);
$fh = @fopen($file, 'ab');
if ($fh && flock($fh, LOCK_EX)) {
    if ($new) fputcsv($fh, ['time_utc', 'event', 'lang', 'session', 'profile', 'phase', 'points', 'total', 'effort', 'remaining', 'ending']);
    fputcsv($fh, $row);
    flock($fh, LOCK_UN);
}
if ($fh) fclose($fh);
http_response_code(204);
