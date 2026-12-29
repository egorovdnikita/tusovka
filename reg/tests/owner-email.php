<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if (PHP_SAPI!=='cli'||function_exists('mail')||function_exists('proc_open')) exit(20);
function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Проверка почты владельца, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function refused(int $status,string $reason,Closure $action):void {
    try {$action();} catch (ApiError $e) {
        check($e->getCode()===$status&&$e->getMessage()===$reason);
        if ($status===429) check($e->retryAfter>0&&$e->retryAfter<=60);
        return;
    }
    throw new RuntimeException('Должен быть отказ '.$reason);
}

$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
foreach (['profile','schema'] as $name) $db->exec(file_get_contents(__DIR__.'/../php/'.$name.'.sql'));
$secret=str_repeat('fixture-',4);
$mail=mailbox('member','example.com');
$operator=mailbox('operator','example.com');
$pin=hash('sha256',$operator);
$contact='<dt>Электронная почта</dt><dd><a href="mailto:'.$operator.'">';
$sent=[];
$sender=static function($to,$code)use(&$sent){$sent[]=$code;};
$accounts=new Accounts($db,$secret,80,$sender,Accounts::operator($contact,$pin));
$board=new Board($db,$accounts);
$session='/auth-api/session';
$call=static function(string $path,array $body=[],string $token='',mixed $cookie=null)use($accounts,$board,$secret):array {
    $data=parseRequest($path,json_encode((object)$body,JSON_THROW_ON_ERROR));
    $result=dispatch($accounts,$board,$path,$data,$token,'192.0.2.11',$cookie);
    $set=responseCookies($path,$data,$token,$secret,$result);
    check(!array_key_exists('token',$result)&&!array_key_exists('ownerCookie',$result));
    foreach ($set as [$name,$value,$options]) {
        check(str_starts_with($name,'__Host-')&&$options['secure']&&$options['httponly']);
        check($options['samesite']==='Strict'&&$options['path']==='/'&&!isset($options['domain']));
    }
    return [$result,$set];
};
$login=static function(string $address,string $old='',bool $pending=false)use($call,$db,&$sent){
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    [$challenge]=$call('/auth-api/start',['email'=>$address]);
    $body=['id'=>$challenge['id'],'code'=>end($sent)];
    if (!$pending) $body+=['name'=>'Пример','school'=>'svfu','agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
    [$response,$cookies]=$call('/auth-api/verify',$body,$old);
    check(!isset($response['ownerEmail'])&&!isset($response['user']['ownerEmail']));
    check(count($cookies)===2&&$cookies[0][0]===SESSION_NAME&&strlen($cookies[0][1])===64);
    check($cookies[1][0]===OwnerEmailCookie::NAME&&$cookies[1][1]===''&&$cookies[1][2]['expires']===1);
    return [$response,$cookies[0][1]];
};

// Прежняя сессия без новой cookie. Адрес уже проверенного оператора известен
// только владельцу. Ошибка закреплённого контакта не выдаёт адрес или права.
[$admin,$adminToken]=$login($operator);
check($call($session,[],$adminToken)[0]['ownerEmail']===$operator);
check(!isset($call($session,['checkBoard'=>true],$adminToken)[0]['ownerEmail']));
$otherSetup=new Accounts($db,$secret,80,$sender,Accounts::operator($contact,hash('sha256',$mail)));
$ordinary=$otherSetup->ownerSession($adminToken,[],null);
check(!isset($ordinary['ownerEmail'])&&!isset($ordinary['user']['moderator']));
[$member,$token]=$login($mail);
$id=$member['user']['id'];
$remember=['profileId'=>$id,'rememberEmail'=>strtoupper($mail)];
check(!isset($call($session,[],$token)[0]['ownerEmail']));
foreach ([['profileId'=>$id],['rememberEmail'=>$mail],['rememberEmail'=>false,'profileId'=>$id],
          ['checkBoard'=>true]+$remember,['extra'=>1]+$remember] as $bad)
    refused(400,'format',fn()=>$call($session,$bad,$token));
refused(401,'profile',fn()=>$call($session,$remember));
refused(409,'changed',fn()=>$call($session,['profileId'=>$admin['user']['id']]+$remember,$token));
refused(400,'address',fn()=>$call($session,['rememberEmail'=>$operator]+$remember,$token));
$before=$accounts->current($token);
[$verified,$set]=$call($session,$remember,$token);
check($verified['ownerEmail']===$mail&&!isset($verified['user']['ownerEmail'])&&!isset($verified['user']['moderator']));
check($accounts->current($token)===$before&&count($sent)===2);
check(count($set)===1&&$set[0][0]===OwnerEmailCookie::NAME);
[, $cookie,$options]=$set[0];
$expires=$options['expires'];
check($expires*1000===$before['expires']&&!str_contains($cookie,$mail)&&!str_contains($cookie,$token));
check(strlen($cookie)>40&&strlen($cookie)<=400);
check($call($session,[],$token,$cookie)===[$verified,[]]);
check(!isset($call($session,['checkBoard'=>true],$token,$cookie)[0]['ownerEmail']));
check($call($session,[],'',$cookie)===[['user'=>null],[]]);
check($call($session,[],$adminToken,$cookie)[0]['ownerEmail']===$operator);
check($call($session,$remember,$token)[1][0][1]!==$cookie);

// Адрес не является доказательством входа и не восстанавливается по испорченной
// cookie. Даже корректный шифротекст от иной сессии того же владельца не подходит.
foreach ([[],false,'?',$mail,str_repeat('a',401),substr($cookie,2),
    ($cookie[0]==='a'?'b':'a').substr($cookie,1),
    OwnerEmailCookie::seal($mail,$token,$expires+1,$secret),
    OwnerEmailCookie::seal($operator,$token,$expires,$secret),
    OwnerEmailCookie::seal($mail,$token,$expires,str_repeat('other',7))] as $bad)
    check($call($session,[],$token,$bad)===[$before,[]]);
[$another,$otherToken]=$login($mail);
check($another['user']['id']===$id&&$otherToken!==$token);
check(!isset($call($session,[],$otherToken,$cookie)[0]['ownerEmail']));
// Угадывание ограничиваем на профиль, в том числе между разными сеансами.
refused(400,'address',fn()=>$call($session,['rememberEmail'=>$operator]+$remember,$otherToken));
refused(429,'slowDown',fn()=>$call($session,$remember,$token));
check($call($session,[],$token,$cookie)===[$verified,[]]);
check($call($session,['checkBoard'=>true])===[['user'=>null],[]]);

// На ленте и в выгрузке нет адреса. В базе остаются только его контрольные значения.
$draft=['op'=>'save','profileId'=>$id,'draftId'=>'4df6ae01-b7b0-4851-8206-1ddbde061337','title'=>'Пример',
    'place'=>'Площадь','community'=>'svfu','district'=>null,'date'=>gmdate('Y-m-d',time()+36000),
    'time'=>gmdate('H:i',time()+36000),'listed'=>true];
[$meeting]=$call('/board.php',$draft,$token,$cookie);
foreach ([$meeting,$call('/board.php',['op'=>'list'])[0],
    $call('/board.php',['op'=>'export','profileId'=>$id],$token,$cookie)[0]] as $record) {
    $json=json_encode($record,JSON_THROW_ON_ERROR);
    check(!str_contains($json,'ownerEmail')&&!str_contains($json,$mail));
}
foreach (['tvs_email_users','tvs_email_sessions','tvs_email_sends','tvs_request_limits'] as $table)
    check(!str_contains(json_encode($db->query("SELECT * FROM $table")->fetchAll(PDO::FETCH_ASSOC)),'@'));

[$pending,$shortToken]=$login(mailbox('pending','example.com'),$token,true);
check(!$pending['user']&&!isset($call($session,[],$shortToken,$cookie)[0]['ownerEmail']));
check($call($session,[],$token,$cookie)===[['user'=>null],[]]);
refused(401,'profile',fn()=>$call($session,$remember,$shortToken));
[$created,$rotated]=$call('/auth-api/profile',['name'=>'Второй','school'=>'svfu','agreement'=>Accounts::AGREEMENT,
    'privacy'=>Accounts::PRIVACY],$shortToken,$cookie);
check($rotated[0][0]===SESSION_NAME&&$rotated[0][1]!==$shortToken&&$rotated[1][1]==='');
$newToken=$rotated[0][1];
$newAddress=mailbox('pending','example.com');
[$final,$saved]=$call($session,['rememberEmail'=>$newAddress,'profileId'=>$created['user']['id']],$newToken);
check($final['ownerEmail']===$newAddress);
[, $cleared]=$call('/auth-api/logout',[],$newToken,$saved[0][1]);
check($cleared[0][1]===''&&$cleared[1][1]===''&&$cleared[1][2]['expires']===1);
check($call($session,[],$newToken,$saved[0][1])===[['user'=>null],[]]);
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
[$removal]=$call('/board.php',['op'=>'requestRemoval','profileId'=>$id,'email'=>$mail],$otherToken);
[, $deleted]=$call('/board.php',['op'=>'removeProfile','profileId'=>$id,'id'=>$removal['id'],'code'=>end($sent)],$otherToken,$cookie);
check($deleted[0][1]===''&&$deleted[1][1]===''&&$deleted[1][2]['expires']===1);

// Вход по коду без имени. Временная cookie переживает перезагрузку, но
// не позволяет прочитать адрес, получить роль или опубликовать встречу.
$email=mailbox('onboarding','example.com');
$begin=static function()use($db,$call,$email,&$sent):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    [$challenge]=$call('/auth-api/start',['email'=>$email]);
    return ['id'=>$challenge['id'],'code'=>end($sent),'rememberEmail'=>strtoupper($email)];
};
$proof=$begin();
$verify='/auth-api/verify';
$wrong=$proof['code']==='123456'?'654321':'123456';
refused(400,'code',fn()=>$call($verify,['code'=>$wrong,'rememberEmail'=>$operator]+$proof));
refused(400,'address',fn()=>$call($verify,['rememberEmail'=>$operator]+$proof));
refused(400,'format',fn()=>$call($verify,['name'=>'Лишнее']+$proof));
[$short,$pair]=$call($verify,$proof);
refused(410,'expired',fn()=>$call($verify,$proof));
check(!$short['user']&&!$short['created']&&!isset($short['ownerEmail']));
check($pair[0][2]['expires']===$pair[1][2]['expires']&&$pair[1][2]['expires']*1000===$short['expires']);
$pendingToken=$pair[0][1]; $pendingCookie=$pair[1][1];
check($pendingCookie!==''&&!str_contains($pendingCookie,$email));
check(preg_match('/^[a-f0-9]{32}$/D',$short['pendingId'])===1);
check($call($session,[],$pendingToken,$pendingCookie)===[['user'=>null,'expires'=>$short['expires'],'pendingId'=>$short['pendingId']],[]]);
check(!isset($call($session,['checkBoard'=>true],$pendingToken,$pendingCookie)[0]['pendingId']));
refused(401,'profile',fn()=>$call('/board.php',$draft,$pendingToken,$pendingCookie));
refused(401,'profile',fn()=>$call($session,$remember,$pendingToken,$pendingCookie));
refused(422,'consent',fn()=>$call('/auth-api/profile',['name'=>'Пример'],$pendingToken,$pendingCookie));
// Сохраняем второй временный токен того же адреса для проверки гонки.
[$secondAttempt,$parallel]=$call($verify,$begin());
check($secondAttempt['pendingId']!==$short['pendingId']);
$oldRow=$db->query('SELECT digest,email_hash,expires FROM tvs_email_sessions ORDER BY rowid DESC LIMIT 1')->fetch(PDO::FETCH_NUM);
$details=['name'=>'Пример','school'=>'svfu','agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY,'pendingId'=>$short['pendingId']];
refused(409,'changed',fn()=>$call('/auth-api/profile',$details,$parallel[0][1],$parallel[1][1]));
refused(409,'changed',fn()=>$call('/auth-api/profile',['pendingId'=>null]+$details,$pendingToken,$pendingCookie));
[$completed,$full]=$call('/auth-api/profile',$details,$pendingToken,$pendingCookie);
check($completed['created']&&!isset($completed['ownerEmail'])&&!isset($completed['pendingId']));
$fullToken=$full[0][1]; $fullCookie=$full[1][1];
check($fullToken!==$pendingToken&&$fullCookie!==''&&$fullCookie!==$pendingCookie);
check($full[0][2]['expires']===$full[1][2]['expires']&&$full[1][2]['expires']>$pair[1][2]['expires']);
check($call($session,[],$fullToken,$fullCookie)[0]['ownerEmail']===$email);
check(!isset($call($session,[],$fullToken,$fullCookie)[0]['pendingId']));
refused(409,'changed',fn()=>$call('/auth-api/profile',['id'=>$completed['user']['id']]+$details,$fullToken,$fullCookie));
check(!isset($call($session,[],$fullToken,$pendingCookie)[0]['ownerEmail']));
check($call($session,[],$pendingToken,$pendingCookie)===[['user'=>null],[]]);
check($call($session,[],$parallel[0][1],$parallel[1][1])===[['user'=>null],[]]);
// Даже если другая версия сервера не отозвала старую строку, токен
// незавершённой регистрации не получает доступ к появившемуся профилю.
$db->prepare('INSERT INTO tvs_email_sessions VALUES(?,?,?)')->execute($oldRow);
$newId=$completed['user']['id'];
$publish=['profileId'=>$newId]+$draft;
check($call($session,[],$parallel[0][1],$parallel[1][1])===[['user'=>null],[]]);
refused(401,'profile',fn()=>$call('/board.php',$publish,$parallel[0][1],$parallel[1][1]));
refused(401,'profile',fn()=>$call('/auth-api/profile',['id'=>$newId]+$details,$parallel[0][1],$parallel[1][1]));
check($call('/board.php',$publish,$fullToken,$fullCookie)[0]['mine']);
[$existing,$replacement]=$call($verify,$begin(),$fullToken,$fullCookie);
check(!$existing['created']&&$existing['user']['id']===$newId&&!isset($existing['ownerEmail']));
check($call($session,[],$replacement[0][1],$replacement[1][1])[0]['ownerEmail']===$email);
check($call($session,[],$fullToken,$fullCookie)===[['user'=>null],[]]);
$db->exec('UPDATE tvs_email_sessions SET expires=0');
check($call($session,[],$adminToken)===[['user'=>null],[]]);
echo "Почта владельца, защита cookie, повторный вход, чужой профиль, лимиты, выход и удаление проверены\n";
