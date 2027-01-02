<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
function check(bool $ok):void { if (!$ok) throw new RuntimeException('Ошибка проверки журнала'); }
function blocked(Closure $action):void {
    try { $action(); } catch (RuntimeException) { return; }
    throw new RuntimeException('Восстановление должно быть заблокировано');
}
umask(0077);
$root=getenv('TEST_PATH');
check(!function_exists('mail')&&!function_exists('curl_exec')&&str_starts_with(basename($root),'tusovka-live.'));
$base="$root/source";
$mac="$root/isolated";
$dir="$mac/backups";
check(mkdir($base)&&mkdir($mac)&&mkdir($dir)&&ini_set('open_basedir',$root)!==false);
$secret=str_repeat('fixture-',4);
$t=time();
$stamp=(string)$t;
$db=openLive($base);
DeletionLog::begin($db);

$db->exec("INSERT INTO tvs_email_users VALUES ('old','forget','Старое имя','test'),('active','keep','Сохранить','test');
    INSERT INTO tvs_board_meetings VALUES ('event','keep','draft','Пример','Парк',$t+7200,$t,'svfu',NULL,NULL);
    INSERT INTO tvs_board_reactions VALUES ('event','forget')");
$accounts=new Accounts($db,$secret,1,static fn()=>false);
$accounts->restrictAge('forget',1,true);
$accounts->restrictAge('keep',2,true);
Backup::run($base,$secret,'backup','',$t);
check(copy("$base/backups/$stamp.tvs","$dir/$stamp.tvs"));
$put=static function($at)use($base,$secret,$stamp,$dir) {
    RecoveryJournal::publish($base,$secret,$at);
    $files=glob("$base/backups/*.tvj");
    check(count($files)===1);
    $path=$files[0];
    check((fileperms($path)&0777)===0600&&!str_contains(file_get_contents($path),'Старое имя'));
    if (!file_exists("$dir/".basename($path))) check(copy($path,"$dir/".basename($path)));
};
file_put_contents("$base/backups/journal","$stamp $t ".str_repeat('a',64));
check(!RecoveryJournal::ready($base,$t));
$put($t+1);
$put($t+2);
check(count(glob("$dir/*"))===2&&RecoveryJournal::ready($base,$t+2));
$db->exec("DELETE FROM tvs_board_reactions; DELETE FROM tvs_email_users WHERE id='forget';
    UPDATE tvs_age_access SET restricted_at=NULL,report_id=NULL,confirmed_at=2 WHERE user_id='keep'");
DeletionLog::finish($db,$secret,$t+5,'removeProfile');
$seq=(int)$db->query('SELECT max(seq) FROM tvs_deletions')->fetchColumn();
check($seq>=2);
$old="$base/backups/$stamp-".($t+1).'.tvj';
check(unlink($old)&&!RecoveryJournal::ready($base,$t+6));
$at=$t+7;
$put($at);
check(count(glob("$dir/*"))===3);
$put($at+3600);
check(count(glob("$dir/*"))===4&&!RecoveryJournal::ready($base,$at+8100));
$db->exec("UPDATE tvs_email_users SET name='Новое имя' WHERE id='keep'");
$put($at+3610);
// После снимка появилась жалоба. Затем имитируем разрыв в номерах журнала.
$db->exec("UPDATE tvs_email_users SET name='Сохранить' WHERE id='keep';
    INSERT INTO tvs_board_reports VALUES (1,'event','keep','test',1)");
$put($at+3620);
$db->exec("DELETE FROM tvs_board_reports;
    DELETE FROM tvs_deletions WHERE seq=$seq;
    INSERT INTO tvs_deletions(removed,subject,category,item,reason,method) VALUES(1,'test','test','test','test','test')");
$put($at+3630);
Backup::run($base,$secret,'backup','',$t+86400);
RecoveryJournal::publish($base,$secret,$t+86401);
check(count(glob("$base/backups/*.tvj"))===2);
check(unlink("$base/backups/$stamp.tvs"));
RecoveryJournal::publish($base,$secret,$t+90500);
check(count(glob("$base/backups/*.tvj"))===1);
$accounts=$db=null;
check(ini_set('open_basedir',$mac)!==false);
$run=fn($time,$until,$key=null)=>Backup::rehearse($mac,$key??$secret,$stamp,$time,$until);
$stats=$run($at,$at+10);
check($stats['seq']===$seq&&$stats['events']>0&&$stats['removed']===2&&$stats['updated']===1);
foreach ([$at+3610,$at+3620,$at+3630] as $reject) {
    blocked(fn()=>$run($reject,$reject+10));
    check(!file_exists("$dir/rehearsal.tmp"));
}
blocked(fn()=>$run($at,$at+4500));
blocked(fn()=>$run($at,$at-1));
blocked(fn()=>$run($at+42,$at+50));
blocked(fn()=>$run($at,$at,str_repeat('x',32)));
$journal="$dir/$stamp-$at.tvj";
$original=file_get_contents($journal);
file_put_contents($journal,$original.'x');
blocked(fn()=>$run($at,$at));
file_put_contents($journal,$original);
file_put_contents("$dir/$stamp.tvs",'x',FILE_APPEND);
blocked(fn()=>$run($at,$at));
check(!file_exists("$dir/rehearsal.tmp")&&!file_exists("$mac/tusovka-v1.sqlite"));
echo "OK: изолированное восстановление, удаление, возраст, повтор, отказ, срок и подмена\n";
