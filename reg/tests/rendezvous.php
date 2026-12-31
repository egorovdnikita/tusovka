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
$board=new Board($db,$connected);
$save=['op'=>'save','draftId'=>'06599fbf-983b-4914-abce-562249fc62aa','title'=>'Встреча','place'=>'Парк',
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'community'=>'svfu','listed'=>true,'profileId'=>$host['id']];
$id=$legacy->handle($save,$host['token'])['id'];
// Встреча из прежней редакции. Перед новым действием пользователи принимают текущую.
foreach ([$host,$member,$other,$outsider] as $person) {
    $connected->confirmAge($person['token'],['profileId'=>$person['id'],'adult'=>true,
        'agreement'=>$connected->agreementVersion(),'privacy'=>$connected->privacyVersion()]);
}
$when=static fn(int $offset)=>$db->prepare('UPDATE tvs_board_meetings SET starts=? WHERE id=?')->execute([time()+$offset,$id]);
$run=static fn(array $who,string $op='rendezvous',array $extra=[])=>$board->handle(
    $extra+['op'=>$op,'id'=>$id,'profileId'=>$who['id']],$who['token']);
$arrive=static fn(array $who,bool $here=true)=>$run($who,'arrival',['here'=>$here]);
$join=static fn(array $who,bool $on=true,bool $public=true)=>$run($who,'interest',['liked'=>$on,'participate'=>$public]);
$public=static function()use($id,$board,$host):void {
    foreach (['',$host['token']] as $token) {
        foreach ([['op'=>'list'],['op'=>'get','id'=>$id],['op'=>'participants','id'=>$id]] as $params) {
            $payload=json_encode($board->handle($params,$token),JSON_THROW_ON_ERROR);
            check(!preg_match('/"(sign|arrived|hostHere|othersHere|outcome|again|submitted|feedback|arrivals)":/',$payload));
        }
    }
};

$early=$run($host);
check(!$early['arrived']&&!$early['hostHere']);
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
check($early['sign']===$before['sign']);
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
denied(403,fn()=>$run($other));
denied(403,fn()=>$arrive($other));
check($run($host)['othersHere']===1);
$reported=$board->handle(['op'=>'get','id'=>$id],$other['token']);
check($reported['reported']&&!$reported['hidden']&&!isset($reported['author']['publicId']));
check(!$board->handle(['op'=>'get','id'=>$id],$member['token'])['reported']);
check(!$board->handle(['op'=>'get','id'=>$id],'')['reported']);
check(!$board->handle(['op'=>'participants','id'=>$id],$other['token'])['participants']);
$join($other,false);
check($board->handle(['op'=>'get','id'=>$id],$other['token'])['reported']);
$join($other);
denied(403,fn()=>$run($other));
// Участник, которому организатор закрыл доступ, не узнаёт о его приходе.
$db->exec('CREATE TABLE IF NOT EXISTS tvs_contact_blocks(owner_id TEXT,member_id TEXT,blocked INTEGER,PRIMARY KEY(owner_id,member_id))');
$db->prepare('INSERT INTO tvs_contact_blocks(owner_id,member_id,blocked) VALUES(?,?,?)')->execute([$host['id'],$other['id'],time()]);
denied(403,fn()=>$run($other));
denied(403,fn()=>$arrive($other));
check($run($host)['othersHere']===1&&$run($member)['othersHere']===0);
$when(-1780);
check($run($host)['sign']===$first['sign']);
$when(-1800);
denied(404,fn()=>$run($member));
denied(404,fn()=>$arrive($host));

// Даже старый клиент с действующим сеансом не может отправить ответ после встречи.
$oldRequest=static fn($who)=>$run($who,'feedback',['outcome'=>'met','again'=>true]);
denied(400,fn()=>$oldRequest($host));
denied(400,fn()=>$oldRequest($member));
check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_board_feedback'")->fetchColumn());

// Имитируем базу до отключения опроса. Старые записи доступны только в своей выгрузке.
$db->exec("CREATE TABLE tvs_board_feedback (
    meeting_id TEXT NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
    outcome TEXT NOT NULL CHECK(outcome IN ('met','missed','noHost','absent')),
    again INTEGER NOT NULL CHECK(again IN (0,1)), submitted INTEGER NOT NULL,
    PRIMARY KEY(meeting_id,member_id)
)");
$submitted=time();
$db->prepare('INSERT INTO tvs_board_feedback VALUES (?,?,?,?,?)')->execute([$id,$member['id'],'missed',0,$submitted]);
$expected=[['meeting_id'=>$id,'outcome'=>'missed','again'=>0,'submitted'=>$submitted]];
$export=static fn($who)=>$board->handle(['op'=>'export','profileId'=>$who['id']],$who['token'])['profile']['feedback'];
denied(400,fn()=>$oldRequest($member));
denied(400,fn()=>$oldRequest($host));
check($export($member)===$expected&&$export($host)===[]&&$export($outsider)===[]);

// Проверяем локальный снимок без подключения к облаку.
$copy=$dir.'/copy.sqlite';
(new ReflectionMethod(Backup::class,'snapshot'))->invoke(null,$dir,$copy,$key,time());
$snapshot=new PDO('sqlite:'.$copy);
check($snapshot->query('SELECT meeting_id,outcome,again,submitted FROM tvs_board_feedback')->fetchAll(PDO::FETCH_ASSOC)===$expected);
check(!$snapshot->query('SELECT 1 FROM tvs_board_arrivals')->fetchColumn());
$snapshot=null;
$when(60);
$arrive($host);
$public();
$run($host,'stop');
denied(404,fn()=>$run($host));
denied(404,fn()=>$arrive($member));
check($export($member)===$expected);
check((int)$db->query('SELECT COUNT(*) FROM tvs_board_arrivals')->fetchColumn()===0);
$db->prepare('DELETE FROM tvs_email_users WHERE id=?')->execute([$member['id']]);
check((int)$db->query('SELECT COUNT(*) FROM tvs_board_feedback')->fetchColumn()===0);
check($db->query('PRAGMA foreign_key_check')->fetch()===false);
echo "Знак, присутствие, отзыв доступа, отключение опроса и сохранность прежних ответов проверены.\n";
