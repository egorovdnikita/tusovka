<?php
declare(strict_types=1);

// Независимая проверка из cron. Внешнему API передаётся только имя публичного workflow.
final class Watchdog {
    private const SITE='https://__REG_HOST__';
    private const RUNS='https://api.github.com/repos/egorovdnikita/tusovka/actions/workflows/reg-monitor.yml/runs?branch=main&event=schedule&status=success&per_page=1';
    private const LABELS=[
        'site'=>'Не прошла проверка сайта или резервной копии',
        'late'=>'Больше часа нет успешной плановой проверки GitHub',
        'unknown'=>'Не удалось проверить расписание GitHub'
    ];

    private static function read(string $url,bool $session=false):string {
        $handle=curl_init($url);
        $options=[CURLOPT_USERAGENT=>'Tusovka-Health/1',CURLOPT_FOLLOWLOCATION=>false,
            CURLOPT_CONNECTTIMEOUT=>5,CURLOPT_TIMEOUT=>12,CURLOPT_RETURNTRANSFER=>true,
            CURLOPT_MAXFILESIZE=>3000000];
        if ($session) $options+=[CURLOPT_HTTPHEADER=>['Origin: '.self::SITE,'Content-Type: application/json'],
            CURLOPT_POSTFIELDS=>'{"checkBoard":true}'];
        curl_setopt_array($handle,$options);
        $body=curl_exec($handle);
        if (!is_string($body)||curl_getinfo($handle,CURLINFO_RESPONSE_CODE)!==200) throw new RuntimeException();
        return $body;
    }

    private static function healthy(Closure $read):bool {
        $html=$read(self::SITE.'/?check='.time());
        if (!preg_match('/name="build-revision" content="([a-f0-9]{40})"/',$html,$revision)) return false;
        foreach (['css','js'] as $ext) {
            if (!preg_match('~(?:href|src)="(tusovka-[a-f0-9]{12}[.]'.$ext.')" integrity="sha384-([A-Za-z0-9+/]{64})"~',$html,$asset)||
                base64_encode(hash('sha384',$read(self::SITE.'/'.$asset[1]),true))!==$asset[2]) return false;
        }
        $s=json_decode($read(self::SITE.'/auth-api/session',true),true,8,JSON_THROW_ON_ERROR);
        if (($s['revision']??null)!==$revision[1]||!array_key_exists('user',$s)||$s['user']!==null) return false;
        foreach (['active','boardReady','documentsReady','moderationReady','mailReady','backupReady','retentionReady'] as $key)
            if (($s[$key]??null)!==true) return false;
        return true;
    }

    private static function issues(Closure $read,int $now):array {
        $issues=[];
        try { $ok=self::healthy($read); } catch (Throwable) { $ok=false; }
        if (!$ok) $issues[]='site';
        try {
            $data=json_decode($read(self::RUNS),true,16,JSON_THROW_ON_ERROR);
            $rows=$data['workflow_runs']??null;
            if (!is_array($rows)) throw new RuntimeException();
            $last=0;
            if ($rows) {
                $row=$rows[0];
                $last=strtotime($row['updated_at']??'');
                if (!$last||$last>$now+120||($row['conclusion']??'')!=='success'||($row['event']??'')!=='schedule'
                    ||($row['head_branch']??'')!=='main') throw new RuntimeException();
            }
            if ($last<$now-3600) $issues[]='late';
        } catch (Throwable) { $issues[]='unknown'; }
        return $issues;
    }

    private static function notify(string $to,string $text):void {
        if (!$to||Accounts::address($to)!==$to) throw new RuntimeException();
        $subject='=?UTF-8?B?'.base64_encode('Тусовка · Мониторинг').'?=';
        $body=chunk_split(base64_encode($text),76,"\r\n");
        if (function_exists('proc_open')&&function_exists('proc_close')) {
            sendDirect("To: $to\nFrom: ".SENDER."\nSubject: $subject\nAuto-Submitted: auto-generated\n".
                "MIME-Version: 1.0\nContent-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: base64\n\n".$body);
        } elseif (!function_exists('mail')||trim((string)ini_get('mail.force_extra_parameters'))!==''
            ||!in_array(trim((string)ini_get('sendmail_path')),['/usr/sbin/sendmail -t -i','/usr/sbin/sendmail -t -i -f '.SENDER],true)
            ||!mail($to,$subject,$body,['From'=>SENDER,'Content-Type'=>'text/plain; charset=UTF-8',
                'Content-Transfer-Encoding'=>'base64','Auto-Submitted'=>'auto-generated'],'-f'.SENDER)) throw new RuntimeException();
    }

    public static function status(string $base):array {
        $path=$base.'/monitor.json';
        if (!is_file($path)||is_link($path)||filesize($path)>1024) return [];
        $state=json_decode((string)file_get_contents($path),true);
        return is_array($state)?$state:[];
    }

    public static function run(string $base,string $operator,int $now,?Closure $read=null,?Closure $notify=null):void {
        if (PHP_SAPI!=='cli') throw new RuntimeException();
        $lock=fopen($base.'/monitor.lock','c');
        if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) throw new RuntimeException();
        try {
            $before=self::status($base);
            $issues=self::issues($read??self::read(...),$now);
            $active=$before['sent']??false;
            $failed=false;
            // Один инцидент до полного восстановления, даже если причина временно меняется.
            if ((bool)$issues!==$active) {
                $text=$issues?implode(". ",array_map(fn($id)=>self::LABELS[$id],$issues)):'Проверки снова проходят';
                try {
                    ($notify??self::notify(...))($operator,$text.".\n".gmdate('d.m.Y H:i',$now).' UTC');
                    $active=(bool)$issues;
                } catch (Throwable) { $failed=true; }
            }
            $state=['checked'=>$now,'issues'=>$issues,'sent'=>$active,'mailFailed'=>$failed];
            $tmp=$base.'/monitor.json.tmp';
            if (!file_put_contents($tmp,json_encode($state,JSON_THROW_ON_ERROR))||!rename($tmp,$base.'/monitor.json'))
                throw new RuntimeException();
            if ($failed) throw new RuntimeException();
        } finally { fclose($lock); }
    }
}
