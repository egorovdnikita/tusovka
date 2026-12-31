<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Ошибка проверки публичной подписи');
}
function denied(int $status,Closure $call):void {
    try { $call(); } catch (ApiError $e) { check($e->getCode()===$status); return; }
    throw new RuntimeException('Ожидался отказ');
}
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('curl_exec'));
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY');
$db->exec(file_get_contents(__DIR__.'/../php/profile.sql').file_get_contents(__DIR__.'/../php/schema.sql'));
$code='';
$accounts=new Accounts($db,str_repeat('fixture-',4),100,static function($address,$pin)use(&$code){$code=$pin;});
$board=new Board($db,$accounts);
$signature=['name'=>'Лис','emoji'=>'🦊','avatarColor'=>'iris','statusEmoji'=>'🐱'];
$profile=$signature+['school'=>'svfu'];
$login=function(string $label)use($db,$accounts,$profile,&$code) {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    $id=$accounts->start(['email'=>mailbox($label)],'192.0.2.1')['id'];
    return $accounts->verify(['id'=>$id,'code'=>$code,'adult'=>true,'agreement'=>Accounts::AGREEMENT,
        'privacy'=>Accounts::PRIVACY]+$profile,'');
};
$host=$login('creator');
$other=$login('other');
$owner=$host['user']['id'];
$viewer=$other['user']['id'];
$now=time()+36000;
$draft=fn(int $i)=>['op'=>'save','profileId'=>$owner,'draftId'=>sprintf('%08d-cc3e-435e-956a-2ceff164bce0',$i),
    'title'=>'Пробная встреча','place'=>'Парк','date'=>gmdate('Y-m-d',$now),'time'=>gmdate('H:i',$now),
    'listed'=>true,'community'=>'svfu'];
$public=['publicSignature'=>true,'signature'=>$signature];
$neutral=['name'=>'Организатор','emoji'=>'👤'];
$call=fn(array $data,string $token='')=>$board->handle(parseRequest('/board.php',json_encode($data,JSON_THROW_ON_ERROR)),$token);
$save=fn(array $data)=>$call($data,$host['token']);
$get=fn(array $m,string $token='')=>$call(['op'=>'get','id'=>$m['id']],$token);
$hide=fn(array $m)=>['op'=>'hideSignature','id'=>$m['id'],'profileId'=>$owner];

// Старая база без таблицы подписей. Отсутствие выбора не заменяем согласием.
$private=$save($draft(1));
check($private['signatureVisible']===false&&$get($private)['author']===$neutral);
check($save($hide($private))===['signatureVisible'=>false]);
$oldClient=$save($draft(2)+['signature'=>$signature]);
check($oldClient['signatureVisible']===false&&$get($oldClient)['author']===$neutral);
check($save($draft(2)+$public)['signatureVisible']===false);
check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_board_signatures'")->fetchColumn());
foreach (['true',1,null] as $invalid)
    denied(400,fn()=>$save(['publicSignature'=>$invalid]+$draft(3)+$public));
denied(400,fn()=>$save($draft(3)+['publicSignature'=>true]));
$visible=$save($draft(3)+$public);
check($visible['signatureVisible']===true&&$get($visible)['author']===$signature);
check(!isset($get($visible)['signatureVisible'])&&!isset($get($visible)['author']['publicId']));
check($get($visible,$host['token'])['signatureVisible']===true);
// Старый отпечаток даже с совпадающей редакцией документов подпись не раскрывает.
$old=$accounts->publicId('publication:'.$private['id'].':'.json_encode(array_values($signature),JSON_THROW_ON_ERROR));
$db->prepare('INSERT INTO tvs_board_signatures VALUES(?,?,?)')->execute([$private['id'],$old,Board::PUBLIC_RULES]);
check($get($private)['author']===$neutral&&$get($private,$host['token'])['signatureVisible']===false);
$db->exec("UPDATE tvs_board_signatures SET terms_version='old'");
check($get($visible)['author']===$signature);
$second=$save($draft(4)+$public);
$another=$call(['profileId'=>$viewer]+$draft(5)+$public,$other['token']);
$revoke=$hide($visible);
denied(401,fn()=>$call($revoke));
denied(409,fn()=>$call($revoke,$other['token']));
denied(404,fn()=>$call(['profileId'=>$viewer]+$revoke,$other['token']));
denied(400,fn()=>$save(['publicSignature'=>true]+$revoke));
check($get($visible)['author']===$signature);
$join=['op'=>'interest','profileId'=>$viewer,'id'=>$visible['id'],'liked'=>true,'participate'=>true];
$call($join,$other['token']);
$inside=$get($visible,$other['token']);
check($inside['participating']&&isset($inside['author']['publicId'])&&!isset($inside['signatureVisible']));
check($save($revoke)===['signatureVisible'=>false]&&$save($revoke)===['signatureVisible'=>false]);
check($get($visible)['author']===$neutral&&$get($visible,$other['token'])===$inside);
check($db->query("SELECT count(*) FROM tvs_deletions WHERE reason='Скрытие подписи организатором'")->fetchColumn()===1);
check($save($draft(3)+$public)['signatureVisible']===false&&$get($visible)['author']===$neutral);
check($get($second)['author']===$signature&&$get($another)['author']===$signature);

// При потерянном ответе автор вправе снять выбор. Обратная последовательность его не включает.
$lost=$save($draft(6)+$public);
$conflict=$save(['title'=>'Другой черновик']+$draft(6));
check($conflict['draftConflict']&&$conflict['signatureVisible']);
$retry=$save($draft(6));
check($retry['id']===$lost['id']&&!$retry['signatureVisible']);
check(!$save($draft(6)+$public)['signatureVisible']&&$get($lost)['author']===$neutral);

$edit=static function(array $values)use($accounts,$db,$host,&$code):void {
    confirmedEdit($accounts,$db,$host,mailbox('creator'),$values,$code);
};
$edit(['school'=>'agatu']+$profile);
check($get($second)['author']===$signature&&$get($second)['community']==='svfu');
$edit($profile);
check($get($second)['author']===$signature);

// Ошибка при отзыве откатывает и изменение профиля.
$db->exec("CREATE TEMP TRIGGER reject_revoke BEFORE DELETE ON tvs_board_signatures
    BEGIN SELECT RAISE(ABORT,'test: revoke'); END");
try { $edit(['emoji'=>'🐸']+$profile); check(false); }
catch (PDOException $e) { check(str_contains($e->getMessage(),'test: revoke')); }
$db->exec('DROP TRIGGER reject_revoke');
check($accounts->current($host['token'])['user']===$host['user']&&$get($second)['author']===$signature);

$counter=6;
foreach (['name'=>'Сова','emoji'=>'🦉','avatarColor'=>'rose','statusEmoji'=>'🌟'] as $field=>$value) {
    $request=$draft(++$counter)+$public;
    $first=$save($request);
    $next=$save($draft(++$counter)+$public);
    check($get($first)['author']===$signature&&$get($next)['author']===$signature);
    $edit([$field=>$value]+$profile);
    foreach ([$first,$next,$second] as $item) {
        check($get($item)['author']===$neutral&&!$get($item,$host['token'])['signatureVisible']);
    }
    check($get($visible,$other['token'])['author'][$field]===$value);
    check($get($another)['author']===$signature);
    $edit($profile);
    check(!$save($request)['signatureVisible']&&$get($first)['author']===$neutral);
    check($get($next)['author']===$neutral&&$get($visible)['author']===$neutral);
}
check($get($visible,$other['token'])===$inside);
$call(['liked'=>false]+$join,$other['token']);
check($get($visible,$other['token'])['author']===$neutral);
echo "Подпись: отдельный выбор, прежние клиенты, участники, отзыв, смена профиля и повтор черновика проверены\n";
