<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
function check(bool $ok):void { if (!$ok) throw new RuntimeException('Мониторинг'); }
$dir=getenv('TEST_PATH').'/monitor';
umask(0077);
check(!function_exists('mail')&&!function_exists('curl_exec')&&mkdir($dir,0700)&&ini_set('open_basedir',$dir)!==false);
$now=time();
$lag=3600;
$down=$changed=$quota=$noMail=false;
$revision=str_repeat('b',40);
$read=static function($url,$session=false)use(&$lag,&$down,&$changed,&$quota,$now,$revision) {
    if (str_starts_with($url,'https://api.github.com/')) {
        if ($quota) throw new RuntimeException();
        check(str_contains($url,'event=schedule&status=success'));
        return json_encode(['workflow_runs'=>[['updated_at'=>gmdate('c',$now-$lag),'head_branch'=>'main',
            'event'=>'schedule','conclusion'=>'success']]]);
    }
    if ($session) return json_encode(['user'=>null,'active'=>true,'boardReady'=>true,'documentsReady'=>true,
        'mailReady'=>true,'moderationReady'=>true,'retentionReady'=>true,'backupReady'=>!$down,'revision'=>$revision]);
    if (str_contains($url,'?check=')) {
        $html='name="build-revision" content="'.$revision.'"';
        foreach (['css','js'] as $ext) $html.=' src="tusovka-123456789abc.'.$ext.'" integrity="sha384-'.base64_encode(hash('sha384',$ext,true)).'"';
        return $html;
    }
    return $changed?'changed':pathinfo($url,PATHINFO_EXTENSION);
};
$mail=[];
$send=static function($to,$text)use(&$mail,&$noMail){
    if ($noMail) throw new RuntimeException();
    check($to==='owner@example.com'&&str_contains($text,'UTC'));
    $mail[]=$text;
};
$run=fn()=>Watchdog::run($dir,'owner@example.com',$now,$read,$send);
$run();check(!$mail&&Watchdog::status($dir)['issues']===[]);
$lag=3601;$run();$run();check(count($mail)===1&&str_contains($mail[0],'Больше часа'));
$quota=true;$run();check(Watchdog::status($dir)['issues']===['unknown']&&count($mail)===1);
$quota=false;$lag=50;$down=true;$run();check(Watchdog::status($dir)['issues']===['site']);
$down=false;$run();$run();check(count($mail)===2&&str_contains($mail[1],'снова'));
$changed=true;$noMail=true;
try { $run(); } catch (RuntimeException) {}
check(Watchdog::status($dir)['mailFailed']&&count($mail)===2);
$noMail=false;$run();$run();check(count($mail)===3&&str_contains($mail[2],'сайта'));
$changed=false;$run();check(count($mail)===4&&!Watchdog::status($dir)['sent']);
check((fileperms($dir.'/monitor.json')&0777)===0600);
echo "Проверены расписание, сбой копии, целостность, недоступность GitHub, повтор и восстановление без отправки писем\n";
