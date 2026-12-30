<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if(PHP_SAPI!=='cli'||function_exists('mail')) exit(20);
function check(bool $ok):void {if(!$ok)throw new RuntimeException('Проверка защиты не прошла');}
function denied(int $status,Closure $fn):void {
    try{$fn();}catch(ApiError $e){
        if($e->getCode()!==$status)throw $e;
        if($status===429)check($e->retryAfter>=1&&$e->retryAfter<=60);
        return;
    }
    throw new RuntimeException('Ожидался отказ');
}
$origin=getenv('REG_ORIGIN');
$meta=['HTTPS'=>'on','HTTP_HOST'=>parse_url($origin,PHP_URL_HOST),'HTTP_ORIGIN'=>$origin,
       'REQUEST_METHOD'=>'POST','REQUEST_URI'=>'/auth-api/session','CONTENT_TYPE'=>'application/json'];
check(validateRequest($meta)==='/auth-api/session');
check(validateRequest(['HTTP_SEC_FETCH_SITE'=>'same-origin','CONTENT_TYPE'=>'application/json; charset=UTF-8']+$meta)==='/auth-api/session');
foreach(['HTTPS'=>'off','HTTP_HOST'=>'other.invalid','HTTP_ORIGIN'=>'https://other.invalid','HTTP_SEC_FETCH_SITE'=>'same-site'] as $k=>$v)
    denied(403,fn()=>validateRequest([$k=>$v]+$meta));
denied(405,fn()=>validateRequest(['REQUEST_METHOD'=>'GET']+$meta));
denied(415,fn()=>validateRequest(['CONTENT_TYPE'=>'text/plain']+$meta));
denied(400,fn()=>parseRequest('/auth-api/session','{"extra":true}'));
denied(400,fn()=>parseRequest('/board.php','{"op":["list"]}'));
denied(400,fn()=>parseRequest('/board.php','[]'));
denied(413,fn()=>parseRequest('/board.php',json_encode(['op'=>'list','unused'=>str_repeat('a',2048)])));
check(parseRequest('/auth-api/session','{"checkBoard":true}')===['checkBoard'=>true]);
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
foreach(['profile','schema'] as $name)$db->exec(file_get_contents(__DIR__.'/../php/'.$name.'.sql'));
$box='';
$a=new Accounts($db,str_repeat('isolated-test',3),80,static function($address,$code)use(&$box){$box=$code;});
$b=new Board($db,$a);
$ip='192.0.2.9';
$call=fn($route,$data,$token='')=>dispatch($a,$b,$route,parseRequest($route,json_encode((object)$data)),$token,$ip);
$start=function($name)use($call,&$box,$db){
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    $id=$call('/auth-api/start',['email'=>mailbox($name)])['id'];
    return ['id'=>$id,'code'=>$box];
};
$details=['name'=>'Участник','emoji'=>'☀️','school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
$first=$call('/auth-api/verify',$start('first'));
$second=$call('/auth-api/verify',$start('first'));
$user=$call('/auth-api/profile',$details,$second['token']);
$token=$user['token'];
check($token!==$second['token']&&$a->current($token)['user']===$user['user']);
foreach([$first,$second] as $old)check($a->current($old['token'])===['user'=>null]);
$other=$call('/auth-api/verify',$start('first'));
$pending=$call('/auth-api/verify',$start('second'));
$foreign=$call('/auth-api/verify',$start('second')+$details);
check($a->current($pending['token'])===['user'=>null]);
$code=$start('first');
$uid=$user['user']['id'];
$revoke=['op'=>'logoutOthers','profileId'=>$uid];
denied(401,fn()=>$call('/board.php',$revoke));
denied(409,fn()=>$call('/board.php',$revoke,$foreign['token']));
check($a->current($other['token'])['user']['id']===$uid);
check($call('/board.php',$revoke,$token)===['revoked'=>true]);
check($a->current($other['token'])===['user'=>null]);
check($a->current($token)['user']['id']===$uid&&$a->current($foreign['token'])['user']!==null);
denied(410,fn()=>$call('/auth-api/verify',$code));
$draft=['op'=>'save','draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0','profileId'=>$uid,'listed'=>true,
    'title'=>'Прогулка','place'=>'Парк','community'=>'svfu','district'=>null,'date'=>gmdate('Y-m-d',time()+36000),
    'time'=>gmdate('H:i',time()+36000),'coverConsent'=>Board::COVER_RULES,'pixels'=>base64_encode(str_repeat('a',256*256*3)),
    'avatar'=>base64_encode(str_repeat('b',96*96*3))];
denied(401,fn()=>$call('/board.php',$draft,$other['token']));
$m=$call('/board.php',$draft,$token);
check($m['mine']&&$m['photo']&&!$m['hasAvatar']);
check($call('/board.php',$draft,$token)['id']===$m['id']);
foreach([['op'=>'interest','liked'=>true],['op'=>'report','reason'=>'Другое']] as $op){
    $payload=$op+['id'=>$m['id'],'profileId'=>$uid];
    denied(409,fn()=>$call('/board.php',$payload,$foreign['token']));
    check(is_array($call('/board.php',['profileId'=>$foreign['user']['id']]+$payload,$foreign['token'])));
}
$read=['op'=>'directions','id'=>$m['id'],'profileId'=>$uid];
denied(401,fn()=>$call('/board.php',$read));
denied(401,fn()=>$call('/board.php',$read,$other['token']));
for($i=0;$i<60;$i++)check($call('/board.php',$read,$token)===['entrance'=>'','floor'=>'','room'=>'']);
denied(429,fn()=>$call('/board.php',$read,$token));
denied(403,fn()=>$call('/board.php',['profileId'=>$foreign['user']['id']]+$read,$foreign['token']));
for($i=0;$i<5;$i++)$call('/board.php',['op'=>'export','profileId'=>$uid],$token);
denied(429,fn()=>$call('/board.php',['op'=>'export','profileId'=>$uid],$token));
check(count($call('/board.php',['op'=>'list']))===1);
$db->exec('UPDATE tvs_request_limits SET expires=0');
check($call('/board.php',['op'=>'export','profileId'=>$uid],$token)['profile']['name']===$details['name']);
for($i=0;$i<25;$i++)denied(400,fn()=>$call('/auth-api/verify',[]));
denied(429,fn()=>$call('/auth-api/verify',[]));
denied(400,fn()=>dispatch($a,$b,'/auth-api/verify',[],'','192.0.2.10'));
$rows=json_encode($db->query('SELECT * FROM tvs_request_limits')->fetchAll(PDO::FETCH_ASSOC));
foreach([$uid,$ip,$token,'@mail.ru'] as $value)check(!str_contains($rows,$value));
echo "Проверены ограничения API, смена временной сессии, отзыв остальных, чужой профиль, публикация с фото и сброс лимитов\n";
