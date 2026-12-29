<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Контакты, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function absent(array $payload):void {
    $json=json_encode($payload,JSON_THROW_ON_ERROR);
    foreach (['120255501','447700900','test_contact_','"contactConsent"','"contactRevision"','"contactWhatsapp"',
        '"contactTelegram"','"whatsapp"','"telegram"','"sealed"','"wa_tag"','"tg_tag"'] as $needle)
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
$accounts=new Accounts($db,$key,80,$send,'',true);
$board=new Board($db,$accounts);
$oldBoard=new Board($db,$legacy);
$fields=['name'=>'Тест','emoji'=>'🎉','school'=>'svfu'];
$blank=['whatsapp'=>'','telegram'=>'','revision'=>null];
$wa='+12025550123';
$uk='+447700900123';
$tg='test_contact_one';
$alternate='test_contact_two';
$values=static fn($wa,$tg,$rev=null)=>['contactWhatsapp'=>$wa,'contactTelegram'=>$tg,
    'contactRevision'=>$rev,'contactConsent'=>Accounts::CONTACTS];
$identity=static function($name,$extra=[],$client=null)use($db,$accounts,$fields,&$code):array {
    $client??=$accounts;
    $db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
    $email=mailbox($name);
    $challenge=$client->start(['email'=>$email],'192.0.2.1');
    $pending=$client->verify(['id'=>$challenge['id'],'code'=>$code,'rememberEmail'=>$email],'');
    if ($pending['user']) return $pending;
    $state=$client->ownerSession($pending['token'],[],null);
    check(($state['contactsEnabled']??false)===$client->contactsEnabled);
    return $client->profile($pending['token'],$fields+$extra+['pendingId'=>$pending['pendingId'],
        'agreement'=>$client->agreementVersion(),'privacy'=>$client->privacyVersion()]);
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
$access=static function($who,$item,$whatsapp,$telegram)use($read,$get):void {
    check($get($who,$item)['canContact']===true);
    $data=$read($who,$item);
    $start=new DateTimeImmutable($item['date'].' '.$item['time'],new DateTimeZone('Asia/Yakutsk'));
    check(count($data)===3&&$data['whatsapp']===$whatsapp&&$data['telegram']===$telegram&&
        $data['expires']===($start->getTimestamp()+1800)*1000);
};
$noAccess=static function($who,$item)use($read,$get):void {
    check(!$get($who,$item)['canContact']);
    denied(403,fn()=>$read($who,$item));
};

// Обновление прежней базы не даёт согласия задним числом. Обе редакции допускают публикацию без контактов.
$prior=$identity('prior',[],$legacy);
$old=$save($prior,1,[],$oldBoard);
check($own($prior)===$blank);
check(!$save($prior,2)['canContact']);
denied(409,fn()=>$save($prior,3,$values($wa,''),$oldBoard));
check(!isset($legacy->ownerSession('',[],null)['contactsEnabled'])&&$accounts->ownerSession('',[],null)['contactsEnabled']);
$host=$identity('host',$values($wa,''));
$initial=$own($host);
check($host['contacts']===$initial&&$initial['whatsapp']===$wa&&$initial['telegram']===''&&is_string($initial['revision']));
absent($host['user']);
absent($accounts->current($host['token']));
absent($accounts->ownerSession($host['token'],['checkBoard'=>true],null));
$member=$identity('member');
$device=$identity('member');
$other=$identity('other');
$viewer=$identity('viewer');
check($member['user']['id']===$device['user']['id']&&$member['token']!==$device['token']);
$private=$save($host,4);
check(!$private['canContact']);

// Поддерживаются только номер международного формата и username, ссылки и прочие схемы не сохраняются.
$both=$values($wa,'@'.$tg,$initial['revision'])+['saveTelegram'=>true];
foreach (['+00000001234','tel:+12025550123','+123','+1234567890123456',true] as $bad)
    denied(400,fn()=>$save($host,5,['contactWhatsapp'=>$bad]+$both));
foreach (['abc','@12345','@@abcde','https://example.com','foo/bar','test?x','invalid '.chr(10),str_repeat('a',33)] as $bad)
    denied(400,fn()=>$save($host,5,['contactTelegram'=>$bad]+$both));
denied(400,fn()=>$save($host,5,['saveTelegram'=>1]+$both));
denied(422,fn()=>$save($host,5,['contactConsent'=>'old']+$both));
denied(409,fn()=>$save($host,5,['contactRevision'=>null]+$both));
denied(409,fn()=>$save($host,5,['contactWhatsapp'=>$uk,'saveWhatsapp'=>true]+$both));
denied(400,fn()=>$save($host,5,['number'=>$wa]));
check($own($host)===$initial);

// Сохранение нового поля, выдача и публикация входят в одну транзакцию.
$db->exec("CREATE TEMP TRIGGER fail_grant BEFORE INSERT ON tvs_meeting_contacts
    BEGIN SELECT RAISE(ABORT,'contact-fixture'); END");
try {
    $save($host,5,$both);
    throw new RuntimeException('Ожидался откат записи');
} catch (PDOException $e) { check(str_contains($e->getMessage(),'contact-fixture')); }
finally { $db->exec('DROP TRIGGER fail_grant'); }
check($own($host)===$initial);
$card=$save($host,5,$both);
$current=$own($host);
check($current['whatsapp']===$wa&&$current['telegram']===$tg&&$current['revision']!==$initial['revision']);
check($save($host,5,$both)===$card&&$own($host)===$current);
$once=$values('',$alternate,$current['revision']);
$another=$save($host,6,$once);
check($own($host)===$current);
check($save($host,5,$once)['draftConflict']&&$save($host,4,$once)['draftConflict']);
$second=$save($prior,7,$values($uk,''));
$third=$save($other,8,$values('',$tg));
check($own($prior)===$blank&&$own($other)===$blank);
$export=static fn($who)=>$board->handle(['op'=>'export','profileId'=>$who['user']['id']],$who['token'])['profile'];
$copies=$export($host);
check($copies['contacts']===$current&&count($copies['shared'])===2);
check(array_column($copies['shared'],'telegram','id')===[$card['id']=>$tg,$another['id']=>$alternate]||
    array_column($copies['shared'],'telegram','id')===[$another['id']=>$alternate,$card['id']=>$tg]);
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
$access($device,$card,$wa,$tg);
denied(409,fn()=>$operation($other,['op'=>'contacts','id'=>$card['id'],'profileId'=>$member['user']['id']]));
denied(403,fn()=>$oldBoard->handle(['op'=>'contacts','id'=>$card['id'],'profileId'=>$member['user']['id']],$member['token']));
foreach ([$joined,$card,$another,$board->handle(['op'=>'publicProfile','publicId'=>$card['author']['publicId']],'')] as $result)
    absent($result);
foreach ([[],$member,$host] as $who) {
    absent($get($who,$card));
    absent($people($who,$card));
    absent($board->handle(['op'=>'list'],$who['token']??''));
}
$leave($device,$card);
$noAccess($member,$card);
$join($member,$another);
$access($member,$another,'',$alternate);
$join($member,$second);
$access($member,$second,$uk,'');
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
$error=denied(429,fn()=>$read($device,$third));
check($error->getMessage()==='contactLimit'&&$error->retryAfter>0&&$error->retryAfter<=86400);
$access($device,$second,$uk,'');
$db->prepare('UPDATE tvs_contact_access SET day=? WHERE viewer_id=?')->execute([$today-86400,$viewerId]);
$access($member,$third,'',$tg);
check($count()===1);
check($directions($member,$third)['room']==='Вход А');

// Жалоба закрывает выдачу. Полученный ранее номер не попадает в ответ при отказе.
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
check(!isset($people([],$card)[0]['blockId'])&&!isset($people($viewer,$card)[0]['blockId']));
$block=['op'=>'blockContacts','id'=>$card['id'],'member'=>$rows[0]['blockId']];
denied(401,fn()=>$operation([],$block));
denied(409,fn()=>$operation($host,$block+['profileId'=>$other['user']['id']]));
denied(400,fn()=>$operation($host,['member'=>$rows[0]['publicId']]+$block));
denied(404,fn()=>$operation($other,$block));
$leave($viewer,$card);
$join($other,$card);
denied(409,fn()=>$operation($host,$block));
$access($other,$card,$wa,$tg);
check($directions($other,$card)['room']==='Вход А');
$block['member']=$people($host,$card)[0]['blockId'];
check($operation($host,$block)['blocked']&&$people($host,$card)[0]['blocked']);
$noAccess($other,$card);
denied(403,fn()=>$directions($other,$card));
check($directions($host,$card)['room']==='Вход А');
$join($other,$another);
$noAccess($other,$another);
denied(403,fn()=>$directions($other,$another));
$leave($other,$card);
$leave($other,$another);

// Только владелец может отозвать контакт на конкретной встрече.
$join($viewer,$another);
$access($viewer,$another,'',$alternate);
$revoke=['op'=>'revokeContacts','id'=>$another['id']];
denied(401,fn()=>$operation([],$revoke));
denied(409,fn()=>$operation($host,$revoke+['profileId'=>$other['user']['id']]));
denied(404,fn()=>$operation($other,$revoke));
foreach ([1,2] as $_) check($operation($host,$revoke)['revoked']);
check(!$get($host,$another)['canRevokeContacts']&&!isset($people($host,$another)[0]['blockId']));
check(array_column($export($host)['shared'],'id')===[$card['id']]);
$noAccess($viewer,$another);
check($save($host,6,$once)['draftConflict']);
$leave($viewer,$another);

// Смена профиля требует подтверждения почты. Новое значение не заменяет старое на уже выданных карточках.
$join($viewer,$card);
$access($viewer,$card,$wa,$tg);
denied(403,fn()=>$accounts->profile($host['token'],['id'=>$host['user']['id']]+$values($uk,'',$current['revision'])));
denied(409,fn()=>$edit($host,'host',$values($uk,$tg,$initial['revision'])));
denied(422,fn()=>$edit($host,'host',['contactConsent'=>'old']+$values($uk,$tg,$current['revision'])));
check($own($host)===$current);
$changed=$edit($host,'host',$values($uk,$tg,$current['revision']));
check($changed['contacts']['whatsapp']===$uk&&$changed['contacts']['telegram']===$tg);
$noAccess($viewer,$card);
check($save($host,5,$both)['draftConflict']);
$revised=$save($host,9,$values($uk,'',$changed['contacts']['revision']));
$join($viewer,$revised);
$access($viewer,$revised,$uk,'');
$cleared=$edit($host,'host',['contactWhatsapp'=>'','contactTelegram'=>'','contactRevision'=>$changed['contacts']['revision']]);
check($cleared['contacts']['whatsapp']===''&&$cleared['contacts']['telegram']===''&&is_string($cleared['contacts']['revision']));
$noAccess($viewer,$revised);
denied(409,fn()=>$save($host,10,$values($wa,'')));
$leave($viewer,$card);
$leave($viewer,$revised);

// После снятия или истечения доступ закрыт. При выходе из аккаунта сессия больше не годится.
$revision=$cleared['contacts']['revision'];
$expired=$save($host,10,$values('',$tg,$revision));
$stopped=$save($host,11,$values($wa,'',$revision));
$join($viewer,$expired);
$join($viewer,$stopped);
$access($viewer,$expired,'',$tg);
$access($viewer,$stopped,$wa,'');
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
foreach (['tvs_private_contacts'=>'user_id','tvs_meeting_contacts'=>'owner_id','tvs_contact_blocks'=>'owner_id','tvs_contact_access'=>'owner_id'] as $table=>$column) {
    $q=$db->prepare("SELECT COUNT(*) FROM $table WHERE $column=?");
    $q->execute([$host['user']['id']]);
    check((int)$q->fetchColumn()===0);
}
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo "Контакты в профиле и на встрече, согласие, смена, отказ, отзыв, блокировка и суточный лимит проверены\n";

// Редакция № 9 не выдаёт новых разрешений от имени прежнего согласия.
// Сохранённые при № 8 контакты читаются с исходной версией до отзыва.
$organizer8=$identity('version8',$values($wa,$tg));
$member9=$identity('version9');
$owner8=$organizer8['user']['id'];
$rev8=$own($organizer8)['revision'];
$grant8=$values($wa,$tg,$rev8);
denied(422,fn()=>$save($organizer8,101,['contactConsent'=>Accounts::V8_CONTACTS]+$grant8));
$oldMeeting=$save($organizer8,103,$grant8);
// Воспроизводим сохранённые до перехода строки в одноразовой БД.
// Рабочий API не умеет выдавать разрешения с прежней редакцией.
$seal=new ReflectionMethod(Accounts::class,'sealContacts');
$oldFields=['whatsapp'=>$wa,'telegram'=>$tg];
$sealed8=static fn($context)=>$seal->invoke($accounts,$oldFields,$context.':'.Accounts::V8_CONTACTS);
$db->prepare('UPDATE tvs_private_contacts SET consent=?,sealed=? WHERE user_id=?')
   ->execute([Accounts::V8_CONTACTS,$sealed8('profile:'.$owner8.':'.$rev8),$owner8]);
$db->prepare('UPDATE tvs_meeting_contacts SET consent=?,sealed=? WHERE meeting_id=?')
   ->execute([Accounts::V8_CONTACTS,$sealed8('meeting:'.$owner8.':'.$oldMeeting['id']),$oldMeeting['id']]);
$priorFields=$own($organizer8);
check($priorFields['whatsapp']===$wa&&$priorFields['telegram']===$tg);
$noAccess($member9,$oldMeeting);
$join($member9,$oldMeeting);
$access($member9,$oldMeeting,$wa,$tg);
$operation($organizer8,['op'=>'revokeContacts','id'=>$oldMeeting['id']]);
$noAccess($member9,$oldMeeting);
echo "Контакты при переходе с редакции № 8, отказ без участия и отзыв — OK\n";
