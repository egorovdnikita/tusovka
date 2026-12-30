<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
require_once __DIR__.'/telegram-fake.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Контакты, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function absent(array $payload):void {
    $json=json_encode($payload,JSON_THROW_ON_ERROR);
    foreach (['120255501','447700900','test_contact_','"contactConsent"','"contactRevision"','"contactWhatsapp"',
        '"contactTelegram"','"whatsapp"','"telegram"','"telegramId"','"telegramProof"','"telegramSaveApproval"','"sealed"','"wa_tag"','"tg_tag"'] as $needle)
        check(!str_contains($json,$needle));
}
function denied(int $status,Closure $action):ApiError {
    try { $action(); } catch(ApiError $e) {
        if ($e->getCode()!==$status) throw $e;
        absent($e->choices??[]);
        return $e;
    }
    throw new RuntimeException('Ожидался отказ, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open')&&!function_exists('curl_exec')
    &&is_string($root)&&realpath($root)===$root&&str_starts_with(basename($root),'tusovka-live.'));
$dir=$root.'/contacts';
check(mkdir($dir,0700));
$db=openLive($dir);
$code='';
$send=static function($email,$value)use(&$code){$code=$value;};
$key=str_repeat('test-only',4);
$legacy=new Accounts($db,$key,80,$send);
$accounts=new Accounts($db,$key,80,$send,'',true,fakeTelegram());
$board=new Board($db,$accounts);
$oldBoard=new Board($db,$legacy);
$fields=['name'=>'Тест','emoji'=>'🎉','school'=>'svfu'];
$blank=['telegram'=>'','revision'=>null];
$wa='+12025550123';
$tg='test_contact_one';
$alternate='test_contact_two';
$secondName='test_contact_three';
$thirdName='test_contact_four';
$values=static fn($tg,$rev=null)=>['contactTelegram'=>$tg,'contactRevision'=>$rev,'contactConsent'=>Accounts::CONTACTS];
$proof=static fn($who,$tg,$rev=null)=>$values($tg,$rev)+['telegramProof'=>telegramProof($accounts,$who,$tg)];
$identity=static function($name,$client=null)use($db,$accounts,$fields,&$code):array {
    $client??=$accounts;
    $db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
    $email=mailbox($name);
    $challenge=$client->start(['email'=>$email],'192.0.2.1');
    $pending=$client->verify(['id'=>$challenge['id'],'code'=>$code,'rememberEmail'=>$email],'');
    if ($pending['user']) return $pending;
    $state=$client->ownerSession($pending['token'],[],null);
    check(($state['contactsEnabled']??false)===$client->contactsEnabled);
    return $client->profile($pending['token'],$fields+['pendingId'=>$pending['pendingId'],
        'adult'=>true,'agreement'=>$client->agreementVersion(),'privacy'=>$client->privacyVersion()]);
};
$own=static fn($who)=>$accounts->ownerSession($who['token'],[],null)['contacts'];
$edit=static function($who,$name,$contacts)use($db,$accounts,$fields,&$code):array {
    return confirmedEdit($accounts,$db,$who,mailbox($name),$contacts+$fields,$code);
};
$operation=static fn($who,$data)=>dispatch($accounts,$board,'/board.php',
    parseRequest('/board.php',json_encode($data+['profileId'=>$who['user']['id']??''],JSON_THROW_ON_ERROR)),
    $who['token']??'','192.0.2.2');
$when=time()+32400+7200;
$save=static fn($who,$index,$extra=[],$writer=null)=>($writer??$board)->handle($extra+
    ['op'=>'save','profileId'=>$who['user']['id'],'draftId'=>sprintf('%08x-cc3e-435e-956a-2ceff164bce0',$index),
    'title'=>'Встреча '.$index,'place'=>'Парк','room'=>'Вход А','community'=>'svfu','district'=>null,
    'date'=>gmdate('Y-m-d',$when),'time'=>gmdate('H:i',$when),'listed'=>true],$who['token']);
$get=static fn($who,$item)=>$board->handle(['op'=>'get','id'=>$item['id']],$who['token']??'');
$people=static fn($who,$item)=>$board->handle(['op'=>'participants','id'=>$item['id']],$who['token']??'')['participants'];
$read=static fn($who,$item)=>$operation($who,['op'=>'contacts','id'=>$item['id']]);
$directions=static fn($who,$item)=>$operation($who,['op'=>'directions','id'=>$item['id']]);
$join=static fn($who,$item,$extra=[])=>$operation($who,$extra+['op'=>'interest','id'=>$item['id'],'liked'=>true,'participate'=>true]);
$leave=static fn($who,$item)=>$join($who,$item,['liked'=>false,'participate'=>false]);
$access=static function($who,$item,$telegram)use($read,$get):void {
    check($get($who,$item)['canContact']===true);
    $data=$read($who,$item);
    $start=new DateTimeImmutable($item['date'].' '.$item['time'],new DateTimeZone('Asia/Yakutsk'));
    check(count($data)===2&&$data['telegram']===$telegram&&
        $data['expires']===($start->getTimestamp()+1800)*1000);
};
$noAccess=static function($who,$item)use($read,$get):void {
    check(!$get($who,$item)['canContact']);
    denied(403,fn()=>$read($who,$item));
};

// Обновление прежней базы не даёт согласия задним числом. Обе редакции допускают публикацию без контактов.
$prior=$identity('prior',$legacy);
$old=$save($prior,1,[],$oldBoard);
check($own($prior)===$blank);
check(!$save($prior,2)['canContact']);
denied(409,fn()=>$save($prior,3,$values($tg),$oldBoard));
check(!isset($legacy->ownerSession('',[],null)['contactsEnabled'])&&$accounts->ownerSession('',[],null)['contactsEnabled']);
$host=$identity('host');
$initial=$own($host);
check($host['contacts']===$initial&&$initial===$blank&&!isset($host['user']['telegramVerified']));
absent($host['user']);
absent($accounts->current($host['token']));
absent($accounts->ownerSession($host['token'],['checkBoard'=>true],null));
$member=$identity('member');
$device=$identity('member');
$other=$identity('other');
$viewer=$identity('viewer');
check($member['user']['id']===$device['user']['id']&&$member['token']!==$device['token']);
$private=$save($host,4);
check(!$private['canContact']&&!isset($private['author']['telegramVerified']));
// Сначала только адрес. У обеих сторон ещё нет Telegram.
$visitor=$identity('visitor');
$join($visitor,$private);
check($directions($visitor,$private)['room']==='Вход А');
check(!isset($people($visitor,$private)[0]['blockId'])&&!isset($people([],$private)[0]['blockId']));
$restrict=['op'=>'blockContacts','id'=>$private['id'],'member'=>$people($host,$private)[0]['blockId']];
denied(404,fn()=>$operation($viewer,$restrict));
check($operation($host,$restrict)['blocked']&&$people($host,$private)[0]['blocked']);
denied(403,fn()=>$directions($visitor,$private));
$leave($visitor,$private);
$join($visitor,$private);
denied(403,fn()=>$directions($visitor,$private));
$leave($visitor,$private);
// Защита профилей работает и без адресных уточнений и привязки Telegram.
$plain=$save($host,94,['room'=>'']);
$join($viewer,$plain);
check(!$plain['hasDirections']&&!$plain['canRevokeContacts']&&isset($get($viewer,$plain)['author']['publicId']));
$limit=['op'=>'blockContacts','id'=>$plain['id'],'member'=>$people($host,$plain)[0]['blockId']];
check($operation($host,$limit)['blocked']&&$people($viewer,$plain)===[]&&!isset($get($viewer,$plain)['author']['publicId']));
check($operation($host,['op'=>'unblockContacts','member'=>$people($host,$plain)[0]['blockId']]+$limit)['unblocked']);
check(count($people($viewer,$plain))===1&&isset($get($viewer,$plain)['author']['publicId']));
$leave($viewer,$plain);
$viewerEdit=$edit($viewer,'viewer',$proof($viewer,'test_contact_viewer'));
check($viewerEdit['user']['telegramVerified']===true);
absent($viewerEdit['user']);

// Свободный ввод ника, чужое подтверждение и прежние поля WhatsApp недопустимы.
$grant=$proof($host,$tg)+['saveTelegram'=>true];
denied(409,fn()=>$save($host,5,$values($tg)));
denied(409,fn()=>$save($other,5,$grant));
denied(409,fn()=>$save($host,5,['contactTelegram'=>$alternate]+$grant));
denied(400,fn()=>$save($host,5,['contactWhatsapp'=>$wa]+$grant));
denied(400,fn()=>$save($host,5,['saveWhatsapp'=>true]+$grant));
foreach (['abc','@12345','@@abcde','https://example.com','foo/bar','test?x','invalid '.chr(10),str_repeat('a',33)] as $bad)
    denied(400,fn()=>$save($host,5,['contactTelegram'=>$bad]+$grant));
denied(400,fn()=>$save($host,5,['saveTelegram'=>1]+$grant));
denied(422,fn()=>$save($host,5,['contactConsent'=>'old']+$grant));
denied(409,fn()=>$save($host,5,['contactRevision'=>str_repeat('a',32)]+$grant));
denied(400,fn()=>$save($host,5,['number'=>$wa]));
check($own($host)===$initial);

// Подтверждение Telegram без кода почты разрешает только разовое использование.
$beforeApproval=count(TelegramStub::$sent);
$size=static fn()=>(int)$db->query('SELECT COUNT(*) FROM tvs_board_meetings')->fetchColumn();
$before=$size();
$approve=static fn($grant)=>['telegramProof'=>$grant['telegramProof'],'contactConsent'=>Accounts::CONTACTS,'approveTelegramSave'=>true];
check(denied(409,fn()=>$save($host,5,$grant))->getMessage()==='telegramSaveCode');
$stale=$grant+confirmedEdit($accounts,$db,$host,mailbox('host'),$approve($grant),$code);
check(count(TelegramStub::$sent)===$beforeApproval);
$db->prepare('UPDATE tvs_telegram_challenges SET expires=0 WHERE owner_id=?')->execute([$host['user']['id']]);
denied(409,fn()=>$save($host,5,$stale));
$grant=$proof($host,$tg)+['saveTelegram'=>true];
$beforeApproval=count(TelegramStub::$sent);
denied(409,fn()=>$save($host,5,$grant+$stale));
$secondHost=$identity('host');
$db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
$editHost=['editProfileId'=>$host['user']['id']];
$challenge=$accounts->start($editHost+['email'=>mailbox('host')],'192.0.2.6',$host['token']);
$confirm=$editHost+['id'=>$challenge['id'],'code'=>$code]+$approve($grant);
denied(400,fn()=>$accounts->verify(['code'=>$code==='000000'?'111111':'000000']+$confirm,$host['token']));
denied(409,fn()=>$save($host,5,$grant));
check($own($host)===$initial&&$before===$size());
denied(400,fn()=>$accounts->verify(['name'=>'Другое имя']+$confirm,$host['token']));
denied(409,fn()=>$accounts->verify(['telegramProof'=>$stale['telegramProof']]+$confirm,$host['token']));
denied(422,fn()=>$accounts->verify(['contactConsent'=>'old']+$confirm,$host['token']));
$approval=$accounts->verify($confirm,$host['token']);
check(array_keys($approval)===['telegramSaveApproval']&&strlen($approval['telegramSaveApproval'])===64);
denied(410,fn()=>$accounts->verify($confirm,$host['token']));
$grant+=$approval;
denied(409,fn()=>$save($secondHost,5,$grant));
denied(409,fn()=>$save($host,5,['contactTelegram'=>$alternate]+$grant));
check($own($host)===$initial&&$before===$size());

// Сохранение нового поля, выдача и публикация входят в одну транзакцию.
$db->exec("CREATE TEMP TRIGGER fail_grant BEFORE INSERT ON tvs_meeting_contacts
    BEGIN SELECT RAISE(ABORT,'contact-fixture'); END");
try {
    $save($host,5,$grant);
    throw new RuntimeException('Ожидался откат записи');
} catch (PDOException $e) { check(str_contains($e->getMessage(),'contact-fixture')); }
finally { $db->exec('DROP TRIGGER fail_grant'); }
check($own($host)===$initial&&count(TelegramStub::$sent)===$beforeApproval);
$card=$save($host,5,$grant);
$notice=end(TelegramStub::$sent);
check(count(TelegramStub::$sent)===$beforeApproval+1&&$notice['chat_id']===crc32($tg)+100);
check(str_contains($notice['text'],'Telegram подключён')&&str_contains($notice['text'],'сохранён в профиле'));
$current=$own($host);
check($current['telegram']===$tg&&is_string($current['revision']));
check($card['author']['telegramVerified']===true&&$accounts->current($host['token'])['user']['telegramVerified']===true);
check($save($host,5,$grant)===$card&&$own($host)===$current);
// Галочка профиля не даёт разрешения на раскрытие контакта в другой встрече.
check(!isset($get([],$private)['author']['telegramVerified'])&&!$get($host,$private)['canRevokeContacts']);
$saved=$values($tg,$current['revision']);
$another=$save($host,6,$saved);
check($own($host)===$current);
check($save($host,5)['draftConflict']&&$save($host,4,$saved)['draftConflict']);
denied(409,fn()=>$save($host,7,$values($alternate,$current['revision'])));
check(count(TelegramStub::$sent)===$beforeApproval+1);
$single=$proof($prior,$secondName);
$beforeSingle=count(TelegramStub::$sent);
$second=$save($prior,7,$single);
check($save($prior,7,$single)===$second);
denied(409,fn()=>$save($prior,8,$single));
$notice=end(TelegramStub::$sent);
check(count(TelegramStub::$sent)===$beforeSingle+1&&$notice['chat_id']===crc32($secondName)+100);
check(str_contains($notice['text'],'Telegram подключён')&&str_contains($notice['text'],'только участникам этой встречи'));
foreach ([$secondName,$second['id'],$second['title'],$second['place'],$single['telegramProof']] as $sensitiveValue)
    check(!str_contains($notice['text'],$sensitiveValue));
$third=$save($other,8,$proof($other,$thirdName));
check($own($prior)===$blank&&$own($other)===$blank);
// Разовая привязка не даёт отметки в профиле или на других встречах автора.
check($second['author']['telegramVerified']===true&&!isset($get([],$old)['author']['telegramVerified']));
check(!isset($accounts->current($prior['token'])['user']['telegramVerified']));
$profile=static fn($card,$session=[])=>$board->handle(['op'=>'publicProfile','publicId'=>$card['author']['publicId']],$session['token']??'');
denied(404,fn()=>$profile($card));
denied(404,fn()=>$profile($second));
check(!isset($profile($second,$prior)['telegramVerified']));
// Моделируем реально сохранённую привязку и разрешение по предыдущей редакции.
$legacyOwner=$host['user']['id'];
$seal=new ReflectionMethod($accounts,'sealContacts');
$priorConsent=Accounts::PRIOR_CONTACTS;
check($priorConsent!==Accounts::CONTACTS);
$db->prepare('UPDATE tvs_private_contacts SET sealed=?,consent=? WHERE user_id=?')->execute([
    $seal->invoke($accounts,['telegram'=>$tg],'profile:'.$legacyOwner.':'.$current['revision'].':'.$priorConsent),$priorConsent,$legacyOwner]);
$db->prepare('UPDATE tvs_telegram_links SET consent=? WHERE user_id=?')->execute([$priorConsent,$legacyOwner]);
$db->prepare('UPDATE tvs_meeting_contacts SET sealed=?,consent=? WHERE meeting_id=?')->execute([
    $seal->invoke($accounts,['telegram'=>$tg],'meeting:'.$legacyOwner.':'.$card['id'].':'.$priorConsent),$priorConsent,$card['id']]);
$accounts->resetTelegramBadges();
check($own($host)===$current&&$profile($card,$host)['telegramVerified']);
$export=static fn($who)=>$board->handle(['op'=>'export','profileId'=>$who['user']['id']],$who['token'])['profile'];
$copies=$export($host);
check($copies['contacts']===$current&&count($copies['shared'])===2);
check(array_column($copies['shared'],'telegram','id')===[$card['id']=>$tg,$another['id']=>$tg]||
    array_column($copies['shared'],'telegram','id')===[$another['id']=>$tg,$card['id']=>$tg]);
check($export($member)['shared']===[]&&$export($member)['contacts']===$blank);
check($get($host,$card)['canRevokeContacts']&&!$get($member,$card)['canRevokeContacts']);
foreach (['tvs_private_contacts','tvs_meeting_contacts'] as $table) {
    $stored=$db->query("SELECT sealed FROM $table")->fetchAll(PDO::FETCH_COLUMN);
    check($stored!==[]);
    absent($stored);
}

// Проверка права выполняется при каждом чтении. Старый анонимный отклик доступа не даёт.
denied(401,fn()=>$read([],$card));
$noAccess($host,$card);
$noAccess($member,$card);
foreach ([$old,$private] as $item) {
    $join($member,$item);
    $noAccess($member,$item);
    $leave($member,$item);
}
$operation($member,['op'=>'interest','id'=>$card['id'],'liked'=>true]);
$noAccess($member,$card);
$joined=$join($member,$card);
$midnight=static fn()=>(new DateTimeImmutable('today',new DateTimeZone('Asia/Yakutsk')))->getTimestamp();
$readDay=$midnight();
$access($device,$card,$tg);
require_once __DIR__.'/incident-fixture.php';
withPause($db,$key,$host,static function()use($device,$card,$read,$get){
    check(!$get($device,$card)['canContact']);
    check(denied(503,fn()=>$read($device,$card))->getMessage()==='safetyPause');
});
check($get($device,$card)['canContact']);
check($profile($card,$device)['telegramVerified']);
denied(409,fn()=>$operation($other,['op'=>'contacts','id'=>$card['id'],'profileId'=>$member['user']['id']]));
denied(403,fn()=>$oldBoard->handle(['op'=>'contacts','id'=>$card['id'],'profileId'=>$member['user']['id']],$member['token']));
foreach ([$joined,$card,$another,$profile($card,$host)] as $result)
    absent($result);
foreach ([[],$member,$host] as $who) {
    absent($get($who,$card));
    absent($people($who,$card));
    absent($board->handle(['op'=>'list'],$who['token']??''));
}
$leave($device,$card);
$noAccess($member,$card);
$join($member,$another);
$access($member,$another,$tg);
$join($member,$second);
$access($member,$second,$secondName);
absent($join($member,$third,['replaceId'=>$another['id']]));
$noAccess($member,$another);

// Две разные встречи одного организатора расходуют одно раскрытие. Отказ и замена его не возвращают.
$viewerId=$member['user']['id'];
$count=static function()use($db,$viewerId):int {
    $q=$db->prepare('SELECT COUNT(*) FROM tvs_contact_access WHERE viewer_id=?');
    $q->execute([$viewerId]);
    return (int)$q->fetchColumn();
};
$today=$midnight();
// Только если тест пересёк реальную полночь, воспроизводим два открытия в новых сутках.
if ($today!==$readDay) {
    $db->prepare('DELETE FROM tvs_contact_access WHERE viewer_id=?')->execute([$viewerId]);
    foreach ([$host,$prior] as $organizer)
        $db->prepare('INSERT INTO tvs_contact_access(viewer_id,owner_id,day) VALUES(?,?,?)')
            ->execute([$viewerId,$organizer['user']['id'],$today]);
}
check($count()===2);
// При заведомом отказе не раскрываем Telegram идентификатор следующего организатора.
$externalChecks=0;
TelegramStub::$onRead=static function()use(&$externalChecks){$externalChecks++;};
$error=denied(429,fn()=>$read($device,$third));
check($externalChecks===0);
check($error->getMessage()==='contactLimit'&&$error->retryAfter>0&&$error->retryAfter<=86400);
$access($device,$second,$secondName);
check($externalChecks===1);
TelegramStub::$onRead=null;
$db->prepare('UPDATE tvs_contact_access SET day=? WHERE viewer_id=?')->execute([$today-86400,$viewerId]);
$access($member,$third,$thirdName);
check($count()===1);
check($directions($member,$third)['room']==='Вход А');

// Жалоба закрывает выдачу. Полученный ранее контакт не попадает в ответ при отказе.
$operation($member,['op'=>'report','id'=>$third['id'],'reason'=>'Другое']);
$noAccess($member,$third);
denied(403,fn()=>$directions($member,$third));
$operation($member,['op'=>'restoreHidden','id'=>$third['id']]);
$noAccess($member,$third);
denied(403,fn()=>$directions($member,$third));

// Позиция в списке может перейти другому человеку. Старое действие не блокирует его.
$join($viewer,$card);
$rows=$people($host,$card);
check(count($rows)===1&&isset($rows[0]['blockId'])&&!$rows[0]['blocked']);
check($rows[0]['telegramVerified']===true&&$people([],$card)===[]);
absent($rows);
check(!isset($people([],$card)[0]['blockId'])&&!isset($people($viewer,$card)[0]['blockId']));
$block=['op'=>'blockContacts','id'=>$card['id'],'member'=>$rows[0]['blockId']];
denied(401,fn()=>$operation([],$block));
denied(409,fn()=>$operation($host,$block+['profileId'=>$other['user']['id']]));
denied(400,fn()=>$operation($host,['member'=>$rows[0]['publicId']]+$block));
denied(404,fn()=>$operation($other,$block));
$leave($viewer,$card);
$join($other,$card);
denied(409,fn()=>$operation($host,$block));
check(!isset($people([],$card)[0]['telegramVerified']));
$access($other,$card,$tg);
check($directions($other,$card)['room']==='Вход А');
$block['member']=$people($host,$card)[0]['blockId'];
check($operation($host,$block)['blocked']&&$people($host,$card)[0]['blocked']);
$noAccess($other,$card);
denied(403,fn()=>$directions($other,$card));
check($directions($host,$card)['room']==='Вход А');
$join($other,$another);
$noAccess($other,$another);
denied(403,fn()=>$directions($other,$another));
check(!$get($other,$card)['hasDirections']&&!$get($other,$another)['hasDirections']);
// Разблокировка относится к этой паре во всех встречах, а не ко всем участникам.
$undo=['op'=>'unblockContacts','id'=>$card['id'],'member'=>$people($host,$card)[0]['blockId']];
denied(401,fn()=>$operation([],$undo));
denied(404,fn()=>$operation($other,$undo));
denied(409,fn()=>$operation($host,['member'=>$block['member']]+$undo));
denied(409,fn()=>$operation($host,['id'=>$another['id']]+$undo));
check($operation($host,$undo)['unblocked']&&!$people($host,$card)[0]['blocked']);
check($get($other,$card)['hasDirections']&&$get($other,$another)['hasDirections']);
check($directions($other,$card)['room']==='Вход А'&&$directions($other,$another)['room']==='Вход А');
$access($other,$card,$tg);
check($operation($host,$block)['blocked']);
denied(409,fn()=>$operation($host,$undo));
$noAccess($other,$another);
$leave($other,$card);
$leave($other,$another);

// Только владелец может отозвать контакт на конкретной встрече.
$join($viewer,$another);
$access($viewer,$another,$tg);
$revoke=['op'=>'revokeContacts','id'=>$another['id']];
denied(401,fn()=>$operation([],$revoke));
denied(409,fn()=>$operation($host,$revoke+['profileId'=>$other['user']['id']]));
denied(404,fn()=>$operation($other,$revoke));
foreach ([1,2] as $_) check($operation($host,$revoke)['revoked']);
check(!$get($host,$another)['canRevokeContacts']&&isset($people($host,$another)[0]['blockId']));
check($directions($viewer,$another)['room']==='Вход А');
check(array_column($export($host)['shared'],'id')===[$card['id']]);
$noAccess($viewer,$another);
check($save($host,6,$saved)['draftConflict']);
// Только подтверждённый профиль и новое разрешение для активной встречи.
$show=['op'=>'showContacts','id'=>$another['id'],'visibilityVersion'=>$get($host,$another)['visibilityVersion']]+$saved;
check(!isset($get([],$another)['visibilityVersion'])&&!isset($get($viewer,$another)['visibilityVersion']));
denied(401,fn()=>$operation([],$show));
denied(404,fn()=>$operation($viewer,$show));
denied(409,fn()=>$operation($host,['visibilityVersion'=>'initial']+$show));
denied(409,fn()=>$operation($host,['contactRevision'=>null]+$show));
denied(422,fn()=>$operation($host,['contactConsent'=>'stale']+$show));
denied(400,fn()=>$operation($host,['saveTelegram'=>true]+$show));
$noAccess($viewer,$another);
check($operation($host,$show)===['shared'=>true]);
$access($viewer,$another,$tg);
denied(409,fn()=>$operation($host,$show));
check($operation($host,$revoke)['revoked']);
denied(409,fn()=>$operation($host,$show));
$noAccess($viewer,$another);
check($own($host)===$current&&$get($host,$card)['canRevokeContacts']);
$leave($viewer,$another);

// Смена профиля требует подтверждения почты. Новое значение не заменяет старое на уже выданных карточках.
$join($viewer,$card);
$access($viewer,$card,$tg);
$replacement=$proof($host,$alternate,$current['revision']);
denied(403,fn()=>$accounts->profile($host['token'],['id'=>$host['user']['id']]+$replacement));
denied(409,fn()=>$edit($host,'host',['contactRevision'=>null]+$replacement));
denied(422,fn()=>$edit($host,'host',['contactConsent'=>'old']+$replacement));
denied(409,fn()=>$edit($host,'host',$values($alternate,$current['revision'])));
check($own($host)===$current);
$changed=$edit($host,'host',$replacement);
check($changed['contacts']['telegram']===$alternate&&$changed['user']['telegramVerified']===true);
$noAccess($viewer,$card);
check($save($host,5,$grant)['draftConflict']);
$revised=$save($host,9,$values($alternate,$changed['contacts']['revision']));
$join($viewer,$revised);
$access($viewer,$revised,$alternate);
$cleared=$edit($host,'host',['contactTelegram'=>'','contactRevision'=>$changed['contacts']['revision']]);
check($cleared['contacts']['telegram']===''&&!isset($cleared['user']['telegramVerified']));
check(!isset($get([],$revised)['author']['telegramVerified'])&&!isset($profile($card,$host)['telegramVerified']));
$noAccess($viewer,$revised);
denied(409,fn()=>$save($host,10,$values($tg)));
$leave($viewer,$card);
$leave($viewer,$revised);

// После снятия или истечения доступ закрыт. При выходе из аккаунта сессия больше не годится.
$revision=$cleared['contacts']['revision'];
$expired=$save($host,10,$proof($host,$tg,$revision));
$stopped=$save($host,11,$proof($host,$tg,$revision));
$join($viewer,$expired);
$join($viewer,$stopped);
$access($viewer,$expired,$tg);
$access($viewer,$stopped,$tg);
$operation($host,['op'=>'stop','id'=>$stopped['id']]);
denied(404,fn()=>$read($viewer,$stopped));
$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([time()-1800,$expired['id']]);
denied(404,fn()=>$read($viewer,$expired));
$accounts->logout($viewer['token']);
denied(401,fn()=>$read($viewer,$expired));
$accounts->cleanup();
check(!$db->query("SELECT 1 FROM tvs_meeting_contacts WHERE meeting_id IN
    (SELECT id FROM tvs_board_meetings WHERE starts=0 OR starts<=strftime('%s','now')-1800)")->fetchColumn());

// Удаление тестового владельца очищает его контакты, раскрытия и блокировки.
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$removal=$accounts->requestRemoval(['profileId'=>$host['user']['id'],'email'=>mailbox('host')],
    $host['token'],'192.0.2.3');
check($accounts->remove(['profileId'=>$host['user']['id'],'id'=>$removal['id'],'code'=>$code],$host['token'],$board)['removed']);
foreach (['tvs_private_contacts'=>'user_id','tvs_meeting_contacts'=>'owner_id','tvs_contact_blocks'=>'owner_id',
    'tvs_contact_access'=>'owner_id','tvs_telegram_links'=>'user_id','tvs_telegram_challenges'=>'owner_id'] as $table=>$column) {
    $q=$db->prepare("SELECT COUNT(*) FROM $table WHERE $column=?");
    $q->execute([$host['user']['id']]);
    check((int)$q->fetchColumn()===0);
}
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo "Контакты в профиле и на встрече, согласие, смена, отказ, отзыв, блокировка и суточный лимит проверены\n";

// Имитируем ручные контакты до обновления. Ни телефон, ни ник, ни галочка
// не выдаются по старому согласию, в том числе после вступления в такую встречу.
$seal=new ReflectionMethod(Accounts::class,'sealContacts');
$oldFields=['whatsapp'=>$wa,'telegram'=>$tg];
foreach ([8=>Accounts::V8_CONTACTS,9=>Accounts::V9_CONTACTS] as $version=>$consent) {
    $organizer=$identity('version'.$version);
    $participant=$identity('reader'.$version);
    $owner=$organizer['user']['id'];
    $rev=bin2hex(random_bytes(16));
    $oldMeeting=$save($organizer,100+$version);
    $sealOld=static fn($context)=>$seal->invoke($accounts,$oldFields,$context.':'.$consent);
    $db->prepare('INSERT INTO tvs_private_contacts(user_id,revision,sealed,consent,accepted) VALUES(?,?,?,?,?)')
        ->execute([$owner,$rev,$sealOld('profile:'.$owner.':'.$rev),$consent,time()]);
    $db->prepare('INSERT INTO tvs_meeting_contacts(meeting_id,owner_id,sealed,consent,accepted) VALUES(?,?,?,?,?)')
        ->execute([$oldMeeting['id'],$owner,$sealOld('meeting:'.$owner.':'.$oldMeeting['id']),$consent,time()]);
    check($own($organizer)===$blank&&!isset($get([],$oldMeeting)['author']['telegramVerified']));
    denied(404,fn()=>$profile($oldMeeting));
    $archive=$export($organizer);
    check($archive['contacts']===$blank&&$archive['previousContacts']===$oldFields);
    check(count($archive['shared'])===1&&$archive['shared'][0]['consent']===$consent);
    check(!isset($export($participant)['previousContacts']));
    denied(422,fn()=>$save($organizer,120+$version,['contactConsent'=>$consent]+$values($tg)));
    $join($participant,$oldMeeting);
    $noAccess($participant,$oldMeeting);
}
echo "Старые контакты редакций № 8 и № 9 не раскрываются участникам и не подтверждают Telegram — OK\n";
