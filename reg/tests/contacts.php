<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Ориентиры и доступ, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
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
$accounts=new Accounts($db,$key,80,$send,'',true);
$board=new Board($db,$accounts);
$fields=['name'=>'Тест','emoji'=>'🎉','school'=>'svfu'];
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
$directions=static fn($who,$item)=>$operation($who,['op'=>'directions','id'=>$item['id']]);
$join=static fn($who,$item,$extra=[])=>$operation($who,$extra+['op'=>'interest','id'=>$item['id'],'liked'=>true,'participate'=>true]);
$leave=static fn($who,$item)=>$join($who,$item,['liked'=>false,'participate'=>false]);
$host=$identity('host');
absent($host['user']);
absent($accounts->current($host['token']));
absent($accounts->ownerSession($host['token'],['checkBoard'=>true],null));
$member=$identity('member');
$device=$identity('member');
$viewer=$identity('viewer');
check($member['user']['id']===$device['user']['id']&&$member['token']!==$device['token']);
$db->exec('CREATE TABLE tvs_board_directions(meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE, entrance TEXT, floor TEXT, room TEXT)');
check(!$db->query("SELECT 1 FROM pragma_table_info('tvs_board_directions') WHERE name='landmark'")->fetchColumn());
$guide=['landmark'=>'У фонтана, с синим рюкзаком'];
$private=$save($host,4,$guide);
check(!$get([],$private)['hasDirections']&&!isset($private['landmark'])&&!isset($get([],$private)['landmark']));
check($directions($host,$private)['landmark']===$guide['landmark']);
denied(403,fn()=>$directions($viewer,$private));
check($save($host,4,$guide)['id']===$private['id']);
check($save($host,4,['landmark'=>'У сцены'])['draftConflict']);
foreach (['@example','+1 202 555 0123','sample@example.com','t.me/example','код домофона 123'] as $bad)
    denied(422,fn()=>$save($host,5,['landmark'=>$bad]));
denied(400,fn()=>$save($host,5,['landmark'=>str_repeat('а',101)]));
denied(400,fn()=>$save($host,5,['contactTelegram'=>'test_user']));
foreach (['telegramStart','telegramStatus','telegramCheck','telegramDelivery','telegramCancel','showContacts','revokeContacts','contacts'] as $op)
    denied(404,fn()=>$board->handle(['op'=>$op,'id'=>$private['id']],$host['token']));
absent($accounts->ownerSession($host['token'],[],null));

check(!isset($private['canContact'])&&!isset($private['author']['telegramVerified']));
// Сначала только адрес. У обеих сторон ещё нет Telegram.
$visitor=$identity('visitor');
$join($visitor,$private);
check($directions($visitor,$private)['room']==='Вход А');
check($directions($visitor,$private)['landmark']===$guide['landmark']);
$leave($visitor,$private);
denied(403,fn()=>$directions($visitor,$private));
$join($visitor,$private);
check(!isset($people($visitor,$private)[0]['blockId'])&&!isset($people([],$private)[0]['blockId']));
$restrict=['op'=>'blockContacts','id'=>$private['id'],'member'=>$people($host,$private)[0]['blockId']];
denied(404,fn()=>$operation($viewer,$restrict));
check($operation($host,$restrict)['blocked']&&$people($host,$private)[0]['blocked']);
check(!$get($visitor,$private)['hasDirections']&&!$get($visitor,$private)['reported']);
denied(403,fn()=>$directions($visitor,$private));
$leave($visitor,$private);
$join($visitor,$private);
denied(403,fn()=>$directions($visitor,$private));
$leave($visitor,$private);
// Защита профилей работает и без адресных уточнений и привязки Telegram.
$plain=$save($host,94,['room'=>'']);
$join($viewer,$plain);
check(!$plain['hasDirections']&&!isset($plain['canRevokeContacts'])&&isset($get($viewer,$plain)['author']['publicId']));
$limit=['op'=>'blockContacts','id'=>$plain['id'],'member'=>$people($host,$plain)[0]['blockId']];
check($operation($host,$limit)['blocked']&&$people($viewer,$plain)===[]&&!isset($get($viewer,$plain)['author']['publicId']));
check($operation($host,['op'=>'unblockContacts','member'=>$people($host,$plain)[0]['blockId']]+$limit)['unblocked']);
check(count($people($viewer,$plain))===1&&isset($get($viewer,$plain)['author']['publicId']));
$leave($viewer,$plain);
echo "Ориентир, ограничения доступа и отключение контактов проверены.\n";
