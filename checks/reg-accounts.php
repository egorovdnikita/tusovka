<?php
declare(strict_types=1);
require_once __DIR__.'/../auth/reg/Service.php';

function expect(bool $ok): void {
    if (!$ok) throw new RuntimeException('Ошибка проверки на строке '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status, Closure $call): void {
    try { $call(); } catch (ApiError $e) { expect($e->getCode()===$status); return; }
    throw new RuntimeException('Ожидался отказ '.$status);
}
$socket=getenv('TEST_SOCKET');
if (!$socket || PHP_SAPI!=='cli') exit(1);
$db=new PDO("mysql:unix_socket=$socket;dbname=tusovka_test;charset=utf8mb4",'root','');
$db->exec(file_get_contents(__DIR__.'/../auth/reg/schema.sql'));
$c=['origin'=>'https://meet.example.com','pepper'=>str_repeat('fixture',6),'bridge'=>str_repeat('test-only-',5),
    'user'=>'root','password'=>'','dsn'=>"mysql:unix_socket=$socket;dbname=tusovka_test;charset=utf8mb4",'dailyLimit'=>12];
$inbox=[];
$mock=static function($number,$code) use (&$inbox){$inbox[]=$code;};
$a=connectAccounts($c,$mock);
$server=['HTTPS'=>'on','HTTP_HOST'=>'meet.example.com','REQUEST_METHOD'=>'POST','HTTP_ORIGIN'=>$c['origin'],
         'REMOTE_ADDR'=>'192.0.2.4','REQUEST_URI'=>'/auth-api/start'];
$input=['phone'=>'+79000000000','consent'=>true];
denied(403,fn()=>dispatch($a,$c,['HTTP_ORIGIN'=>'https://other.example.com']+$server,[],$input));
denied(400,fn()=>$a->start(['consent'=>false]+$input,'192.0.2.4'));
denied(403,fn()=>$a->permit('',[]));
expect(count($inbox)===0);
$id=dispatch($a,$c,$server,[],$input)['id'];
denied(429,fn()=>$a->start($input,'192.0.2.4'));
expect(count($inbox)===1 && preg_match('/^\d{6}$/D',$inbox[0]));
denied(400,fn()=>$a->verify(['id'=>$id,'code'=>$inbox[0]==='000000'?'111111':'000000'],''));
expect((int)$db->query('SELECT tries FROM tv_challenges')->fetchColumn()===4);
$proof=['id'=>$id,'code'=>$inbox[0]];
$session=$a->verify($proof,'');
denied(410,fn()=>$a->verify($proof,''));
$token=$session['token'];
expect($session['user']===null);
denied(403,fn()=>$a->permit($token,[]));
$profile=$a->profile($token,['name'=>'Тест','emoji'=>'🐙'])['user'];
$a=connectAccounts($c,$mock);
expect($a->current($token)['user']===$profile && $profile['emoji']==='🐙');
$draft=['id'=>$profile['id'],'draft'=>'12345678-1234-4234-8234-123456789abc'];
$permit=fn()=>$a->permit($token,$draft)['ticket'];
$ticket=$permit();
$internal=['REQUEST_URI'=>'/internal/redeem','HTTP_AUTHORIZATION'=>'Bearer '.$c['bridge']]+$server;
denied(403,fn()=>dispatch($a,$c,$internal,[],['ticket'=>$ticket]));
unset($internal['HTTP_ORIGIN']);
denied(403,fn()=>dispatch($a,$c,['HTTP_AUTHORIZATION'=>'Bearer invalid']+$internal,[],['ticket'=>$ticket]));
$first=dispatch($a,$c,$internal,[],['ticket'=>$ticket]);
expect($first['name']==='Тест' && $first['id']!==$profile['id']);
denied(403,fn()=>$a->redeem($ticket));
expect($a->redeem($permit())===$first);
$revoked=$permit();
$a->logout($token);
denied(403,fn()=>$a->redeem($revoked));
$db->exec('UPDATE tv_sends SET sent=sent-50');
$next=$a->start($input,'192.0.2.4');
$again=$a->verify(['id'=>$next['id'],'code'=>$inbox[1],'name'=>'Новая запись'],'');
expect($again['user']===$profile);
expect($db->query('SELECT consent_version FROM tv_sends LIMIT 1')->fetchColumn()==='sms-service-v1');
expect(!$db->query("SELECT 1 FROM tv_sends WHERE phone='+79000000000'")->fetchColumn());
$bad=connectAccounts($c,static function(){throw new RuntimeException();});
denied(503,fn()=>$bad->start(['phone'=>'+79000000001']+$input,'192.0.2.4'));
expect((int)$db->query('SELECT COUNT(*) FROM tv_challenges')->fetchColumn()===0);
echo "Проверены согласие, лимит, неверный код, повторный вход, профиль, одноразовая публикация и выход. СМС не отправлялись.\n";
