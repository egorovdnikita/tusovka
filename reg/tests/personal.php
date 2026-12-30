<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if(PHP_SAPI!=='cli'||function_exists('mail'))exit(20);
function check(bool $ok):void {if(!$ok)throw new RuntimeException('Ошибка проверки данных');}
function denied(int $status,Closure $fn):void {
    try{$fn();}catch(ApiError $e){if($e->getCode()===$status)return;throw $e;}
    throw new RuntimeException('Должен быть отказ');
}
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
foreach(['profile','schema'] as $name)$db->exec(file_get_contents(__DIR__.'/../php/'.$name.'.sql'));
$box=[];$editCode='';
$a=new Accounts($db,str_repeat('test-only',4),80,static function($addr,$code,$delete,$editing)use(&$box,&$editCode){
    if ($editing) $editCode=$code;
    else $box[]=[$code,$delete];
});
$b=new Board($db,$a);
$ip='192.0.2.3';
$login=function($name)use($a,&$box,$ip){
    $id=$a->start(['email'=>mailbox($name)],$ip)['id'];
    [$code,$deleting]=end($box);
    check(!$deleting);
    return $a->verify(compact('id','code','name')+['school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
};
$x=$login('first');$y=$login('second');
$call=fn($data,$user)=>dispatch($a,$b,'/board.php',
    in_array($data['op'],['report','interest'],true)?$data+['profileId'=>$user['user']['id']??null]:$data,$user['token']??'',$ip);
// Две сессии одного владельца и чужой профиль. Картинка — рисунок из тестового canvas.
$image='data:image/jpeg;base64,'.base64_encode(file_get_contents(__DIR__.'/profile-test.jpg'));
$edit=['id'=>$x['user']['id'],'school'=>'svfu','name'=>'first','emoji'=>$x['user']['emoji']];
$upload=$edit+['syncPhoto'=>true,'profilePhoto'=>$image,'photoPrivacy'=>Accounts::PRIVACY,'photoRevision'=>0];
check(parseRequest('/auth-api/profile',json_encode($upload,JSON_UNESCAPED_SLASHES))===$upload);
denied(413,fn()=>parseRequest('/auth-api/start',json_encode($upload)));
denied(413,fn()=>parseRequest('/auth-api/profile',json_encode(['extra'=>str_repeat('z',4096)]+$upload)));
denied(409,fn()=>$a->profile($y['token'],$upload));
denied(403,fn()=>$a->profile($x['token'],$upload));
$verified=static function(array $fields)use($a,$db,$x,&$editCode){
    unset($fields['id']);
    return confirmedEdit($a,$db,$x,mailbox('first'),$fields,$editCode);
};
denied(400,fn()=>$verified($edit+['profilePhoto'=>$image]));
denied(400,fn()=>$verified($edit+['avatarConsent'=>Accounts::AVATAR]));
denied(400,fn()=>$verified(['profilePhoto'=>str_repeat('x',5000)]+$upload));
denied(422,fn()=>$verified(['photoPrivacy'=>'old']+$upload));
check(!isset($a->current($x['token'])['user']['photo']));
$stored=$verified($upload)['user'];
check($stored['photo']===$image&&$stored['syncedPhoto']&&$stored['photoRevision']===1);
check(empty($stored['publicPhoto'])&&!isset($stored['avatarAcceptedAt']));
check(!isset($a->current($y['token'])['user']['photo']));
check(!isset($a->current('')['user']['photo']));
check($verified($edit)['user']['photo']===$image);
$off=$edit+['syncPhoto'=>false,'photoRevision'=>1];
denied(422,fn()=>$verified($off+['avatarConsent'=>Accounts::AVATAR]));
check(!isset($verified($off)['user']['photo']));
denied(409,fn()=>$verified($upload));
$allow=['avatarConsent'=>Accounts::AVATAR];
$public=$verified(['photoRevision'=>2]+$upload+$allow)['user'];
check($public['publicPhoto']===true&&$public['photoRevision']===3&&$public['avatarConsent']===Accounts::AVATAR);
check(!isset($a->current($y['token'])['user']['publicPhoto']));
check(!isset($a->current($x['token'],false)['user']['publicPhoto']));
// Даже при редактировании предыдущей версией PHP разрешение не переносится.
$db->beginTransaction();
$db->exec("UPDATE tvs_avatar_consents SET avatar_version='previous'");
check(empty($a->current($x['token'])['user']['publicPhoto'])&&$a->avatarAcceptedAt($edit['id'],3)===null);
$db->rollBack();
// Существующее разрешение остаётся в своей редакции. Снова выдать его по старому тексту нельзя.
$previous='9a5a207ba5fe53ee0cccd3a075c177ec2cb4488916b27fece328a645a3819fea';
$accepted=$public['avatarAcceptedAt']-3600;
$db->prepare('UPDATE tvs_avatar_consents SET avatar_version=?,accepted_at=? WHERE user_id=?')
    ->execute([$previous,$accepted,$edit['id']]);
denied(422,fn()=>$verified(['photoRevision'=>3,'avatarConsent'=>$previous]+$upload));
$preserved=$verified($edit)['user'];
check($preserved['publicPhoto']===true&&$preserved['photoRevision']===3&&$preserved['photo']===$image);
check($preserved['avatarConsent']===$previous&&$preserved['avatarAcceptedAt']===$accepted);
check($a->avatarAcceptedAt($edit['id'],3)===$accepted&&$a->avatarAcceptedAt($edit['id'],2)===null);
check($a->avatarAcceptedAt($y['user']['id'],3)===null);
$db->beginTransaction();
$db->exec('UPDATE tvs_profile_photos SET revision=revision+1');
check(empty($a->current($x['token'])['user']['publicPhoto'])&&$a->avatarAcceptedAt($edit['id'],3)===null&&$a->avatarAcceptedAt($edit['id'],4)===null);
$db->rollBack();
$db->beginTransaction();
$db->exec('UPDATE tvs_profile_photos SET jpeg=NULL');
check(!isset($a->current($x['token'])['user']['photo'])&&$a->avatarAcceptedAt($edit['id'],3)===null);
$db->rollBack();
$own=['profileId'=>$x['user']['id']];
$other=['profileId'=>$y['user']['id']];
$save=['op'=>'save','title'=>'Проверка','place'=>'Парк','community'=>'svfu','district'=>null,'listed'=>true,
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'coverConsent'=>Board::COVER_RULES,'pixels'=>base64_encode(str_repeat('p',256*256*3)),'avatar'=>base64_encode(str_repeat('a',96*96*3))];
$draft=['draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0','avatarRevision'=>3,
    'entrance'=>'2а','floor'=>'0','room'=>'owner-only','point'=>['lat'=>62.10101,'lng'=>129.523456]]+$save+$own;
denied(400,fn()=>$call(['avatarRevision'=>'3']+$draft,$x));
denied(400,fn()=>$call(['avatar'=>'']+$draft,$x));
denied(409,fn()=>$call(['avatarRevision'=>1]+$draft,$x));
denied(409,fn()=>$call($other+$draft,$y));
$first=$call($draft,$x)['id'];
// Замена даже на те же байты без отдельного согласия не переносит разрешение.
$private=$verified(['photoRevision'=>3]+$upload)['user'];
check($private['photoRevision']===4&&empty($private['publicPhoto']));
check(!isset($private['avatarConsent'])&&!isset($private['avatarAcceptedAt'])&&$a->avatarAcceptedAt($edit['id'],3)===null);
check((int)$db->query('SELECT COUNT(*) FROM tvs_avatar_consents')->fetchColumn()===0);
check($call($draft,$x)['id']===$first);
denied(404,fn()=>$call(['op'=>'avatar','id'=>$first],null));
$next=['draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0']+$draft;
denied(409,fn()=>$call($next,$x));
denied(409,fn()=>$call(['avatarRevision'=>4]+$next,$x));
$verified(['photoRevision'=>4]+$upload+$allow);
$second=$call(['avatarRevision'=>5]+$next,$x)['id'];
// Старый клиент отдельно передавал публичное изображение без ревизии.
$third=$call(['draftId'=>$draft['draftId'],'room'=>'other-only','point'=>['lat'=>62,'lng'=>129.6]]+$other+$save,$y)['id'];
// Моделируем прежние районные записи для проверки выгрузки и очистки.
$db->exec('CREATE TABLE tvs_board_districts (meeting_id TEXT PRIMARY KEY NOT NULL
    REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,district TEXT NOT NULL)');
foreach ([$first=>'center',$second=>'gagarin',$third=>'auto'] as $meeting=>$district)
    $db->prepare('INSERT INTO tvs_board_districts VALUES (?,?)')->execute([$meeting,$district]);
$export=['op'=>'export']+$own;
$stop=['op'=>'stop','id'=>$first]+$own;
$all=['op'=>'stopAll']+$own;
$request=['op'=>'requestRemoval','email'=>mailbox('first')]+$own;
foreach([$export,$stop,$all,$request] as $op){
    denied(401,fn()=>$call($op,null));
    denied(409,fn()=>$call($op,$y));
}
denied(400,fn()=>$call(['email'=>mailbox('second')]+$request,$x));
check(count($box)===2);
denied(404,fn()=>$call($other+$stop,$y));
denied(400,fn()=>$call(['id'=>$first]+$all,$x));
check(count($call(['op'=>'list'],null))===3);
$call(['op'=>'interest','liked'=>true,'id'=>$third],$x);
$call(['op'=>'interest','liked'=>true,'id'=>$first],$y);
$call(['op'=>'report','id'=>$first,'reason'=>'Другое'],$y);
$call(['op'=>'report','id'=>$third,'reason'=>'Другое'],$x);
$before=$call($export,$x);
check($call($stop,$x)['stopped']===1&&$call($stop,$x)['stopped']===0);
foreach(['get','cover','avatar','report','interest'] as $op)
    denied(404,fn()=>$call(['op'=>$op,'id'=>$first]+match($op){
        'interest'=>['liked'=>true],'report'=>['reason'=>'Другое'],default=>[]
    },$y));
denied(404,fn()=>$call($draft,$x));
check($call($all,$x)['stopped']===1&&$call($all,$x)['stopped']===0);
check(array_column($call(['op'=>'list'],null),'id')===[$third]);
$copy=$call($export,$x);
check(count($copy['meetings'])===2&&$copy['meetings'][0]['starts']===$before['meetings'][0]['starts']);
$districts=array_column($copy['meetings'],'district','id');
check($districts[$first]==='center'&&$districts[$second]==='gagarin'&&!isset($districts[$third]));
$points=array_column($copy['meetings'],'point','id');
check($points[$first]===$draft['point']&&$points[$second]===$draft['point']&&!array_key_exists($third,$points));
check(!preg_match('/lat_e6|lng_e6|other-only/',json_encode($copy)));
foreach ($copy['meetings'] as $item) {
    check($item['room']==='owner-only'&&$item['entrance']==='2а'&&$item['floor']==='0');
}
check(!str_contains(json_encode($call(['op'=>'export']+$other,$y)),'owner-only'));
check($copy['meetings'][0]['stopped']>0&&$copy['registration']['accepted_at']>0);
check($copy['profile']['school']==='svfu');
check($copy['profile']['avatarConsent']===Accounts::AVATAR&&$copy['profile']['photoRevision']===5);
check(count($copy['reports'])===1&&$copy['reports'][0]['meeting_id']===$third&&$copy['reactions']===[$third]);
check(!preg_match('/second|email_hash|proof|token|source|member_id|pixels|owner_id/',json_encode($copy)));
$age=fn()=>$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$age();$secondSession=$login('first');
check($secondSession['user']['photo']===$image);
check($secondSession['user']['publicPhoto']===true);
check($a->current($secondSession['token'])['user']['photo']===$image);
check(!str_contains(json_encode($copy,JSON_UNESCAPED_SLASHES),'data:image'));
check(!str_contains(json_encode($call(['op'=>'list'],null)),'data:image'));
denied(429,fn()=>$call($request,$x));
$age();
$id=$call($request,$x)['id'];
[$code,$deleting]=end($box);
check($deleting);
$remove=['op'=>'removeProfile']+compact('id','code')+$own;
denied(400,fn()=>$a->verify(['id'=>$id,'code'=>$code],''));
denied(400,fn()=>$call(['id'=>str_repeat('a',64)]+$remove,$x));
denied(401,fn()=>$call($remove,null));
denied(409,fn()=>$call($remove,$y));
denied(410,fn()=>$call($other+$remove,$y));
denied(400,fn()=>$call($remove,$secondSession));
$wrong=['code'=>$code==='111111'?'222222':'111111']+$remove;
for($i=1;$i<=4;$i++)denied($i===4?410:400,fn()=>$call($wrong,$x));
denied(410,fn()=>$call($remove,$x));
$age();
$remove['id']=$call($request,$x)['id'];$remove['code']=end($box)[0];
$db->exec('UPDATE tvs_email_challenges SET expires=0');
denied(410,fn()=>$call($remove,$x));
$age();
$remove['id']=$call($request,$x)['id'];$remove['code']=end($box)[0];
$removedCount=fn()=>(int)$db->query("SELECT count(*) FROM tvs_deletions WHERE reason='Подтверждённое удаление профиля'")->fetchColumn();
check($removedCount()===0);
check((int)$db->query("SELECT count(*) FROM tvs_deletions WHERE category='Фото профиля' AND method='clear'")->fetchColumn()===1);
$db->exec("CREATE TRIGGER fail BEFORE DELETE ON tvs_email_users BEGIN SELECT RAISE(ABORT,'test'); END");
try{$call($remove,$x);throw new RuntimeException('Нет отката');}catch(PDOException){}
check($call($export,$x)===$copy);
check($removedCount()===0);
$db->exec('DROP TRIGGER fail');
check($call($remove,$x)===['removed'=>true]);
check($a->photo($edit['id'])===[]);
check($removedCount()>0);
foreach (['Профиль и связь с почтой','Фото профиля с метаданными','Уточнения адреса','Координаты встречи','Отклик'] as $category)
    check((bool)$db->query("SELECT 1 FROM tvs_deletions WHERE reason='Подтверждённое удаление профиля' AND category='$category'")->fetchColumn());
check((bool)$db->query("SELECT 1 FROM tvs_deletions WHERE method='clear' AND category LIKE 'Встреча%'")->fetchColumn());
check(!str_contains(json_encode($copy),'tvs_deletions'));
foreach (['tvs_avatar_revocations','tvs_cover_confirmations'] as $table) {
    $removed=$db->prepare("SELECT COUNT(*) FROM $table WHERE user_id=?");
    $removed->execute([$edit['id']]);
    check((int)$removed->fetchColumn()===0);
    $removed->closeCursor();
}
check($db->query('SELECT user_id,school FROM tvs_profile_schools')->fetchAll(PDO::FETCH_KEY_PAIR)===[$y['user']['id']=>'svfu']);
check((int)$db->query('SELECT COUNT(*) FROM tvs_avatar_consents')->fetchColumn()===0);
denied(401,fn()=>$call($remove,$x));
check(!$a->current($secondSession['token'])['user']&&!$a->current($x['token'])['user']);
check($call(['op'=>'get','id'=>$third],$y)['mine']);
// После обезличивания встречи, на которую пожаловались, остаются только координаты другого автора.
check($db->query('SELECT meeting_id,district FROM tvs_board_districts')->fetchAll(PDO::FETCH_KEY_PAIR)===[$third=>'auto']);
check($db->query('SELECT meeting_id,lat_e6,lng_e6 FROM tvs_board_points')->fetchAll(PDO::FETCH_NUM)===[[$third,62000000,129600000]]);
check($db->query('SELECT meeting_id,room FROM tvs_board_directions')->fetchAll(PDO::FETCH_KEY_PAIR)===[$third=>'other-only']);
check($db->query('PRAGMA foreign_key_check')->fetchAll()===[]);
foreach(['tvs_email_users'=>1,'tvs_registration_consents'=>1,'tvs_email_sessions'=>1,'tvs_email_challenges'=>0,
    'tvs_board_reactions'=>0,'tvs_board_reports'=>1,'tvs_board_stops'=>0] as $table=>$count)
    check((int)$db->query("SELECT COUNT(*) FROM $table")->fetchColumn()===$count);
check((int)$db->query("SELECT COUNT(*) FROM tvs_board_meetings WHERE cover IS NOT NULL OR avatar IS NOT NULL OR title<>''")->fetchColumn()===1);
check(count($call(['op'=>'export']+$other,$y)['reports'])===1);
echo "Снятие, фото, повтор, права, выгрузка, отдельный код, лимиты, откат и удаление по двум сессиям проверены\n";
