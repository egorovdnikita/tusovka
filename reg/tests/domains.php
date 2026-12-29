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
foreach(['example.com','gmail.com','example.ru','mail.ru.example.com','sub.ya.ru','notmail.ru','yandex.com'] as $bad)
    rejectAs('emailDomain',fn()=>$start(mailbox('other',$bad)));
foreach(['maіl.ru','mail.ru.',"mail.ru\n",'mail.ru@example.com'] as $bad)
    rejectAs('email',fn()=>$a->start(['email'=>mailbox('other',$bad)],$ip));
check(!$letters);
foreach(['tvs_email_sends','tvs_email_challenges','tvs_email_users'] as $table)
    check(!(int)$db->query("SELECT COUNT(*) FROM $table")->fetchColumn());
$details=['name'=>'Тест','emoji'=>'🐱','agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
foreach(['mail.ru','list.ru','bk.ru','inbox.ru','internet.ru','ya.ru','yandex.ru','rambler.ru','ro.ru'] as $i=>$domain){
    $email=mailbox('valid',$domain);
    check(Accounts::address(' '.strtoupper($email).' ')===$email);
    $id=$a->start(['email'=>$email],$ip)['id'];
    $v=$a->verify(['id'=>$id,'code'=>$last]+($i%2?[]:$details),'');
    if($i%2)$v=$a->profile($v['token'],$details);
    check($v['created']&&$v['user']['name']==='Тест');
}
check($letters===9);
// У прошлой версии нет информации о домене для выданного кода и временной сессии.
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
check($a->current($token)['user']['id']==='existing');
rejectAs('emailDomain',fn()=>$a->start(['email'=>'old@example.com'],$ip));
rejectAs('emailDomain',fn()=>$a->requestRemoval(['email'=>'old@example.com','profileId'=>'existing'],$token,$ip));
check($a->current($token)['user']['id']==='existing'&&$letters===9);
echo "Все девять доменов, оба пути регистрации, отказ до отправки и старые сессии проверены\n";
