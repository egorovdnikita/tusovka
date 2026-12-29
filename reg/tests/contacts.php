<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Контакты встречи, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int|array $statuses,Closure $attempt):ApiError {
    try { $attempt(); } catch (ApiError $e) {
        if (!in_array($e->getCode(),(array)$statuses,true)) throw $e;
        check(!preg_match('/790{8}[1-4]/',json_encode([$e->getMessage(),$e->choices],JSON_THROW_ON_ERROR)));
        return $e;
    }
    throw new RuntimeException('Ожидался отказ, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function privateDataAbsent(array $payload):void {
    $json=json_encode($payload,JSON_THROW_ON_ERROR);
    check(!preg_match('/790{8}[1-4]|"(number|phone|phoneNumber|contactNumber|contactRevision|contactConsent|proof|code)":/',$json));
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open')&&!function_exists('curl_exec')
    &&is_string($root)&&realpath($root)===$root&&str_starts_with(basename($root),'tusovka-live.'));
$dir=$root.'/contacts';
check(mkdir($dir,0700));
$db=openLive($dir);
$mailCode='';
$sms=[];
$fakeMail=static function($email,$code)use(&$mailCode){$mailCode=$code;};
$fakeSms=static function($number,$code)use(&$sms){$sms[]=[$number,$code];};
$key=str_repeat('test-only',4);
$accounts=new Accounts($db,$key,80,$fakeMail);
$legacyBoard=new Board($db,$accounts);
$login=static function($name)use($db,$accounts,&$mailCode):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    $email=mailbox($name,'example.com');
    $id=$accounts->start(['email'=>$email],'192.0.2.1')['id'];
    $r=$accounts->verify(['id'=>$id,'code'=>$mailCode,'name'=>'Тест','emoji'=>'😀','school'=>'svfu',
        'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
    return ['id'=>$r['user']['id'],'token'=>$r['token']];
};
$host=$login('host');
$device=$login('host');
$member=$login('member');
$memberDevice=$login('member');
$other=$login('other');
$limits=$login('limits');
check($host['id']===$device['id']&&$host['token']!==$device['token']);
$accounts=new Accounts($db,$key,80,$fakeMail,'',$fakeSms,30,true);
$board=new Board($db,$accounts);
$first='+79'.str_repeat('0',8).'1';
$next='+79'.str_repeat('0',8).'2';
$sample='+79'.str_repeat('0',8).'3';
$call=static fn($who,$data)=>dispatch($accounts,$board,'/board.php',
    parseRequest('/board.php',json_encode($data+['profileId'=>$who['id']],JSON_THROW_ON_ERROR)),
    $who['token'],$who['id']===$limits['id']?'192.0.2.2':'192.0.2.3');
$start=static fn($who,$number)=>$call($who,['op'=>'phoneStart','number'=>$number,'phoneConsent'=>Accounts::PHONE]);
$verify=static fn($who,$id,$number,$code)=>$call($who,['op'=>'phoneVerify','id'=>$id,'number'=>$number,'code'=>$code]);
$phone=static fn($who)=>$accounts->ownerSession($who['token'],[],null)['phone']??null;
$advance=static function()use($db):void {
    $db->exec('UPDATE tvs_phone_sends SET sent=sent-61; UPDATE tvs_request_limits SET expires=expires-61');
};

// Ограничения для отдельного профиля. Все коды остаются в памяти этого процесса.
$challenge=$start($limits,$sample);
check(is_string($challenge['id'])&&$challenge['id']!==''&&$challenge['retryAfter']===60);
privateDataAbsent($challenge);
check(count($sms)===1&&$sms[0][0]===$sample);
$code=$sms[0][1];
check(is_string($code)&&preg_match('/^[0-9]{6}$/D',$code)===1);
// При выключенном режиме даже подключённый обработчик не получает запросов.
// Существующий правильный код нельзя использовать через выключенный обработчик.
$paused=new Accounts($db,$key,80,$fakeMail,'',$fakeSms,30,false);
$pausedBoard=new Board($db,$paused);
$pausedCall=static fn($data)=>dispatch($paused,$pausedBoard,'/board.php',
    $data+['profileId'=>$limits['id'],'number'=>$sample],$limits['token'],'192.0.2.2');
denied(503,fn()=>$pausedCall(['op'=>'phoneStart','phoneConsent'=>Accounts::PHONE]));
denied(503,fn()=>$pausedCall(['op'=>'phoneVerify','id'=>$challenge['id'],'code'=>$code]));
check(count($sms)===1&&empty($phone($limits)['number']));
$row=$db->query('SELECT proof,tries,expires FROM tvs_phone_challenges')->fetch(PDO::FETCH_ASSOC);
check((int)$row['tries']===5&&(int)$row['expires']>time()&&$row['proof']!==$code&&strlen($row['proof'])>strlen($code));
$wait=denied(429,fn()=>$start($limits,$sample));
check($wait->retryAfter>0&&$wait->retryAfter<=60);
check(count($sms)===1);
$wrong=($code[0]==='0'?'1':'0').substr($code,1);
for ($i=1;$i<=5;$i++) {
    denied($i<5?400:410,fn()=>$verify($limits,$challenge['id'],$sample,$wrong));
    if ($i<5) check((int)$db->query('SELECT tries FROM tvs_phone_challenges')->fetchColumn()===5-$i);
}
denied(410,fn()=>$verify($limits,$challenge['id'],$sample,$code));
check(empty($phone($limits)['number']));
$advance();
$expired=$start($limits,$sample);
$db->exec('UPDATE tvs_phone_challenges SET expires=0');
denied(410,fn()=>$verify($limits,$expired['id'],$sample,$sms[1][1]));
$advance();
$start($limits,$sample);
$advance();
denied(429,fn()=>$start($limits,$sample));
check(count($sms)===3&&empty($phone($limits)['number']));

// Нельзя привязать телефон до проверки кода, без согласия или из чужого сеанса.
$visitor=['id'=>$host['id'],'token'=>''];
denied(401,fn()=>$start($visitor,$first));
denied(409,fn()=>$start(['id'=>$host['id']]+$other,$first));
denied(422,fn()=>$call($host,['op'=>'phoneStart','number'=>$first]));
denied(400,fn()=>$start($host,'+79'));
check(count($sms)===3);
$when=time()+32400+7200;
$save=static fn($who,$index,$extra=[],$writer=null)=>($writer??$board)->handle($extra+['op'=>'save','profileId'=>$who['id'],
    'draftId'=>$index.'572fb80-cc3e-435e-956a-2ceff164bce0','title'=>'Встреча '.$index,'place'=>'Парк',
    'community'=>'svfu','district'=>null,'date'=>gmdate('Y-m-d',$when),'time'=>gmdate('H:i',$when),'listed'=>true],$who['token']);
$old=$save($host,1,[],$legacyBoard);
$plain=$save($host,4,[],$legacyBoard);
$otherCard=$save($other,5,[],$legacyBoard);
denied(409,fn()=>$save($host,2));
$proof=$start($host,$first);
check(count($sms)===4&&$sms[3][0]===$first&&empty($phone($host)['number']));
$code=$sms[3][1];
denied(401,fn()=>$verify($visitor,$proof['id'],$first,$code));
denied(410,fn()=>$verify($other,$proof['id'],$first,$code));
denied(410,fn()=>$verify($device,$proof['id'],$first,$code));
denied(410,fn()=>$verify($host,$proof['id'],$next,$code));
check(empty($phone($host)['number'])&&empty($phone($other)['number']));
check($verify($host,$proof['id'],$first,$code)===['verified'=>true]);
denied(410,fn()=>$verify($host,$proof['id'],$first,$code));
$initial=$phone($host);
check($initial['number']===$first&&$initial['enabled']===true&&is_string($initial['revision'])&&
    $initial['revision']!==''&&$phone($device)===$initial);
privateDataAbsent($accounts->current($host['token']));
privateDataAbsent($accounts->ownerSession($host['token'],['checkBoard'=>true],null));
privateDataAbsent($accounts->ownerSession($device['token'],[],null)['user']);
$sealed=$db->query('SELECT sealed,number_hash FROM tvs_profile_phones')->fetch(PDO::FETCH_ASSOC);
check($sealed&&$sealed['sealed']!==''&&!str_contains(json_encode($sealed,JSON_THROW_ON_ERROR),substr($first,1)));
$advance();
denied(409,fn()=>$start($host,$next));
check($phone($host)===$initial&&count($sms)===4);
// До проверки кода не раскрываем существование чужой привязки.
$taken=$start($other,$first);
check(count($sms)===5&&$sms[4][0]===$first);
denied(409,fn()=>$verify($other,$taken['id'],$first,$sms[4][1]));
check(empty($phone($other)['number'])&&$phone($host)===$initial);

// Право выдачи относится к конкретной публикации и версии подтверждённого номера.
$grant=['contactRevision'=>$initial['revision'],'contactConsent'=>Accounts::PHONE];
denied(409,fn()=>$save($host,2));
denied(409,fn()=>$save($host,2,['contactRevision'=>$initial['revision']]));
denied(409,fn()=>$save($host,2,['contactConsent'=>'old']+$grant));
denied(409,fn()=>$save($other,2,$grant));
denied(400,fn()=>$save($host,2,['number'=>$first]+$grant));
$card=$save($host,2,$grant);
$backup=$save($host,3,$grant);
check($save($host,2,$grant)===$card);
check($save($host,1,$grant)['draftConflict']===true);
$contact=static fn($who,$item)=>$call($who,['op'=>'contacts','id'=>$item['id']]);
$canContact=static fn($who,$item)=>($board->handle(['op'=>'get','id'=>$item['id']],$who['token'])['canContact']??false)===true;
$allowed=static function($who,$item,$number)use($canContact,$contact):void {
    check($canContact($who,$item));
    $data=$contact($who,$item);
    $start=new DateTimeImmutable($item['date'].' '.$item['time'],new DateTimeZone('Asia/Yakutsk'));
    check($data['number']===$number&&$data['expires']===($start->getTimestamp()+1800)*1000&&count($data)===2);
};
$interest=static fn($who,$item,$extra=[])=>$call($who,$extra+['op'=>'interest','id'=>$item['id'],'liked'=>true,'participate'=>true]);
$leave=static fn($who,$item)=>$interest($who,$item,['liked'=>false,'participate'=>false]);
$unavailable=403;
denied(401,fn()=>$contact($visitor,$card));
denied($unavailable,fn()=>$contact($host,$card));
denied($unavailable,fn()=>$contact($member,$card));
check(!$canContact($visitor,$card)&&!$canContact($host,$card)&&!$canContact($member,$card));
foreach ([$old,$plain] as $closed) {
    $interest($member,$closed);
    check(!$canContact($member,$closed));
    denied($unavailable,fn()=>$contact($member,$closed));
    $leave($member,$closed);
}
$call($member,['op'=>'interest','id'=>$card['id'],'liked'=>true]);
check(!$canContact($member,$card));
denied($unavailable,fn()=>$contact($member,$card));
$joined=$interest($member,$card);
$allowed($member,$card,$first);
denied(403,fn()=>$legacyBoard->handle(['op'=>'contacts','id'=>$card['id'],'profileId'=>$member['id']],$member['token']));
denied(409,fn()=>$contact(['id'=>$member['id']]+$other,$card));
denied($unavailable,fn()=>$contact($other,$card));
$interest($host,$otherCard);
foreach ([$card,$backup,$plain,$joined,$board->handle(['op'=>'list'],$member['token']),
    $board->handle(['op'=>'publicProfile','publicId'=>$card['author']['publicId']],''),
    $board->handle(['op'=>'participants','id'=>$otherCard['id']],'')] as $payload) privateDataAbsent($payload);
foreach (['',$member['token'],$host['token']] as $token) {
    foreach (['get','participants'] as $op) privateDataAbsent($board->handle(['op'=>$op,'id'=>$card['id']],$token));
}
$call($member,['op'=>'report','id'=>$card['id'],'reason'=>'Другое']);
check(!$canContact($member,$card));
denied($unavailable,fn()=>$contact($member,$card));
$call($member,['op'=>'restoreHidden','id'=>$card['id']]);
$allowed($member,$card,$first);
privateDataAbsent($leave($member,$card));
check(!$canContact($member,$card));
denied($unavailable,fn()=>$contact($member,$card));
$interest($member,$card);
$interest($member,$backup);
privateDataAbsent($interest($member,$plain,['replaceId'=>$card['id']]));
check(!$canContact($member,$card));
denied($unavailable,fn()=>$contact($member,$card));
$allowed($member,$backup,$first);

// После отвязки и новой проверки у старых карточек не должно быть ни старого, ни нового номера.
$remove=['op'=>'phoneRemove','profileId'=>$host['id'],'revision'=>$initial['revision']];
denied(409,fn()=>$call($other,$remove));
check($call($host,$remove)===['removedPhone'=>true]&&empty($phone($device)['number']));
check(!$canContact($member,$backup));
denied($unavailable,fn()=>$contact($member,$backup));
$advance();
$again=$start($device,$next);
check(count($sms)===6&&$sms[5][0]===$next);
check($verify($device,$again['id'],$next,$sms[5][1])===['verified'=>true]);
$current=$phone($host);
check($current['number']===$next&&$current['revision']!==$initial['revision']);
denied(409,fn()=>$call($host,$remove));
denied(409,fn()=>$save($host,6,$grant));
check(!$canContact($member,$backup));
denied($unavailable,fn()=>$contact($member,$backup));
$newGrant=['contactRevision'=>$current['revision']]+$grant;
check($save($host,3,$newGrant)['draftConflict']===true&&!$canContact($member,$backup));
$fresh=$save($host,6,$newGrant);
$stopped=$save($host,7,$newGrant);
$interest($other,$fresh);
$interest($other,$stopped);
$allowed($other,$fresh,$next);
$allowed($other,$stopped,$next);
$call($host,['op'=>'stop','id'=>$stopped['id']]);
denied(404,fn()=>$contact($other,$stopped));
$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([time()-1800,$fresh['id']]);
denied(404,fn()=>$contact($other,$fresh));
$live=$save($host,8,$newGrant);
$leave($member,$plain);
$interest($member,$live);
$allowed($member,$live,$next);
$allowed($memberDevice,$live,$next);
$call($member,['op'=>'logoutOthers']);
denied(401,fn()=>$contact($memberDevice,$live));
$allowed($member,$live,$next);
$accounts->logout($member['token']);
denied(401,fn()=>$contact($member,$live));

// Неясный исход отправки расходует лимит. Код от такой попытки использовать нельзя.
$delivery=$login('delivery');
$attempts=0;
$failedNumber='+79'.str_repeat('0',8).'4';
$failedCode=$failedId=null;
$failingSms=static function($number,$code)use(&$attempts,&$failedCode,&$failedId,$delivery,$db){
    $attempts++;
    $failedCode=$code;
    $q=$db->prepare('SELECT id FROM tvs_phone_challenges WHERE user_id=? AND ready=0');
    $q->execute([$delivery['id']]);
    $failedId=$q->fetchColumn();
    throw new RuntimeException('Тестовый сбой доставки');
};
$failedAccounts=new Accounts($db,$key,80,$fakeMail,'',$failingSms,30,true);
$failedBoard=new Board($db,$failedAccounts);
$sendFailure=static fn()=>dispatch($failedAccounts,$failedBoard,'/board.php',[
    'op'=>'phoneStart','profileId'=>$delivery['id'],'number'=>$failedNumber,'phoneConsent'=>Accounts::PHONE
],$delivery['token'],'192.0.2.4');
$sent=static fn()=>(int)$db->query('SELECT COUNT(*) FROM tvs_phone_sends')->fetchColumn();
$before=$sent();
denied(503,$sendFailure);
check($attempts===1&&$sent()===$before+1&&is_string($failedId)&&is_string($failedCode));
denied(410,fn()=>$verify($delivery,$failedId,$failedNumber,$failedCode));
denied(429,$sendFailure);
check($attempts===1&&$sent()===$before+1&&empty($phone($delivery)['number']));
denied(409,fn()=>$save($delivery,9));

// Удаление тестового автора не должно оставлять телефон и связь с его карточками.
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$removal=$accounts->requestRemoval(['profileId'=>$host['id'],'email'=>mailbox('host','example.com')],
    $host['token'],'192.0.2.3');
check($accounts->remove(['profileId'=>$host['id'],'id'=>$removal['id'],'code'=>$mailCode],$host['token'],$board)['removed']);
check(!$accounts->current($device['token'])['user']);
check(!(int)$db->query('SELECT COUNT(*) FROM tvs_profile_phones')->fetchColumn());
check(!(int)$db->query('SELECT COUNT(*) FROM tvs_board_contacts')->fetchColumn());
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo "Подтверждение номера, лимиты, закрытые контакты, отзыв и смена сеанса проверены на подставной доставке\n";
