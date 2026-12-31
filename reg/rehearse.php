<?php
declare(strict_types=1);

// Только локальная диагностика на изолированной машине. Не входит в веб-сборку.
if (PHP_SAPI!=='cli') exit(1);
umask(0077);
ini_set('display_errors','0');
ini_set('log_errors','0');
try {
    if ($argc!==2||function_exists('mail')||function_exists('curl_exec')
        ||function_exists('exec')||function_exists('proc_open')) throw new RuntimeException();
    require __DIR__.'/../.data/reg/core.php';
    $base=realpath($argv[1]);
    if (!$base||ini_set('open_basedir',$base)===false||ini_get('open_basedir')!==$base) throw new RuntimeException();
    $files=scandir($base.'/backups');
    $newest=0;
    foreach ($files as $name) {
        if ($name==='.'||$name==='..'||preg_match('/^[0-9]{10}\.tvs$/D',$name)) continue;
        if (!preg_match('/^([0-9]{10})-([0-9]{10})\.tvj$/D',$name,$m)) throw new RuntimeException();
        if ((int)$m[2]>$newest) [$newest,$stamp]=[(int)$m[2],$m[1]];
    }
    if (!$newest) throw new RuntimeException();
    $secret=base64_decode(trim(stream_get_contents(STDIN,128)),true);
    if (!is_string($secret)||strlen($secret)!==32) throw new RuntimeException();
    try {
        $stats=Backup::rehearse($base,$secret,$stamp,$newest,time());
    } finally { sodium_memzero($secret); }
    echo json_encode(['archive'=>$stamp,'checkpoint'=>$newest]+$stats,JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable) {
    fwrite(STDERR,"Сверка не пройдена. Не подключайте копию к сайту.\n");
    exit(1);
}
