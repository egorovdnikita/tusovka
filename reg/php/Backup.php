<?php
declare(strict_types=1);

// Архив и пробное восстановление доступны только обработчику командной строки.
final class Backup {
    public const STRICT=['tvs_board_stops','tvs_board_decisions','tvs_contact_blocks','tvs_board_hidden',
            'tvs_age_access','tvs_board_reports','tvs_case_events','tvs_rights_requests',
            'tvs_incidents','tvs_incident_steps','tvs_deletions'];
    public const META=['tvs_cleanup','tvs_cleanup_stopped','tvs_media_cleanup','tvs_contact_cleanup',
            'tvs_deletion_exports','tvs_report_counter'];
    private const CHUNK=65536;
    private const KEEP=7;
    private const EPHEMERAL=['tvs_email_sessions','tvs_email_challenges','tvs_email_sends'];

    private static function ensure(bool $ok):void {
        if (!$ok) throw new RuntimeException('Проверка резервной копии не пройдена');
    }

    private static function privateFile(string $path):bool {
        return !is_link($path) && is_file($path) && stat($path)['nlink']===1 && (fileperms($path)&0077)===0;
    }

    public static function ready(string $base,int $now):bool {
        try {
            $dir=$base.'/backups';
            $status=$dir.'/verified';
            if (is_link($dir)||!is_dir($dir)||(fileperms($dir)&0077)||!self::privateFile($status)
                ||filesize($status)>128||file_exists($dir.'/failed')) return false;
            [$when,$size]=explode(' ',(string)file_get_contents($status))+['',''];
            if (!preg_match('/^[0-9]{10}$/D',$when)||!ctype_digit($size)) return false;
            $archive=$dir.'/'.$when.'.tvs';
            return $when<=$now && $now-$when<30*3600 && self::privateFile($archive)
                && (int)$size>0 && filesize($archive)===(int)$size
                && RemoteBackup::ready($base,$when.' '.$size);
        } catch (Throwable) { return false; }
    }

    private static function database(string $file):PDO {
        self::ensure(self::privateFile($file)&&filesize($file)>0);
        $db=new PDO('sqlite:'.$file,null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
        $db->exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA secure_delete=ON; PRAGMA journal_mode=MEMORY');
        self::ensure((int)$db->query('PRAGMA user_version')->fetchColumn()===1);
        return $db;
    }

    public static function transientTables(PDO $db):array {
        $tables=self::EPHEMERAL;
        foreach (['tvs_telegram_challenges','tvs_request_limits','tvs_phone_challenges','tvs_phone_sends','tvs_push_subscriptions','tvs_push_delivery','tvs_board_arrivals'] as $table)
            if ($db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='$table'")->fetchColumn())
                $tables[]=$table;
        return $tables;
    }

    private static function cleanCopy(PDO $copy,string $secret,int $now):void {
        $copy->exec('PRAGMA foreign_keys=ON');
        Retention::run($copy,new Accounts($copy,$secret,1,static fn()=>false),$now,true);
        $copy->exec('VACUUM');
    }

    private static function snapshot(string $base,string $file,string $secret,int $now):void {
        openLive($base,false,true); // Проверка пути, прав, журналов и версии схемы.
        self::ensure(!file_exists($file)&&!is_link($file));
        // Online Backup API работает и в SQLite 3.26 на хостинге. Сам источник открыт только для чтения.
        $source=new SQLite3($base.'/tusovka-v1.sqlite',SQLITE3_OPEN_READONLY);
        $target=new SQLite3($file,SQLITE3_OPEN_READWRITE|SQLITE3_OPEN_CREATE);
        try {
            $source->busyTimeout(5000);
            self::ensure($source->backup($target));
        } finally {
            $target->close();
            $source->close();
        }
        $copy=self::database($file);
        foreach (self::transientTables($copy) as $table) {
            $copy->exec("DELETE FROM $table");
        }
        self::cleanCopy($copy,$secret,$now);
    }

    private static function inspect(string $path,string $secret):void {
        $db=self::database($path);
        $db->exec('PRAGMA query_only=ON');
        self::ensure($db->query('PRAGMA integrity_check')->fetchAll(PDO::FETCH_COLUMN)===['ok']);
        self::ensure($db->query('PRAGMA foreign_key_check')->fetch()===false);
        $db->query('SELECT id,email_hash,name,emoji FROM tvs_email_users LIMIT 0');
        if ($db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_schools'")->fetchColumn())
            $db->query('SELECT user_id,school FROM tvs_profile_schools LIMIT 0');
        $db->query('SELECT id,reason,member_id,meeting_id FROM tvs_board_reports LIMIT 0');
        if ($db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_board_daily_entries'")->fetchColumn())
            $db->query('SELECT member_id,meeting_id,day FROM tvs_board_daily_entries LIMIT 0');
        if ($db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_board_join_days'")->fetchColumn())
            $db->query('SELECT member_id,meeting_id,day FROM tvs_board_join_days LIMIT 0');
        if ($db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_phones'")->fetchColumn()) {
            $db->query('SELECT user_id,revision,sealed,number_hash,confirmed,consent,accepted FROM tvs_profile_phones LIMIT 0');
            $db->query('SELECT meeting_id,revision,consent,accepted FROM tvs_board_contacts LIMIT 0');
        }
        foreach (['tvs_telegram_links'=>'user_id,identity,handle,sealed,consent,accepted,saved',
            'tvs_private_contacts'=>'user_id,revision,sealed,consent,accepted',
            'tvs_meeting_contacts'=>'meeting_id,owner_id,sealed,consent,accepted,wa_tag,tg_tag',
            'tvs_incidents'=>'id,nonce,kind,detected,created,stage,frozen,version,first_sent,final_sent,closed',
            'tvs_incident_steps'=>'incident,version,action,happened,cause,measure',
            'tvs_safety_signals'=>'slot,kind,hits,threshold,reviewed',
            'tvs_rights_requests'=>'id,nonce,kind,received,deadline',
            'tvs_case_events'=>'seq,report_id,request_id,action,basis,happened,due,reviewer',
            'tvs_age_access'=>'user_id,confirmed_at,agreement_version,privacy_version,restricted_at,report_id',
            'tvs_board_feedback'=>'meeting_id,member_id,outcome,again,submitted',
            'tvs_contact_blocks'=>'owner_id,member_id','tvs_contact_access'=>'viewer_id,owner_id,day'] as $table=>$columns)
            if ($db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='$table'")->fetchColumn())
                $db->query("SELECT $columns FROM $table LIMIT 0");
        foreach (self::transientTables($db) as $table) {
            self::ensure(!$db->query("SELECT 1 FROM $table LIMIT 1")->fetchColumn());
        }
        $accounts=new Accounts($db,$secret,1,static function(){throw new RuntimeException();});
        self::ensure(is_array((new Board($db,$accounts))->handle(['op'=>'list'],'')));
    }

    // Два независимых соединения: ATTACH недоступен на хостинге с open_basedir.
    // Отпечатки существуют только в памяти на время проверки одной таблицы.
    private static function differences(string $base,string $file):array {
        $live=openLive($base,false,true);
        $copy=self::database($file);
        foreach ([$live,$copy] as $db) {
            $db->exec('PRAGMA query_only=ON');
            $db->beginTransaction();
        }
        $tables=static fn(PDO $db)=>array_flip($db->query(
            "SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'tvs_*'"
        )->fetchAll(PDO::FETCH_COLUMN));
        $source=$tables($live);
        $restored=$tables($copy);
        // Ни старой строки, ни старого значения по тому же id. Решения, ограничения
        // и журнал проверяем в обе стороны, включая таблицы, созданные после снимка.
        $stale=$missing=[];
        foreach ($restored+$source as $table=>$_) {
            self::ensure((bool)preg_match('/^tvs_[a-z0-9_]+$/D',$table));
            if (in_array($table,self::META,true)) continue;
            $strict=in_array($table,self::STRICT,true);
            $rows=[];
            if (isset($restored[$table])) {
                foreach ($copy->query("SELECT * FROM $table",PDO::FETCH_ASSOC) as $row) {
                    $id=hash('sha256',serialize($row),true);
                    $rows[$id]=($rows[$id]??0)+1;
                }
            }
            $new=false;
            if (isset($source[$table])&&($rows||$strict)) {
                foreach ($live->query("SELECT * FROM $table",PDO::FETCH_ASSOC) as $row) {
                    $id=hash('sha256',serialize($row),true);
                    if (!isset($rows[$id])) $new=true;
                    elseif (--$rows[$id]===0) unset($rows[$id]);
                }
            }
            if ($rows) $stale[]=$table;
            if ($strict&&$new) $missing[]=$table;
        }
        $copy->commit();
        $live->commit();
        return [$stale,$missing];
    }

    private static function write($out,string $bytes):void {
        self::ensure(fwrite($out,$bytes)===strlen($bytes));
    }

    // Потоковое шифрование с отдельным контекстом. Действующий секрет остаётся на сервере.
    private static function transfer(string $from,string $to,string $secret,bool $encrypt):void {
        self::ensure(self::privateFile($from));
        $key=hash_hkdf('sha256',$secret,32,'backup-v1');
        $in=fopen($from,'rb');
        $out=fopen($to,'xb');
        self::ensure($in!==false&&$out!==false);
        $final=SODIUM_CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_TAG_FINAL;
        try {
            if ($encrypt) {
                [$state,$header]=sodium_crypto_secretstream_xchacha20poly1305_init_push($key);
                self::write($out,$header);
                while (!feof($in)) {
                    $bytes=fread($in,self::CHUNK);
                    self::ensure($bytes!==false);
                    if ($bytes==='') break;
                    self::write($out,sodium_crypto_secretstream_xchacha20poly1305_push($state,$bytes));
                }
                self::write($out,sodium_crypto_secretstream_xchacha20poly1305_push($state,'','',$final));
            } else {
                $header=fread($in,SODIUM_CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_HEADERBYTES);
                $state=sodium_crypto_secretstream_xchacha20poly1305_init_pull($header,$key);
                $extra=SODIUM_CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_ABYTES;
                $left=filesize($from)-strlen($header)-$extra;
                self::ensure($left>$extra);
                while ($left>0) {
                    $size=min($left,self::CHUNK+$extra);
                    $packet=sodium_crypto_secretstream_xchacha20poly1305_pull($state,fread($in,$size));
                    self::ensure($packet!==false && $packet[1]===0);
                    self::write($out,$packet[0]);
                    $left-=$size;
                }
                self::ensure(sodium_crypto_secretstream_xchacha20poly1305_pull($state,fread($in,$extra))===['',$final]);
            }
            self::ensure(fflush($out)&&fsync($out));
        } finally { fclose($in); fclose($out); }
    }

    // Отдельная пустая установка без доступа к рабочему файлу, даже только для чтения.
    public static function rehearse(string $base,string $secret,string $stamp,int $at,int $cutoff):array {
        umask(0077);
        $dir=$base.'/backups';
        self::ensure(PHP_SAPI==='cli'&&realpath($dir)===$dir&&realpath($base)===$base
            &&!(fileperms($base)&0077)&&!(fileperms($dir)&0077)
            &&!file_exists("$base/tusovka-v1.sqlite")&&!is_link("$base/tusovka-v1.sqlite"));
        $state=RecoveryJournal::read($dir,$stamp,$at,$cutoff,$secret);
        $path=$dir.'/rehearsal.tmp';
        self::ensure(!file_exists($path)&&!is_link($path));
        $lock=fopen($dir,'r');
        self::ensure($lock!==false&&flock($lock,LOCK_EX|LOCK_NB));
        try {
            self::transfer("$dir/$stamp.tvs",$path,$secret,false);
            self::inspect($path,$secret);
            $stats=RecoveryJournal::reconcile(self::database($path),$secret,$state);
            self::cleanCopy(self::database($path),$secret,$cutoff);
            self::inspect($path,$secret);
            return $stats;
        } finally {
            if (is_file($path)) self::ensure(unlink($path));
            fclose($lock);
        }
    }

    public static function run(string $base,string $secret,string $command,string $stamp='',?int $now=null,?Closure $upload=null):?array {
        self::ensure(PHP_SAPI==='cli'&&in_array($command,['backup','verify','verify-restore','verify-fresh','restore-copy','quarantine-copy'],true));
        self::ensure(in_array($command,['backup','verify-restore','verify-fresh'],true) ? $stamp==='' : (bool)preg_match('/^[0-9]{10}$/D',$stamp));
        umask(0077);
        $dir=$base.'/backups';
        if (!file_exists($dir)) self::ensure(mkdir($dir,0700));
        self::ensure(realpath($dir)===$dir && is_dir($dir) && (fileperms($dir)&0077)===0);
        $lock=fopen($dir,'r');
        self::ensure($lock!==false && flock($lock,LOCK_EX|LOCK_NB));
        $now??=time();
        $snapshot=$dir.'/snapshot.tmp';
        $pending=$dir.'/encrypted.tmp';
        $test=$dir.'/check.tmp';
        $status=$dir.'/verified.tmp';
        $temps=[$snapshot,$pending,$test,$status,$dir.'/uploaded.tmp'];
        $localReady=false;
        try {
            foreach ($temps as $tmp) {
                self::ensure(!is_link($tmp));
                if (file_exists($tmp)) self::ensure(self::privateFile($tmp)&&unlink($tmp));
            }
            if ($command!=='backup'&&$command!=='verify-fresh') {
                if ($command==='verify-restore') {
                    $record=$dir.'/verified';
                    self::ensure(self::privateFile($record)&&filesize($record)<=128);
                    self::ensure(preg_match('/^([0-9]{10}) ([0-9]+)$/D',(string)file_get_contents($record),$match)===1);
                    $stamp=$match[1];
                    self::ensure((int)$stamp<=$now&&self::privateFile("$dir/$stamp.tvs")&&filesize("$dir/$stamp.tvs")===(int)$match[2]);
                }
                self::transfer("$dir/$stamp.tvs",$test,$secret,false);
                self::inspect($test,$secret);
                if ($command==='verify') return null;
                self::cleanCopy(self::database($test),$secret,$now);
                self::inspect($test,$secret);
                if ($command==='quarantine-copy') {
                    // Аварийный разбор при потере исходной базы. Такая копия не прошла сверку.
                    self::ensure(!file_exists("$base/tusovka-v1.sqlite")&&!is_link("$base/tusovka-v1.sqlite"));
                    $target="$dir/quarantine-$stamp.sqlite";
                } else {
                    [$stale,$missing]=self::differences($base,$test);
                    if ($command==='verify-restore') return compact('stamp','stale','missing');
                    self::ensure(!$stale&&!$missing);
                    $target="$dir/restored-$stamp.sqlite";
                }
                self::ensure(!file_exists($target)&&!is_link($target)&&rename($test,$target));
                return null;
            }
            $archive="$dir/$now.tvs";
            self::ensure(!file_exists($archive)&&!is_link($archive));
            self::snapshot($base,$snapshot,$secret,$now);
            self::transfer($snapshot,$pending,$secret,true);
            $digest=hash_file('sha256',$snapshot);
            self::ensure(is_string($digest)&&unlink($snapshot));
            self::transfer($pending,$test,$secret,false);
            self::ensure(hash_equals($digest,hash_file('sha256',$test)));
            self::inspect($test,$secret);
            // Контрольный прогон до ротации и выгрузки. Не меняет отметку verified.
            if ($command==='verify-fresh') {
                self::cleanCopy(self::database($test),$secret,$now);
                self::inspect($test,$secret);
                [$stale,$missing]=self::differences($base,$test);
                return ['stamp'=>(string)$now,'stale'=>$stale,'missing'=>$missing];
            }
            self::ensure(rename($pending,$archive));
            $record=$now.' '.filesize($archive);
            self::ensure(file_put_contents($status,$record)===strlen($record)&&rename($status,$dir.'/verified'));
            $archives=array_filter(scandir($dir,SCANDIR_SORT_DESCENDING),
                static fn($name)=>preg_match('/^[0-9]{10}\.tvs$/D',$name));
            foreach (array_slice($archives,self::KEEP) as $name) {
                self::ensure(self::privateFile("$dir/$name")&&unlink("$dir/$name"));
            }
            if (file_exists($dir.'/failed')) self::ensure(unlink($dir.'/failed'));
            $localReady=true;
            RemoteBackup::upload($base,$record,$upload);
            return null;
        } catch (Throwable $e) {
            if ($command==='backup' && !$localReady && !file_exists($dir.'/failed')) {
                $marker=@fopen($dir.'/failed','xb');
                if ($marker) fclose($marker);
            }
            throw $e;
        } finally {
            foreach ($temps as $tmp) if (self::privateFile($tmp)) unlink($tmp);
            fclose($lock);
        }
    }
}
