<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Проверка Web Push, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $code,Closure $action):void {
    try {$action();} catch (ApiError $e) { check($e->getCode()===$code);return; }
    throw new RuntimeException('Ожидался отказ');
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('curl_exec')&&!function_exists('proc_open')&&
    is_string($root)&&str_starts_with(basename($root),'tusovka-live.'));
$base=$root.'/web-push';
check(mkdir($base,0700));
$db=openLive($base);
$fixture=str_repeat('test-only',4);
$flag=$base.'/push.enabled';
$set=static function(string $value)use($flag) {
    check(file_put_contents($flag,$value)===strlen($value)&&chmod($flag,0600));
};
$approved=new ReflectionMethod(WebPush::class,'approved');
$providers=static fn()=>$approved->invoke(null,$base);
$all=['apple','google','mozilla'];
check($providers()===[]);
foreach (["approved-v1\n","approved-v2:\n","approved-v2:apple","approved-v2:apple\r\n","approved-v2:apple\n\n",
    "approved-v2:apple,apple\n","approved-v2:apple,other\n","approved-v2:mozilla,\n","approved-v2:apple, google\n"] as $bad) {
    $set($bad);
    check($providers()===[]);
}
$set("approved-v2:google,apple\n");
check($providers()===['apple','google']);
chmod($flag,0644);
check($providers()===[]);
$set("approved-v2:apple\n");
check($providers()===['apple']);
check(WebPush::maintenance($base,$fixture,'push',false)===0);
check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_push_subscriptions'")->fetchColumn());
check(!file_exists($base.'/push.pem')&&!file_exists($base.'/push.public'));

// Обходим только конструктор для теста без файлов ключей. Сетевой транспорт отключён интерпретатором.
$new=static function(string $label='fixture')use($base,$fixture,$providers):WebPush {
    $type=new ReflectionClass(WebPush::class);
    $push=$type->newInstanceWithoutConstructor();
    $type->getConstructor()->invoke($push,$base,$fixture,$label,$providers());
    return $push;
};
$now=time();
$owner='test-profile';
$token='fixture';
$session=hash_hmac('sha256',"session\0".$token,$fixture);
$db->prepare('INSERT INTO tvs_email_users VALUES(?,?,?,?)')->execute(['account',$owner,'Автор','🎨']);
$db->prepare('INSERT INTO tvs_email_sessions VALUES(?,?,?)')->execute([$session,'account',$now+604800]);
$db->prepare('INSERT INTO tvs_board_meetings(id,owner_id,draft_id,title,place,starts,created,community)
    VALUES(?,?,?,?,?,?,?,?)')->execute(['meeting',$owner,'draft','Встреча','Парк',$now+600,$now-1800,'svfu']);
$apple='https://web.push.apple.com/fixture-only-apple';
$google='https://fcm.googleapis.com/fcm/send/fixture-google';
$mozilla='https://updates.push.services.mozilla.com/wpush/v2/fixture-mozilla';
$push=$new();
$state=static fn()=>$push->state($db,$owner,$token);
check($state()['providers']===['apple']&&!$state()['subscribed']&&$state()['consent']===Accounts::PUSH_CONSENT);
$subscribe=static fn($p,$url,$consent=Accounts::PUSH_CONSENT)=>$p->change($db,$owner,$token,[
    'op'=>'subscribe','endpoint'=>$url,'consent'=>$consent]);
$unsubscribe=static fn()=>$push->change($db,$owner,$token,['op'=>'unsubscribe']);
denied(422,fn()=>$subscribe($push,$apple,Accounts::CONTACTS));
denied(503,fn()=>$subscribe($push,$google));
denied(503,fn()=>$subscribe($push,$mozilla));
denied(400,fn()=>$subscribe($push,'https://example.com/wpush/fixture'));
$subscribe($push,$apple);
$row=static fn()=>$db->query('SELECT * FROM tvs_push_subscriptions')->fetch(PDO::FETCH_ASSOC);
check($state()['subscribed']&&$row()['consent']===Accounts::PUSH_CONSENT&&!str_contains($row()['endpoint'],$apple));
$ready=static fn()=>$db->prepare('UPDATE tvs_push_subscriptions SET sent=?, next_try=0')->execute([$now-600]);
$issued=[];$sent=[];$status=201;
$issue=static function(string $host,int $expires) use (&$issued):string {
    $issued[]=[$host,$expires];
    return 'fixture-header-'.count($issued);
};
$post=static function(string $url,string $header)use(&$sent,&$status):int {
    $sent[]=[$url,$header];
    return $status;
};
$due=new ReflectionMethod(WebPush::class,'dispatchDue');
$run=static fn($p,$sign=null)=>$due->invoke($p,$db,time(),$sign??$issue,$post);
// Завершение встречи больше не создаёт повода для отправки push.
$starts=$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?');
$starts->execute([$now-1810,'meeting']);
$ready();$run($push);
check(!$issued&&!$sent);
$starts->execute([$now+600,'meeting']);
$ready();$run($push);$run($push);
check($sent===[[$apple,'fixture-header-1']]&&count($issued)===1&&$row()['sent']===$now-300);
$cache=$base.'/push-auth-apple.cache';
check((fileperms($cache)&0777)===0600&&!str_contains(file_get_contents($cache),'fixture-header'));
$auth=new ReflectionMethod(WebPush::class,'authorization');
$start=$issued[0][1]-7200;
check($auth->invoke($new(),'web.push.apple.com',$start+3601,$issue)==='fixture-header-1');
check($auth->invoke($new(),'web.push.apple.com',$start+6900,$issue)==='fixture-header-2');
check($auth->invoke($new('changed'),'web.push.apple.com',$start+6901,$issue)==='fixture-header-3');
$set("approved-v2:google,mozilla\n");
$ready();$run($push);
check(count($sent)===1);
denied(503,fn()=>$subscribe($push,$apple));
$set("approved-v2:apple,google,mozilla\n");
$pushAll=$new();
check($pushAll->state($db,$owner,$token)['providers']===$all);
$subscribe($pushAll,$google);$ready();$status=503;$run($pushAll);
check($sent[1]===[$google,'fixture-header-4']&&$row()['attempts']===1&&$row()['next_try']>$now);
$run($pushAll);check(count($sent)===2);
$ready();$status=201;$run($pushAll);
check($sent[2]===$sent[1]&&$row()['attempts']===0);
foreach ([404,410] as $status) {
    $subscribe($pushAll,$mozilla);$ready();$run($pushAll);
    check(!$row()&&end($sent)===[$mozilla,'fixture-header-5']);
}

// Отзыв во время подготовки заголовка, до последней проверки в БД.
$count=count($sent);
$subscribe($pushAll,$apple);$ready();
$run($new('rotate'),static function()use($unsubscribe){$unsubscribe();return 'unused';});
check(count($sent)===$count&&!$row());
$subscribe($pushAll,$apple);$ready();
$run($new('rotate-again'),static function()use($set){$set("approved-v2:mozilla\n");return 'unused';});
check(count($sent)===$count);
$set("approved-v2:apple\n");
$ready();
$run($new('replaced'),static function()use($unsubscribe,$subscribe,$push,$apple,$ready){
    $unsubscribe();$subscribe($push,$apple);$ready();return 'unused';
});
check(count($sent)===$count&&$row()['next_try']===0);

// Несовпадение документов и выключенная отправка блокируют сеть, но не чистку.
check(WebPush::maintenance($base,$fixture,'push',false)===0&&$row()!==false);
$db->exec("UPDATE tvs_push_subscriptions SET consent='old'");
check(WebPush::maintenance($base,$fixture,'push',false)===0&&!$row());
$subscribe($push,$apple);
unlink($flag);
$db->exec('UPDATE tvs_email_sessions SET expires=1');
check(WebPush::maintenance($base,$fixture,'push',true)===0&&!$row());
check(!file_exists($base.'/push.pem')&&!file_exists($base.'/push.public')&&count($sent)===$count);
echo "Web Push на подставной доставке, версии согласия, каналы, отзыв, очистка, повторы и срок VAPID проверены\n";
