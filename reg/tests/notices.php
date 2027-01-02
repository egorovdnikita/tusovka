<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Уведомления, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function denied(int $status,Closure $fn):void {
    try { $fn(); } catch (ApiError $e) {
        if ($e->getCode()===$status) return;
        throw $e;
    }
    throw new RuntimeException('Ожидался отказ, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('proc_open')&&is_string($root)&&
    str_starts_with(basename($root),'tusovka-live.'));
$dir=$root.'/notices';
check(mkdir($dir,0700));
$db=openLive($dir);
$key=str_repeat('test-only',4);
$box='';
$sender=static function($address,$code)use(&$box){$box=$code;};
$accounts=new Accounts($db,$key,80,$sender);
$login=static function(string $name)use($accounts,$db,&$box):array {
    $db->exec('UPDATE tvs_email_sends SET sent=sent-61');
    $id=$accounts->start(['email'=>mailbox($name)],'192.0.2.4')['id'];
    $result=$accounts->verify(['id'=>$id,'code'=>$box,'name'=>'Тест','school'=>'svfu','emoji'=>'👋',
        'adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
    return ['id'=>$result['user']['id'],'token'=>$result['token']];
};
$host=$login('host');
$member=$login('member');
$other=$login('second');
$outsider=$login('outsider');
$legacy=new Board($db,$accounts);
$connected=new Accounts($db,$key,80,$sender,contactsEnabled:true);
$paused=new Board($db,$connected,WebPush::forRequest($dir,$key,false));
$board=new Board($db,$connected,meetingNotifications:true);
$save=['op'=>'save','draftId'=>'06599fbf-983b-4914-abce-562249fc62aa','title'=>'Встреча','place'=>'Парк',
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'community'=>'svfu','listed'=>true,'profileId'=>$host['id']];
$id=$legacy->handle($save,$host['token'])['id'];
denied(503,fn()=>$legacy->handle(['op'=>'notices','profileId'=>$host['id']],$host['token']));
// Встреча из прежней редакции. Перед новым действием пользователи принимают текущую.
foreach ([$host,$member,$other,$outsider] as $person) {
    $connected->confirmAge($person['token'],['profileId'=>$person['id'],'adult'=>true,
        'agreement'=>$connected->agreementVersion(),'privacy'=>$connected->privacyVersion()]);
}
foreach ([33,34,35] as $edition) {
    $prior=file_get_contents(__DIR__.'/../../.data/reg/requisites-v'.$edition.'.html');
    check(preg_match('~<section id="privacy">.*?</section>~s',$prior,$match)===1);
    $priorHash=hash('sha256',$match[0]);
    check(preg_match('~<section id="agreement".*?</section>~s',$prior,$terms)===1);
    $termsHash=hash('sha256',$terms[0]);
    $setPolicy=$db->prepare('UPDATE tvs_age_access SET agreement_version=?,privacy_version=? WHERE user_id=?');
    $setPolicy->execute([$termsHash,'not-current',$host['id']]);
    check($connected->ageState($host['id'])==='required');
    $setPolicy->execute([$connected->agreementVersion(),$priorHash,$host['id']]);
    check($connected->ageState($host['id'])==='required');
    $setPolicy->execute([$termsHash,$priorHash,$host['id']]);
    check($connected->ageState($host['id'])==='confirmed'&&$connected->ageRecord($host['id'])['privacy_version']===$priorHash);
}
$when=static fn(int $offset)=>$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([time()+$offset,$id]);
$run=static fn(array $who,string $op='rendezvous',array $extra=[])=>$board->handle(
    $extra+['op'=>$op,'id'=>$id,'profileId'=>$who['id']],$who['token']);
$arrive=static fn(array $who,bool $here=true)=>$run($who,'arrival',['here'=>$here]);
$join=static fn(array $who,bool $on=true,bool $public=true)=>$run($who,'interest',['liked'=>$on,'participate'=>$public]);

$notices=static fn($who)=>$board->handle(['op'=>'notices','profileId'=>$who['id']],$who['token']);
$kinds=static fn($who)=>array_column($notices($who)['items'],'kind');
check(!$kinds($host)&&!$kinds($member));
denied(401,fn()=>$board->handle(['op'=>'notices','profileId'=>$host['id']],''));
denied(409,fn()=>$board->handle(['op'=>'notices','profileId'=>$host['id']],$member['token']));
$join($member);
check($kinds($host)===['joined']&&!$kinds($outsider));
$when(600);
check($kinds($member)===['soon']);
$arrive($host);
check($kinds($member)===['here','soon']);
check(!preg_match('/"(|contact|name|number|member_id|owner_id|arrived|room|place)":/',json_encode($notices($member))));
$seen=$notices($member)['through'];
// Старый клиент при выключенной функции не создаёт даже первую отметку.
$oldClient=static fn($op)=>$paused->handle(['op'=>$op,'profileId'=>$member['id']]+
    ($op==='readNotices'?['through'=>$seen]:[]),$member['token']);
foreach (['notices','readNotices','subscribe'] as $op) denied(503,fn()=>$oldClient($op));
check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_notice_views'")->fetchColumn());
$oldClient('unsubscribe');
$read=static fn($when)=>$board->handle(['op'=>'readNotices','profileId'=>$member['id'],'through'=>$when],$member['token']);
$read($seen-1);
denied(503,fn()=>$oldClient('readNotices'));
check($notices($member)['seen']===$seen-1);
$read($seen);$read($seen-1);
check($notices($member)['seen']===$seen);
denied(400,fn()=>$read($seen+300));
$join($member,false);
check(!$kinds($member));
$join($member);
// Доступ к личному опросу не требует включения уведомлений.
$profile=new Board($db,$connected);
$pending=static fn($who)=>$profile->handle(['op'=>'pendingFeedback','profileId'=>$who['id']],$who['token']);
denied(401,fn()=>$profile->handle(['op'=>'pendingFeedback','profileId'=>$host['id']],''));
denied(409,fn()=>$profile->handle(['op'=>'pendingFeedback','profileId'=>$host['id']],$member['token']));
denied(503,fn()=>$profile->handle(['op'=>'notices','profileId'=>$host['id']],$host['token']));
check(!$pending($host)&&!$pending($member));
$when(-1800);
check($kinds($member)===['feedback']&&$kinds($host)===['feedback']&&!$kinds($outsider));
check(!$pending($outsider)&&$pending($host)[0]['mine']&&!$pending($member)[0]['mine']);
check(array_keys($pending($member)[0])===['id','title','mine','until']);
$profile->handle(['op'=>'feedback','profileId'=>$host['id'],'id'=>$id,'outcome'=>'met','again'=>true],$host['token']);
check(!$pending($host)&&count($pending($member))===1);
$run($host,'feedback',['outcome'=>'met','again'=>true]);
check(!$kinds($host)&&$kinds($member)===['feedback']);
$when(-88200);
check(!$pending($member));
$when(-90000);
check(!$kinds($host));
$when(720);
$run($host,'stop');
check(!$pending($member)&&!$pending($host));
check($kinds($member)===['cancelled']&&$notices($member)['items'][0]['title']==='');
check(!$kinds($host));
$delivery=WebPush::forRequest($dir,$key,true);
if ($delivery) {
    $off=new Board($db,new Accounts($db,$key,80,$sender,contactsEnabled:true),$delivery,meetingNotifications:true);
    check($off->handle(['op'=>'notices','profileId'=>$host['id']],$host['token'])['push']===null);
    denied(503,fn()=>$off->handle(['op'=>'subscribe','profileId'=>$host['id'],'endpoint'=>'','consent'=>Accounts::CONTACTS],$host['token']));
}
check(WebPush::host('https://fcm.googleapis.com/fcm/send/fixture-only-subscription')==='fcm.googleapis.com');
foreach (['http://example.com','https://example.com/endpoint','https://fcm.googleapis.com/other/fake-subscription',null] as $url)
    denied(400,fn()=>WebPush::host($url));
echo "Уведомления, доступ после отказа, отмена, личный опрос, отключённый push и разрешённые службы проверены\n";
