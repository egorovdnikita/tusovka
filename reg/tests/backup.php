<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require_once __DIR__.'/telegram-fake.php';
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
// Архив содержит только шифротекст контактов. Подписок устройств в копии нет.
$code='';
$contacts=new Accounts($db,$key,1,static function($email,$value)use(&$code){$code=$value;},'',true,fakeTelegram());
$session=str_repeat('a',64);
$digest=hash_hmac('sha256',"session\0".$session,$key);
$db->prepare("INSERT INTO tvs_email_sessions VALUES (?,?,?)")->execute([$digest,$emailHash,time()+600]);
$who=['user'=>['id'=>'owner'],'token'=>$session];
$contacts->confirmAge($session,['profileId'=>'owner','adult'=>true,'agreement'=>$contacts->agreementVersion(),
    'privacy'=>$contacts->privacyVersion()]);
$proof=telegramProof($contacts,$who,'test_user');
$approval=confirmedEdit($contacts,$db,$who,$email,['approveTelegramSave'=>true,'telegramProof'=>$proof,
    'contactConsent'=>Accounts::CONTACTS],$code);
$contacts->shareContacts('owner','future',['fields'=>['telegram'=>'test_user'],'save'=>true,'revision'=>null,
    'proof'=>$proof,'approval'=>$approval['telegramSaveApproval']],$now,$session);
telegramStart($contacts,$who);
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
Backup::run($base,$key,'restore-copy',$stamp,$now+180);
blocked(fn()=>Backup::run($base,$key,'restore-copy',$stamp));
$recovered=new PDO("sqlite:$dir/restored-$stamp.sqlite");
check($recovered->query('SELECT * FROM tvs_deletions ORDER BY seq')->fetchAll()===$events);
check(!DeletionLog::ready($recovered,$now+180));
check($db->query('SELECT * FROM tvs_deletions ORDER BY seq')->fetchAll()===$events);
check($recovered->query('SELECT user_id,school FROM tvs_profile_schools')->fetchAll(PDO::FETCH_KEY_PAIR)===['owner'=>'svfu']);
check($db->query('SELECT school FROM tvs_profile_schools')->fetchColumn()==='agatu');
check($recovered->query('SELECT name FROM tvs_email_users')->fetchColumn()==='Участник');
check($db->query('SELECT name FROM tvs_email_users')->fetchColumn()==='Другое имя');
check((int)$recovered->query('SELECT length(cover) FROM tvs_board_meetings WHERE starts=0')->fetchColumn()===140000);
check((int)$recovered->query('SELECT count(*) FROM tvs_board_reports JOIN tvs_board_reactions USING(meeting_id)')->fetchColumn()===1);
check((int)$recovered->query('SELECT count(*) FROM tvs_board_join_days')->fetchColumn()===0);
check((int)$recovered->query("SELECT count(*) FROM tvs_board_meetings WHERE id IN ('old','recent')")->fetchColumn()===0);
check((int)$db->query("SELECT count(*) FROM tvs_board_meetings WHERE id IN ('old','recent')")->fetchColumn()===2);
$restoredAccounts=new Accounts($recovered,$key,1,static fn()=>false,'',true,fakeTelegram());
check($restoredAccounts->telegramVerified('owner'));
check($restoredAccounts->ownContacts('owner')['telegram']==='test_user');
check($restoredAccounts->readSharedContacts($recovered->query('SELECT * FROM tvs_meeting_contacts')->fetch(PDO::FETCH_ASSOC))['telegram']==='test_user');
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
check(rename($source.'.offline',$source));
for ($i=1;$i<=7;$i++) Backup::run($base,$key,'backup','',$now+86400*$i,$upload);
check(count(glob($dir.'/*.tvs'))===7&&!file_exists($archive)&&!glob($dir.'/*.tmp'));
check(Backup::ready($base,$now+7*86400));
echo "Проверены снимок WAL, восстановление фото и связей, очистка сеансов, подмена, ключ, срок, блокировка, пропажа базы и ротация\n";
