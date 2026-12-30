<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Журнал, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function refuse(Closure $fn):void {
    try { $fn(); } catch (RuntimeException $e) { return; }
    throw new RuntimeException('Ожидался отказ');
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($root),'tusovka-live.'));
$base=$root.'/journal';
check(mkdir($base,0700)&&ini_set('open_basedir',$base)!==false);
$db=openLive($base);
$key=str_repeat('test',8);
$a=new Accounts($db,$key,1,static fn()=>false);
$now=strtotime('2028-02-29 23:59:40 +0900');
$dir=$base.'/deletions-v1';
$file=$dir.'/2028-02-29.jsonl';
$run=static fn($time)=>DeletionLog::export($db,$base,$key,$time);
$one=static fn($sql)=>$db->query($sql)->fetchColumn();
check(!DeletionLog::ready($db,$now));
$db->exec("INSERT INTO tvs_email_users VALUES('mail-value','profile-value','name-value','emoji-value');
    INSERT INTO tvs_board_meetings VALUES('meeting-value','profile-value','draft-value','title-value','place-value',1,1,'test',zeroblob(10),NULL);
    INSERT INTO tvs_board_meetings VALUES('protected','profile-value','held','held', 'held',1,1,'test',NULL,NULL);
    INSERT INTO tvs_board_reports VALUES(1,'protected','member-value','reason-value',1);
    INSERT INTO tvs_board_reactions VALUES('meeting-value','member-value');
    INSERT INTO tvs_email_sessions VALUES('cookie-value','mail-value',1);
    INSERT INTO tvs_email_challenges VALUES('id-value','mail-value','proof-value',1,1,1);
    CREATE TABLE tvs_board_points (meeting_id TEXT REFERENCES tvs_board_meetings(id) ON DELETE CASCADE);
    INSERT INTO tvs_board_points VALUES('meeting-value')");
$a->atomic(static fn()=>null);
$db->exec("CREATE TRIGGER stop_log BEFORE INSERT ON tvs_deletions BEGIN SELECT RAISE(ABORT,'fixture'); END");
refuse(fn()=>Retention::run($db,$a,$now));
check($one('SELECT count(*) FROM tvs_board_meetings')===2&&$one('SELECT count(*) FROM tvs_deletions')===0);
check(!Retention::ready($db,$now));
$db->exec('DROP TRIGGER stop_log');
Retention::run($db,$a,$now);
check($one('SELECT id FROM tvs_board_meetings')==='protected');
check($one('SELECT count(*) FROM tvs_deletions')===6);
check($one("SELECT count(*) FROM tvs_deletions WHERE category='Координаты встречи'")===1);
check($one("SELECT count(DISTINCT subject) FROM tvs_deletions")===3);
check($one("SELECT count(*) FROM tvs_deletions WHERE category='Жалоба заявителя'")===0);
$run($now);
check(!file_exists($file)&&DeletionLog::ready($db,$now)&&!DeletionLog::ready($db,$now+900));
check((fileperms($dir)&0777)===0700);
$target=$base.'/protected';
file_put_contents($target,'private');
check(symlink($target,$file));
refuse(fn()=>$run($now+60));
check(file_get_contents($target)==='private'&&$one('SELECT count(*) FROM tvs_deletions')===6);
unlink($file);
$db->exec("CREATE TRIGGER stop_export BEFORE INSERT ON tvs_deletion_exports WHEN NEW.day>0 BEGIN SELECT RAISE(ABORT,'fixture'); END");
refuse(fn()=>$run($now+60));
check(is_file($file)&&$one('SELECT count(*) FROM tvs_deletion_exports WHERE day>0')===0);
$db->exec('DROP TRIGGER stop_export');
$bytes=file_get_contents($file);
check(!str_contains($bytes,'-value')&&!str_contains($bytes,$key)&&!str_contains($bytes,'protected'));
check((fileperms($file)&0777)===0600);
$lines=file($file,FILE_IGNORE_NEW_LINES);
check(count($lines)===6);
foreach ($lines as $line) {
    $event=json_decode($line,true,16,JSON_THROW_ON_ERROR);
    $mac=$event['mac'];
    unset($event['mac']);
    check(hash_equals($mac,hash_hmac('sha256',"export-v1\0".json_encode($event,JSON_THROW_ON_ERROR),$key)));
    check($event['removedAt']==='2028-02-29T23:59:40+09:00'&&$event['category']&&$event['reason']&&$event['system']);
}
$run($now+60);
Retention::run($db,$a,$now+120);
$run($now+120);
check(file_get_contents($file)===$bytes&&$one('SELECT count(*) FROM tvs_deletions')===6);
file_put_contents($file,'changed');
refuse(fn()=>$run($now+180));
check(file_get_contents($file)==='changed');
file_put_contents($file,$bytes);
$run(strtotime('2031-02-28 23:59:59 +0900'));
check(is_file($file));
$run(strtotime('2031-03-02 00:01:00 +0900'));
check(!file_exists($file)&&$one('SELECT count(*) FROM tvs_deletions')===0);
check($one('SELECT count(*) FROM tvs_board_reports')===1);
check($one('PRAGMA integrity_check')==='ok');
echo "Учёт удаления, атомарность, каскады, запрет подмены, повтор выгрузки и три года проверены\n";
