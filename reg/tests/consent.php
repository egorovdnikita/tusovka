<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if(PHP_SAPI!=='cli'||function_exists('mail'))exit(20);
function ensure(bool $ok):void {
    if(!$ok)throw new RuntimeException('Проверка регистрации не пройдена');
}
function needConsent(Closure $action):void {
    try {$action();} catch(ApiError $e){
        ensure($e->getCode()===422&&$e->getMessage()==='consent');
        return;
    }
    throw new RuntimeException('Удалось создать профиль без подтверждения документов');
}
$page=str_replace(['__NAME__','__EMAIL__','__INN__'],['Автор Примера','owner@example.com',str_repeat('0',12)],
    file_get_contents(__DIR__.'/../../.data/reg/requisites.html'));
ensure(Accounts::documentsMatch($page));
$launch=str_replace(['__NAME__','__EMAIL__','__INN__'],['Автор Примера','owner@example.com',str_repeat('0',12)],
    file_get_contents(__DIR__.'/../../.data/reg/requisites-contacts.html'));
ensure(!Accounts::documentsMatch($page,true)&&!Accounts::documentsMatch($launch));
ensure(Accounts::documentsMatch($launch,true)&&!Accounts::documentsMatch(str_replace('Telegram','другая служба',$launch),true));
ensure(Accounts::documentsMatch(str_replace("\n","\r\n",$page)));
ensure(!Accounts::documentsMatch(str_replace('После нажатия «Я бы пошёл»','Ошибочная редакция',$page)));
ensure(!Accounts::documentsMatch(str_replace('id="privacy"','id="old"',$page)));
ensure(!Accounts::documentsMatch($page.'<section id="privacy"></section>'));
ensure(!Accounts::documentsMatch(str_replace('идентификатор выбранной ленты','иная формулировка',$page)));
ensure(!Accounts::documentsMatch(str_replace('id="avatar"','id="old"',$page)));
ensure(!Accounts::documentsMatch(str_replace('id="avatar"','id="avatar" data-revision="old"',$page)));
ensure(!Accounts::documentsMatch($page.'<section id="avatar"></section>'));
ensure(!Accounts::documentsMatch(str_replace('Пользовательское соглашение','Другая редакция',$page)));
ensure(!Accounts::documentsMatch(str_replace('Политика конфиденциальности','Устаревшая редакция',$page)));
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
$db->exec(file_get_contents(__DIR__.'/../php/profile.sql'));
$db->exec(file_get_contents(__DIR__.'/../php/schema.sql'));
$code='';
$a=new Accounts($db,str_repeat('test-only',4),20,static function($addr,$value)use(&$code){$code=$value;});
$start=static function($address)use($a,&$code){
    $c=$a->start(['email'=>mailbox($address)],'192.0.2.2');
    return ['id'=>$c['id'],'code'=>$code];
};
$both=['agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
$details=['name'=>'Тест','emoji'=>'🐱','school'=>'svfu'];
$invalid=[[],$both,['adult'=>'true']+$both,['adult'=>false]+$both,['agreement'=>Accounts::AGREEMENT],['privacy'=>Accounts::PRIVACY],
    ['privacy'=>false]+$both,['agreement'=>'old']+$both,['privacy'=>true]+$both,['agreement'=>[]]+$both];
foreach($both as $hash)ensure(preg_match('/^[a-f0-9]{64}$/D',$hash)===1);
ensure($both['agreement']!==$both['privacy']);
$both['adult']=true;
ensure(preg_match('/^[a-f0-9]{64}$/D',Accounts::AVATAR)===1&&!in_array(Accounts::AVATAR,$both,true));
// Моделируем старую учётную запись и сессию без записи о согласии.
$legacy=$start('existing');
$db->exec("INSERT INTO tvs_email_users SELECT email_hash,'existing','Автор','🐙' FROM tvs_email_challenges");
$s=$a->verify($legacy,'');
ensure(!$s['created']&&$s['user']['id']==='existing'&&$s['user']['school']===null);
ensure(!$db->query("SELECT 1 FROM sqlite_master WHERE name='tvs_profile_schools'")->fetchColumn());
function needSchool(int $status,Closure $action):void {
    try {$action();} catch(ApiError $e){
        ensure($e->getCode()===$status&&$e->getMessage()==='school');
        return;
    }
    throw new RuntimeException('Пропущена проверка учебного заведения');
}
$first=$start('direct')+$details;
foreach($invalid as $bad)needConsent(fn()=>$a->verify($first+$bad,''));
$missing=array_diff_key($first,['school'=>true]);
needSchool(400,fn()=>$a->verify($missing+$both,''));
foreach ([null,'','all','center','SVFU',' svfu','absent',1,true,['svfu']] as $unknown)
    needSchool(400,fn()=>$a->verify(['school'=>$unknown]+$first+$both,''));
ensure((int)$db->query('SELECT count(*) FROM tvs_email_users')->fetchColumn()===1);
$before=time();
$picture='data:image/jpeg;base64,'.base64_encode(file_get_contents(__DIR__.'/profile-test.jpg'));
$upload=['syncPhoto'=>true,'photoRevision'=>0,'profilePhoto'=>$picture,'photoPrivacy'=>Accounts::PRIVACY];
foreach ([false,true,null,'',Accounts::PRIVACY,Accounts::AGREEMENT,[]] as $bad)
    needConsent(fn()=>$a->verify($first+$both+$upload+['avatarConsent'=>$bad],''));
ensure((int)$db->query('SELECT count(*) FROM tvs_email_users')->fetchColumn()===1);
$one=$a->verify($first+$both+$upload,'');
ensure($one['user']['photo']===$picture&&$one['user']['photoAcceptedAt']>0);
ensure(empty($one['user']['publicPhoto'])&&!isset($one['user']['avatarConsent']));
ensure($one['created']&&$one['user']['name']==='Тест');
$pending=$a->verify($start('later'),'');
ensure(!$pending['created']&&!$pending['user']);
foreach($invalid as $bad)needConsent(fn()=>$a->profile($pending['token'],$details+$bad));
needSchool(400,fn()=>$a->profile($pending['token'],['name'=>'Тест']+$both));
needSchool(400,fn()=>$a->profile($pending['token'],['school'=>'all']+$details+$both));
ensure(!$a->current($pending['token'])['user']);
$two=$a->profile($pending['token'],$details+$both+$upload+['avatarConsent'=>Accounts::AVATAR]);
ensure($two['user']['id']!==$one['user']['id']);
ensure($two['user']['school']==='svfu'&&$one['user']['school']==='svfu');
ensure($a->current($s['token'])['user']===$s['user']);
ensure($two['user']['publicPhoto']===true&&$two['user']['avatarConsent']===Accounts::AVATAR);
ensure($two['user']['avatarAcceptedAt']>=$before&&$two['user']['avatarAcceptedAt']<=time());
ensure(empty($a->current($one['token'])['user']['publicPhoto']));
// Сужение видимости не отменяет ранее разрешённый аватар и не открывает личное фото.
$priorPage=file_get_contents(__DIR__.'/../../.data/reg/requisites-v12.html');
ensure(preg_match('~<section id="avatar">.*?</section>~s',$priorPage,$section)===1);
$priorAvatar=hash('sha256',$section[0]);
ensure($priorAvatar!==Accounts::AVATAR);
$db->prepare('UPDATE tvs_avatar_consents SET avatar_version=? WHERE user_id=?')->execute([$priorAvatar,$two['user']['id']]);
ensure($a->current($two['token'])['user']['avatarConsent']===$priorAvatar);
ensure(empty($a->current($one['token'])['user']['publicPhoto']));
// Первый выход в ленту после кода и «Знакомства». Обложка и аватар независимы.
$board=new Board($db,$a);
$draft=['op'=>'save','draftId'=>'224196fd-023b-453c-ac54-502b29194dfa','listed'=>true,
    'title'=>'Кто в парк?','place'=>'У входа','community'=>'svfu','district'=>null,
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000)];
$thumbnail=base64_encode(str_repeat('rgb',96*96));
$author=$a->current($two['token'])['user'];
ensure($author['photo']===$picture&&$author['syncedPhoto']&&$author['publicPhoto']);
$post=$board->handle($draft+['profileId'=>$author['id'],'avatar'=>$thumbnail,
    'avatarRevision'=>$author['photoRevision']],$two['token']);
$guest=$board->handle(['op'=>'list'],'');
ensure(count($guest)===1&&$guest[0]['id']===$post['id']&&!$guest[0]['mine']);
ensure(!$guest[0]['hasAvatar']&&!$guest[0]['photo']&&$guest[0]['author']['emoji']===$author['emoji']);
ensure(!isset($guest[0]['author']['publicId'])&&$guest[0]['author']['name']==='Организатор');
try { $board->handle(['op'=>'avatar','id'=>$post['id']],''); ensure(false); }
catch(ApiError $e){ensure($e->getCode()===404);}
ensure(!str_contains(json_encode($guest,JSON_UNESCAPED_SLASHES),$picture));
$privatePost=$board->handle($draft+['profileId'=>$one['user']['id']],$one['token']);
ensure(!$privatePost['hasAvatar']&&!$privatePost['photo']);
echo "Гость видит встречу без аватара и ссылки на автора\n";
foreach (['1️⃣','#️⃣','*️⃣','🇷🇺','👍🏽','👩‍💻','👨‍👩‍👧‍👦'] as $face) {
    $saved=confirmedEdit($a,$db,$two,mailbox('later'),['emoji'=>$face]+$details,$code);
    ensure($saved['user']['emoji']===$face);
    ensure($saved['user']['publicPhoto']===true&&$saved['user']['photoRevision']===1);
}
foreach (['abc','1','😊😊'] as $face) {
    try {confirmedEdit($a,$db,$two,mailbox('later'),['emoji'=>$face]+$details,$code);ensure(false);}
    catch(ApiError $e){ensure($e->getMessage()==='emoji');}
}
$records=$db->query('SELECT * FROM tvs_registration_consents')->fetchAll(PDO::FETCH_ASSOC);
ensure(count($records)===2);
foreach($records as $row){
    ensure(in_array($row['user_id'],[$one['user']['id'],$two['user']['id']],true));
    ensure($row['privacy_version']===Accounts::PRIVACY&&$row['agreement_version']===Accounts::AGREEMENT);
    ensure($row['accepted_at']>=$before&&$row['accepted_at']<=time());
}
$legacyDraft=$draft+['profileId'=>'existing'];
ensure($s['user']['ageStatus']==='required');
try { $board->handle($legacyDraft,$s['token']); throw new RuntimeException(); }
catch(ApiError $e){ensure($e->getMessage()==='adultRequired');}
$confirm=['op'=>'confirmAge','profileId'=>'existing'];
foreach([null,0,'1',false,[],1] as $bad)needConsent(fn()=>$a->confirmAge($s['token'],['adult'=>$bad]+$confirm+$both));
needConsent(fn()=>$a->confirmAge($s['token'],$confirm));
needConsent(fn()=>$a->confirmAge($s['token'],['agreement'=>'old']+$confirm+$both));
needConsent(fn()=>$a->confirmAge($s['token'],['privacy'=>'old']+$confirm+$both));
ensure(!$a->ageRecord('existing'));
foreach (['interest','directions','arrival','rendezvous'] as $op) {
    try { $board->handle(['op'=>$op,'liked'=>true,'participate'=>true,'profileId'=>'existing','id'=>$privatePost['id']],$s['token']); throw new RuntimeException(); }
    catch(ApiError $e){ensure($e->getMessage()==='adultRequired');}
}
ensure(dispatch($a,$board,'/board.php',$confirm+$both,$s['token'],'192.0.2.4')['confirmed']);
ensure(!isset($a->current($s['token'])['user']['ageStatus']));
$age=$a->ageRecord('existing');
ensure($age['agreement_version']===Accounts::AGREEMENT&&$age['privacy_version']===Accounts::PRIVACY);
ensure($age['confirmed_at']>=$before&&$age['confirmed_at']<=time());
ensure($a->confirmAge($s['token'],$confirm+$both)['confirmed']&&$a->ageRecord('existing')===$age);
needSchool(409,fn()=>$board->handle($legacyDraft,$s['token']));
ensure($board->handle(['op'=>'export','profileId'=>'existing'],$s['token'])['profile']['school']===null);
$updated=confirmedEdit($a,$db,$s,mailbox('existing'),['name'=>'Обновлённый профиль']+$details,$code);
ensure($updated['user']['school']==='svfu'&&$updated['user']['id']==='existing');
ensure($board->handle($legacyDraft,$s['token'])['community']==='svfu');
$db->exec('UPDATE tvs_email_sends SET sent=sent-61');
$again=$a->verify($start('direct'),'');
ensure(!$again['created']&&$again['user']['id']===$one['user']['id']);
ensure($records===$db->query('SELECT * FROM tvs_registration_consents')->fetchAll(PDO::FETCH_ASSOC));
ensure((int)$db->query('PRAGMA user_version')->fetchColumn()===1);
$db->exec("CREATE TRIGGER fail_record BEFORE INSERT ON tvs_registration_consents BEGIN SELECT RAISE(ABORT,'fixture'); END");
$failed=$start('rollback')+$details+$both;
try{$a->verify($failed,'');throw new RuntimeException('Ожидался откат');}catch(PDOException $e){ensure(str_contains($e->getMessage(),'fixture'));}
ensure((int)$db->query('SELECT count(*) FROM tvs_email_users')->fetchColumn()===3);
ensure((int)$db->query('SELECT count(*) FROM tvs_profile_schools')->fetchColumn()===3);
$db->exec('DROP TRIGGER fail_record');
$next=new Accounts($db,str_repeat('test-only',4),20,static function($addr,$value)use(&$code){$code=$value;},'',true);
$nextChallenge=$start('edition-8');
ensure($next->ownerSession('',[],null)['contactsEnabled']===true&&!isset($a->ownerSession('',[],null)['contactsEnabled']));
needConsent(fn()=>$next->verify($nextChallenge+$details+$both,''));
ensure(preg_match('~<section id="privacy">.*?</section>~s',file_get_contents(__DIR__.'/../../.data/reg/requisites-v10.html'),$oldPrivacy)===1);
$previousVersion=['agreement'=>$next->agreementVersion(),'privacy'=>hash('sha256',$oldPrivacy[0])];
ensure($previousVersion['privacy']!==$next->privacyVersion());
needConsent(fn()=>$next->verify($nextChallenge+$details+$previousVersion,''));
$current=['adult'=>true,'agreement'=>$next->agreementVersion(),'privacy'=>$next->privacyVersion()];
$new=$next->verify($nextChallenge+$details+$current,'');
ensure($new['created']&&$current['agreement']!==Accounts::AGREEMENT&&$current['privacy']!==Accounts::PRIVACY);
ensure($next->ownerSession($new['token'],[],null)['contacts']===['telegram'=>'','revision'=>null]);
ensure(!isset($next->ownerSession($new['token'],['checkBoard'=>true],null)['contacts']));
echo "Обе регистрации, отказ без отметок, версия, прежний профиль, повторный вход и откат проверены\n";
