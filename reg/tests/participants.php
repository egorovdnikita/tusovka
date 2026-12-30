<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Проверка участия, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,Closure $fn):void {
    try { $fn(); } catch (ApiError $e) {
        if ($e->getCode()===$status) return;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ');
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($root),'tusovka-live.'));
$dir=$root.'/participants';
check(mkdir($dir,0700));
$key=str_repeat('test-only',4);
$box='';
$sender=static function($email,$code)use(&$box){$box=$code;};
$db=openLive($dir);
$accounts=new Accounts($db,$key,80,$sender);
$board=new Board($db,$accounts);
$login=function(string $label,string $name)use($accounts,$db,&$box):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    $id=$accounts->start(['email'=>mailbox($label)],'192.0.2.1')['id'];
    return $accounts->verify(['id'=>$id,'code'=>$box,'name'=>$name,'emoji'=>'📋',
        'school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
};
$host=$login('host','Организатор');
$guest=$login('member',str_repeat('Я',40));
$other=$login('other','Участник');
$hostId=$host['user']['id'];
$guestId=$guest['user']['id'];
$otherId=$other['user']['id'];
$save=['op'=>'save','draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0','title'=>'Встреча','place'=>'Парк','community'=>'svfu','district'=>null,
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),'listed'=>true,'profileId'=>$hostId];
$where=['entrance'=>'door-only','floor'=>'floor-only','room'=>'room-only'];
$card=$board->handle($where+$save,$host['token']);
$id=$card['id'];
$detail=['op'=>'get','id'=>$id];
$members=['op'=>'participants','id'=>$id];
$read=['op'=>'directions','id'=>$id,'profileId'=>$guestId];
$ownerRead=['profileId'=>$hostId]+$read;
check($card['hasDirections']===true&&$board->handle($ownerRead,$host['token'])===$where);
denied(401,fn()=>$board->handle($ownerRead,''));
denied(409,fn()=>$board->handle($ownerRead,$guest['token']));
denied(403,fn()=>$board->handle($read,$guest['token']));
denied(400,fn()=>$board->handle(['liked'=>true]+$read,$guest['token']));
denied(400,fn()=>$board->handle(['room'=>'b']+$detail,$host['token']));
$join=['op'=>'interest','id'=>$id,'liked'=>true,'profileId'=>$guestId,'participate'=>true];
$leave=['liked'=>false]+$join;
$public=fn($key)=>$board->handle(['op'=>'publicProfile','publicId'=>$key],'');
$guestKey=$accounts->publicId($guestId);
$organizer=$public($card['author']['publicId']);
check($organizer['name']==='Организатор'&&$organizer['publicId']===$accounts->publicId($hostId));
check($card['theme']===null&&$board->handle($members,'')['participants']===[]);
denied(400,fn()=>$public($hostId));
denied(404,fn()=>$public(str_repeat('0',32)));
denied(400,fn()=>$board->handle(['theme'=>'fake']+$save,$host['token']));
$m=$board->handle(['theme'=>'study','draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0']+$save,$host['token']);
check(!$m['hasDirections']&&$m['theme']==='study'&&$board->handle(['theme'=>'coffee']+$save,$host['token'])['draftConflict']);
denied(401,fn()=>$board->handle($join,''));
denied(409,fn()=>$board->handle($join,$other['token']));
denied(400,fn()=>$board->handle(['participate'=>'yes']+$join,$guest['token']));
denied(400,fn()=>$board->handle(['cursor'=>-1]+$members,''));
denied(400,fn()=>$board->handle(['profileId'=>$guestId]+$members,''));

// Прежний клиент не соглашался на публичный список. Его отклик не раскрывается.
$legacy=$join;
unset($legacy['participate']);
$board->handle($legacy,$guest['token']);
$page=$board->handle($members,$guest['token']);
check($page['liked']&&$page['interest']===1&&$page['anonymous']===1&&!$page['participants']);
denied(404,fn()=>$public($guestKey));
denied(403,fn()=>$board->handle($read,$guest['token']));
// Публичное участие по явному действию не удваивает старую запись.
foreach ([$join,$join] as $request) {
    $joined=$board->handle($request,$guest['token']);
    check($joined['interest']===1&&$joined['hasDirections']===true&&!array_intersect_key($joined,$where));
    check($board->handle($read,$guest['token'])===$where);
}
denied(403,fn()=>$board->handle(['profileId'=>$otherId]+$read,$other['token']));
denied(403,fn()=>$board->handle(['id'=>$m['id']]+$read,$guest['token']));
$page=$board->handle($members,'');
check($page['interest']===1&&!$page['liked']&&!$page['anonymous']&&count($page['participants'])===1);
$person=$page['participants'][0];
check($person===['publicId'=>'row-1','name'=>str_repeat('Я',40),'emoji'=>'📋','mine'=>false]);
check($board->handle($members,$guest['token'])['participants'][0]===array_replace($person,['mine'=>true]));
denied(400,fn()=>$public($person['publicId']));
denied(404,fn()=>$public($guestKey));
// Частная картинка профиля никогда не выдаётся в списке.
$picture='data:image/jpeg;base64,'.base64_encode(file_get_contents(__DIR__.'/profile-test.jpg'));
confirmedEdit($accounts,$db,$guest,mailbox('member'),['school'=>'svfu','name'=>'Новое имя','syncPhoto'=>true,'profilePhoto'=>$picture,
    'photoPrivacy'=>Accounts::PRIVACY,'photoRevision'=>0],$box);
$private=$board->handle($members,'')['participants'][0];
check($private['name']==='Новое имя'&&!isset($private['avatarMeeting']));
foreach ([$card,$organizer,$board->handle($members,''),$board->handle(['op'=>'list'],''),
    $board->handle($detail,$host['token']),$board->handle($detail,$guest['token']),$board->handle($detail,'')] as $payload) {
    $json=json_encode($payload,JSON_UNESCAPED_SLASHES);
    foreach ([$guestId,$guestKey,$hostId,$guest['token'],'@','data:image','email','phone','member_id','owner_id','profileId','school','moderator','privacy_version','entrance','floor','room',...array_values($where)] as $secret)
        check(!str_contains($json,$secret));
}
$second=$login('member','Повторный вход');
check($board->handle($detail,$second['token'])['liked']);
check($board->handle($read,$second['token'])===$where);
$visible=$board->handle(['profileId'=>$guestId,'avatar'=>base64_encode(str_repeat('a',96*96*3))]+$save,$second['token']);
$withAvatar=$board->handle($members,'')['participants'][0];
check($withAvatar===$private+['avatarMeeting'=>$visible['id']]);
check($visible['author']['publicId']===$guestKey);
check($public($guestKey)===(['publicId'=>$guestKey]+$withAvatar));
denied(400,fn()=>$public($withAvatar['publicId']));
// Пока отклик в чужой встрече активен, собственная публикация может исчезнуть из ленты.
$start=$db->prepare('SELECT starts FROM tvs_board_meetings WHERE id=?');
$start->execute([$visible['id']]);
$starts=(int)$start->fetchColumn();
$start->closeCursor();
$reschedule=$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?');
$reschedule->execute([time()-1800,$id]);
denied(404,fn()=>$board->handle($ownerRead,$host['token']));
denied(404,fn()=>$board->handle($read,$guest['token']));
$reschedule->execute([$starts,$id]);
$reschedule->execute([time()-1800,$visible['id']]);
denied(404,fn()=>$public($guestKey));
check($board->handle($members,'')['participants'][0]===$private);
$reschedule->execute([$starts,$visible['id']]);
$board->handle(['op'=>'stop','id'=>$visible['id'],'profileId'=>$guestId],$second['token']);
check($board->handle($members,'')['participants'][0]===$private);
denied(404,fn()=>$public($guestKey));
foreach ([$leave,$leave] as $request) check(!$board->handle($request,$second['token'])['interest']);
check(!$board->handle($detail,$guest['token'])['liked']);
denied(403,fn()=>$board->handle($read,$guest['token']));
denied(403,fn()=>$board->handle($read,$second['token']));
check($board->handle($ownerRead,$host['token'])===$where);
denied(404,fn()=>$public($guestKey));

// При отказе во второй вставке откатывается и первая, счётчик остаётся прежним.
$db->exec("CREATE TRIGGER fail BEFORE INSERT ON tvs_board_participants BEGIN SELECT RAISE(ABORT,'test'); END");
try { $board->handle($join,$guest['token']); throw new RuntimeException('Ожидался отказ записи'); }
catch (PDOException) {}
$db->exec('DROP TRIGGER fail');
check($board->handle($members,'')['interest']===0);
denied(403,fn()=>$board->handle($read,$guest['token']));
if (function_exists('pcntl_fork')&&function_exists('pcntl_waitpid')) {
    // Отдельные подключения одновременно отправляют один и тот же запрос.
    $pids=[];
    for ($i=0;$i<4;$i++) {
        $pid=pcntl_fork();
        check($pid>=0);
        if (!$pid) {
            $connection=openLive($dir,false);
            $worker=new Board($connection,new Accounts($connection,$key,80,$sender));
            for ($n=0;$n<100&&!file_exists($dir.'/start');$n++) usleep(10000);
            exit($worker->handle($join,$guest['token'])['interest']===1?0:2);
        }
        $pids[]=$pid;
    }
    touch($dir.'/start');
    foreach ($pids as $pid) {
        check(pcntl_waitpid($pid,$status)===$pid&&pcntl_wifexited($status)&&pcntl_wexitstatus($status)===0);
    }
} else {
    $board->handle($join,$guest['token']);
    $connection=openLive($dir,false);
    (new Board($connection,new Accounts($connection,$key,80,$sender)))->handle($join,$guest['token']);
}
check(count($board->handle($members,'')['participants'])===1);
check($board->handle($read,$guest['token'])===$where);
$report=['op'=>'report','id'=>$id,'reason'=>'Другое','profileId'=>$guestId];
$receipt=$board->handle($report,$guest['token']);
check($receipt['hidden']===true);
check($board->handle($detail,$second['token'])['hidden']&&!$board->handle($detail,$other['token'])['hidden']);
check($board->handle($detail,'')['interest']===1);
$restore=['op'=>'restoreHidden','profileId'=>$guestId];
denied(409,fn()=>$board->handle($restore,$other['token']));
denied(401,fn()=>$board->handle($restore,''));
check($board->handle(['id'=>$id]+$restore,$second['token'])===['restored'=>1]);
check(!$board->handle($detail,$guest['token'])['hidden']&&$board->handle($report,$guest['token'])['id']===$receipt['id']);
check($board->handle($restore,$guest['token'])===['restored'=>1]&&$board->handle($restore,$guest['token'])===['restored'=>0]);

// Стабильная пагинация при удалении строки на предыдущей странице.
for ($i=0;$i<34;$i++) {
    $who='test-'.$i;
    $token=hash('sha256',$who);
    $digest=hash_hmac('sha256','session'.chr(0).$token,$key);
    $db->prepare('INSERT INTO tvs_email_users VALUES(?,?,?,?)')->execute([$who,$who,'Тест','😀']);
    $db->prepare('INSERT INTO tvs_email_sessions VALUES(?,?,?)')->execute([$digest,$who,time()+3600]);
    $db->prepare('INSERT INTO tvs_age_access(user_id,confirmed_at) VALUES(?,?)')->execute([$who,time()]);
    $board->handle(['profileId'=>$who]+$join,$token);
}
$withSelf=$board->handle($members,$token);
check(count($withSelf['participants'])===30&&$withSelf['participants'][0]['mine']);
$selfNext=$board->handle(['cursor'=>$withSelf['next']]+$members,$token);
check(count($selfNext['participants'])===5&&!in_array(true,array_column($selfNext['participants'],'mine'),true));
$first=$board->handle($members,'');
check($first['interest']===35&&count($first['participants'])===30&&$first['next']===30);
$board->handle($leave,$guest['token']);
$last=$board->handle(['cursor'=>$first['next']]+$members,'');
check($last['interest']===34&&count($last['participants'])===5&&$last['next']===null);
check(array_column(array_merge($first['participants'],$last['participants']),'publicId')===
    array_map(fn($position)=>'row-'.$position,range(1,35)));
$board->handle(['op'=>'stop','id'=>$id,'profileId'=>$hostId],$host['token']);
denied(404,fn()=>$board->handle($members,''));
denied(404,fn()=>$board->handle($ownerRead,$host['token']));
denied(404,fn()=>$board->handle(['profileId'=>$who]+$read,$token));
denied(404,fn()=>$board->handle($join,$guest['token']));
denied(400,fn()=>$public($last['participants'][0]['publicId']));
denied(404,fn()=>$public($accounts->publicId($who)));
// Ранее существовавший механизм удаления профиля очищает и новые связи.
$board->handle(['id'=>$m['id']]+$join,$second['token']);
$board->handle(['id'=>$m['id']]+$report,$second['token']);
check($board->handle(['id'=>$m['id']]+$members,'')['participants'][0]===$private);
denied(404,fn()=>$public($guestKey));
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$remove=$accounts->requestRemoval(['email'=>mailbox('member'),'profileId'=>$guestId],
    $second['token'],'192.0.2.10');
check($accounts->remove(['id'=>$remove['id'],'code'=>$box,'profileId'=>$guestId],$second['token'],$board)['removed']);
denied(404,fn()=>$public($guestKey));
check($board->handle(['id'=>$m['id']]+$members,'')['interest']===0);
foreach (['tvs_board_participants','tvs_board_hidden','tvs_board_reactions','tvs_board_join_days'] as $table) {
    $q=$db->prepare("SELECT COUNT(*) FROM $table WHERE member_id=?");
    $q->execute([$guestId]);
    check((int)$q->fetchColumn()===0);
}
check(!$db->query('PRAGMA foreign_key_check')->fetch());
echo "Участие, приватность, старые отклики, повторы и конкуренция, профили, пагинация, категории и возврат из скрытых проверены\n";
