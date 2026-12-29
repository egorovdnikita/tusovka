<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Встреча на месте, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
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
$dir=$root.'/rendezvous';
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
$public=static function()use($id,$board,$host):void {
    foreach (['',$host['token']] as $token) {
        foreach ([['op'=>'list'],['op'=>'get','id'=>$id],['op'=>'participants','id'=>$id]] as $params) {
            $payload=json_encode($board->handle($params,$token),JSON_THROW_ON_ERROR);
            check(!preg_match('/"(sign|arrived|hostHere|othersHere|outcome|again|submitted|feedback|arrivals)":/',$payload));
        }
    }
};

denied(404,fn()=>$run($host));
denied(404,fn()=>$arrive($host));
$when(900);
$read=['op'=>'rendezvous','id'=>$id,'profileId'=>$host['id']];
denied(403,fn()=>$legacy->handle($read,$host['token']));
denied(401,fn()=>$board->handle($read,''));
denied(409,fn()=>$board->handle($read,$other['token']));
denied(400,fn()=>$run($host,'rendezvous',['participant'=>$other['id']]));
denied(400,fn()=>$run($host,'arrival',['here'=>1]));
denied(400,fn()=>$run($host,'arrival',['here'=>true,'lat'=>1]));
denied(403,fn()=>$run($outsider));
denied(403,fn()=>$arrive($outsider));
$before=$run($host);
check(!$before['hostHere']&&!$before['arrived']&&$before['othersHere']===0&&
    preg_match('/^[0-9a-f]{6}$/D',$before['sign'])&&$before['expires']>time()*1000);
check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_board_arrivals'")->fetchColumn());
check($arrive($host)['hostHere']);
check($arrive($host)['arrived']);
$join($member,true,false);
denied(403,fn()=>$run($member));
denied(403,fn()=>$arrive($member));
$join($member);
$join($other);
$first=$run($member);
check($first['hostHere']&&!$first['arrived']&&$first['sign']===$before['sign']);
check(array_keys($first)===['arrived','hostHere','othersHere','sign','expires']);
check($arrive($member)['othersHere']===0&&$arrive($other)['othersHere']===1);
check($run($host)['othersHere']===2);
$public();
check(!$arrive($host,false)['hostHere']&&!$run($member)['hostHere']);
check(!$arrive($member,false)['arrived']&&$run($other)['othersHere']===0);
$arrive($member);
$join($member,false);
denied(403,fn()=>$run($member));
check($run($host)['othersHere']===1);
$join($member);
check(!$run($member)['arrived']);
$arrive($member);
$run($other,'report',['reason'=>'Другое']);
denied(403,fn()=>$run($other));
check($run($host)['othersHere']===1);
$run($other,'restoreHidden');
check($run($other)['othersHere']===1);
// Участник, которому организатор закрыл доступ, не узнаёт о его приходе.
$db->exec('CREATE TABLE IF NOT EXISTS tvs_contact_blocks(owner_id TEXT,member_id TEXT,blocked INTEGER,PRIMARY KEY(owner_id,member_id))');
$db->prepare('INSERT INTO tvs_contact_blocks(owner_id,member_id,blocked) VALUES(?,?,?)')->execute([$host['id'],$other['id'],time()]);
denied(403,fn()=>$run($other));
denied(403,fn()=>$arrive($other));
check($run($host)['othersHere']===1&&$run($member)['othersHere']===0);
$when(-1780);
check($run($host)['sign']===$first['sign']);
denied(404,fn()=>$survey($member));
$when(-1800);
denied(404,fn()=>$run($member));
denied(404,fn()=>$arrive($host));
denied(403,fn()=>$survey($outsider));
denied(400,fn()=>$survey($host,'noHost'));
denied(400,fn()=>$survey($member,'rating'));
denied(400,fn()=>$run($member,'feedback',['outcome'=>'met','again'=>'yes']));
denied(400,fn()=>$run($member,'feedback',['outcome'=>'met','again'=>false,'rating'=>3]));
check($survey($member,'missed',false)===['saved'=>true]);
check((int)$db->query('SELECT COUNT(*) FROM tvs_board_arrivals')->fetchColumn()===0);
check($survey($member,'missed',false)===['saved'=>true]);
denied(409,fn()=>$survey($member));
check($survey($host,'absent')===['saved'=>true]);
check($survey($other,'noHost',false)===['saved'=>true]);
check((int)$db->query('SELECT COUNT(*) FROM tvs_board_feedback')->fetchColumn()===3);
$when(-88200);
denied(404,fn()=>$survey($member,'missed',false));
$when(60);
$arrive($host);
$public();
$run($host,'stop');
denied(404,fn()=>$run($host));
denied(404,fn()=>$arrive($member));
denied(404,fn()=>$survey($member));
check((int)$db->query('SELECT COUNT(*) FROM tvs_board_arrivals')->fetchColumn()===0);
$db->prepare('DELETE FROM tvs_email_users WHERE id=?')->execute([$member['id']]);
check((int)$db->query('SELECT COUNT(*) FROM tvs_board_feedback')->fetchColumn()===2);
check($db->query('PRAGMA foreign_key_check')->fetch()===false);
echo "Знак, присутствие участников, отзыв доступа и личный опрос проверены.\n";
