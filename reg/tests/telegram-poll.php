<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
require_once __DIR__.'/telegram-fake.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Очередь Telegram, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,Closure $action,?string $reason=null):void {
    try { $action(); } catch (ApiError $e) {
        if ($e->getCode()===$status&&(!$reason||$e->getMessage()===$reason)&&$e->choices===null) return;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}

check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open')&&!function_exists('curl_exec'));
// Обе точки загрузки закрыты, включая настройку. Ниже бот работает только с заглушкой.
check(TelegramBot::PAUSED&&TelegramBot::load(__DIR__)===null&&TelegramBot::load(__DIR__,true)===null);
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF');
foreach (['profile','schema'] as $file) $db->exec(file_get_contents(__DIR__.'/../php/'.$file.'.sql'));
$key=str_repeat('fixture-',5);
$box='';
$send=static function($email,$code)use(&$box){$box=$code;};

// Заглушка повторяет поведение Telegram. Запись остаётся в очереди, пока не получен больший offset.
$updates=$offsets=$sent=[];
$failure='';
$stub=static function(string $method,array $params)use(&$updates,&$offsets,&$sent,&$failure){
    if ($method==='getUpdates') {
        $offset=$params['offset']??0;
        $offsets[]=$offset;
        if ($failure===$method) throw new RuntimeException('private-telegram-error');
        $updates=array_values(array_filter($updates,static fn($item)=>$item['update_id']>=$offset));
        return array_slice($updates,0,$params['limit']??100);
    }
    if ($method==='sendMessage') {
        if ($failure===$method) throw new RuntimeException('private-telegram-error');
        $sent[]=$params;
        return ['message_id'=>count($sent)];
    }
    throw new RuntimeException('Неожиданный запрос');
};
$client=static fn($pilot=true,$polling=true)=>new Accounts($db,$key,80,$send,mailbox('host'),true,
    new TelegramBot($stub,TelegramStub::HEADER,$pilot,$polling));
$accounts=$client();
$webhook=$client(true,false);
$login=static function(string $name)use($accounts,$db,&$box):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
    $id=$accounts->start(['email'=>mailbox($name)],'192.0.2.1')['id'];
    return $accounts->verify(['name'=>'Тест','emoji'=>'🎉','school'=>'svfu','id'=>$id,'code'=>$box,
        'adult'=>true,'agreement'=>$accounts->agreementVersion(),'privacy'=>$accounts->privacyVersion()],'');
};
$owner=$login('host');
$device=$login('host');
$other=$login('other');
$name='test_poll_user';
$chat=98765432101;
$start=static fn()=>telegramStart($accounts,$owner)['challenge'];
$payload=static fn($who,$id)=>['op'=>'telegramDelivery','challenge'=>$id,'profileId'=>$who['user']['id']];
$poll=static fn($id)=>$accounts->telegramDelivery($owner['token'],$payload($owner,$id));
$checkCode=static fn($id,$code)=>$accounts->telegramAction($owner['token'],['op'=>'telegramCheck',
    'profileId'=>$owner['user']['id'],'challenge'=>$id,'code'=>$code]);
$push=static function(int $number,array $update)use(&$updates){$updates[]=['update_id'=>$number]+$update;};
$stale=$start();
$id=$start();
$body=$payload($owner,$id);
$outside=telegramStart($client(false),$other)['challenge'];

// Отказы до обращения к Telegram. В режиме webhook очередь никогда не запрашивается.
denied(401,fn()=>$accounts->telegramDelivery('',$body));
denied(409,fn()=>$accounts->telegramDelivery($other['token'],$body));
denied(503,fn()=>$accounts->telegramDelivery($other['token'],$payload($other,$outside)),'telegramUnavailable');
denied(410,fn()=>$accounts->telegramDelivery($device['token'],$body));
denied(410,fn()=>$poll($stale));
denied(400,fn()=>$accounts->telegramDelivery($owner['token'],$body+['offset'=>0]));
check($webhook->telegramDelivery($owner['token'],$body)===['state'=>'waiting']);
check(!$offsets&&!$sent);
check($poll($id)===['state'=>'waiting']);
check($offsets===[0]&&!$sent);

// Ссылку другого профиля из прежнего общего режима игнорируем даже в общей очереди.
$command=fakeUpdate($id,$name,$chat);
$push(71,fakeUpdate($outside,'test_other',$chat+1));
$push(72,fakeUpdate($stale,$name,$chat));
$push(73,array_replace_recursive($command,['message'=>['chat'=>['type'=>'group']]]));
$push(74,array_replace_recursive($command,['message'=>['text'=>'/start']]));
$push(75,['edited_message'=>$command['message']]);
check($poll($id)===['state'=>'waiting']&&!$sent);
$push(76,$command);
$push(77,$command);
check($poll($id)===['state'=>'accepted']);
check(in_array(76,$offsets,true));
check(count($sent)===1&&$sent[0]['chat_id']===$chat&&$sent[0]['protect_content']===true);
check(!str_contains($sent[0]['text'],$id)&&preg_match('/[0-9]{6}/',$sent[0]['text'],$match)===1);
check($sent[0]['reply_markup']['inline_keyboard']===[[['text'=>'Скопировать код','copy_text'=>['text'=>$match[0]]]]]);
check($poll($id)===['state'=>'accepted']&&count($sent)===1);
$binding=$checkCode($id,$match[0]);
check($binding['telegram']===$name&&is_string($binding['proof']));
denied(410,fn()=>$checkCode($id,$match[0]));

// После нового запроса прежние повторы не должны приводить к повторной отправке.
$id=$start();
$push(78,fakeUpdate($id,'',$chat));
check($poll($id)===['state'=>'missingUsername']);
check(count($sent)===2&&!preg_match('/[0-9]{6}/',$sent[1]['text'])&&!isset($sent[1]['reply_markup']));
denied(409,fn()=>$checkCode($id,'000000'),'telegramMissing');

// Ошибки провайдера не передаются клиенту и не подменяют подтверждение.
$id=$start();
$push(79,fakeUpdate($id,$name,$chat));
$failure='getUpdates';
denied(503,fn()=>$poll($id),'telegramUnavailable');
$failure='sendMessage';
check($poll($id)===['state'=>'failed']);
$failure='';
check(count($sent)===2);
check(!$accounts->telegramVerified($owner['user']['id']));

// Даже если бот получил команду, отозванный сеанс не должен вызвать отправку.
$lost=telegramStart($accounts,$device)['challenge'];
$accounts->logout($device['token']);
$push(80,fakeUpdate($lost,$name,$chat));
denied(401,fn()=>$accounts->telegramDelivery($device['token'],$payload($device,$lost)));
$id=$start();
check($poll($id)===['state'=>'waiting']&&count($sent)===2);
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo "Очередь Telegram, пилот, отказ чужому сеансу, доставка без дублей, сбой провайдера и режим webhook — OK\n";

// Управление режимами без файлов хостинга. Публичная команда не устанавливает webhook и не очищает очередь.
$methods=[];
$webhookUrl='';
$management=static function(string $op,array $params)use(&$methods,&$webhookUrl){
    $methods[]=$op;
    return match($op) {
        'getMe'=>['is_bot'=>true,'username'=>TelegramBot::NAME],
        'getWebhookInfo'=>['url'=>$webhookUrl],
        default=>throw new RuntimeException('Неожиданная операция настройки')
    };
};
$config=new TelegramBot($management,TelegramStub::HEADER);
$pilot=new TelegramBot($management,TelegramStub::HEADER,true,true);
$all=new TelegramBot($management,TelegramStub::HEADER,false,true);
$configure=new ReflectionMethod(TelegramBot::class,'configure');
$configureMode=static fn($command,$confirmation,$current)=>$configure->invoke($config,$command,$confirmation,$current);
$refuse=static function(Closure $call):void {
    try {$call();} catch (RuntimeException $e) {
        check($e::class===RuntimeException::class);
        return;
    }
    throw new RuntimeException('Настройка должна быть отклонена');
};
$public='telegram-poll-public';
$confirm='--confirm-public';
$refuse(fn()=>$configureMode('telegram-enable',null,$pilot));
$refuse(fn()=>$configureMode($public,null,$pilot));
$refuse(fn()=>$configureMode($public,'yes',$pilot));
$refuse(fn()=>$configureMode($public,$confirm,null));
$refuse(fn()=>$configureMode($public,$confirm,new TelegramBot($management,TelegramStub::HEADER,true,false)));
$refuse(fn()=>$configureMode($public,$confirm,new TelegramBot($management,'another-fixture',true,true)));
check(!$methods);
$hook=(new ReflectionClass(TelegramBot::class))->getConstant('WEBHOOK');
$webhookUrl=$hook;
$refuse(fn()=>$configureMode($public,$confirm,$pilot));
check($methods===['getMe','getWebhookInfo']);
$methods=[];
$webhookUrl='';
$configureMode($public,$confirm,$pilot);
check($methods===['getMe','getWebhookInfo']);
$methods=[];
$configureMode('telegram-poll-pilot',null,$all);
check($methods===['getMe','getWebhookInfo','getWebhookInfo']);
$mode=new ReflectionMethod(TelegramBot::class,'configuredMode');
foreach (['pilot:'=>'telegram-pilot','poll-pilot:'=>'telegram-poll-pilot','poll-public:'=>$public,'enabled:'=>null] as $prefix=>$expected) {
    $marker=hash_hmac('sha256',$prefix.$hook,$key);
    check($mode->invoke(null,$key,$marker)===$expected);
    check($mode->invoke(null,'other-fixture',$marker)===null);
}
check($mode->invoke(null,$key,'')===null);

// Обе команды могут попасть в одну пачку. Доставку и подтверждение видит только соответствующая сессия.
$shared=$client(false,true);
$first=telegramStart($shared,$owner)['challenge'];
$second=telegramStart($shared,$other)['challenge'];
$delivery=static fn($who,$id)=>$shared->telegramDelivery($who['token'],$payload($who,$id));
$verify=static fn($who,$id,$code)=>$shared->telegramAction($who['token'],['op'=>'telegramCheck','challenge'=>$id,
    'profileId'=>$who['user']['id'],'code'=>$code]);
$before=count($sent);
$push(81,fakeUpdate($second,'test_other',$chat+1));
$push(82,fakeUpdate($first,$name,$chat));
$push(83,fakeUpdate($second,'test_other',$chat+1));
denied(410,fn()=>$delivery($owner,$second));
denied(410,fn()=>$delivery($other,$first));
denied(403,fn()=>$shared->telegramUpdate(TelegramStub::HEADER,fakeUpdate($first,$name,$chat)));
check(count($sent)===$before);
check($delivery($owner,$first)===['state'=>'accepted']);
check($delivery($other,$second)===['state'=>'accepted']);
check(count($sent)===$before+2);
foreach ([[$other,$owner,$second,'test_other',$chat+1],[$owner,$other,$first,$name,$chat]] as [$who,$stranger,$id,$handle,$recipient]) {
    $message=$sent[$before++];
    check($message['chat_id']===$recipient&&$message['protect_content']===true);
    check(!str_contains($message['text'],$first)&&!str_contains($message['text'],$second));
    check(preg_match('/[0-9]{6}/',$message['text'],$match)===1);
    denied(410,fn()=>$verify($stranger,$id,$match[0]));
    $result=$verify($who,$id,$match[0]);
    check(array_keys($result)===['telegram','proof','expires']&&$result['telegram']===$handle);
    denied(410,fn()=>$verify($who,$id,$match[0]));
}
check(count($sent)===$before);
echo "Опрос для всех, отдельное подтверждение режима, возврат к пилоту и два чата без пересечения — OK\n";

// В сообщении и кнопке одинаковые шесть цифр, включая ведущие нули.
// Срок берётся от исходного запроса, даже если бот был открыт позже.
$sample=new TelegramBot($stub,TelegramStub::HEADER,true,true);
$until=time()+91;
$sample->send($chat,'000072',$until);
$example=end($sent);
check($example['reply_markup']['inline_keyboard'][0][0]['copy_text']['text']==='000072');
check(str_contains($example['text'],'<code>000072</code>')&&$example['parse_mode']==='HTML');
check(str_contains($example['text'],gmdate('H:i:s',$until+9*3600))&&str_contains($example['text'],'5 минут'));
check($example['link_preview_options']['is_disabled']&&$example['protect_content']);
denied(410,fn()=>$sample->send($chat,'123456',time()-1));
denied(400,fn()=>$sample->send($chat,'<code>',time()+120));

// Проверяем получение команд без активной вкладки. В пилоте отвечает только привязанному владельцу.
$guide=static fn(string $text,int $who,int $date=0)=>['message'=>['chat'=>['type'=>'private','id'=>$who],
    'from'=>['id'=>$who,'is_bot'=>false],'date'=>$date?:time(),'text'=>$text]];
$before=count($sent);
$push(90,$guide('/start',$chat));
$accounts->telegramInbox();
check(count($sent)===$before&&!$updates);
$valid=$start();
$push(91,fakeUpdate($valid,$name,$chat));
$accounts->telegramInbox();
check($poll($valid)===['state'=>'accepted']&&count($sent)===$before+1);
$proof=$checkCode($valid,end($sent)['reply_markup']['inline_keyboard'][0][0]['copy_text']['text'])['proof'];
check(count($sent)===$before+1);
confirmedEdit($accounts,$db,$owner,mailbox('host'),['name'=>'Тест','emoji'=>'🎉','school'=>'svfu',
    'telegramProof'=>$proof,'contactTelegram'=>$name,'contactConsent'=>Accounts::CONTACTS,'contactRevision'=>null],$box);
check(count($sent)===$before+2&&str_contains(end($sent)['text'],'Telegram подключён'));
$before=count($sent);
$staged=$db->query('SELECT count(*) FROM tvs_telegram_challenges')->fetchColumn();
$push(92,$guide('/start',$chat+1));
$push(93,$guide('/start',$chat));
$push(94,$guide('/help@'.TelegramBot::NAME,$chat));
$push(95,$guide('/privacy',$chat));
$push(96,$guide('/help@other_bot',$chat));
$push(97,$guide('/privacy',$chat,time()-360));
$push(98,$guide('/start spam',$chat));
$push(99,array_replace_recursive($guide('/privacy',$chat),['message'=>['chat'=>['type'=>'group']]]));
$push(100,array_replace_recursive($guide('/help',$chat),['message'=>['forward_origin'=>['type'=>'user']]]));
$push(101,array_replace_recursive($guide('/help',$chat),['message'=>['from'=>['id'=>$chat+1]]]));
$push(102,array_replace_recursive($guide('/help',$chat),['message'=>['from'=>['is_bot'=>true]]]));
$push(103,$guide('/help bad',$chat));
$push(104,$guide('/privacy',$chat,time()+180));
$accounts->telegramInbox();
check(!$updates&&count($sent)===$before+3);
check(str_contains($sent[$before]['text'],'Подключение Telegram')&&str_contains($sent[$before+1]['text'],'Как получить код'));
$links=end($sent)['reply_markup']['inline_keyboard'];
check(str_ends_with($links[0][0]['url'],'/requisites.html#privacy')&&str_ends_with($links[1][0]['url'],'/requisites.html#telegram-check'));
foreach (array_slice($sent,$before) as $m) {
    check($m['chat_id']===$chat&&!str_contains($m['text'],$name)&&!str_contains($m['text'],$valid));
    check(!isset($m['reply_markup']['inline_keyboard'][0][0]['copy_text'])&&$m['protect_content']);
}
check($staged===$db->query('SELECT count(*) FROM tvs_telegram_challenges')->fetchColumn());
// Потеря подтверждения очереди не дублирует ответ. Сбой справки не блокирует код.
$push(94,$guide('/help',$chat));
$accounts->telegramInbox();
check(count($sent)===$before+3);
$temporaryFailure=static function(string $method,array $args)use($stub){
    if ($method==='sendMessage'&&!isset($args['reply_markup']['inline_keyboard'][0][0]['copy_text'])) throw new RuntimeException();
    return $stub($method,$args);
};
$service=new Accounts($db,$key,80,$send,mailbox('host'),true,new TelegramBot($temporaryFailure,TelegramStub::HEADER,true,true));
$id=$start();
$push(105,$guide('/start',$chat));
$push(106,fakeUpdate($id,$name,$chat));
$service->telegramInbox();
check(!$updates&&$poll($id)===['state'=>'accepted']&&count($sent)===$before+4);
foreach (range(107,114) as $number) $push($number,$guide('/help',$chat));
$accounts->telegramInbox();
check(count($sent)===$before+6&&!$updates);
$push(115,$guide('/privacy',$chat+1));
$webhook->telegramInbox();
check(count($updates)===1);
$shared->telegramInbox();
check(!$updates&&count($sent)===$before+7&&end($sent)['chat_id']===$chat+1);
echo "Команды без вкладки, пилот, копирование, точный срок, ошибки, повторы и ограничения — OK\n";

// Меню в пилоте устанавливается только для подтверждённого чата владельца.
// Независимую команду владельца не затираем. Метка появляется только после сверки с Telegram.
$menuDir=getenv('TEST_PATH');
check(is_string($menuDir)&&str_starts_with(basename($menuDir),'tusovka-live.')&&realpath($menuDir)===$menuDir);
$menuDir.='/telegram-menu';
check(mkdir($menuDir,0700));
$custom=['command'=>'custom','description'=>'Другая команда'];
$menu=[$custom];
$actions=$scopes=[];
$groups=true;
$menuStub=static function(string $method,array $args)use(&$actions,&$menu,&$scopes,&$groups) {
    $actions[]=$method;
    if ($method==='getMe') return ['username'=>TelegramBot::NAME,'is_bot'=>true,'can_join_groups'=>$groups];
    $scopes[]=$args['scope'];
    if ($method==='getMyCommands') return $menu;
    if ($method==='setMyCommands') { $menu=$args['commands'];return true; }
    throw new RuntimeException('Неожиданный запрос при установке меню');
};
$menuBot=new TelegramBot($menuStub,TelegramStub::HEADER,true,true,$menuDir);
$prepareMenu=static fn($operator)=>new Accounts($db,$key,80,$send,$operator,true,$menuBot);
$prepareMenu('')->telegramMenu();
$prepareMenu(mailbox('other'))->telegramMenu();
check(!$actions);
$manager=$prepareMenu(mailbox('host'));
denied(503,fn()=>$manager->telegramMenu());
check($actions===['getMe']&&!is_file($menuDir.'/telegram-menu.checked'));
$groups=false;
$actions=[];
$manager->telegramMenu();
check($actions===['getMe','getMyCommands','setMyCommands','getMyCommands']);
foreach($scopes as $scope) check($scope===['type'=>'chat','chat_id'=>$chat]);
check(array_column($menu,'command')===['start','help','privacy','custom']&&end($menu)===$custom);
check(preg_match('/^[0-9a-f]{64}$/D',file_get_contents($menuDir.'/telegram-menu.checked'))===1);
check((fileperms($menuDir.'/telegram-menu.checked')&0777)===0600);
$actions=[];
$manager->telegramMenu();
check(!$actions);
echo "Команды только в подтверждённом чате, проверка запрета групп и защита от повторной установки — OK\n";

// Один запуск CRON, закрытая вкладка. Подставной Telegram будит запрос при поступлении команды.
$elapsed=0;
$timeline=[3=>'/start',6=>'/help',47=>'/privacy'];
$waits=$replies=[];
$nextUpdate=200;
$listener=static function(string $method,array $args)use(&$elapsed,&$timeline,&$waits,&$replies,&$nextUpdate,$guide,$chat){
    if ($method==='sendMessage') {
        $replies[$elapsed]=$args['text'];
        return ['message_id'=>$nextUpdate];
    }
    check($method==='getUpdates');
    if ($args['offset']>0) {
        check($args['timeout']===0&&$args['offset']===$nextUpdate+1);
        return [];
    }
    $wait=$args['timeout'];
    check($wait>0&&$wait<=20&&$elapsed+$wait<=60);
    $waits[]=$wait;
    $arrival=array_key_first($timeline);
    if ($arrival===null||$arrival>$elapsed+$wait) {
        $elapsed+=$wait;
        return [];
    }
    $elapsed=$arrival;
    $cmd=$timeline[$arrival];
    unset($timeline[$arrival]);
    return [['update_id'=>++$nextUpdate]+$guide($cmd,$chat+2)];
};
$worker=new Accounts($db,$key,80,$send,mailbox('host'),true,new TelegramBot($listener,TelegramStub::HEADER,false,true));
$clock=static function()use(&$elapsed){return $elapsed;};
TelegramBot::listen($worker->telegramInbox(...),$clock);
check($elapsed===60&&$waits===[20,20,20,20,14,13]);
check(array_keys($replies)===[3,6,47]&&str_contains($replies[3],'Подключение Telegram')
    &&str_contains($replies[6],'Как получить код')&&str_contains($replies[47],'Конфиденциальность'));
$failure='getUpdates';
$count=count($offsets);
denied(503,fn()=>TelegramBot::listen($accounts->telegramInbox(...)),'telegramUnavailable');
check(count($offsets)===$count+1);
echo "Telegram: три команды в одну минуту, пробуждение, подтверждение очереди и остановка при сбое — OK\n";
