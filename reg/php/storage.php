<?php
declare(strict_types=1);

function openLive(string $base,bool $initialize=true,bool $readOnly=false):PDO {
    if ($initialize&&$readOnly) throw new RuntimeException();
    $path=$base.'/tusovka-v1.sqlite';
    if (!is_dir($base) || is_link($base) || realpath($base)!==$base) throw new RuntimeException();
    foreach (['','-wal','-shm','-journal'] as $suffix) {
        $file=$path.$suffix;
        if (is_link($file) || (file_exists($file) && (!is_file($file) || realpath($file)!==$file
            || stat($file)['nlink']!==1 || (fileperms($file)&0077)!==0))) throw new RuntimeException();
    }
    umask(0077);
    $options=[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION];
    if (!$initialize) {
        if (!is_file($path)||!filesize($path)) throw new RuntimeException();
        if (PHP_VERSION_ID>=80400) $options[Pdo\Sqlite::ATTR_OPEN_FLAGS]=$readOnly?Pdo\Sqlite::OPEN_READONLY:Pdo\Sqlite::OPEN_READWRITE;
        else $options[PDO::SQLITE_ATTR_OPEN_FLAGS]=$readOnly?PDO::SQLITE_OPEN_READONLY:PDO::SQLITE_OPEN_READWRITE;
    }
    $db=new PDO('sqlite:'.$path,null,null,$options);
    clearstatcache(true,$path);
    if ((fileperms($path)&0077)!==0) throw new RuntimeException();
    $db->exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY; PRAGMA secure_delete=ON; PRAGMA trusted_schema=OFF');
    if ($initialize && (int)$db->query('PRAGMA user_version')->fetchColumn()===0) {
        $db->exec('BEGIN IMMEDIATE');
        try {
            $db->exec(<<<'SQL'
__SCHEMA__
SQL);
            $db->exec('COMMIT');
        } catch(Throwable $e) {
            $db->exec('ROLLBACK');
            throw $e;
        }
    }
    if ((int)$db->query('PRAGMA user_version')->fetchColumn()!==1) throw new RuntimeException();
    return $db;
}
