<?php
declare(strict_types=1);
require __DIR__.'/moderation-setup.php';
$m=$create(1);$n=$create(2);
$q=['op'=>'queue','profileId'=>$mod['user']['id']];
$history=['history'=>true]+$q;
$mine=['op'=>'myReports','profileId'=>$one['user']['id']];
$report=['op'=>'report','id'=>$m,'reason'=>'Другое'];
// Жалоба предыдущей версии должна попасть в открытую очередь.
$db->prepare('INSERT INTO tvs_board_reports(meeting_id,member_id,reason,created) VALUES(?,?,?,?)')
    ->execute([$m,$one['user']['id'],'Другое',time()]);
foreach([$q,$history,['op'=>'decide']] as $op)denied(401,fn()=>$call($op,null));
foreach([$q,$history,['op'=>'decide']] as $op)denied(403,fn()=>$call(['moderator'=>true]+$op,$one));
foreach([null,$one,$two,$mod] as $who)denied(400,fn()=>$call($mine,$who));
denied(409,fn()=>$call(['profileId'=>$one['user']['id']]+$q,$mod));
denied(400,fn()=>$call(['member_id'=>'second']+$q,$mod));
check($call($report,$one)['duplicate']);
$second=$call($report,$two);
check(is_int($second['id'])&&$second['id']>0&&!$second['duplicate']&&$second['hidden']);
$again=$call($report,$two);
check($again['duplicate']&&$again['id']===$second['id']&&$again['hidden']);
$call(['id'=>$n]+$report,$one);
$rows=$call($q,$mod)['items'];
check(count($rows)===3);
$read=['op'=>'directions','id'=>$m,'profileId'=>$mod['user']['id']];
denied(403,fn()=>$call($read,$mod));
check(!preg_match('/entrance|floor|room/',json_encode($rows)));
check($call(['profileId'=>$owner['user']['id']]+$read,$owner)===['entrance'=>'','floor'=>'','room'=>'room-only']);
check(!$rows[0]['photo']&&!isset($rows[0]['avatar'])&&!preg_match('/first|second|member_id|email|moderator|token/',json_encode($rows)));
$decision=fn($row,$action)=>['op'=>'decide','reportId'=>$row['id'],'meeting'=>$row['meeting'],
    'decision'=>$action,'basis'=>['keep'=>'valid','hide'=>'rules','underage'=>'minor','closed'=>'ended'][$action]??null,'created'=>$row['created'],'profileId'=>$mod['user']['id']];
$keep=$decision($rows[0],'keep');
denied(403,fn()=>$call($keep,$owner));
denied(400,fn()=>$call(['decision'=>'delete']+$keep,$mod));
denied(409,fn()=>$call(['meeting'=>$n]+$keep,$mod));
denied(409,fn()=>$call(['decision'=>'closed','basis'=>'ended']+$keep,$mod));
denied(409,fn()=>$call(['decision'=>'underage','basis'=>'minor']+$keep,$mod));
check($call($keep,$mod)['count']===1);
denied(409,fn()=>$call($keep,$mod));
check($call($report,$one)['verdict']==='keep');
check(count($call(['op'=>'list'],null))===2);
$call($report,$mod);
$hide=$decision($rows[1],'hide');
$db->exec("CREATE TRIGGER fail BEFORE INSERT ON tvs_board_decisions BEGIN SELECT RAISE(ABORT,'test'); END");
try{$call($hide,$mod);throw new RuntimeException('Нет отката');}catch(PDOException){}
check(count($call(['op'=>'list'],null))===2);
$db->exec('DROP TRIGGER fail');
check($call($hide,$mod)===['count'=>2,'hidden'=>true]);
denied(409,fn()=>$call($hide,$mod));
foreach(['get','avatar','cover'] as $op)denied(404,fn()=>$call(['op'=>$op,'id'=>$m],$mod));
check(array_column($call(['op'=>'list'],null),'id')===[$n]);
denied(404,fn()=>$call(['profileId'=>$owner['user']['id']]+$read,$owner));
$past=$call($history,$mod)['items'];
check(count($past)===3&&!preg_match('/place|title|meeting|avatar|reviewer|entrance|floor|room/',json_encode($past)));
check(array_column($past,'verdict','id')[$second['id']]==='hide');
$call(['op'=>'stop','id'=>$n,'profileId'=>$owner['user']['id']],$owner);
denied(409,fn()=>$call($decision($rows[2],'keep'),$mod));
check($call($decision($rows[2],'closed'),$mod)['count']===1);
check($call($q,$mod)['items']===[]);
for($i=3;$i<=23;$i++){
    $db->prepare('INSERT INTO tvs_board_reports(meeting_id,member_id,reason,created) VALUES(?,?,?,?)')
        ->execute([$n,'fixture'.$i,'Другое',time()]);
}
$page=$call($q,$mod);
check(count($page['items'])===20&&count($call(['cursor'=>$page['next']]+$q,$mod)['items'])===1);
$db->exec("DELETE FROM tvs_board_reports WHERE member_id LIKE 'fixture%'");
$db->exec('DELETE FROM tvs_board_reports WHERE id=1');
check(count($call($history,$mod)['items'])===3);
$f=$create(3);
$last=$call(['id'=>$f]+$report,$one)['id'];
$db->prepare('DELETE FROM tvs_board_reports WHERE id=?')->execute([$last]);
check($call(['id'=>$f]+$report,$two)['id']>$last);
$db->exec('UPDATE tvs_board_meetings SET created=0');
for($i=0;$i<20;$i++){
    $db->prepare('INSERT INTO tvs_board_reports(meeting_id,member_id,reason,created) VALUES(?,?,?,?)')
        ->execute([$active=$create(20+$i%10+100*intdiv($i,10)),$one['user']['id'],'Другое',time()]);
}
denied(429,fn()=>$call(['id'=>$f]+$report,$one));
// Указание возраста в жалобе без решения не ограничивает владельца.
$ageReport=$call(['reason'=>'Пользователю нет 18 лет','id'=>$active]+$report,$two);
$queue=$call($q,$mod);
while($queue['next'])$queue=$call(['cursor'=>$queue['next']]+$q,$mod);
$target=array_values(array_filter($queue['items'],fn($item)=>$item['id']===$ageReport['id']))[0];
$limit=$decision($target,'underage');
$confirm=['op'=>'confirmAge','profileId'=>$owner['user']['id'],'adult'=>true,
    'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
denied(403,fn()=>$call($limit,$one));
denied(409,fn()=>$call($confirm,$one));
check(!isset($a->current($owner['token'])['user']['ageStatus']));
check($call($limit,$mod)['restricted']);
check($call(['op'=>'list'],null)===[]);
check($a->current($owner['token'])['user']['ageStatus']==='restricted');
denied(403,fn()=>$call($confirm,$owner));
denied(403,fn()=>$create(401));
denied(403,fn()=>$call(['op'=>'directions','id'=>$n,'profileId'=>$owner['user']['id']],$owner));
check(!isset($a->current($one['token'])['user']['ageStatus']));
$record=$call($history,$mod)['restrictions'][0];
$restore=['decision'=>'restoreAge','created'=>$record['created']]+$limit;
denied(403,fn()=>$call($restore,$two));
denied(409,fn()=>$call(['created'=>0]+$restore,$mod));
check($call($restore,$mod)['restored']);
denied(409,fn()=>$call($restore,$mod));
check($a->current($owner['token'])['user']['ageStatus']==='required');
check($call($confirm,$owner)['confirmed']);
check(!isset($a->current($owner['token'])['user']['ageStatus']));
$a->logout($mod['token']);
denied(401,fn()=>$call($q,$mod));
check($db->query('PRAGMA foreign_key_check')->fetchAll()===[]);
echo "Модерация: доступ, старые жалобы, изоляция, решения, повторы, откат, фото, история, страницы и выход проверены\n";
