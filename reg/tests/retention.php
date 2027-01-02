<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Очистка, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($root),'tusovka-live.'));
$base=$root.'/retention';
check(mkdir($base,0700)&&ini_set('open_basedir',$base)!==false);
$db=openLive($base);
$a=new Accounts($db,str_repeat('x',32),1,static function(){throw new RuntimeException();});
$now=20000*86400-32400; // Полночь по Якутску.
$day=$now-86400;
$start=$day-1800;
$one=static fn(string $sql)=>$db->query($sql)->fetchColumn();
$ids=static fn(string $table,string $field='meeting_id')=>$db->query("SELECT $field FROM $table ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN);
check(!Retention::ready($db,$now)&&!Retention::mediaReady($db,$now));
$db->exec("INSERT INTO tvs_email_users VALUES('key','owner','Автор','a'),('memberkey','member','Участник','b');
    INSERT INTO tvs_email_sends VALUES('a','b',$day,'login'),('c','d',$day+1,'login');
    INSERT INTO tvs_email_challenges VALUES('old','a','p',$now,1,1),('new','b','p',$now+10,1,1);
    INSERT INTO tvs_email_sessions VALUES('old','a',$now),('new','key',$now+300);
    CREATE TABLE tvs_request_limits (bucket TEXT PRIMARY KEY, hits INTEGER, expires INTEGER);
    INSERT INTO tvs_request_limits VALUES('a',1,$now),('b',2,$now+300);
    CREATE TABLE tvs_board_stops(meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
        original_start INTEGER,stopped INTEGER);
    CREATE TABLE tvs_board_participants(meeting_id TEXT,member_id TEXT,
        FOREIGN KEY(meeting_id,member_id) REFERENCES tvs_board_reactions(meeting_id,member_id) ON DELETE CASCADE);
    CREATE TABLE tvs_board_join_days(meeting_id TEXT,member_id TEXT,day INTEGER,
        FOREIGN KEY(meeting_id,member_id) REFERENCES tvs_board_reactions(meeting_id,member_id) ON DELETE CASCADE);
    CREATE TABLE tvs_board_avatars(meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE);
    CREATE TABLE tvs_board_arrivals(meeting_id TEXT REFERENCES tvs_board_meetings(id) ON DELETE CASCADE);
    CREATE TABLE tvs_board_directions(meeting_id TEXT REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,room TEXT);
    CREATE TABLE tvs_board_feedback(meeting_id TEXT REFERENCES tvs_board_meetings(id));
    CREATE TABLE tvs_board_points(meeting_id TEXT REFERENCES tvs_board_meetings(id) ON DELETE CASCADE)");
foreach (['active'=>$now+60,'today'=>$now-1800,'recent'=>$start+1,'expired'=>$start,'reported'=>$start-5,
    'stopped'=>0,'fresh'=>0,'unknown'=>0] as $id=>$when) {
    $db->exec("INSERT INTO tvs_board_meetings VALUES('$id','owner','$id','Пример','Парк',$when,1,'svfu',zeroblob(24),zeroblob(16));
        INSERT INTO tvs_board_reactions VALUES('$id','member');
        INSERT INTO tvs_board_participants VALUES('$id','member');
        INSERT INTO tvs_board_points VALUES('$id');
        INSERT INTO tvs_board_feedback VALUES('$id');
        INSERT INTO tvs_board_avatars VALUES('$id');
        INSERT INTO tvs_board_arrivals VALUES('$id');
        INSERT INTO tvs_board_directions VALUES('$id','1')");
}
$db->exec("INSERT INTO tvs_board_stops VALUES('stopped',$now+600,$day),('fresh',$now+600,$day+1);
    INSERT INTO tvs_board_reports VALUES(1,'reported','member','reason',$day);
    CREATE TABLE tvs_board_daily_entries(meeting_id TEXT,member_id TEXT,day INTEGER);
    INSERT INTO tvs_board_daily_entries VALUES('today','member',$now),('active','member',$day);
    INSERT INTO tvs_board_join_days VALUES('today','member',$now),('active','member',$day)");
$db->exec("CREATE TABLE tvs_profile_photos (user_id TEXT PRIMARY KEY,jpeg BLOB);
    INSERT INTO tvs_profile_photos VALUES('owner',X'11'),('member',X'22'),('unrelated',X'33');
    UPDATE tvs_board_meetings SET cover=X'44',avatar=X'55'");
$a->prepareContactBlocks();
$db->exec("INSERT INTO tvs_contact_blocks VALUES('owner','member',1);
    CREATE TABLE tvs_contact_access(viewer_id TEXT,owner_id TEXT,day INTEGER);
    CREATE TABLE tvs_meeting_contacts(meeting_id TEXT,owner_id TEXT,sealed TEXT,consent TEXT,accepted INTEGER,wa_tag TEXT,tg_tag TEXT);
    CREATE TABLE tvs_private_contacts(user_id TEXT,sealed TEXT);
    INSERT INTO tvs_private_contacts VALUES('owner','fixture');
    INSERT INTO tvs_contact_access VALUES('member','owner',$now),('member','owner',$day);
    INSERT INTO tvs_meeting_contacts VALUES('active','owner','fixture','v',1,NULL,'tg1'),('recent','owner','fixture','v',1,NULL,'tg2'),('reported','owner','hold','v',1,NULL,'protected');
    CREATE TABLE tvs_telegram_links(user_id TEXT,identity TEXT,saved INTEGER);
    INSERT INTO tvs_telegram_links VALUES('owner','tg1',0),('member','tg2',0),('saved','tg3',1);
    CREATE TABLE tvs_telegram_challenges(expires INTEGER);
    INSERT INTO tvs_telegram_challenges VALUES($now),($now+60);
    CREATE TRIGGER force_failure BEFORE DELETE ON tvs_board_meetings BEGIN SELECT RAISE(ABORT,'fixture'); END");
try { Retention::run($db,$a,$now); check(false); } catch (PDOException $e) {check(str_contains($e->getMessage(),'fixture'));}
check(!Retention::ready($db,$now)&&$one('SELECT count(*) FROM tvs_board_reactions')===8);
check($one('SELECT count(*) FROM tvs_email_sessions')===2&&$one('SELECT count(*) FROM tvs_meeting_contacts')===3);
$db->exec('DROP TRIGGER force_failure');
Retention::run($db,$a,$now);
check($one('SELECT count(*) FROM tvs_board_meetings WHERE cover IS NOT NULL OR avatar IS NOT NULL')===1);
check($one("SELECT count(*) FROM tvs_board_meetings WHERE id='reported' AND cover IS NOT NULL AND avatar IS NOT NULL")===1);
check($one("SELECT count(*) FROM tvs_profile_photos WHERE jpeg IS NOT NULL AND user_id IN ('owner','member')")===2);
check($one("SELECT count(*) FROM tvs_profile_photos WHERE jpeg IS NOT NULL AND user_id='unrelated'")===0);
$cleared=fn()=>$one("SELECT count(*) FROM tvs_deletions WHERE method='clear' AND category IN ('Фото профиля','Обложка','Копия аватара')");
check($cleared()===11&&Retention::mediaReady($db,$now)&&!Retention::mediaReady($db,$now+900));
check(Retention::ready($db,$now)&&!Retention::ready($db,$now+900));
check($one('SELECT meetings FROM tvs_cleanup')===2);
$remaining=['active','fresh','recent','reported','today','unknown'];
check($ids('tvs_board_meetings','id')===$remaining);
foreach (['participants','reactions','directions','points','feedback'] as $table) check($ids('tvs_board_'.$table)===$remaining);
check($ids('tvs_board_stops')===['fresh']&&$ids('tvs_board_reports')===['reported']);
check($ids('tvs_board_daily_entries')===['today']);
check($ids('tvs_board_avatars')===['active']);
check($one("SELECT count(*) FROM tvs_deletions WHERE category='Разрешение на показ аватарки встречи'")===7);
check($ids('tvs_board_join_days')===['today']&&$ids('tvs_board_arrivals')===['active']);
check(Retention::contactsReady($db,$now)&&$one('SELECT count(*) FROM tvs_private_contacts')===0);
check($one("SELECT count(*) FROM tvs_deletions WHERE category='Привязка Telegram'")===3);
check($ids('tvs_meeting_contacts')===['reported']&&$ids('tvs_telegram_links','identity')===[]);
check($ids('tvs_telegram_challenges','expires')===[]);
check($ids('tvs_contact_access','day')===[]&&$one('SELECT count(*) FROM tvs_contact_blocks')===1);
check($ids('tvs_email_sends','sent')===[$day+1]&&$ids('tvs_request_limits','bucket')===['b']);
check($ids('tvs_email_sessions','digest')===['new']&&$ids('tvs_email_challenges','id')===['new']);
check($one('SELECT count(*) FROM tvs_email_users')===2);
Retention::run($db,$a,$now+1);
check($one('SELECT checked FROM tvs_cleanup')===$now);
Retention::run($db,$a,$now+60);
check($cleared()===11);
check($one('SELECT meetings FROM tvs_cleanup')===4&&$one('PRAGMA foreign_key_check')===false);
for ($i=0;$i<43;$i++) $db->exec("INSERT INTO tvs_board_meetings VALUES('m$i','owner','m$i','Test','Park',1,1,'svfu',NULL,NULL)");
Retention::run($db,$a,$now+120);
check($one('SELECT meetings FROM tvs_cleanup')===44);
Retention::run($db,$a,$now+180);
check($one('SELECT meetings FROM tvs_cleanup')===47);
check($ids('tvs_board_meetings','id')===['active','reported','today','unknown']);
Retention::run($db,$a,$now+30*86400);
check($ids('tvs_cleanup','day')===[$now+30*86400]&&$ids('tvs_board_meetings','id')===['reported']);
check($one('SELECT count(*) FROM tvs_cleanup_stopped')===0);
check($one('PRAGMA integrity_check')==='ok'&&$one('PRAGMA foreign_key_check')===false);
echo "Очистка, сутки по Якутску, снятие, жалобы, контакт, лимит, пакетная обработка и откат проверены\n";
