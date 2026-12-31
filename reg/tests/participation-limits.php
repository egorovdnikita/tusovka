<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Лимиты участия, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,string $reason,Closure $action):ApiError {
    try { $action(); } catch (ApiError $e) {
        if ($e->getCode()===$status&&$e->getMessage()===$reason) return $e;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ '.$reason);
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open')&&is_string($root)
    &&realpath($root)===$root&&str_starts_with(basename($root),'tusovka-live.'));
$dir=$root.'/participation-limits';
check(mkdir($dir,0700));
$key=str_repeat('test-only',4);
$box='';
$sender=static function($email,$code)use(&$box){$box=$code;};
$db=openLive($dir);
$accounts=new Accounts($db,$key,80,$sender);
$board=new Board($db,$accounts);
$login=function(string $label)use($accounts,$db,&$box):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    $id=$accounts->start(['email'=>mailbox($label)],'192.0.2.1')['id'];
    $result=$accounts->verify(['id'=>$id,'code'=>$box,'name'=>'Тест','emoji'=>'📋','school'=>$label==='member'?'agatu':'svfu',
        'adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
    return ['id'=>$result['user']['id'],'token'=>$result['token']];
};
$host=$login('host');
$member=$login('member');
$second=$login('member');
$other=$login('other');
check($second['id']===$member['id']&&$second['token']!==$member['token']);
$when=time()+32400+7200;
$where=['entrance'=>'1','floor'=>'2','room'=>'Зал'];
$save=['op'=>'save','profileId'=>$host['id'],'place'=>'Парк','community'=>'svfu','district'=>null,
    'date'=>gmdate('Y-m-d',$when),'time'=>gmdate('H:i',$when),'listed'=>true]+$where;
$meetings=[];
for ($i=1;$i<=7;$i++) {
    $data=['draftId'=>$i.'572fb80-cc3e-435e-956a-2ceff164bce0','title'=>'Встреча '.$i]+$save;
    $meetings[]=$board->handle($data,$host['token'])['id'];
}
[$a,$b,$c,$d,$removed,$expired,$spare]=$meetings;
$request=static fn($who,$id)=>['op'=>'interest','profileId'=>$who['id'],'id'=>$id,'liked'=>true,'participate'=>true];
$join=fn($who,$id)=>$board->handle($request($who,$id),$who['token']);
$leave=fn($who,$id)=>$board->handle(['liked'=>false]+$request($who,$id),$who['token']);
$read=fn($who,$id)=>$board->handle(['op'=>'directions','profileId'=>$who['id'],'id'=>$id],$who['token']);
$members=fn($id)=>$board->handle(['op'=>'participants','id'=>$id],$host['token']);
$get=fn($who,$id)=>$board->handle(['op'=>'get','id'=>$id],$who['token']);
$active=function($who)use($board):array {
    $rows=$board->handle(['op'=>'list'],$who['token']);
    $ids=array_column(array_filter($rows,fn($r)=>$r['liked']),'id');
    sort($ids);
    return $ids;
};
$expect=function($who,...$ids)use($active):void {
    sort($ids);
    check($active($who)===$ids);
};
$midnight=static fn()=>(new DateTimeImmutable('today',new DateTimeZone('Asia/Yakutsk')))->getTimestamp();
$choices=function(ApiError $e,array $ids,bool $daily=false,bool $leaveOnly=false):array {
    check($e->choices['daily']===$daily&&$e->choices['leaveOnly']===$leaveOnly);
    $rows=$e->choices['meetings'];
    $items=array_column($rows,null,'id');
    sort($ids);
    ksort($items);
    check(count($rows)===count($ids)&&array_keys($items)===$ids);
    foreach ($rows as $row) check(!array_diff(array_keys($row),['id','title','date','time']));
    return $items;
};

// Две сессии расходуют одну квоту. Повтор успешного запроса не меняет счётчик.
check($join($member,$a)['interest']===1&&$join($second,$a)['interest']===1);
check($join($second,$b)['liked']&&$join($member,$b)['interest']===1);
denied(409,'activeLimit',fn()=>$join($member,$c));
$expect($second,$a,$b);
// Участник выбрал АГАТУ, обе встречи СВФУ приходят в общем списке его сессии.
// У гостя и организатора те же карточки не означают личное участие.
$going=function(string $token)use($board):array {
    $rows=$board->handle(['op'=>'list'],$token);
    $joined=array_filter($rows,fn($item)=>$item['participating']);
    foreach ($joined as $item) check(!$item['mine']&&$item['liked']&&$item['community']==='svfu');
    $ids=array_column($joined,'id');
    sort($ids);
    return $ids;
};
check($going('')===[]&&$going($host['token'])===[]&&$going($other['token'])===[]);
check($going($second['token'])===$active($member));
denied(403,'forbidden',fn()=>$read($second,$c));
check($members($c)['interest']===0);

// Жалоба скрывает встречу только в своей ленте, участие остаётся активным.
$report=['op'=>'report','profileId'=>$member['id'],'id'=>$a,'reason'=>'Другое'];
check($board->handle($report,$member['token'])['hidden']);
check($get($second,$a)['hidden']&&!$get($other,$a)['hidden']);
$hidden=$choices(denied(409,'activeLimit',fn()=>$join($second,$c)),[$a,$b]);
check(array_key_exists('title',$hidden[$a])&&$hidden[$a]['title']===null);
check($hidden[$b]['title']==='Встреча 2'&&$hidden[$b]['date']===$save['date']&&$hidden[$b]['time']===$save['time']);
check($board->handle(['op'=>'restoreHidden','profileId'=>$member['id'],'id'=>$a],$second['token'])['restored']===1);
$expect($member,$a,$b);

// Чужая сессия не может изменить отклики владельца даже с верными идентификаторами.
$replace=['replaceId'=>$a]+$request($member,$c);
denied(409,'account',fn()=>$board->handle($replace,$other['token']));
foreach ([null,'not-an-id',$c] as $bad) denied(400,'fields',fn()=>
    $board->handle(['replaceId'=>$bad]+$replace,$member['token']));
foreach (['liked','participate'] as $field) denied(400,'fields',fn()=>
    $board->handle([$field=>false]+$replace,$member['token']));
denied(409,'staleInterest',fn()=>$board->handle(['replaceId'=>$a]+$request($other,$c),$other['token']));
// Обновление существующей базы восстанавливает день для ранее подтверждённых откликов.
$db->exec('DROP TABLE tvs_board_join_days');
check($join($other,$a)['interest']===2);
$savedDays=$db->prepare('SELECT COUNT(*) FROM tvs_board_join_days WHERE member_id=? AND day=?');
$savedDays->execute([$member['id'],$midnight()]);
check((int)$savedDays->fetchColumn()===2);
$savedDays->closeCursor();
$expect($other,$a);
$expect($member,$a,$b);

// Сбой записи нового участника должен вернуть старый отклик вместе с доступом к деталям.
$before=$members($a);
$db->exec("CREATE TEMP TRIGGER fail_join BEFORE INSERT ON tvs_board_participants
    BEGIN SELECT RAISE(ABORT,'failed-limit-fixture'); END");
try {
    $board->handle($replace,$member['token']);
    throw new RuntimeException('Ожидался откат замены');
} catch (PDOException $e) {
    check(str_contains($e->getMessage(),'failed-limit-fixture'));
} finally {
    $db->exec('DROP TRIGGER fail_join');
}
check($members($a)===$before&&$members($c)['interest']===0);
// Откат не снимает ограничение из-за жалобы. У другой активной встречи доступ остаётся.
denied(403,'forbidden',fn()=>$read($second,$a));
check($read($second,$b)===$where);
denied(403,'forbidden',fn()=>$read($member,$c));
$expect($member,$a,$b);

foreach ([$member,$second] as $session) {
    $result=$board->handle($replace,$session['token']);
    check($result['id']===$c&&$result['liked']&&$result['participating']&&$result['interest']===1);
    if ($session===$member) check($result['previous']['id']===$a&&!$result['previous']['liked']&&!$result['previous']['participating']);
    check($going($session['token'])===$active($member));
}
$expect($member,$b,$c);
$expect($other,$a);
check($members($a)['interest']===1&&$read($other,$a)===$where&&$read($member,$c)===$where);
denied(403,'forbidden',fn()=>$read($member,$a));
denied(409,'staleInterest',fn()=>$board->handle(['id'=>$d]+$replace,$second['token']));
$expect($member,$b,$c);
check($members($d)['interest']===0);
foreach ([$member,$second] as $session) check(!$leave($session,$c)['liked']);
$expect($member,$b);
check($going($member['token'])===[$b]);
check($members($c)['interest']===0);
denied(403,'forbidden',fn()=>$read($member,$c));
check($join($member,$spare)['liked']);
$expect($second,$b,$spare);

// Четыре подтверждения с двух устройств. Замена, повтор и отказ не стирают учёт.
$entryCount=function($who)use($db):int {
    $stmt=$db->prepare('SELECT count(*) FROM tvs_board_daily_entries WHERE member_id=?');
    $stmt->execute([$who['id']]);
    return (int)$stmt->fetchColumn();
};
check($entryCount($member)===4);
$tooMany=denied(429,'distinctLimit',fn()=>$board->handle(['replaceId'=>$b]+$request($second,$d),$second['token']));
check($tooMany->retryAfter>0&&$tooMany->retryAfter<=86400&&$tooMany->choices===null);
$expect($member,$b,$spare);
check($read($member,$b)===$where);
check(!$leave($member,$b)['liked']);
denied(429,'distinctLimit',fn()=>$join($second,$d));
denied(403,'forbidden',fn()=>$read($member,$d));
check($join($second,$b)['participating']&&$entryCount($member)===4);
check(!$leave($member,$b)['liked']);
// Анонимный отклик не открывает данные, подтверждение требует свободной квоты.
check($board->handle(['participate'=>false]+$request($member,$d),$member['token'])['liked']);
denied(429,'distinctLimit',fn()=>$join($member,$d));
denied(403,'forbidden',fn()=>$read($member,$d));
$leave($second,$d);
// Полночь. При отказе на новой дате перешедшая встреча уже учитывается.
$db->prepare('UPDATE tvs_board_daily_entries SET day=day-86400 WHERE member_id=?')->execute([$member['id']]);
$db->prepare('UPDATE tvs_board_join_days SET day=day-86400 WHERE member_id=?')->execute([$member['id']]);
check(!$leave($member,$spare)['liked']&&$entryCount($member)===1);
check($join($second,$d)['participating']&&$entryCount($member)===2);
$leave($second,$d);
check($entryCount($other)===1);

// Старый клиент без participate не обходит ограничение и не публикует имя.
$legacy=$login('legacy');
$anonymous=function($id)use($legacy,$board,$request):array {
    $data=$request($legacy,$id);
    unset($data['participate']);
    return $board->handle($data,$legacy['token']);
};
check($anonymous($c)['liked']&&$anonymous($d)['liked']);
check($going($legacy['token'])===[]);
check($members($c)['anonymous']===1&&$members($c)['participants']===[]);
denied(403,'forbidden',fn()=>$read($legacy,$c));
denied(409,'activeLimit',fn()=>$anonymous($spare));
denied(409,'activeLimit',fn()=>$join($legacy,$spare));
check($join($legacy,$c)['interest']===1&&$members($c)['anonymous']===0);
check($going($legacy['token'])===[$c]);
check($read($legacy,$c)===$where);
$expect($legacy,$c,$d);

// Досрочно снятая сегодня запись с прошлого дня тоже занимает одно из четырёх мест.
check($join($other,$removed)['participating']);
$db->prepare('UPDATE tvs_board_daily_entries SET day=day-86400 WHERE member_id=?')->execute([$other['id']]);

// Старые записи без даты. Организатор снял первую встречу, вторая завершилась ещё вчера.
$prior=$login('prior');
$insert=$db->prepare('INSERT INTO tvs_board_reactions(meeting_id,member_id) VALUES(?,?)');
foreach ([$removed,$expired] as $id) $insert->execute([$id,$prior['id']]);
denied(409,'activeLimit',fn()=>$join($prior,$spare));
check($board->handle(['op'=>'stop','id'=>$removed,'profileId'=>$host['id']],$host['token'])['stopped']===1);
denied(404,'missing',fn()=>$join($prior,$removed));
check(!$leave($other,$a)['liked']&&$entryCount($other)===2);
check($join($prior,$spare)['liked']);
$expect($prior,$expired,$spare);
$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([$midnight()-1801,$expired]);
denied(404,'missing',fn()=>$join($prior,$expired));
check($join($prior,$d)['liked']);
$expect($prior,$spare,$d);

// Все календарные случаи используют только отдельный профиль. Если запуск пересёк
// реальную полночь, переставляем тестовые даты относительно нового дня и повторяем.
$calendar=$login('calendar');
$dayCases=function(int $today)use($db,$board,$calendar,$insert,$request,$join,$leave,$expect,$choices,
    $a,$b,$c,$d,$expired,$spare):void {
    check(gmdate('H:i:s',$today)==='15:00:00');
    $yesterday=$today-86400;
    $user=$calendar['id'];
    $reset=static function()use($db,$user):void {
        $db->prepare('DELETE FROM tvs_board_reactions WHERE member_id=?')->execute([$user]);
    };
    $seed=static function($id,$day)use($db,$user,$insert):void {
        $insert->execute([$id,$user]);
        $db->prepare('INSERT INTO tvs_board_join_days(member_id,meeting_id,day) VALUES(?,?,?)')->execute([$user,$id,$day]);
    };
    $date=static function($id)use($db,$user):?int {
        $q=$db->prepare('SELECT day FROM tvs_board_join_days WHERE member_id=? AND meeting_id=?');
        $q->execute([$user,$id]);
        $when=$q->fetchColumn();
        return $when===false?null:(int)$when;
    };
    $finish=static function($id,$end)use($db):void {
        $db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([$end-1800,$id]);
    };
    $swap=static fn($from,$to)=>$board->handle(['replaceId'=>$from]+$request($calendar,$to),$calendar['token']);
    $limit=static fn($id)=>denied(409,'activeLimit',fn()=>$join($calendar,$id));

    // 23:59:59 вчера не занимает места, 00:00:00 сегодня занимает одно даже при записи вчера.
    $reset();
    $finish($expired,$today-1);
    $finish($spare,$today);
    $seed($expired,$yesterday);
    $seed($spare,$yesterday);
    check($join($calendar,$a)['liked']);
    check($date($a)===$today&&$date($expired)===null&&$date($spare)===null);
    $choices($limit($b),[$a],true);
    denied(409,'staleInterest',fn()=>$swap($spare,$b));
    $expect($calendar,$a);
    check(!$leave($calendar,$a)['liked']&&$date($a)===null);
    check($join($calendar,$b)['liked']);
    $choices($limit($c),[$b],true);
    check($swap($b,$c)['liked']&&$date($b)===null&&$date($c)===$today);
    $expect($calendar,$c);

    // Отклик сегодня и завершение сегодня — одно место, не два.
    $reset();
    $seed($spare,$today);
    check($join($calendar,$a)['liked']);
    $choices($limit($b),[$a],true);

    // Две завершённые сегодня. Нечего заменять, срок ожидания — до полуночи Якутска.
    $reset();
    $finish($expired,$today);
    $seed($expired,$yesterday);
    $seed($spare,$today);
    $before=time();
    $error=denied(429,'dayLimit',fn()=>$join($calendar,$a));
    check($error->choices===null&&$error->retryAfter>0&&$error->retryAfter<=$today+86400-$before
        &&$error->retryAfter>=$today+86400-time());
    $expect($calendar);
    denied(409,'staleInterest',fn()=>$swap($spare,$a));
    // Не предлагать отказаться зря, когда две завершённые уже исчерпали лимит.
    $seed($d,$today);
    denied(429,'dayLimit',fn()=>$join($calendar,$a));
    check(!$leave($calendar,$d)['liked']);

    // На следующей дате обе встречи и их отклики остаются в прошлом.
    $finish($expired,$yesterday);
    $finish($spare,$yesterday);
    $db->prepare('UPDATE tvs_board_join_days SET day=day-86400 WHERE member_id=?')->execute([$user]);
    check($join($calendar,$a)['liked']&&$join($calendar,$b)['liked']);
    $choices($limit($c),[$a,$b]);

    // Две активные, из них одна со вчера. Сегодня уже завершилась ещё одна.
    // Заменить вчерашнюю активную нельзя — она не освободит дневное место.
    $reset();
    $finish($expired,$today);
    $seed($expired,$yesterday);
    $seed($a,$yesterday);
    check($join($calendar,$b)['liked']);
    $choices($limit($c),[$b],true);
    denied(409,'staleInterest',fn()=>$swap($a,$c));
    $expect($calendar,$a,$b);
    check($swap($b,$c)['liked']);
    $expect($calendar,$a,$c);

    // При старых трёх активных откликах можно только выйти из лишних встреч.
    $reset();
    foreach ([$a,$b,$c] as $id) $seed($id,$yesterday);
    $choices($limit($d),[$a,$b,$c],false,true);
    denied(409,'staleInterest',fn()=>$swap($a,$d));
    $expect($calendar,$a,$b,$c);
    check(!$leave($calendar,$c)['liked']);
    $choices($limit($d),[$a,$b]);
};
$today=$midnight();
try {
    $dayCases($today);
} catch (Throwable $error) {
    if ($midnight()===$today) throw $error;
    $dayCases($midnight());
}

// Два разных запроса одновременно претендуют на одно место с разных устройств.
$race=$login('race');
$device=$login('race');
check($join($race,$a)['liked']);
$attempt=function($who,$id,bool $wait=false)use($dir,$key,$sender,$request):int {
    $connection=openLive($dir,false);
    $worker=new Board($connection,new Accounts($connection,$key,80,$sender));
    if ($wait) {
        check(touch($dir.'/ready-'.$id));
        for ($i=0;$i<500&&!file_exists($dir.'/start');$i++) usleep(10000);
        check(file_exists($dir.'/start'));
    }
    try {
        $row=$worker->handle($request($who,$id),$who['token']);
        check($row['liked']&&$row['id']===$id);
        return 0;
    } catch (ApiError $e) {
        if ($e->getCode()===409&&$e->getMessage()==='activeLimit') return 1;
        throw $e;
    }
};
$fork=function_exists('pcntl_fork')&&function_exists('pcntl_waitpid');
$outcomes=[];
if ($fork) {
    $pids=[];
    foreach ([[$race,$b],[$device,$c]] as [$who,$id]) {
        $pid=pcntl_fork();
        check($pid>=0);
        if (!$pid) exit($attempt($who,$id,true));
        $pids[]=$pid;
    }
    for ($i=0;$i<500&&(!file_exists($dir.'/ready-'.$b)||!file_exists($dir.'/ready-'.$c));$i++) usleep(10000);
    check(touch($dir.'/start'));
    foreach ($pids as $pid) {
        check(pcntl_waitpid($pid,$status)===$pid&&pcntl_wifexited($status));
        $outcomes[]=pcntl_wexitstatus($status);
    }
} else {
    $outcomes=[$attempt($race,$b),$attempt($device,$c)];
}
$expected=$outcomes[0]===0?$b:$c;
$rejected=$expected===$b?$c:$b;
sort($outcomes);
check($outcomes===[0,1]);
$expect($race,$a,$expected);
check($read($device,$expected)===$where);
denied(403,'forbidden',fn()=>$read($race,$rejected));
$db->prepare('DELETE FROM tvs_email_users WHERE id=?')->execute([$member['id']]);
check($entryCount($member)===0);
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo 'Лимиты откликов, границы суток Якутска, замена, откат, анонимность и '.($fork?'гонка за одно место':'два последовательных подключения')." проверены\n";
