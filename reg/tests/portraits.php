<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Фото, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,Closure $action):void {
    try { $action(); } catch (ApiError $e) {
        if ($e->getCode()===$status) return;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ '.$status);
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($root),'tusovka-live.'));
check(mkdir($root.'/portraits',0700));
$db=openLive($root.'/portraits');
$code='';
$accounts=new Accounts($db,str_repeat('fixture',8),80,static function($email,$value)use(&$code){$code=$value;},mailbox('mod'),true);
$board=new Board($db,$accounts);
$fields=['name'=>'Тест','emoji'=>'🎉','school'=>'svfu'];
$image='data:image/jpeg;base64,'.base64_encode(file_get_contents(__DIR__.'/profile-test.jpg'));
$upload=['portrait'=>$image,'portraitStamp'=>'','portraitPolicy'=>$accounts->privacyVersion()];
$identity=static function($name,$photo=[])use($db,$accounts,$fields,&$code):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
    $email=mailbox($name);
    $challenge=$accounts->start(['email'=>$email],'192.0.2.1');
    $pending=$accounts->verify(['id'=>$challenge['id'],'code'=>$code,'rememberEmail'=>$email],'');
    $data=$fields+$photo+['pendingId'=>$pending['pendingId'],'adult'=>true,'agreement'=>$accounts->agreementVersion(),'privacy'=>$accounts->privacyVersion()];
    return $accounts->profile($pending['token'],parseRequest('/auth-api/profile',json_encode($data,JSON_UNESCAPED_SLASHES)));
};
$host=$identity('host',$upload);
$member=$identity('member',$upload);
$mod=$identity('mod');
check(isset($host['user']['portraitStamp'],$member['user']['portrait']));
$read=fn($who,$op,$data=[])=>$board->handle(['op'=>$op]+$data,$who['token']??'');
$profile=fn($who)=>['profileId'=>$who['user']['id']];
$when=time()+32400+7200;
$draft=$profile($host)+['draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0',
    'title'=>'Встреча','place'=>'Парк','community'=>'svfu','district'=>null,'date'=>gmdate('Y-m-d',$when),
    'time'=>gmdate('H:i',$when),'listed'=>true,'publicSignature'=>true,'signature'=>['name'=>'Тест','emoji'=>'🎉','avatarColor'=>'','statusEmoji'=>'']];
$item=$read($host,'save',$draft);
$share=['draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0','portraitStamp'=>$host['user']['portraitStamp']]+$draft;
denied(409,fn()=>$read($host,'save',['portraitStamp'=>$member['user']['portraitStamp']]+$share));
$published=$read($host,'save',$share);
// Даже если в базе осталась привязка к открытому снимку из редакции 31,
// список и прямой запрос карточки не отдают его гостям и посторонним.
check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_public_portraits'")->fetchColumn());
$db->exec('CREATE TABLE tvs_public_portraits (
    meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_signatures(meeting_id) ON DELETE CASCADE,
    stamp TEXT NOT NULL REFERENCES tvs_portraits(stamp) ON DELETE CASCADE)');
$db->prepare('INSERT INTO tvs_public_portraits VALUES(?,?)')->execute([$published['id'],$share['portraitStamp']]);
$public=fn()=>$read([],'get',['id'=>$published['id']])['author'];
check(!isset($read($member,'get',['id'=>$published['id']])['author']['portrait']));
check(!isset($public()['portrait'])&&!isset($public()['portraitStamp'])&&!isset($public()['publicId']));
check(count($read([],'list'))===2);
check(!str_contains(json_encode($read([],'list')),'portrait'));
denied(409,fn()=>$read($member,'removeOwnPortrait',$profile($member)+['stamp'=>$share['portraitStamp']]));
denied(409,fn()=>$read($member,'removeOwnPortrait',$profile($host)+['stamp'=>$share['portraitStamp']]));

// Отдельный выбор действует только для конкретной встречи и текущего файла.
$permission=['publicAvatarConsent'=>'avatar-v1','portraitStamp'=>$share['portraitStamp']];
$withAvatar=['draftId'=>'3572fb80-cc3e-435e-956a-2ceff164bce0']+$permission+$draft;
foreach ([true,'avatar-v0',null] as $bad)
    denied(422,fn()=>$read($host,'save',['publicAvatarConsent'=>$bad]+$withAvatar));
denied(422,fn()=>$read($host,'save',['publicSignature'=>false]+$withAvatar));
denied(409,fn()=>$read($host,'save',['portraitStamp'=>$member['user']['portraitStamp']]+$withAvatar));
denied(409,fn()=>$read($host,'save',array_diff_key($withAvatar,['portraitStamp'=>true])));
check(count($read([],'list'))===2);
$open=$read($host,'save',$withAvatar);
$openId=['id'=>$open['id']];
check($open['avatarVisible']&&$read($host,'save',$withAvatar)['avatarVisible']);
foreach ([[],$member] as $visitor) {
    $one=$read($visitor,'get',$openId);
    $feed=array_column($read($visitor,'list'),null,'id');
    check($feed[$open['id']]===$one&&!isset($one['avatarVisible'])&&!isset($one['signatureVisible']));
    check($one['author']['portrait']===$host['user']['portrait']&&$one['author']['name']==='Тест');
    check(!array_intersect(['publicId','portraitStamp','telegramVerified','id','email'],array_keys($one['author'])));
    check(!isset($feed[$item['id']]['author']['portrait'])&&!isset($feed[$published['id']]['author']['portrait']));
}
$export=fn($who)=>$read($who,'export',$profile($who))['profile']['publicAvatars'];
$grants=$export($host);
check(count($grants)===1&&$grants[0]['meeting_id']===$open['id']&&$grants[0]['consent']==='avatar-v1');
check($grants[0]['created']>0&&!isset($grants[0]['stamp'])&&$export($member)===[]);

// Подмена версии и метки файла в старой базе не должна открыть даже собственный снимок.
$db->exec("UPDATE tvs_board_avatars SET consent='old'");
check(!isset($read([],'get',$openId)['author']['portrait']));
$db->prepare("UPDATE tvs_board_avatars SET consent='avatar-v1',stamp=?")->execute([$member['user']['portraitStamp']]);
check(!isset($read([],'get',$openId)['author']['portrait']));
$db->prepare('UPDATE tvs_board_avatars SET stamp=?')->execute([$share['portraitStamp']]);
check(isset($read([],'get',$openId)['author']['portrait']));

// У ранее опубликованной встречи нужно новое действие автора. Повтор save доступ не расширяет.
$grant=['id'=>$published['id']]+$profile($host)+$permission;
check(empty($read($host,'save',$permission+$share)['avatarVisible'])&&!isset($public()['portrait']));
denied(401,fn()=>$read([],'setPublicAvatar',$grant));
denied(409,fn()=>$read($member,'setPublicAvatar',$grant));
denied(404,fn()=>$read($member,'setPublicAvatar',$profile($member)+$grant));
denied(422,fn()=>$read($host,'setPublicAvatar',array_diff_key($grant,['publicAvatarConsent'=>true])));
denied(409,fn()=>$read($host,'setPublicAvatar',['portraitStamp'=>$member['user']['portraitStamp']]+$grant));
denied(400,fn()=>$read($host,'setPublicAvatar',['signature'=>true]+$grant));
$pause=$read($mod,'incidentAction',$profile($mod)+['action'=>'register','kind'=>'photos',
    'nonce'=>str_repeat('a',32),'freeze'=>true,'detected'=>time()]);
check(!isset($read([],'get',$openId)['author']['portrait']));
denied(503,fn()=>$read($host,'setPublicAvatar',$grant));
denied(503,fn()=>$read($host,'save',['draftId'=>'4572fb80-cc3e-435e-956a-2ceff164bce0']+$withAvatar));
$db->prepare('UPDATE tvs_incidents SET frozen=0 WHERE id=?')->execute([$pause['id']]);
check($read($host,'setPublicAvatar',$grant)===['avatarVisible'=>true]);
check($read($host,'setPublicAvatar',$grant)===['avatarVisible'=>true]);
check(count($export($host))===2&&isset($public()['portrait']));
check(!isset($read([],'get',['id'=>$item['id']])['author']['portrait']));

$unshare=$openId+$profile($host);
$read($host,'hideSignature',$unshare);
check($read([],'get',$openId)['author']===['name'=>'Организатор','emoji'=>'👤']);
check(count($export($host))===1&&empty($read($host,'save',$withAvatar)['avatarVisible']));
denied(409,fn()=>$read($host,'setPublicAvatar',$unshare+$permission));
$retry=['draftId'=>'5572fb80-cc3e-435e-956a-2ceff164bce0']+$draft;
$retryItem=$read($host,'save',$permission+$retry);
check($retryItem['avatarVisible']&&empty($read($host,'save',$retry)['avatarVisible']));
check(empty($read($host,'save',$permission+$retry)['avatarVisible']));
check(!isset($read([],'get',['id'=>$retryItem['id']])['author']['portrait']));
$read($host,'stop',['id'=>$retryItem['id']]+$profile($host));
denied(404,fn()=>$read($host,'setPublicAvatar',['id'=>$retryItem['id']]+$grant));

$stopping=$read($host,'save',['draftId'=>'6572fb80-cc3e-435e-956a-2ceff164bce0']+$withAvatar);
check(count($export($host))===2);
$read($host,'stop',['id'=>$stopping['id']]+$profile($host));
check(count($export($host))===1&&isset($public()['portrait']));
$id=['id'=>$item['id']];
$author=fn($who)=>$read($who,'get',$id)['author'];
check(!isset($author([])['portrait'])&&!isset($author($member)['portrait'])&&$author([])['name']==='Тест');
$join=fn($liked)=>$read($member,'interest',$id+$profile($member)+['liked'=>$liked,'participate'=>$liked]);
$join(true);
check(isset($author($member)['portrait'])&&!isset($author($member)['portraitStamp']));
$person=$read($host,'participants',$id)['participants'][0];
check(isset($person['portrait'])&&!isset($person['portraitStamp']));
check(!$read([],'participants',$id)['participants']);
$join(false);
check(!isset($author($member)['portrait'])&&!$read($member,'participants',$id)['participants']);
$join(true);
$read($host,'blockContacts',$id+$profile($host)+['member'=>$read($host,'participants',$id)['participants'][0]['blockId']]);
check(!isset($author($member)['portrait'])&&!$read($member,'participants',$id)['participants']);
$edit=function($data)use($accounts,$db,$host,$fields,&$code){return confirmedEdit($accounts,$db,$host,mailbox('host'),$fields+$data,$code);};
$stamp=$host['user']['portraitStamp'];
denied(409,fn()=>$edit($upload));
denied(400,fn()=>$edit(['portrait'=>'broken','portraitStamp'=>$stamp]+$upload));
denied(422,fn()=>$edit(['portraitPolicy'=>'old','portraitStamp'=>$stamp]+$upload));
check($accounts->current($host['token'])['user']['portraitStamp']===$stamp);
denied(403,fn()=>$read($member,'portraits',$profile($member)));
denied(403,fn()=>$read($member,'removePortrait',['stamp'=>$stamp]+$profile($member)));
check(count($read($mod,'portraits',$profile($mod))['items'])===2);
$updated=$edit(['portraitStamp'=>$stamp]+$upload)['user'];
check($updated['portraitStamp']!==$stamp);
denied(409,fn()=>$read($mod,'removePortrait',['stamp'=>$stamp]+$profile($mod)));
check(!isset($public()['portrait'])&&isset($author($host)['portrait'])&&$export($host)===[]);
denied(409,fn()=>$read($host,'setPublicAvatar',$grant));
check($read($host,'setPublicAvatar',['portraitStamp'=>$updated['portraitStamp']]+$grant)['avatarVisible']);
denied(409,fn()=>$read($host,'removeOwnPortrait',$profile($host)+['stamp'=>$stamp]));
check($read($host,'removeOwnPortrait',$profile($host)+['stamp'=>$updated['portraitStamp']])['removed']);
check(!isset($author($host)['portrait'])&&!isset($public()['portrait'])&&$export($host)===[]);
$remaining=$read($mod,'portraits',$profile($mod))['items'];
check(count($remaining)===1);
$read($mod,'removePortrait',$profile($mod)+['stamp'=>$remaining[0]['stamp']]);
check(!$read($mod,'portraits',$profile($mod))['items']&&$accounts->current($member['token'])['user']['name']==='Тест');
check((int)$db->query("SELECT count(*) FROM tvs_deletions WHERE category='Фото участника'")->fetchColumn()===3);
echo "Аватарка организатора, отдельный выбор, отзыв, изоляция гостей и удаление снимка проверены\n";
