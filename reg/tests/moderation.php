<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if(PHP_SAPI!=='cli'||function_exists('mail'))exit(20);
function check(bool $ok):void{if(!$ok)throw new RuntimeException('Проверка модерации не прошла');}
function denied(int $status,Closure $call):void{
    try{$call();}catch(ApiError $e){if($e->getCode()===$status)return;throw $e;}
    throw new RuntimeException('Ожидался отказ');
}
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
foreach(['profile','schema'] as $name)$db->exec(file_get_contents(__DIR__.'/../php/'.$name.'.sql'));
$email=mailbox('review');
$html=str_replace('__EMAIL__',$email,file_get_contents(__DIR__.'/../documents.html'));
$pin=hash('sha256',$email);
check(Accounts::operator($html,$pin)===$email);
check(Accounts::operator($html,'')===''&&Accounts::operator(str_replace($email,'fake@example.com',$html),$pin)==='');
$letter='';
$a=new Accounts($db,str_repeat('test-only',4),60,static function($address,$code)use(&$letter){$letter=$code;},$email);
$b=new Board($db,$a);
$login=function($name)use($a,&$letter){
    $id=$a->start(['email'=>mailbox($name)],'192.0.2.3')['id'];
    return $a->verify(['id'=>$id,'name'=>$name,'code'=>$letter,'school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
};
$mod=$login('review');$owner=$login('host');$one=$login('first');$two=$login('second');
check($a->current($mod['token'])['user']['moderator']&&!isset($one['user']['moderator']));
$call=fn($data,$user)=>dispatch($a,$b,'/board.php',
    in_array($data['op'],['report','interest'],true)?$data+['profileId'=>$user['user']['id']??null]:$data,$user['token']??'','192.0.2.3');
$save=['op'=>'save','title'=>'Прогулка','place'=>'Парк','room'=>'room-only','community'=>'svfu','district'=>null,'listed'=>true,
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'profileId'=>$owner['user']['id'],'avatar'=>base64_encode(str_repeat('a',96*96*3)),
    'coverConsent'=>Board::COVER_RULES,'pixels'=>base64_encode(str_repeat('p',256*256*3))];
$create=fn($n)=>$call(['draftId'=>sprintf('%08x-1234-4000-8000-123456789abc',$n)]+$save,$owner)['id'];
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
check($rows[0]['photo']&&!isset($rows[0]['avatar'])&&!preg_match('/first|second|member_id|email|moderator|token/',json_encode($rows)));
$decision=fn($row,$action)=>['op'=>'decide','reportId'=>$row['id'],'meeting'=>$row['meeting'],
    'decision'=>$action,'created'=>$row['created'],'profileId'=>$mod['user']['id']];
$keep=$decision($rows[0],'keep');
denied(403,fn()=>$call($keep,$owner));
denied(400,fn()=>$call(['decision'=>'delete']+$keep,$mod));
denied(409,fn()=>$call(['meeting'=>$n]+$keep,$mod));
denied(409,fn()=>$call(['decision'=>'closed']+$keep,$mod));
denied(409,fn()=>$call(['decision'=>'underage']+$keep,$mod));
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
