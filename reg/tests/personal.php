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
$box=[];
$a=new Accounts($db,str_repeat('test-only',4),80,static function($addr,$code,$delete)use(&$box){$box[]=[$code,$delete];});
$b=new Board($db,$a);
$ip='192.0.2.3';
$login=function($name)use($a,&$box,$ip){
    $id=$a->start(['email'=>mailbox($name)],$ip)['id'];
    [$code,$deleting]=end($box);
    check(!$deleting);
    return $a->verify(compact('id','code','name')+['agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
};
$x=$login('first');$y=$login('second');
$call=fn($data,$user)=>dispatch($a,$b,'/board.php',
    in_array($data['op'],['report','interest'],true)?$data+['profileId'=>$user['user']['id']??null]:$data,$user['token']??'',$ip);
// Две сессии одного владельца и чужой профиль. Картинка — рисунок из тестового canvas.
$image='data:image/jpeg;base64,'.base64_encode(file_get_contents(__DIR__.'/profile-test.jpg'));
$edit=['id'=>$x['user']['id'],'name'=>'first','emoji'=>$x['user']['emoji']];
$upload=$edit+['syncPhoto'=>true,'profilePhoto'=>$image,'photoPrivacy'=>Accounts::PRIVACY,'photoRevision'=>0];
check(parseRequest('/auth-api/profile',json_encode($upload,JSON_UNESCAPED_SLASHES))===$upload);
denied(413,fn()=>parseRequest('/auth-api/start',json_encode($upload)));
denied(413,fn()=>parseRequest('/auth-api/profile',json_encode(['extra'=>str_repeat('z',4096)]+$upload)));
denied(409,fn()=>$a->profile($y['token'],$upload));
denied(400,fn()=>$a->profile($x['token'],$edit+['profilePhoto'=>$image]));
denied(400,fn()=>$a->profile($x['token'],['profilePhoto'=>str_repeat('x',5000)]+$upload));
denied(422,fn()=>$a->profile($x['token'],['photoPrivacy'=>'old']+$upload));
check(!isset($a->current($x['token'])['user']['photo']));
$stored=$a->profile($x['token'],$upload)['user'];
check($stored['photo']===$image&&$stored['syncedPhoto']&&$stored['photoRevision']===1);
check(!isset($a->current($y['token'])['user']['photo']));
check(!isset($a->current('')['user']['photo']));
check($a->profile($x['token'],$edit)['user']['photo']===$image);
$off=$edit+['syncPhoto'=>false,'photoRevision'=>1];
check(!isset($a->profile($x['token'],$off)['user']['photo']));
denied(409,fn()=>$a->profile($x['token'],$upload));
$a->profile($x['token'],['photoRevision'=>2]+$upload);
$own=['profileId'=>$x['user']['id']];
$other=['profileId'=>$y['user']['id']];
$save=['op'=>'save','title'=>'Проверка','place'=>'Парк','community'=>'all','listed'=>true,
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'pixels'=>base64_encode(str_repeat('p',256*256*3)),'avatar'=>base64_encode(str_repeat('a',96*96*3))];
$draft=['draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0']+$save+$own;
$first=$call($draft,$x)['id'];
$second=$call(['draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0']+$draft,$x)['id'];
$third=$call($other+$draft,$y)['id'];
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
check($copy['meetings'][0]['stopped']>0&&$copy['registration']['accepted_at']>0);
check(count($copy['reports'])===1&&$copy['reports'][0]['meeting_id']===$third&&$copy['reactions']===[$third]);
check(!preg_match('/second|email_hash|proof|token|source|member_id|pixels|owner_id/',json_encode($copy)));
$age=fn()=>$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$age();$secondSession=$login('first');
check($secondSession['user']['photo']===$image);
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
$db->exec("CREATE TRIGGER fail BEFORE DELETE ON tvs_email_users BEGIN SELECT RAISE(ABORT,'test'); END");
try{$call($remove,$x);throw new RuntimeException('Нет отката');}catch(PDOException){}
check($call($export,$x)===$copy);
$db->exec('DROP TRIGGER fail');
check($call($remove,$x)===['removed'=>true]);
check($a->photo($edit['id'])===[]);
denied(401,fn()=>$call($remove,$x));
check(!$a->current($secondSession['token'])['user']&&!$a->current($x['token'])['user']);
check($call(['op'=>'get','id'=>$third],$y)['mine']);
check($db->query('PRAGMA foreign_key_check')->fetchAll()===[]);
foreach(['tvs_email_users'=>1,'tvs_registration_consents'=>1,'tvs_email_sessions'=>1,'tvs_email_challenges'=>0,
    'tvs_board_reactions'=>0,'tvs_board_reports'=>1,'tvs_board_stops'=>0] as $table=>$count)
    check((int)$db->query("SELECT COUNT(*) FROM $table")->fetchColumn()===$count);
check((int)$db->query("SELECT COUNT(*) FROM tvs_board_meetings WHERE cover IS NOT NULL OR avatar IS NOT NULL OR title<>''")->fetchColumn()===1);
check(count($call(['op'=>'export']+$other,$y)['reports'])===1);
echo "Снятие, фото, повтор, права, выгрузка, отдельный код, лимиты, откат и удаление по двум сессиям проверены\n";
