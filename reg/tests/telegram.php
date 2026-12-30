<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
require_once __DIR__.'/telegram-fake.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Telegram, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,Closure $action,?string $reason=null):void {
    try { $action(); } catch (ApiError $e) {
        if ($e->getCode()===$status&&(!$reason||$e->getMessage()===$reason)&&$e->choices===null) return;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open')&&!function_exists('curl_exec'));
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF');
foreach (['profile','schema'] as $name) $db->exec(file_get_contents(__DIR__.'/../php/'.$name.'.sql'));
$key=str_repeat('fixture-',5);
$box='';
$send=static function($email,$code)use(&$box){$box=$code;};
$accounts=new Accounts($db,$key,80,$send,'',true,fakeTelegram());
$board=new Board($db,$accounts);
$fields=['name'=>'Тест','emoji'=>'🎉','school'=>'svfu'];
$login=static function(string $name)use($accounts,$db,$fields,&$box):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
    $id=$accounts->start(['email'=>mailbox($name)],'192.0.2.1')['id'];
    return $accounts->verify($fields+['id'=>$id,'code'=>$box,
        'adult'=>true,'agreement'=>$accounts->agreementVersion(),'privacy'=>$accounts->privacyVersion()],'');
};
$owner=$login('host');
$device=$login('host');
$other=$login('other');
$ownerId=$owner['user']['id'];
$chat=98765432101;
$name='test_telegram_user';
$payload=['op'=>'telegramStart','profileId'=>$ownerId,'contactConsent'=>Accounts::CONTACTS];
$start=static fn()=>telegramStart($accounts,$owner);
$verify=static fn($who,$id,$code)=>$accounts->telegramAction($who['token'],['profileId'=>$who['user']['id'],
    'op'=>'telegramCheck','challenge'=>$id,'code'=>$code]);
$receive=static fn($update)=>$accounts->telegramUpdate(TelegramStub::HEADER,$update);
$deliver=static function($id)use($receive,$name,$chat):string {
    $count=count(TelegramStub::$sent);
    $receive(fakeUpdate($id,$name,$chat));
    check(count(TelegramStub::$sent)===$count+1);
    $message=TelegramStub::$sent[$count];
    check($message['chat_id']===$chat&&$message['protect_content']===true&&$message['link_preview_options']['is_disabled']);
    check(!str_contains($message['text'],$id)&&!str_contains($message['text'],$name));
    check(preg_match('/[0-9]{6}/',$message['text'],$matches)===1);
    return $matches[0];
};
$edit=static function($who,$proof)use($accounts,$db,$fields,$name,&$box):array {
    return confirmedEdit($accounts,$db,$who,mailbox('host'),$fields+['telegramProof'=>$proof,
        'contactTelegram'=>$name,'contactConsent'=>Accounts::CONTACTS,'contactRevision'=>null],$box);
};
$challenge=static fn()=>$db->query('SELECT * FROM tvs_telegram_challenges')->fetch(PDO::FETCH_ASSOC);

// Доступен только из подтверждённого профиля, с актуальными условиями и настроенным ботом.
foreach ([new Accounts($db,$key,80,$send,'',true),new Accounts($db,$key,80,$send,'',false,fakeTelegram())] as $disabled) {
    check(!$disabled->telegramAvailable());
    denied(503,fn()=>telegramStart($disabled,$owner),'telegramUnavailable');
}
denied(401,fn()=>$accounts->telegramAction('',$payload));
denied(409,fn()=>$accounts->telegramAction($other['token'],$payload),'account');
denied(422,fn()=>$accounts->telegramAction($owner['token'],['contactConsent'=>Accounts::V9_CONTACTS]+$payload));
denied(400,fn()=>$accounts->telegramAction($owner['token'],['username'=>$name]+$payload));
$pilot=new Accounts($db,$key,80,$send,mailbox('host'),true,fakeTelegram(true));
check($pilot->ownerSession($owner['token'],[],null)['telegramAvailable']);
check(!$pilot->ownerSession($other['token'],[],null)['telegramAvailable']);
check(!$pilot->ownerSession('',[],null)['telegramAvailable']);
denied(503,fn()=>telegramStart($pilot,$other),'telegramUnavailable');
$status=['op'=>'telegramStatus'];
denied(403,fn()=>$pilot->telegramStatus($other['token'],$status));
denied(403,fn()=>$pilot->telegramStatus('',$status));
denied(403,fn()=>$accounts->telegramStatus($owner['token'],$status));
$bot=new TelegramBot(static function(string $op,array $params){
    check($op==='getWebhookInfo'&&$params===[]);
    return ['url'=>'https://example.com/not-ours','ip_address'=>'192.0.2.1','pending_update_count'=>2,
        'last_error_date'=>12345,'last_error_message'=>'Wrong response from the webhook: 403 Forbidden private'];
},TelegramStub::HEADER,true);
$inspect=new Accounts($db,$key,80,$send,mailbox('host'),true,$bot);
$info=$inspect->telegramStatus($owner['token'],$status);
check($info===['state'=>'none','created'=>0,'expired'=>false,'configured'=>false,'polling'=>false,'pending'=>2,'error'=>'http403','errorAt'=>12345]);
$pilotId=telegramStart($pilot,$owner)['challenge'];
check($inspect->telegramStatus($owner['token'],$status)['state']==='waiting');
check($inspect->telegramStatus($device['token'],$status)['state']==='none');

// Закрытие отзывает только текущую ссылку этой сессии, даже при задержке или повторе запроса.
$cancel=static fn($who,$id,$extra=[])=>dispatch($pilot,$board,'/board.php',
    $extra+['op'=>'telegramCancel','challenge'=>$id,'profileId'=>$who['user']['id']],$who['token'],'192.0.2.22');
denied(401,fn()=>$cancel(['token'=>'']+$owner,$pilotId));
denied(503,fn()=>$cancel($other,$pilotId),'telegramUnavailable');
denied(409,fn()=>$cancel($owner,$pilotId,['profileId'=>$other['user']['id']]),'account');
denied(400,fn()=>$cancel($owner,$pilotId."\n"),'fields');
denied(400,fn()=>$cancel($owner,$pilotId,['code'=>'000000']),'fields');
check($cancel($device,$pilotId)===['ok'=>true]&&$challenge()['delivered']===0);
check($cancel($owner,$pilotId)===['ok'=>true]&&!$challenge());
check($cancel($owner,$pilotId)===['ok'=>true]);
$receive(fakeUpdate($pilotId,$name,$chat));
check(!TelegramStub::$sent&&!$challenge());
$asked=false;
$noPoll=new Accounts($db,$key,80,$send,mailbox('host'),true,
    new TelegramBot(static function()use(&$asked){$asked=true;return [];},TelegramStub::HEADER,true,true));
denied(410,fn()=>$noPoll->telegramDelivery($owner['token'],[
    'op'=>'telegramDelivery','profileId'=>$ownerId,'challenge'=>$pilotId]),'telegramExpired');
check(!$asked);
denied(410,fn()=>$verify($owner,$pilotId,'123456'),'telegramExpired');
$begin=time();
$link=$start();
$id=$link['challenge'];
check($cancel($owner,$pilotId)===['ok'=>true]&&$challenge()['delivered']===0);
check(preg_match('/^[a-f0-9]{64}$/D',$id)===1&&$link['url']==='https://t.me/'.TelegramBot::NAME.'?start='.$id);
check($link['expires']>=($begin+300)*1000&&$link['expires']<=(time()+300)*1000);
$update=fakeUpdate($id,$name,$chat);
foreach ([null,[],false,'',TelegramStub::HEADER.'x'] as $secret)
    denied(403,fn()=>$accounts->telegramUpdate($secret,$update));
foreach ([['chat'=>['type'=>'group']],['from'=>['is_bot'=>true]],['from'=>['id'=>$chat+1]],
    ['forward_origin'=>['type'=>'user']],['text'=>'/start '.$id."\n"],['text'=>'/start'],['text'=>'/start '.str_repeat('z',64)]] as $bad)
    $receive(array_replace_recursive($update,['message'=>$bad]));
check(!TelegramStub::$sent&&!$challenge()['delivered']);
denied(422,fn()=>$verify($owner,$id,'000000'),'telegramCode');
$code=$deliver($id);
$receive($update);
$receive(fakeUpdate($id,'test_other_user',$chat+1));
check(count(TelegramStub::$sent)===1);
$row=$challenge();
check($row['attempts']===5&&$row['delivered']===1&&$row['proof_tag']===null);
foreach ([$code,$id,$name,$owner['token'],(string)$chat] as $plain) check(!in_array($plain,$row,true));
check(preg_match('/^[a-f0-9]{64}$/D',$row['code_tag'])===1);
denied(410,fn()=>$verify($other,$id,$code));
denied(410,fn()=>$verify($device,$id,$code));
denied(400,fn()=>$verify($owner,$id,(int)$code));
denied(400,fn()=>$verify($owner,$id,$code.'0'));
check($challenge()['attempts']===5);

// Пять неверных попыток исчерпывают запрос. После смены ссылки старая тоже не работает.
$wrong=$code==='000000'?'000001':'000000';
for ($i=1;$i<=5;$i++) {
    denied($i===5?410:422,fn()=>$verify($owner,$id,$wrong));
    check($challenge()['attempts']===5-$i);
}
denied(410,fn()=>$verify($owner,$id,$code));
$stale=$start()['challenge'];
$id=$start()['challenge'];
$receive(fakeUpdate($stale,$name,$chat));
check(count(TelegramStub::$sent)===1);
$receive(fakeUpdate($id,'',$chat));
check(count(TelegramStub::$sent)===2&&!preg_match('/[0-9]{6}/',end(TelegramStub::$sent)['text']));
denied(409,fn()=>$verify($owner,$id,'000000'),'telegramMissing');

// Истечение ссылки до доставки и после неё. При сбое отправки повторный webhook не шлёт код.
$expire=static fn()=>$db->exec('UPDATE tvs_telegram_challenges SET expires=0');
$id=$start()['challenge'];
$expire();
$receive(fakeUpdate($id,$name,$chat));
check(count(TelegramStub::$sent)===2);
$id=$start()['challenge'];
$code=$deliver($id);
$expire();
denied(410,fn()=>$verify($owner,$id,$code),'telegramExpired');
$id=$start()['challenge'];
TelegramStub::$offline=true;
denied(503,fn()=>$receive(fakeUpdate($id,$name,$chat)),'telegramUnavailable');
TelegramStub::$offline=false;
$receive(fakeUpdate($id,$name,$chat));
check(count(TelegramStub::$sent)===3&&$challenge()['delivered']===-2);
check($challenge()['code_tag']===null&&$challenge()['sealed']===null);
denied(503,fn()=>$verify($owner,$id,'000000'),'telegramUnavailable');

// Уже выданный код не работает после отмены. Поздняя доставка не воскрешает проверку.
$id=$start()['challenge'];
$code=$deliver($id);
check($cancel($owner,$id)===['ok'=>true]&&!$challenge());
denied(410,fn()=>$verify($owner,$id,$code),'telegramExpired');
$id=$start()['challenge'];
$race=new Accounts($db,$key,80,$send,'',true,
    new TelegramBot(static function($op)use($cancel,$owner,$id){
        check($op==='sendMessage'&&$cancel($owner,$id)===['ok'=>true]);
        return ['message_id'=>1];
    },TelegramStub::HEADER));
$race->telegramUpdate(TelegramStub::HEADER,fakeUpdate($id,$name,$chat));
check(!$challenge());

// Проверенный код одноразовый. Само получение подтверждения ещё не даёт галочку.
$id=$start()['challenge'];
$code=$deliver($id);
$sentBeforeCheck=count(TelegramStub::$sent);
$begin=time();
$verified=$verify($owner,$id,$code);
$completed=$challenge();
check($completed['proof_tag']!==null&&$cancel($owner,$id)===['ok'=>true]&&$challenge()===$completed);
check(array_keys($verified)===['telegram','proof','expires']&&$verified['telegram']===$name);
check($verified['expires']>=($begin+300)*1000&&$verified['expires']<=(time()+300)*1000);
check($challenge()['code_tag']===null&&!in_array($verified['proof'],$challenge(),true));
check(!$accounts->telegramVerified($ownerId));
denied(410,fn()=>$verify($owner,$id,$code),'telegramExpired');
denied(409,fn()=>$edit($device,$verified['proof']),'telegramExpired');
$expire();
denied(409,fn()=>$edit($owner,$verified['proof']),'telegramExpired');
check(count(TelegramStub::$sent)===$sentBeforeCheck);
$proof=telegramProof($accounts,$owner,$name,$chat);
$beforeEdit=count(TelegramStub::$sent);
// Ошибка записи после привязки откатывает и отложенное сообщение. Следующая транзакция его не отправит.
$db->exec("CREATE TEMP TRIGGER fail_profile BEFORE INSERT ON tvs_private_contacts
    BEGIN SELECT RAISE(ABORT,'profile-fixture'); END");
try {
    $edit($owner,$proof);
    throw new RuntimeException('Ожидался откат изменения профиля');
} catch (PDOException $e) { check(str_contains($e->getMessage(),'profile-fixture')); }
finally { $db->exec('DROP TRIGGER fail_profile'); }
$board->handle(['op'=>'list'],$owner['token']);
check(count(TelegramStub::$sent)===$beforeEdit&&!$accounts->telegramVerified($ownerId));
$result=$edit($owner,$proof);
check($result['user']['telegramVerified']===true&&$result['contacts']['telegram']===$name&&!$challenge());
$notice=end(TelegramStub::$sent);
check(count(TelegramStub::$sent)===$beforeEdit+1&&$notice['chat_id']===$chat&&str_contains($notice['text'],'Telegram подключён'));
foreach ([$name,(string)$chat,$proof,$ownerId,$owner['token']] as $plain) check(!str_contains($notice['text'],$plain));
$stored=$db->query('SELECT * FROM tvs_telegram_links')->fetch(PDO::FETCH_ASSOC);
$replacement=$start()['challenge'];
$accounts->telegramAction($owner['token'],['op'=>'telegramCancel','challenge'=>$replacement,'profileId'=>$ownerId]);
check(!$challenge()&&$db->query('SELECT * FROM tvs_telegram_links')->fetch(PDO::FETCH_ASSOC)===$stored);
foreach ([$name,(string)$chat,$proof,$owner['token']] as $plain) check(!in_array($plain,$stored,true));
check(!str_contains(json_encode($result['user'],JSON_THROW_ON_ERROR),$name));
// Повторное подтверждение того же сохранённого аккаунта не создаёт второе сообщение.
$sameProof=telegramProof($accounts,$owner,$name,$chat);
$beforeRepeat=count(TelegramStub::$sent);
confirmedEdit($accounts,$db,$owner,mailbox('host'),$fields+[
    'contactTelegram'=>$name,'contactConsent'=>Accounts::CONTACTS,'telegramProof'=>$sameProof,
    'contactRevision'=>$result['contacts']['revision']],$box);
check(count(TelegramStub::$sent)===$beforeRepeat);
$accounts->checkTelegramName($ownerId);
denied(409,fn()=>telegramProof($accounts,$other,strtoupper($name),$chat+1),'telegramTaken');
denied(409,fn()=>telegramProof($accounts,$other,'test_renamed',$chat),'telegramTaken');
TelegramStub::$chats[$chat]=$name;
check(!$accounts->telegramVerified($other['user']['id']));

// При недоступном Telegram контакт не выдаётся. Смена username отзывает разрешение.
$when=time()+36000;
$beforePublish=count(TelegramStub::$sent);
$card=$board->handle(['op'=>'save','profileId'=>$ownerId,'draftId'=>'12345678-1234-4def-8210-012345678901',
    'title'=>'Встреча','place'=>'Парк','community'=>'svfu','listed'=>true,'date'=>gmdate('Y-m-d',$when),'time'=>gmdate('H:i',$when),
    'contactConsent'=>Accounts::CONTACTS,'contactRevision'=>$result['contacts']['revision'],'contactTelegram'=>$name],$owner['token']);
check(count(TelegramStub::$sent)===$beforePublish);
$participant=['id'=>$card['id'],'profileId'=>$other['user']['id']];
$join=static fn($yes)=>$board->handle($participant+['op'=>'interest','liked'=>$yes,'participate'=>$yes],$other['token']);
$read=static fn()=>$board->handle($participant+['op'=>'contacts'],$other['token']);
$join(true);
TelegramStub::$offline=true;
denied(503,$read,'telegramUnavailable');
TelegramStub::$offline=false;
TelegramStub::$onRead=static fn()=>$join(false);
denied(403,$read);
TelegramStub::$onRead=null;
check(!$db->query('SELECT 1 FROM tvs_contact_access')->fetchColumn());
$join(true);
check($read()['telegram']===$name);
TelegramStub::$chats[$chat]='test_renamed';
denied(409,$read,'telegramRequired');
denied(403,$read);
check(!$accounts->telegramVerified($ownerId)&&$accounts->ownContacts($ownerId)['telegram']==='');
check(!$db->query('SELECT 1 FROM tvs_meeting_contacts')->fetchColumn());

// Отозванные сессии не получают код даже по ранее выданной ссылке.
$count=count(TelegramStub::$sent);
foreach (['logout','logoutOthers'] as $action) {
    $who=$login('host');
    $id=telegramStart($accounts,$who)['challenge'];
    if ($action==='logout') $accounts->logout($who['token']);
    else $accounts->logoutOthers($owner['token'],['op'=>$action,'profileId'=>$ownerId]);
    $receive(fakeUpdate($id,$name,$chat));
    check(count(TelegramStub::$sent)===$count);
    denied(401,fn()=>$verify($who,$id,'000000'));
}

// Ограничения учитываются по профилю даже при смене устройства.
$device=$login('host');
$request=static fn($who,$body)=>dispatch($accounts,$board,'/board.php',$body,$who['token'],'192.0.2.22');
for ($i=0;$i<3;$i++) $last=$request($owner,$payload);
denied(429,fn()=>$request($device,$payload),'slowDown');
$check=['op'=>'telegramCheck','profileId'=>$ownerId,'challenge'=>$last['challenge'],'code'=>'bad'];
for ($i=0;$i<10;$i++) denied(400,fn()=>$request($owner,$check));
denied(429,fn()=>$request($device,$check),'slowDown');
// При переходе на закрытую проверку нельзя применить результат из прежнего режима.
$guest=$login('outside');
$proof=telegramProof($accounts,$guest,'outside_tag');
denied(503,static function()use($pilot,$db,$guest,$fields,$proof,&$box){
    confirmedEdit($pilot,$db,$guest,mailbox('outside'),$fields+[
        'contactTelegram'=>'outside_tag','telegramProof'=>$proof,'contactConsent'=>Accounts::CONTACTS],$box);
},'telegramUnavailable');
check(!$accounts->telegramVerified($guest['user']['id']));
$host=$login('host');
$proof=telegramProof($pilot,$host,'host_pilot');
$saved=confirmedEdit($pilot,$db,$host,mailbox('host'),$fields+[
    'contactRevision'=>$pilot->ownContacts($host['user']['id'])['revision'],
    'contactTelegram'=>'host_pilot','telegramProof'=>$proof,'contactConsent'=>Accounts::CONTACTS],$box);
check($saved['user']['telegramVerified']===true);

// Отправка действительно за пределами COMMIT. Даже при отказе бота привязка уже сохранена.
$test=$login('no-delivery');
$proof=telegramProof($accounts,$test,'offline_bot');
$afterCommit=0;
$failingBot=new TelegramBot(static function($method,$params)use($db,&$afterCommit){
    $db->exec('BEGIN IMMEDIATE');
    $db->exec('ROLLBACK');
    if ($method==='sendMessage'&&str_contains($params['text'],'Telegram подключён')) $afterCommit++;
    throw new RuntimeException('offline');
},TelegramStub::HEADER);
$offline=new Accounts($db,$key,80,$send,'',true,$failingBot);
$saved=confirmedEdit($offline,$db,$test,mailbox('no-delivery'),$fields+[
    'contactTelegram'=>'offline_bot','telegramProof'=>$proof,'contactConsent'=>Accounts::CONTACTS],$box);
check($afterCommit===1&&$saved['user']['telegramVerified']===true&&$offline->ownContacts($test['user']['id'])['telegram']==='offline_bot');
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo "Telegram, доставка в личный чат, защита ссылки, кода и сессии, лимиты, смена имени, отказ и отзыв — OK\n";
