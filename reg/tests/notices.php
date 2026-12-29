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
    $id=$accounts->start(['email'=>mailbox($name,'example.com')],'192.0.2.4')['id'];
    $result=$accounts->verify(['id'=>$id,'code'=>$box,'name'=>'Тест','school'=>'svfu','emoji'=>'👋',
        'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
    return ['id'=>$result['user']['id'],'token'=>$result['token']];
};
$host=$login('host');
$member=$login('member');
$other=$login('second');
$outsider=$login('outsider');
$legacy=new Board($db,$accounts);
$board=new Board($db,new Accounts($db,$key,80,$sender,contactsEnabled:true));
$save=['op'=>'save','draftId'=>'06599fbf-983b-4914-abce-562249fc62aa','title'=>'Встреча','place'=>'Парк',
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'community'=>'svfu','listed'=>true,'profileId'=>$host['id']];
$id=$legacy->handle($save,$host['token'])['id'];
$when=static fn(int $offset)=>$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([time()+$offset,$id]);
$run=static fn(array $who,string $op='rendezvous',array $extra=[])=>$board->handle(
    $extra+['op'=>$op,'id'=>$id,'profileId'=>$who['id']],$who['token']);
$arrive=static fn(array $who,bool $here=true)=>$run($who,'arrival',['here'=>$here]);
$join=static fn(array $who,bool $on=true,bool $public=true)=>$run($who,'interest',['liked'=>$on,'participate'=>$public]);
$survey=static fn(array $who,string $outcome='met',bool $again=true)=>$run($who,'feedback',['outcome'=>$outcome,'again'=>$again]);

$notices=static fn($who)=>$board->handle(['op'=>'notices','profileId'=>$who['id']],$who['token']);
$kinds=static fn($who)=>array_column($notices($who)['items'],'kind');
check(!$kinds($host)&&!$kinds($member));
denied(401,fn()=>$board->handle(['op'=>'notices','profileId'=>$host['id']],''));
denied(409,fn()=>$board->handle(['op'=>'notices','profileId'=>$host['id']],$member['token']));
denied(503,fn()=>$legacy->handle(['op'=>'notices','profileId'=>$host['id']],$host['token']));
$join($member);
check($kinds($host)===['joined']&&!$kinds($outsider));
$when(600);
check($kinds($member)===['soon']);
$arrive($host);
check($kinds($member)===['here','soon']);
check(!preg_match('/"(|contact|name|number|member_id|owner_id|arrived|room|place)":/',json_encode($notices($member))));
$seen=$notices($member)['through'];
$read=static fn($when)=>$board->handle(['op'=>'readNotices','profileId'=>$member['id'],'through'=>$when],$member['token']);
$read($seen);$read($seen-1);
check($notices($member)['seen']===$seen);
denied(400,fn()=>$read($seen+300));
$join($member,false);
check(!$kinds($member));
$join($member);
$when(-1810);
check($kinds($member)===['feedback']&&!$kinds($outsider));
$survey($member);
check(!$kinds($member));
check($kinds($host)===['feedback']);
$when(-90000);
check(!$kinds($host));
$when(720);
$run($host,'stop');
check($kinds($member)===['cancelled']&&$notices($member)['items'][0]['title']==='');
check(!$kinds($host));
$delivery=WebPush::forRequest($dir,$key,true);
if ($delivery) {
    $off=new Board($db,new Accounts($db,$key,80,$sender,contactsEnabled:true),$delivery);
    check($off->handle(['op'=>'notices','profileId'=>$host['id']],$host['token'])['push']===null);
    denied(503,fn()=>$off->handle(['op'=>'subscribe','profileId'=>$host['id'],'endpoint'=>'','consent'=>Accounts::CONTACTS],$host['token']));
}
check(WebPush::host('https://fcm.googleapis.com/fcm/send/fixture-only-subscription')==='fcm.googleapis.com');
foreach (['http://example.com','https://example.com/endpoint','https://fcm.googleapis.com/other/fake-subscription',null] as $url)
    denied(400,fn()=>WebPush::host($url));
echo "Уведомления, доступ после отказа, отмена, опрос, отключённый push и разрешённые службы проверены\n";
