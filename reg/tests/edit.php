<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $value):void {
    if (!$value) throw new RuntimeException('Проверка редактирования, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,string $name,Closure $action):void {
    try {$action();} catch (ApiError $e) {
        if ($e->getCode()===$status&&$e->getMessage()===$name) return;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ '.$name);
}
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open'));
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
$db->exec(file_get_contents(__DIR__.'/../php/profile.sql'));
$db->exec(file_get_contents(__DIR__.'/../php/schema.sql'));
$outbox=[];
$sender=static function($address,$code,$deleting,$editing)use(&$outbox){
    $outbox[]=compact('address','code','deleting','editing');
};
$mail=mailbox('owner','example.com');
$another=mailbox('another','example.net');
$a=new Accounts($db,str_repeat('test-only',4),80,$sender,$mail);
$board=new Board($db,$a);
$call=static fn($path,$body,$token='')=>dispatch($a,$board,$path,parseRequest($path,json_encode($body)),$token,'192.0.2.5');
$advance=static fn()=>$db->exec('UPDATE tvs_email_sends SET sent=sent-61; UPDATE tvs_request_limits SET expires=expires-61');
$login=static function($address)use($call,$advance,&$outbox){
    $id=$call('/auth-api/start',['email'=>$address])['id'];
    $entry=$call('/auth-api/verify',['code'=>end($outbox)['code'],'id'=>$id,'name'=>'Профиль','emoji'=>'😀',
        'school'=>'svfu','agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY]);
    $advance();
    return $entry;
};
$owner=$login($mail);
$elsewhere=$login($mail);
$other=$login($another);
$who=$owner['user']['id'];
$token=$owner['token'];
$edit=['editProfileId'=>$who];
$start=['email'=>strtoupper($mail)]+$edit;
denied(401,'expired',fn()=>$call('/auth-api/start',$start));
denied(409,'changed',fn()=>$call('/auth-api/start',$start,$other['token']));
denied(409,'changed',fn()=>$call('/auth-api/start',['editProfileId'=>null]+$start,$token));
denied(400,'address',fn()=>$call('/auth-api/start',['email'=>$another]+$edit,$token));
check(count($outbox)===3&&$a->current($token)['user']===$owner['user']);
$draft=['op'=>'save','profileId'=>$who,'draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0','title'=>'Встреча',
    'place'=>'У входа','community'=>'svfu','district'=>null,'date'=>gmdate('Y-m-d',time()+36000),
    'time'=>gmdate('H:i',time()+36000),'listed'=>true];
$original=$call('/board.php',$draft,$token);
check($original['community']==='svfu'&&$owner['user']['school']==='svfu');
$first=$call('/auth-api/start',$start,$token);
$letter=end($outbox);
check(preg_match('/^edit-[0-9a-f]{64}$/D',$first['id'])===1&&$first['retryAfter']===60);
check($letter['address']===$mail&&$letter['editing']&&!$letter['deleting']);
check((int)$db->query("SELECT COUNT(*) FROM tvs_email_sends WHERE purpose='email-edit-v1'")->fetchColumn()===1);
check(strlen($db->query('SELECT proof FROM tvs_email_challenges')->fetchColumn())===64);
denied(429,'wait',fn()=>$call('/auth-api/start',$start,$token));
denied(429,'wait',fn()=>$call('/auth-api/start',['email'=>$mail]));
check(count($outbox)===4);
$confirmation=['id'=>$first['id'],'code'=>$letter['code']];
$details=['name'=>'Новое имя','emoji'=>'🧑‍🎨','school'=>'agatu'];
$save=$confirmation+$details+$edit;
denied(400,'code',fn()=>$call('/auth-api/verify',$confirmation,$token));
denied(400,'code',fn()=>$a->remove($confirmation+['profileId'=>$who],$token,$board));
denied(400,'format',fn()=>$call('/auth-api/verify',$save+['email'=>$another],$token));
denied(409,'changed',fn()=>$call('/auth-api/verify',$save,$other['token']));
denied(410,'expired',fn()=>$call('/auth-api/verify',['editProfileId'=>$other['user']['id']]+$save,$other['token']));
denied(401,'profile',fn()=>$call('/auth-api/verify',$save));
denied(400,'code',fn()=>$call('/auth-api/verify',$save,$elsewhere['token']));
denied(400,'school',fn()=>$a->verify(array_diff_key($save,['school'=>true]),$token));
foreach (['all',null,'unknown','center',1,false] as $bad)
    denied(400,'school',fn()=>$a->verify(['school'=>$bad]+$save,$token));
denied(400,'emoji',fn()=>$call('/auth-api/verify',['emoji'=>'abc']+$save,$token));
denied(409,'changed',fn()=>$call('/auth-api/verify',$save+['syncPhoto'=>false,'photoRevision'=>3],$token));
check($a->current($token)['user']===$owner['user']&&$a->current($other['token'])['user']===$other['user']);
$photo='data:image/jpeg;base64,'.base64_encode(file_get_contents(__DIR__.'/profile-test.jpg'));
$withPhoto=$save+['syncPhoto'=>true,'photoRevision'=>0,'profilePhoto'=>$photo,'photoPrivacy'=>Accounts::PRIVACY];
denied(422,'consent',fn()=>$call('/auth-api/verify',$withPhoto+['avatarConsent'=>Accounts::PRIVACY],$token));
$saved=$call('/auth-api/verify',$withPhoto+['avatarConsent'=>Accounts::AVATAR],$token);
check(array_keys($saved)===['user','expires']&&$saved['expires']===$owner['expires']);
check($saved['user']['id']===$who&&$saved['user']['name']===$details['name']&&$saved['user']['emoji']===$details['emoji']);
check($saved['user']['school']==='agatu');
check($saved['user']['photo']===$photo&&$saved['user']['photoRevision']===1&&$saved['user']['moderator']);
check($saved['user']['publicPhoto']===true&&$saved['user']['avatarConsent']===Accounts::AVATAR);
check($a->current($token)===$saved&&$a->current($elsewhere['token'])['user']===$saved['user']);
check($a->current($other['token'])['user']===$other['user']);
denied(410,'expired',fn()=>$call('/auth-api/verify',$save,$token));
check((int)$db->query('SELECT COUNT(*) FROM tvs_email_sessions')->fetchColumn()===3);
check((int)$db->query('SELECT COUNT(*) FROM tvs_registration_consents')->fetchColumn()===2);
// При смене учебного заведения повтор старой публикации её не переносит и не дублирует.
foreach (['svfu','agatu'] as $school) {
    $same=$call('/board.php',['community'=>$school]+$draft,$elsewhere['token']);
    check($same['id']===$original['id']&&$same['community']==='svfu'&&!isset($same['draftConflict']));
}
$nextDraft=['draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0']+$draft;
denied(409,'school',fn()=>$call('/board.php',$nextDraft,$elsewhere['token']));
denied(409,'school',fn()=>$call('/board.php',['district'=>'center','community'=>'agatu']+$nextDraft,$token));
check(count($call('/board.php',['op'=>'list']))===1);
$new=$call('/board.php',['community'=>'agatu']+$nextDraft,$token);
check($new['community']==='agatu'&&$new['id']!==$original['id']);
// Никакая правка, в том числе удаление фото, не выполняется напрямую.
$advance();
$off=['syncPhoto'=>false,'photoRevision'=>1];
foreach ([$off,['school'=>'svfu'],['name'=>'Другой'],['emoji'=>'🐱']] as $change)
    denied(403,'verificationRequired',fn()=>$call('/auth-api/profile',['id'=>$who]+$change+$details,$token));
check($a->current($token)===$saved);
// Один из старых входов переместился за пределы суточного окна.
$db->exec('UPDATE tvs_email_sends SET sent=sent-86401 WHERE rowid=(SELECT MIN(rowid) FROM tvs_email_sends)');
$photoRequest=$call('/auth-api/start',$start,$token);
$clear=['id'=>$photoRequest['id'],'code'=>end($outbox)['code']]+$edit+$details+$off;
$photoOnly=$call('/auth-api/verify',$clear,$token);
denied(410,'expired',fn()=>$call('/auth-api/verify',$clear,$token));
check(!isset($photoOnly['user']['photo'])&&$photoOnly['user']['photoRevision']===2);
check(empty($photoOnly['user']['publicPhoto'])&&!isset($photoOnly['user']['avatarConsent']));
check((int)$db->query('SELECT COUNT(*) FROM tvs_avatar_consents')->fetchColumn()===0);
$advance();
$expired=$call('/auth-api/start',$start,$token);
$old=['id'=>$expired['id'],'code'=>end($outbox)['code']]+$details+$edit;
$advance();
$next=$call('/auth-api/start',$start,$token);
denied(410,'expired',fn()=>$call('/auth-api/verify',$old,$token));
$incorrect=end($outbox)['code']==='000000'?'111111':'000000';
$wrong=['id'=>$next['id'],'code'=>$incorrect]+$details+$edit;
for ($i=0;$i<4;$i++) denied(400,'code',fn()=>$call('/auth-api/verify',$wrong,$token));
denied(410,'expired',fn()=>$call('/auth-api/verify',$wrong,$token));
denied(410,'expired',fn()=>$call('/auth-api/verify',['code'=>end($outbox)['code']]+$wrong,$token));
$advance();
denied(429,'limit',fn()=>$call('/auth-api/start',$start,$token));
// Обычный код входа и код удаления не принимаются для редактирования.
$otherId=$other['user']['id'];
$otherToken=$other['token'];
foreach([false,true] as $delete){
    $route=$delete?'/board.php':'/auth-api/start';
    $request=['email'=>$another]+($delete?['op'=>'requestRemoval','profileId'=>$otherId]:[]);
    $normal=$call($route,$request,$otherToken);
    $misuse=['id'=>$normal['id'],'code'=>end($outbox)['code'],'editProfileId'=>$otherId]+$details;
    denied(400,'code',fn()=>$call('/auth-api/verify',$misuse,$otherToken));
    $advance();
}
$challenge=$call('/auth-api/start',['email'=>$another,'editProfileId'=>$otherId],$otherToken);
$confirm=['id'=>$challenge['id'],'code'=>end($outbox)['code'],'editProfileId'=>$otherId]+$details;
$db->exec('UPDATE tvs_email_challenges SET expires=0');
denied(410,'expired',fn()=>$call('/auth-api/verify',$confirm,$otherToken));
for ($i=0;$i<11;$i++) $a->limitRequests('/auth-api/profile',[],$otherToken,'192.0.2.5');
denied(429,'slowDown',fn()=>$call('/auth-api/verify',$confirm,$otherToken));
check($a->current($otherToken)['user']===$other['user']);
echo "Правка профиля по коду, совпадение адреса и сессии, фото, откат, назначение и лимиты проверены\n";
