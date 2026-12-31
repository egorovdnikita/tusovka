<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require_once __DIR__.'/mailbox.php';
function check(bool $value):void {if (!$value) throw new RuntimeException('Ошибка теста копирования');}
function blocked(Closure $fn):void {
    try { $fn(); } catch (RuntimeException $e) { return; }
    throw new RuntimeException('Ожидался отказ');
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($root),'tusovka-live.'));
$base=$root.'/fixture';
check(mkdir($base,0700)&&ini_set('open_basedir',$base)!==false);
$dir=$base.'/backups';
$key=str_repeat('fixture-',4);
file_put_contents($base.'/object-storage.json',json_encode([
    'bucket'=>'example-bucket','accessId'=>'fixture-user-01','secret'=>str_repeat('example-',4)]));
chmod($base.'/object-storage.json',0600);
$upload=static fn($url,$headers,$file)=>[200,md5_file($file)];
$now=time();
$stamp=(string)$now;
check(!Backup::ready($base,$now));
blocked(fn()=>openLive($base,false));
check(!file_exists($base.'/tusovka-v1.sqlite'));
$db=openLive($base);
$email=mailbox('backup');
$emailHash=hash_hmac('sha256',"email\0".$email,$key);
$db->exec("PRAGMA journal_mode=WAL;
    INSERT INTO tvs_email_users VALUES ('$emailHash','owner','Участник','test');
    INSERT INTO tvs_board_meetings VALUES ('id','owner','draft','Встреча','Место',0,1,'test',zeroblob(140000),NULL);
    INSERT INTO tvs_board_meetings VALUES ('future','owner','new','Учёба','Парк',$now+7200,$now,'svfu',NULL,NULL);
    INSERT INTO tvs_board_meetings VALUES ('old','owner','old','Завершено','Парк',$now-90000,1,'svfu',NULL,NULL);
    INSERT INTO tvs_board_meetings VALUES ('recent','owner','recent','Вчера','Парк',$now-88200+120,1,'svfu',NULL,NULL);
    INSERT INTO tvs_board_reports VALUES (1,'id','owner','test',1);
    INSERT INTO tvs_board_reactions VALUES ('id','owner');
    INSERT INTO tvs_email_sessions VALUES ('session','$emailHash',$now+600);
    INSERT INTO tvs_email_challenges VALUES ('test','hash','proof',1,1,1);
    INSERT INTO tvs_email_sends VALUES ('hash','sample',1,'test')");
$a=new Accounts($db,$key,1,static function(){throw new RuntimeException();});
$a->limitRequests('/auth-api/start',[],'','192.0.2.1');
// Сохраняем и проверяем также старую базу, в которой ещё нет таблицы выбора.
Backup::run($base,$key,'backup','',$now-86400,$upload);
Backup::run($base,$key,'verify',(string)($now-86400));
$db->exec("CREATE TABLE tvs_profile_schools (user_id TEXT PRIMARY KEY NOT NULL
    REFERENCES tvs_email_users(id) ON DELETE CASCADE,school TEXT NOT NULL);
    INSERT INTO tvs_profile_schools VALUES ('owner','svfu');
    CREATE TABLE tvs_board_join_days (member_id TEXT,meeting_id TEXT,day INTEGER);
    INSERT INTO tvs_board_join_days VALUES ('owner','id',12345)");
// При восстановлении исключаем старые привязки и подписки.
$code='';
$contacts=new Accounts($db,$key,1,static function($email,$value)use(&$code){$code=$value;},'',true);
$session=str_repeat('a',64);
$digest=hash_hmac('sha256',"session\0".$session,$key);
$db->prepare("INSERT INTO tvs_email_sessions VALUES (?,?,?)")->execute([$digest,$emailHash,time()+600]);
$who=['user'=>['id'=>'owner'],'token'=>$session];
$contacts->confirmAge($session,['profileId'=>'owner','adult'=>true,'agreement'=>$contacts->agreementVersion(),
    'privacy'=>$contacts->privacyVersion()]);
$db->exec("CREATE TABLE tvs_telegram_links(user_id TEXT,identity TEXT,handle TEXT,sealed TEXT,consent TEXT,accepted INTEGER,saved INTEGER);
    INSERT INTO tvs_telegram_links VALUES('owner','fake','fixture','test_user','v',1,1);
    CREATE TABLE tvs_telegram_challenges(expires INTEGER);
    INSERT INTO tvs_telegram_challenges VALUES(1)");
$contacts->atomic(static fn()=>$db->exec('DELETE FROM tvs_telegram_links'),operation:'retention',clock:$now);
$db->exec("INSERT INTO tvs_telegram_links VALUES('owner','fake','fixture','test_user','v',1,1)");
DeletionLog::export($db,$base,$key,$now);
$events=$db->query('SELECT * FROM tvs_deletions ORDER BY seq')->fetchAll();
check(count($events)>0);
$db->exec("CREATE TABLE tvs_push_subscriptions(endpoint TEXT);INSERT INTO tvs_push_subscriptions VALUES('fixture')");
Backup::run($base,$key,'backup','',$now,$upload);
check(Backup::ready($base,$now)&&!Backup::ready($base,$now+108000));
$archive="$dir/$stamp.tvs";
check((fileperms($archive)&0777)===0600&&(fileperms($dir)&0777)===0700);
$bytes=file_get_contents($archive);
check(!str_contains($bytes,'SQLite format')&&!str_contains($bytes,'Встреча'));
check((int)$db->query('SELECT count(*) FROM tvs_email_sessions')->fetchColumn()===2);
blocked(fn()=>Backup::run($base,'other-'.$key,'verify',$stamp));
blocked(fn()=>Backup::run($base,$key,'restore-copy','../badpath'));
foreach ([substr($bytes,0,-1),$bytes.'x',substr_replace($bytes,~$bytes[75],75,1)] as $broken) {
    file_put_contents($archive,$broken);
    clearstatcache();
    blocked(fn()=>Backup::run($base,$key,'verify',$stamp));
    check(!file_exists("$dir/check.tmp"));
}
file_put_contents($archive,$bytes);
clearstatcache();
$db->exec("UPDATE tvs_email_users SET name='Другое имя'; UPDATE tvs_profile_schools SET school='agatu'");
$audit=static fn()=>Backup::run($base,$key,'verify-restore','',$now+180);
$restore=static fn()=>Backup::run($base,$key,'restore-copy',$stamp,$now+180);
$unsafe=static function()use($dir,$stamp,$restore):void {
    blocked($restore);
    check(!file_exists("$dir/restored-$stamp.sqlite")&&!file_exists("$dir/check.tmp"));
};
$outdated=$audit();
sort($outdated['stale']);
check($outdated===['stamp'=>$stamp,'stale'=>['tvs_email_users','tvs_profile_schools'],'missing'=>[]]);
$unsafe();
check($db->query('SELECT name FROM tvs_email_users')->fetchColumn()==='Другое имя');
$db->exec("UPDATE tvs_email_users SET name='Участник'; UPDATE tvs_profile_schools SET school='svfu'");
check($audit()===['stamp'=>$stamp,'stale'=>[],'missing'=>[]]);
blocked(fn()=>Backup::run($base,$key,'quarantine-copy',$stamp,$now+180));
$readonly=openLive($base,false,true);
blocked(fn()=>$readonly->exec("UPDATE tvs_email_users SET name='Ошибка'"));
$readonly=null;
$db->exec('CREATE TEMP TABLE saved_age AS SELECT * FROM tvs_age_access');
// После снимка удалили профиль, отозвали участие или сняли публикацию.
foreach (["DELETE FROM tvs_email_users WHERE id='owner'",
    "DELETE FROM tvs_board_reactions","UPDATE tvs_board_meetings SET starts=0 WHERE id='future'",
    "DELETE FROM tvs_board_reports"] as $change) {
    $db->exec($change);
    check($audit()['stale']!==[]);
    $unsafe();
    if (str_contains($change,'email_users')) {
        $db->exec("INSERT INTO tvs_email_users VALUES ('$emailHash','owner','Участник','test');
            INSERT OR IGNORE INTO tvs_profile_schools VALUES ('owner','svfu')");
        $db->exec('INSERT OR IGNORE INTO tvs_age_access SELECT * FROM saved_age');
    } elseif (str_contains($change,'reactions')) $db->exec("INSERT INTO tvs_board_reactions VALUES ('id','owner')");
    elseif (str_contains($change,'reports')) $db->exec("INSERT INTO tvs_board_reports VALUES (1,'id','owner','test',1)");
    else $db->exec("UPDATE tvs_board_meetings SET starts=$now+7200 WHERE id='future'");
}
$db->exec("CREATE TABLE tvs_contact_blocks(owner_id TEXT,member_id TEXT,blocked INTEGER);
    INSERT INTO tvs_contact_blocks VALUES ('owner','member',1)");
check($audit()['missing']===['tvs_contact_blocks']);
$unsafe();
$db->exec('DELETE FROM tvs_contact_blocks');
check($audit()===['stamp'=>$stamp,'stale'=>[],'missing'=>[]]);
$db->exec("INSERT INTO tvs_deletions(removed,subject,category,item,reason,method)
    VALUES ($now,'test','test','','test','delete')");
check($audit()['missing']===['tvs_deletions']);
$unsafe();
// Свежая копия уже включает изменение. Она не заменяет плановый архив.
$marker=file_get_contents("$dir/verified");
$fresh=Backup::run($base,$key,'verify-fresh','',$now+180,static function(){throw new RuntimeException('Выгрузка запрещена');});
check($fresh===['stamp'=>(string)($now+180),'stale'=>[],'missing'=>[]]);
check(!file_exists($dir.'/'.($now+180).'.tvs')&&file_get_contents("$dir/verified")===$marker);
check($audit()['missing']===['tvs_deletions']);
$db->exec("DELETE FROM tvs_deletions WHERE subject='test'");
check(!glob($dir.'/*.tmp')&&hash_file('sha256',$archive)===hash('sha256',$bytes));
$restore();
blocked(fn()=>Backup::run($base,$key,'restore-copy',$stamp));
$recovered=new PDO("sqlite:$dir/restored-$stamp.sqlite");
check($recovered->query('SELECT * FROM tvs_deletions ORDER BY seq')->fetchAll()===$events);
check(!DeletionLog::ready($recovered,$now+180));
check($db->query('SELECT * FROM tvs_deletions ORDER BY seq')->fetchAll()===$events);
check($recovered->query('SELECT user_id,school FROM tvs_profile_schools')->fetchAll(PDO::FETCH_KEY_PAIR)===['owner'=>'svfu']);
check($db->query('SELECT school FROM tvs_profile_schools')->fetchColumn()==='svfu');
check($recovered->query('SELECT name FROM tvs_email_users')->fetchColumn()==='Участник');
check($db->query('SELECT name FROM tvs_email_users')->fetchColumn()==='Участник');
check((int)$recovered->query('SELECT length(cover) FROM tvs_board_meetings WHERE starts=0')->fetchColumn()===140000);
check((int)$recovered->query('SELECT count(*) FROM tvs_board_reports JOIN tvs_board_reactions USING(meeting_id)')->fetchColumn()===1);
check((int)$recovered->query('SELECT count(*) FROM tvs_board_join_days')->fetchColumn()===0);
check((int)$recovered->query("SELECT count(*) FROM tvs_board_meetings WHERE id IN ('old','recent')")->fetchColumn()===0);
check((int)$db->query("SELECT count(*) FROM tvs_board_meetings WHERE id IN ('old','recent')")->fetchColumn()===2);
check((int)$recovered->query('SELECT count(*) FROM tvs_telegram_links')->fetchColumn()===0);
check(!str_contains(file_get_contents("$dir/restored-$stamp.sqlite"),'test_user'));
foreach (['tvs_email_sessions','tvs_email_sends','tvs_email_challenges','tvs_request_limits','tvs_telegram_challenges','tvs_push_subscriptions'] as $name)
    check((int)$recovered->query("SELECT count(*) FROM $name")->fetchColumn()===0);
$lock=fopen($dir,'r');
check(flock($lock,LOCK_EX|LOCK_NB));
blocked(fn()=>Backup::run($base,$key,'backup','',$now+1));
fclose($lock);
$db=null;
unset($a);
$source=$base.'/tusovka-v1.sqlite';
check(rename($source,$source.'.offline'));
blocked(fn()=>Backup::run($base,$key,'backup','',$now+1));
check(!file_exists($source)&&!Backup::ready($base,$now+1));
Backup::run($base,$key,'verify',$stamp);
blocked($audit);
check(!file_exists($source)&&!file_exists("$dir/check.tmp"));
Backup::run($base,$key,'quarantine-copy',$stamp,$now+180);
check(is_file("$dir/quarantine-$stamp.sqlite")&&(fileperms("$dir/quarantine-$stamp.sqlite")&0777)===0600);
check(rename($source.'.offline',$source));
for ($i=1;$i<=7;$i++) Backup::run($base,$key,'backup','',$now+86400*$i,$upload);
check(count(glob($dir.'/*.tvs'))===7&&!file_exists($archive)&&!glob($dir.'/*.tmp'));
check(Backup::ready($base,$now+7*86400));
echo "Проверены восстановление WAL, защита от возврата удалений, снятий, старых данных и утраты блокировок, карантин, ротация и целостность архива\n";
