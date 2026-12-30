<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
function check(bool $ok):void{if(!$ok)throw new RuntimeException('Ошибка проверки домена');}
function rejectAs(string $error,Closure $fn):void{
    try{$fn();}catch(ApiError $e){check($e->getMessage()===$error);return;}
    throw new RuntimeException('Ожидался отказ до отправки');
}
$db=new PDO('sqlite::memory:');
$db->exec(file_get_contents(__DIR__.'/../php/profile.sql'));
$db->exec(file_get_contents(__DIR__.'/../php/schema.sql'));
$letters=0;
$last='';
$secret=str_repeat('isolated-test',3);
$a=new Accounts($db,$secret,80,static function($address,$code)use(&$letters,&$last){++$letters;$last=$code;});
$b=new Board($db,$a);
$ip='192.0.2.1';
$start=fn($email)=>dispatch($a,$b,'/auth-api/start',['email'=>$email],'',$ip);
foreach(['example.com','example.ru','mail.ru.example.com','sub.mail.ru','examplemail.ru','ya.ru.ru','gmail.com','icloud.com','rambler.com'] as $domain) {
    $email=mailbox('other',$domain);
    rejectAs('emailDomain',fn()=>$a->start(['email'=>'  '.strtoupper($email).'  '],$ip));
    rejectAs('emailDomain',fn()=>deliver('mail',$email,'123456'));
}
rejectAs('emailDomain',fn()=>dispatch($a,$b,'/auth-api/start',['email'=>'test@example.com'],'','192.0.2.3'));
foreach(['a..b@example.com','a.@example.com','a@-mail.example','a@mail-.example','a@mail..example',
    'a@mail','a@abc.1','a@localhost','a@localhost.','a@example.com,b@example.org',
    str_repeat('a',65).'@example.com','a@'.str_repeat('d',64).'.org'] as $invalid)
    rejectAs('email',fn()=>$start($invalid));
foreach(['maіl.ru','mail.ru.',"mail.ru\n",'mail.ru@example.com'] as $bad)
    rejectAs('email',fn()=>$a->start(['email'=>mailbox('other',$bad)],$ip));
check(!$letters);
foreach(['tvs_email_sends','tvs_email_challenges','tvs_email_users'] as $table)
    check(!(int)$db->query("SELECT COUNT(*) FROM $table")->fetchColumn());
$details=['name'=>'Тест','emoji'=>'🐱','school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
foreach(['mail.ru','bk.ru','inbox.ru','list.ru','internet.ru','ya.ru','yandex.ru','rambler.ru','ro.ru'] as $i=>$domain){
    $email=mailbox('valid',$domain);
    check(Accounts::codeAddress(' '.strtoupper($email).' ')===$email);
    $id=$a->start(['email'=>strtoupper($email)],$ip)['id'];
    $v=$a->verify(['id'=>$id,'code'=>$last]+($i%2?[]:$details),'');
    if($i%2)$v=$a->profile($v['token'],$details);
    check($v['created']&&$v['user']['name']==='Тест');
}
check($letters===9);
// Не принимаем старые коды без назначения. Сохраняем сессию готового профиля.
$digest=fn($k,$v)=>hash_hmac('sha256',$k.chr(0).$v,$secret);
$hash=$digest('email','old@example.com');
$id=str_repeat('b',64);
$token=str_repeat('c',64);
$db->prepare('INSERT INTO tvs_email_challenges VALUES(?,?,?,?,5,1)')->execute([$id,$hash,$digest($id,'123456'),time()+300]);
$db->prepare('INSERT INTO tvs_email_sessions VALUES(?,?,?)')->execute([$digest('session',$token),$hash,time()+300]);
rejectAs('expired',fn()=>$a->verify(['id'=>$id,'code'=>'123456']+$details,''));
rejectAs('expired',fn()=>$a->profile($token,$details));
check((int)$db->query('SELECT COUNT(*) FROM tvs_email_users')->fetchColumn()===9);
$db->prepare('INSERT INTO tvs_email_users VALUES(?,?,?,?)')->execute([$hash,'existing','Тест','🐱']);
$legacy=$a->current($token)['user'];
check($legacy['id']==='existing'&&$legacy['school']===null);
rejectAs('verificationRequired',fn()=>$a->profile($token,['id'=>'existing','name'=>'Без кода','school'=>'agatu']));
// Прежний владелец сохраняет доступ в своей сессии, но код ему больше не отправляем.
$old=['email'=>'old@example.com'];
$edit=['editProfileId'=>'existing'];
for ($retry=0;$retry<2;$retry++) {
    rejectAs('emailDomain',fn()=>dispatch($a,$b,'/auth-api/start',$old,'','192.0.2.3'));
    rejectAs('emailDomain',fn()=>dispatch($a,$b,'/auth-api/start',$old+$edit,$token,'192.0.2.3'));
    rejectAs('emailDomain',fn()=>dispatch($a,$b,'/board.php',['op'=>'requestRemoval','profileId'=>'existing']+$old,$token,$ip));
}
check($a->current($token)['user']===$legacy&&$letters===9);
check((int)$db->query('SELECT COUNT(*) FROM tvs_email_sends')->fetchColumn()===9);
check($a->ownerSession($token,['rememberEmail'=>$old['email'],'profileId'=>'existing'],null)['ownerEmail']===$old['email']);
// Выданные до обновления коды и незавершённые регистрации не доказывают проверку домена.
$format='57f70dc73b09aa88:';
$issued=str_repeat('d',64);
$hash=$digest('email','issued@example.com');
$db->prepare('INSERT INTO tvs_email_challenges VALUES(?,?,?,?,5,1)')
    ->execute([$issued,$hash,$format.$digest($issued,'301205'),time()+300]);
rejectAs('expired',fn()=>$a->verify(['id'=>$issued,'code'=>'301205'],''));
$pending=str_repeat('e',64);
$db->prepare('INSERT INTO tvs_email_sessions VALUES(?,?,?)')
    ->execute([$digest('pending:'.$format,$pending),$digest('email','pending@example.com'),time()+300]);
rejectAs('expired',fn()=>$a->profile($pending,$details));
check($a->current($token)['user']===$legacy&&$letters===9);
// Для поддерживаемой почты повторный вход по-прежнему не изменяет профиль.
$valid=mailbox('valid','ro.ru');
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$entry=$a->start(['email'=>$valid],$ip);
$new=$a->verify(['id'=>$entry['id'],'code'=>$last,'name'=>'Другое имя','emoji'=>'🌼']+$details,'');
check(!$new['created']&&$new['user']===$v['user']&&$letters===10);
$remove=['email'=>$valid,'profileId'=>$new['user']['id']];
rejectAs('wait',fn()=>$a->requestRemoval($remove,$new['token'],'192.0.2.2'));
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$receipt=$a->requestRemoval($remove,$new['token'],'192.0.2.2');
check(str_starts_with($receipt['id'],'delete-')&&$letters===11);
echo "Проверены девять доменов, блокировка всех видов отправки, прежние сессии и повторный вход\n";
