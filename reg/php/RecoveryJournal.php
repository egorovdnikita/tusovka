<?php
declare(strict_types=1);

// Самодостаточный срез журнала и контрольные отпечатки строк. Доступ только из CLI.
final class RecoveryJournal {
    private const LIMIT=16777216;
    private const HOUR=3600;

    private static function check(bool $ok):void {
        if (!$ok) throw new RuntimeException('Сверка журнала не пройдена');
    }

    private static function tables(PDO $db):array {
        $names=$db->query("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'tvs_*' ORDER BY name")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($names as $name) self::check((bool)preg_match('/^tvs_[a-z0-9_]+$/D',$name));
        return array_diff($names,Backup::META,Backup::transientTables($db),['tvs_deletions','tvs_age_access']);
    }

    private static function rows(PDO $db,string $table,string $secret):Generator {
        $pk=[];
        foreach ($db->query("PRAGMA table_info($table)") as $col)
            if ($col['pk']) $pk[]=$col['name'];
        foreach ($db->query("SELECT rowid AS recovery_rowid,* FROM $table ORDER BY rowid",PDO::FETCH_ASSOC) as $row) {
            $id=$row['recovery_rowid'];
            unset($row['recovery_rowid']);
            ksort($row);
            $key=$pk?array_intersect_key($row,array_flip($pk)):$row;
            $tag=static fn($value)=>base64_encode(hash_hmac('sha256',$table."\0".serialize($value),$secret,true));
            yield [$id,$tag($key),$tag($row),(bool)$pk];
        }
    }

    private static function state(PDO $db,string $secret):array {
        $db->beginTransaction();
        $log=$db->query('SELECT * FROM tvs_deletions ORDER BY seq')->fetchAll(PDO::FETCH_ASSOC);
        $seq=(int)$db->query("SELECT seq FROM sqlite_sequence WHERE name='tvs_deletions'")->fetchColumn();
        $age=[];
        if ($db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_age_access'")->fetchColumn()) {
            foreach ($db->query('SELECT * FROM tvs_age_access ORDER BY user_id',PDO::FETCH_ASSOC) as $row) {
                $key=self::user($secret,$row['user_id']);
                unset($row['user_id']);
                $age[$key]=$row;
            }
        }
        $index=[];
        foreach (self::tables($db) as $table) {
            $index[$table]=[];
            foreach (self::rows($db,$table,$secret) as [,$key,$value]) {
                self::check(!isset($index[$table][$key]));
                $index[$table][$key]=$value;
            }
        }
        $db->commit();
        return compact('log','seq','age','index');
    }

    private static function user(string $secret,string $id):string {
        return hash_hmac('sha256',"recovery-user-v1\0".$id,$secret);
    }

    private static function receipt(string $dir):array {
        $path=$dir.'/journal';
        if (!is_file($path)||is_link($path)||(fileperms($path)&0077)||filesize($path)>128) return [];
        return explode(' ',(string)file_get_contents($path));
    }

    public static function ready(string $base,int $now):bool {
        $dir=$base.'/backups';
        $r=self::receipt($dir);
        if (count($r)!==3||!preg_match('/^[0-9]{10}$/D',$r[0])||!preg_match('/^[0-9]{10}$/D',$r[1])
            ||$r[0]>$r[1]||$r[1]>$now||$now-$r[1]>=self::HOUR+900
            ||!preg_match('/^[a-f0-9]{64}$/D',$r[2])) return false;
        $file="$dir/$r[0]-$r[1].tvj";
        return !is_link($file)&&is_file($file)&&stat($file)['nlink']===1&&!(fileperms($file)&0077)
            &&filesize($file)>40&&filesize($file)<=self::LIMIT+65536
            &&is_file("$dir/$r[0].tvs")&&!is_link("$dir/$r[0].tvs");
    }

    public static function publish(string $base,string $secret,int $now):void {
        $dir=$base.'/backups';
        self::check(PHP_SAPI==='cli'&&strlen($secret)===32&&realpath($dir)===$dir&&!(fileperms($dir)&0077));
        $lock=fopen($dir,'r');
        self::check($lock!==false);
        if (!flock($lock,LOCK_EX|LOCK_NB)) return;
        $tmp=$dir.'/journal.tmp';
        try {
            umask(0077);
            $record=$dir.'/verified';
            self::check(!is_link($record)&&is_file($record)&&filesize($record)<128
                &&preg_match('/^([0-9]{10}) ([0-9]+)$/D',file_get_contents($record),$m)===1);
            $stamp=$m[1];
            $file="$dir/$stamp.tvs";
            self::check($stamp<=$now&&!is_link($file)&&is_file($file)&&filesize($file)===(int)$m[2]);
            $sha=hash_file('sha256',$file);
            self::check(is_string($sha));
            $state=self::state(openLive($base,false,true),$secret);
            $body=json_encode(compact('stamp','sha','state'),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
            self::check(strlen($body)<self::LIMIT);
            $digest=hash('sha256',$body);
            $last=self::receipt($dir);
            if ($last) {
                self::check(count($last)===3&&ctype_digit($last[1])&&$last[1]<=$now);
                if ($last[2]===$digest&&$now-$last[1]<self::HOUR&&self::ready($base,$now)) return;
            }
            $nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
            $bytes=$nonce.sodium_crypto_secretbox(gzencode($now."\n".$body),$nonce,hash_hkdf('sha256',$secret,32,'journal-v1'));
            self::check(!is_link($tmp));
            if (file_exists($tmp)) self::check(is_file($tmp)&&unlink($tmp));
            self::save($tmp,$bytes);
            $target="$dir/$stamp-$now.tvj";
            self::check(!is_link($target)&&rename($tmp,$target));
            self::save($tmp,"$stamp $now $digest");
            self::check(rename($tmp,$dir.'/journal'));
            // Один последний срез на архив. Старый срез убираем только после записи нового.
            foreach (scandir($dir) as $name) {
                if (!preg_match('/^([0-9]{10})-[0-9]{10}\.tvj$/D',$name,$match)) continue;
                $path="$dir/$name";
                if ($path===$target||($match[1]!==$stamp&&is_file("$dir/$match[1].tvs"))) continue;
                self::check(!is_link($path)&&is_file($path)&&unlink($path));
            }
        } finally {
            if (is_file($tmp)&&!is_link($tmp)) unlink($tmp);
            fclose($lock);
        }
    }

    private static function save(string $file,string $data):void {
        $out=fopen($file,'xb');
        self::check($out!==false);
        try {
            self::check(fwrite($out,$data)===strlen($data)&&fflush($out)&&fsync($out));
        } finally { fclose($out); }
    }

    public static function read(string $dir,string $stamp,int $at,int $cutoff,string $secret):array {
        self::check(PHP_SAPI==='cli'&&strlen($secret)===32&&preg_match('/^[0-9]{10}$/D',$stamp)
            &&$stamp<=$at&&$at<=$cutoff&&$cutoff-$at<self::HOUR+900&&$at-$stamp<108000);
        $path="$dir/$stamp-$at.tvj";
        self::check(!is_link($path)&&is_file($path)&&stat($path)['nlink']===1&&!(fileperms($path)&0077)
            &&filesize($path)>40&&filesize($path)<=self::LIMIT+65536);
        $bytes=file_get_contents($path);
        $cipher=sodium_crypto_secretbox_open(substr($bytes,24),substr($bytes,0,24),hash_hkdf('sha256',$secret,32,'journal-v1'));
        self::check(is_string($cipher));
        $plain=gzdecode($cipher,self::LIMIT+16);
        self::check(is_string($plain)&&str_starts_with($plain,$at."\n"));
        $data=json_decode(substr($plain,11),true,12,JSON_THROW_ON_ERROR);
        self::check($data['stamp']===$stamp&&hash_equals($data['sha'],hash_file('sha256',"$dir/$stamp.tvs")));
        return $data['state'];
    }

    // Только для одноразовой, уже проверенной копии. Любой конфликт блокирует результат.
    public static function reconcile(PDO $db,string $secret,array $state):array {
        $db->exec('PRAGMA foreign_keys=ON');
        $db->beginTransaction();
        $db->exec('PRAGMA defer_foreign_keys=ON');
        $index=$state['index'];
        $removed=0;
        foreach (self::tables($db) as $table) {
            $drop=[];
            foreach (self::rows($db,$table,$secret) as [$id,$key,$value,$hasKey]) {
                if (isset($index[$table][$key])) {
                    self::check(hash_equals($index[$table][$key],$value));
                    unset($index[$table][$key]);
                } else {
                    self::check($hasKey&&isset($index[$table])&&!in_array($table,Backup::STRICT,true));
                    $drop[]=(int)$id;
                }
            }
            foreach ($drop as $id) $removed+=$db->exec("DELETE FROM $table WHERE rowid=$id");
        }
        foreach (Backup::STRICT as $table) self::check(empty($index[$table]));
        $age=$state['age'];
        $updated=0;
        if ($db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_age_access'")->fetchColumn()) {
            $update=$db->prepare('UPDATE tvs_age_access SET confirmed_at=?,agreement_version=?,privacy_version=?,restricted_at=?,report_id=? WHERE user_id=?');
            foreach ($db->query('SELECT * FROM tvs_age_access',PDO::FETCH_ASSOC)->fetchAll() as $old) {
                $id=$old['user_id'];
                $key=self::user($secret,$id);
                self::check(isset($age[$key]));
                $row=$age[$key];
                unset($old['user_id'],$age[$key]);
                if ($old===$row) continue;
                $update->execute([$row['confirmed_at'],$row['agreement_version'],$row['privacy_version'],$row['restricted_at'],$row['report_id'],$id]);
                $updated++;
            }
        }
        self::check(!$age);
        $seq=$state['seq'];
        $previous=(int)$db->query("SELECT seq FROM sqlite_sequence WHERE name='tvs_deletions'")->fetchColumn();
        self::check($previous<=$seq);
        // Снимок может содержать локальные события очистки. Срез подписан и
        // хранит полную последовательность оставшихся после ротации событий.
        $db->exec('DELETE FROM tvs_deletions');
        $insert=$db->prepare('INSERT INTO tvs_deletions(seq,removed,subject,category,item,reason,method) VALUES(?,?,?,?,?,?,?)');
        $last=0;
        foreach ($state['log'] as $row) {
            self::check(($last===0||$row['seq']===$last+1)&&$row['seq']>$last&&$row['seq']<=$seq);
            $last=$row['seq'];
            $insert->execute([$last,$row['removed'],$row['subject'],$row['category'],$row['item'],$row['reason'],$row['method']]);
        }
        self::check(!$state['log']||$last===$seq);
        $db->exec("DELETE FROM sqlite_sequence WHERE name='tvs_deletions'");
        $db->prepare("INSERT INTO sqlite_sequence(name,seq) VALUES('tvs_deletions',?)")->execute([$seq]);
        // На новом диске нет старых JSONL. Воссоздаём из событий, без старых отметок об экспорте.
        if ($db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_deletion_exports'")->fetchColumn())
            $db->exec('DELETE FROM tvs_deletion_exports');
        $db->commit();
        $result=self::state($db,$secret);
        self::check($result['age']===$state['age']&&$result['log']===$state['log']&&$result['seq']===$seq);
        foreach ($result['index'] as $table=>$rows) {
            self::check(!array_diff_assoc($rows,$state['index'][$table]??[]));
            if (in_array($table,Backup::STRICT,true)) self::check(count($rows)===count($state['index'][$table]??[]));
        }
        return compact('seq','removed','updated')+['events'=>count($state['log'])];
    }
}
