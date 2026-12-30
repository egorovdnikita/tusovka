<?php
declare(strict_types=1);
require __DIR__.'/moderation-setup.php';
$db->exec('PRAGMA secure_delete=ON');
$profile=['profileId'=>$mod['user']['id']];
$send=fn($args)=>$call($args+$profile,$mod);
$list=fn($view)=>$send(['op'=>'caseList','view'=>$view]);
$ref=fn($row)=>array_intersect_key($row,array_flip(['source','id','version']));
$act=fn($row,$action,$basis,$extra=[])=>$send(['op'=>'caseAction','action'=>$action,'basis'=>$basis]+$ref($row)+$extra);
$scalar=fn($sql)=>$db->query($sql)->fetchColumn();
foreach(['caseAction','caseHistory','caseList'] as $op){
    denied(401,fn()=>$call(['op'=>$op],null));
    denied(403,fn()=>$call(['op'=>$op]+$profile,$one));
    denied(409,fn()=>$send(['op'=>$op,'profileId'=>$one['user']['id']]));
}
$now=time();
$register=['op'=>'caseAction','action'=>'register','kind'=>'erase','received'=>$now-300,'due'=>$now-60,'nonce'=>str_repeat('a',32)];
foreach([['kind'=>'x'],['received'=>$now+600],['due'=>0],['nonce'=>'no'],['text'=>'private']] as $bad)
    denied(400,fn()=>$send($bad+$register));
$created=$send($register);
check($created===$send($register));
denied(409,fn()=>$send(['kind'=>'stop']+$register));
$queue=$list('requests');
check($queue['late']['requests']===1&&count($queue['items'])===1&&!preg_match('/nonce|reviewer|email|private/',json_encode($queue)));
$q=$queue['items'][0];
denied(400,fn()=>$act($q,'release','finished'));
$act($q,'process','checking');
denied(409,fn()=>$act($q,'complete','fulfilled'));
$q=$list('requests')['items'][0];
check($q['due']===$now-60);
$act($q,'reschedule','correction',['due'=>$now+3600]);
check($list('requests')['late']['requests']===0);
$q=$list('requests')['items'][0];
$act($q,'complete','fulfilled');
check(!$list('requests')['items']);
$q=$list('reviews')['items'][0];
check($q['due']===$q['closed']+30*86400);
denied(400,fn()=>$act($q,'hold','dispute',['due'=>$now+31*86400]));
denied(400,fn()=>$act($q,'release','dispute'));
$act($q,'release','finished');
$q=$list('reviews')['items'][0];
$steps=$send(['op'=>'caseHistory']+$ref($q))['items'];
check(array_column($steps,'action')===['release','complete','reschedule','process','register']);
check($q['due']===$steps[0]['happened']+86400);
$act($q,'hold','obligation',['due'=>$now+3600]);
$m=$create(1);
foreach([$one,$two] as $who)$call(['op'=>'report','id'=>$m,'reason'=>'Другое'],$who);
$db->exec('UPDATE tvs_board_reports SET created=created-86430');
$queue=$send(['op'=>'queue']);
check($queue['late']['reports']===2);
$row=$queue['items'][0];
$hide=['op'=>'decide','meeting'=>$m,'reportId'=>$row['id'],'created'=>$row['created'],'decision'=>'hide'];
denied(400,fn()=>$send($hide));
check($send($hide+['basis'=>'rights'])['count']===2);
check(array_column($send(['op'=>'queue','history'=>true])['items'],'basis')===['rights','rights']);
// Одно старое решение без журнала и одно новое. Ни просрочка, ни один допуск не снимают обе защиты.
$db->exec("DELETE FROM tvs_case_events WHERE report_id=1;UPDATE tvs_board_decisions SET decided=1 WHERE report_id=1");
$reviews=$list('reviews');
check($reviews['late']['reviews']===1&&$reviews['items'][0]['version']===0);
$reports=fn()=>array_column(array_filter($list('reviews')['items'],fn($r)=>$r['source']==='report'),null,'id');
$act($reports()[2],'release','finished');
$exists=fn()=>(int)$scalar('SELECT count(*) FROM tvs_board_meetings');
$t=time()+86500;
Retention::run($db,$a,$t);
check($exists()===1&&$scalar('SELECT count(*) FROM tvs_rights_requests')===1);
$act($reports()[1],'release','finished');
$act($reports()[2],'hold','dispute',['due'=>time()+900]);
Retention::run($db,$a,$t+60);
check($exists()===1);
$act($reports()[2],'release','finished');
$q=array_values(array_filter($list('reviews')['items'],fn($r)=>$r['source']==='request'))[0];
$act($q,'release','finished');
// Симулируем ещё не истёкшие сутки независимо от времени выполнения теста.
$db->exec('UPDATE tvs_case_events SET due='.($t+121)." WHERE action='release'");
Retention::run($db,$a,$t+120);
check($exists()===1&&$scalar('SELECT count(*) FROM tvs_rights_requests')===1);
Retention::run($db,$a,$t+180,true);
check($exists()===1&&$scalar('SELECT count(*) FROM tvs_rights_requests')===1);
$db->exec("CREATE TRIGGER fail_cleanup BEFORE DELETE ON tvs_board_meetings BEGIN SELECT RAISE(ABORT,'rollback'); END");
try{Retention::run($db,$a,$t+180);check(false);}catch(PDOException $e){check(str_contains($e->getMessage(),'rollback'));}
check($exists()===1&&count($reports())===2&&$scalar('SELECT count(*) FROM tvs_rights_requests')===1);
$db->exec('DROP TRIGGER fail_cleanup');
Retention::run($db,$a,$t+180);
check(!$exists()&&!$scalar('SELECT count(*) FROM tvs_case_events')&&!$scalar('SELECT count(*) FROM tvs_rights_requests'));
check($scalar("SELECT count(*) FROM tvs_deletions WHERE reason='Окончание хранения по решению оператора'")===3);
check(!$scalar('PRAGMA foreign_key_check'));
// Проверяем границы страниц и исключаем рассогласование при нескольких делах с одним сроком.
for($i=1;$i<=21;$i++){
    $db->exec("INSERT INTO tvs_rights_requests(nonce,kind,received,deadline) VALUES('$i','other',1,2);
        INSERT INTO tvs_case_events(request_id,action,basis,happened,due) VALUES(last_insert_rowid(),'register','received',1,2)");
}
$page=$list('requests');
check($page['late']['requests']===21&&$page['next']===20&&count($page['items'])===20);
$last=$send(['op'=>'caseList','view'=>'requests','offset'=>$page['next']]);
check(count($last['items'])===1&&$last['next']===null&&$last['items'][0]['id']>$page['items'][19]['id']);
echo "Обращения, доступ, сроки, старые решения, отмена, несколько жалоб, защита копий и откат очистки проверены\n";
