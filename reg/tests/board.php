<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
function check(bool $ok): void { if (!$ok) throw new RuntimeException('Проверка не пройдена'); }
function deny(int $status,Closure $call):void {
    try { $call(); } catch(ApiError $e){check($e->getCode()===$status);return;}
    throw new RuntimeException('Ожидался отказ');
}
$base=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&str_starts_with(basename($base),'tusovka-live.')&&is_dir($base));
$db=openLive($base);
check((int)$db->query('PRAGMA secure_delete')->fetchColumn()===1);
check((int)$db->query('PRAGMA foreign_keys')->fetchColumn()===1);
check((int)$db->query('SELECT COUNT(*) FROM tvs_email_users')->fetchColumn()===0);
$box=[];$editCode='';
$a=new Accounts($db,str_repeat('fixture-only',4),1,static function($addr,$code)use(&$box,&$editCode){$box[]=$editCode=$code;});
$ip='192.0.2.1';
$email=['email'=>mailbox('person')];
deny(400,fn()=>$a->start(['email'=>'invalid'],$ip));
$challenge=$a->start($email,$ip);
$id=$challenge['id'];
check($challenge['expiresAt']===(int)$db->query('SELECT expires FROM tvs_email_challenges')->fetchColumn()*1000);
check(count($box)===1);
deny(429,fn()=>$a->start(['email'=>mailbox('second')],$ip));
deny(400,fn()=>$a->verify(['id'=>$id,'code'=>$box[0]==='000000'?'111111':'000000'],''));
$verify=['id'=>$id,'code'=>$box[0],'name'=>'Тест','emoji'=>'🐙','school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
$r=$a->verify($verify,'');
check($r['created'] && $a->current($r['token'])['user']['name']==='Тест');
deny(410,fn()=>$a->verify($verify,''));
$store=$db;
$b=new Board($store,$a);$token=$r['token'];
$now=time();
$draft=['op'=>'save','profileId'=>$r['user']['id'],'draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0','title'=>'Пробная встреча','place'=>'Площадь','community'=>'svfu','date'=>gmdate('Y-m-d',$now+36000),'time'=>gmdate('H:i',$now+36000),'listed'=>true];
check($b->handle(['op'=>'list'],'')===[]);
deny(401,fn()=>$b->handle($draft,''));
deny(401,fn()=>$b->handle($draft,str_repeat('a',64)));
deny(409,fn()=>$b->handle(['profileId'=>'other']+$draft,$token));
deny(400,fn()=>$b->handle(['listed'=>false]+$draft,$token));
deny(400,fn()=>$b->handle(['author'=>'other']+$draft,$token));
deny(400,fn()=>$b->handle(['date'=>'2001-01-01']+$draft,$token));
deny(400,fn()=>$b->handle(['pixels'=>'fake']+$draft,$token));
foreach (['all','svfu','unknown','',false,1,['auto']] as $bad)
    deny(409,fn()=>$b->handle(['district'=>$bad]+$draft,$token));
foreach (['center',null] as $district)
    deny(409,fn()=>$b->handle(['community'=>'auto','district'=>$district]+$draft,$token));
foreach (['all','unknown','agatu','center',null,false,['svfu']] as $bad)
    deny(409,fn()=>$b->handle(['community'=>$bad]+$draft,$token));
deny(409,fn()=>$b->handle(array_diff_key($draft,['community'=>true]),$token));
check($b->handle(['op'=>'list'],'')===[]);
// Только у сохранения встречи допускается вложенная пара чисел.
$pin=['lng'=>129.7234568,'lat'=>62.1234562];
$parse=fn($data)=>parseRequest('/board.php',json_encode($data,JSON_THROW_ON_ERROR));
foreach ([null,$pin] as $point) check($parse(['point'=>$point]+$draft)===['point'=>$point]+$draft);
foreach (['62,124',true,0,[],[62,124],['lat'=>62],['lng'=>124],['label'=>'адрес']+$pin,
    ['lat'=>null]+$pin,['lat'=>false]+$pin,['lng'=>'129.5']+$pin,['lat'=>[62]]+$pin,
    ['lat'=>62.2750001]+$pin,['lat'=>61.7699999]+$pin,['lng'=>129.3799999]+$pin,['lng'=>129.9700001]+$pin] as $bad) {
    deny(400,fn()=>$parse(['point'=>$bad]+$draft));
    deny(400,fn()=>$b->handle(['point'=>$bad]+$draft,$token));
}
deny(400,fn()=>parseRequest('/board.php','{"op":"save","point":{"lat":1e999,"lng":129.5}}'));
deny(400,fn()=>$b->handle(['point'=>['lng'=>NAN]+$pin]+$draft,$token));
deny(400,fn()=>parseRequest('/auth-api/profile',json_encode(['op'=>'save','point'=>$pin])));
deny(400,fn()=>$parse(['op'=>'get','point'=>$pin]));
deny(400,fn()=>$parse(['place'=>$pin]+$draft));
deny(400,fn()=>$b->handle(['point'=>$pin,'place'=>'  ']+$draft,$token));
// Те же примеры, что и у формы. Отказ должен происходить до записи встречи.
foreach(json_decode(file_get_contents(__DIR__.'/public-fields.json'),true,16,JSON_THROW_ON_ERROR) as $kind=>$samples){
    foreach ($samples as $text) {
        if ($kind==='ok') {
            $card=$b->handle(['title'=>$text,'place'=>$text]+$draft,$token);
            check($card['title']===$text&&$card['place']===$text);
            $db->prepare('DELETE FROM tvs_board_meetings WHERE id=?')->execute([$card['id']]);
            continue;
        }
        foreach (['title','place'] as $field) {
            try {$b->handle([$field=>$text]+$draft,$token);check(false);}
            catch (ApiError $e){check($e->getCode()===422&&$e->getMessage()===$kind);}
        }
    }
}
check($b->handle(['op'=>'list'],'')===[]);
$m=$b->handle($draft,$token);
$rewrite=$db->prepare('UPDATE tvs_board_meetings SET title=?, place=? WHERE id=?');
$rewrite->execute(['Встреча в кабинете 203','Улица, 1, комната 404',$m['id']]);
$masked=$b->handle(['op'=>'get','id'=>$m['id']],'');
check($masked['title']==='Встреча'&&$masked['place']==='Адрес скрыт'&&$masked['point']===null);
check($db->query('SELECT title FROM tvs_board_meetings')->fetchColumn()==='Встреча в кабинете 203');
$rewrite->execute([$draft['title'],$draft['place'],$m['id']]);
check($m['mine']&&!$m['photo']&&$m['author']['name']==='Тест');
check($m['district']===null&&$m===$b->handle($draft,$token));
check($m['hasDirections']===false&&$m===$b->handle(['entrance'=>' ','floor'=>'','room'=>"\t"]+$draft,$token));
check($b->handle(['op'=>'directions','id'=>$m['id'],'profileId'=>$r['user']['id']],$token)===
    ['entrance'=>'','floor'=>'','room'=>'']);
foreach (['entrance'=>12,'floor'=>12,'room'=>40] as $key=>$max) {
    foreach ([null,0,[],false,"1\n2","3\u{202e}4",str_repeat('Б',$max+1)] as $bad)
        deny(400,fn()=>$b->handle([$key=>$bad]+$draft,$token));
    check($b->handle([$key=>'0']+$draft,$token)===($m+['draftConflict'=>true]));
}
check($m['point']===null&&$m===$b->handle(['district'=>null,'point'=>null]+$draft,$token));
$exported=$b->handle(['op'=>'export','profileId'=>$r['user']['id']],$token)['meetings'][0];
check($exported['district']===null&&$exported['point']===null);
$id=$m['id'];
foreach ([['title'=>'Другое название'],['place'=>'Озеро'],['community'=>'agatu'],['district'=>'center'],['point'=>$pin],
    ['date'=>gmdate('Y-m-d',$now+2*86400)]] as $change) {
    $conflict=$b->handle($change+$draft,$token);
    check($conflict===($m+['draftConflict'=>true]));
}
check($b->handle($draft,$token)===$m);
$list=$b->handle(['op'=>'list'],'');check(count($list)===1&&!$list[0]['mine']);
check(!isset($list[0]['owner_id'],$list[0]['profileId']));
check($b->handle(['op'=>'get','id'=>$id],$token)['mine']);
deny(401,fn()=>$b->handle(['op'=>'interest','id'=>$id,'liked'=>true],''));
foreach([true,true,false] as $want){
  $like=$b->handle(['op'=>'interest','id'=>$id,'liked'=>$want,'profileId'=>$r['user']['id']],$token);
  check($like['liked']===$want&&$like['interest']===(int)$want);
}
check((int)$b->handle(['op'=>'report','id'=>$id,'reason'=>'Другое','profileId'=>$r['user']['id']],$token)['id']===1);
$p=base64_encode(str_repeat("a",256*256*3));$f=base64_encode(str_repeat("b",96*96*3));
$withCover=['draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0','pixels'=>$p,'avatar'=>$f]+$draft;
deny(400,fn()=>$b->handle($withCover,$token));
deny(400,fn()=>$b->handle(['coverConsent'=>Board::PUBLIC_RULES]+$withCover,$token));
$signature=['name'=>$m['author']['name'],'emoji'=>$m['author']['emoji'],'statusEmoji'=>'','avatarColor'=>''];
$approved=['draftId'=>$withCover['draftId'],'publicSignature'=>true,'signature'=>$signature]+$draft;
deny(409,fn()=>$b->handle(['signature'=>['name'=>'Подмена']+$signature]+$approved,$token));
$db->prepare('UPDATE tvs_email_users SET name=? WHERE id=?')->execute(['test@example.com',$draft['profileId']]);
$another=['draftId'=>'4572fb80-cc3e-435e-956a-2ceff164bce0','publicSignature'=>true,'signature'=>['name'=>'test@example.com']+$signature]+$draft;
deny(422,fn()=>$b->handle($another,$token));
$db->prepare('UPDATE tvs_email_users SET name=? WHERE id=?')->execute([$signature['name'],$draft['profileId']]);
$m2=$b->handle(parseRequest('/board.php',json_encode($approved)),$token);
check($b->handle($approved,$token)===$m2);
$records=$db->query('SELECT * FROM tvs_board_signatures')->fetchAll(PDO::FETCH_ASSOC);
check(count($records)===1&&$records[0]['meeting_id']===$m2['id']&&$records[0]['terms_version']===Board::PUBLIC_RULES);
check($b->handle(['op'=>'get','id'=>$m2['id']],'')['author']===['name'=>$signature['name'],'emoji'=>$signature['emoji']]);
deny(404,fn()=>$b->handle(['op'=>'cover','id'=>$m2['id']],''));
deny(404,fn()=>$b->handle(['op'=>'avatar','id'=>$m2['id']],''));
$store->exec('UPDATE tvs_board_meetings SET starts='.(time()-1770));
check(count($b->handle(['op'=>'list'],''))===2);
$store->exec('UPDATE tvs_board_meetings SET starts='.(time()-1800));
check(count($b->handle(['op'=>'list'],''))===0);
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_meetings')->fetchColumn()===2);
deny(404,fn()=>$b->handle(['op'=>'get','id'=>$id],$token));
// Район старого клиента остаётся в community даже после появления новой таблицы.
$legacy=['draftId'=>'3572fb80-cc3e-435e-956a-2ceff164bce0','community'=>'center']+$draft;
$oldId=$b->handle(['community'=>'svfu']+$legacy,$token)['id'];
$store->prepare("UPDATE tvs_board_meetings SET community='center' WHERE id=?")->execute([$oldId]);
$old=$b->handle($legacy,$token);
check($old['community']==='center'&&$old['district']===null);
check(!$store->query("SELECT 1 FROM sqlite_master WHERE name='tvs_board_districts'")->fetchColumn());
$communities=['all','svfu','agatu','aguikki','ypk','ymk','all','svfu'];
$districts=['auto','gagarin','gubin','october','industry','saysar','stroitel','center'];
$store->exec('CREATE TABLE tvs_board_districts (meeting_id TEXT PRIMARY KEY NOT NULL
    REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,district TEXT NOT NULL)');
foreach ($districts as $i=>$district) {
    $new=['draftId'=>sprintf('%08x-cc3e-435e-956a-2ceff164bce0',$i+1),'community'=>$communities[$i],
        'district'=>$district,'theme'=>'music']+$draft;
    deny(409,fn()=>$b->handle($new,$token));
    $past=$b->handle(['community'=>'svfu','district'=>null]+$new,$token)['id'];
    $store->prepare('UPDATE tvs_board_meetings SET community=? WHERE id=?')->execute([$communities[$i],$past]);
    $store->prepare('INSERT INTO tvs_board_districts VALUES (?,?)')->execute([$past,$district]);
    $saved=$b->handle(['op'=>'get','id'=>$past],$token);
    check($saved===$b->handle($new,$token));
    check($saved['community']===$communities[$i]&&$saved['district']===$district&&$saved['theme']==='music');
    check($b->handle(['op'=>'get','id'=>$saved['id']],'')['district']===$district);
    foreach ([['district'=>$districts[($i+1)%8]],['community'=>$communities[($i+1)%8]]] as $change)
        check($b->handle($change+$new,$token)===($saved+['draftConflict'=>true]));
    check($b->handle(['community'=>'svfu','district'=>null]+$new,$token)===$saved);
}
check($b->handle(['op'=>'get','id'=>$old['id']],$token)===$old);
check($b->handle(['community'=>'all','district'=>'center']+$legacy,$token)===$old);
check($b->handle(['community'=>'svfu','district'=>'center']+$legacy,$token)===($old+['draftConflict'=>true]));
$list=$b->handle(['op'=>'list'],'');
check(count($list)===9&&count(array_unique(array_column($list,'id')))===9);
check(!array_diff($districts,array_column($list,'district')));
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_districts')->fetchColumn()===8);
$new=['district'=>null,'theme'=>'music']+$draft;
// Сбой записи категории откатывает публикацию.
$store->exec("CREATE TRIGGER fail BEFORE INSERT ON tvs_board_themes BEGIN SELECT RAISE(ABORT,'test'); END");
try {
    $b->handle(['draftId'=>'4572fb80-cc3e-435e-956a-2ceff164bce0']+$new,$token);
    throw new RuntimeException('Ожидался откат записи категории');
} catch (PDOException) {}
$store->exec('DROP TRIGGER fail');
check($b->handle(['op'=>'list'],'')===$list);
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_themes')->fetchColumn()===8);
check(!$store->query("SELECT 1 FROM sqlite_master WHERE name='tvs_board_points'")->fetchColumn());
$pinned=['draftId'=>'5572fb80-cc3e-435e-956a-2ceff164bce0','point'=>$pin]+$new;
$placed=$b->handle($parse($pinned),$token);
check($placed['point']===['lat'=>62.123456,'lng'=>129.723457]);
$rewrite->execute([$placed['title'],'комната 404',$placed['id']]);
$redacted=$b->handle(['op'=>'get','id'=>$placed['id']],'');
check($redacted['point']===null&&$redacted['place']==='Адрес скрыт');
$rewrite->execute([$placed['title'],$placed['place'],$placed['id']]);
check($b->handle(['op'=>'get','id'=>$placed['id']],'')['point']===$placed['point']);
check($b->handle(['op'=>'get','id'=>$old['id']],$token)===$old);
check($store->query('SELECT lat_e6,lng_e6 FROM tvs_board_points')->fetch(PDO::FETCH_NUM)===[62123456,129723457]);
check($b->handle($pinned,$token)===$placed&&$b->handle(['point'=>$placed['point']]+$pinned,$token)===$placed);
foreach ([null,['lat'=>62.123457]+$pin,['lng'=>129.723459]+$pin] as $change)
    check($b->handle(['point'=>$change]+$pinned,$token)===($placed+['draftConflict'=>true]));
foreach ([[61.77,129.38],[62,129.5],[62.275,129.97]] as $n=>[$lat,$lng]) {
    $edge=['draftId'=>sprintf('%08x-cc3e-435e-956a-2ceff164bce0',20+$n),'point'=>compact('lat','lng')]+$draft;
    $result=$b->handle($parse($edge),$token);
    check($result['point']===compact('lat','lng'));
    check($b->handle(['point'=>$result['point']]+$edge,$token)===$result);
}
$list=$b->handle(['op'=>'list'],'');
check(array_column($list,'point','id')[$placed['id']]===$placed['point']);
check(!preg_match('/lat_e6|lng_e6|owner_id|profileId/',json_encode($list)));
$store->exec("CREATE TRIGGER fail BEFORE INSERT ON tvs_board_points BEGIN SELECT RAISE(ABORT,'test'); END");
try {
    $b->handle(['draftId'=>'6572fb80-cc3e-435e-956a-2ceff164bce0']+$pinned,$token);
    throw new RuntimeException('Ожидался откат записи точки');
} catch (PDOException) {}
$store->exec('DROP TRIGGER fail');
check($b->handle(['op'=>'list'],'')===$list);
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_points')->fetchColumn()===4);
// Указания хранятся отдельно и участвуют в сравнении повторной публикации.
check(!$store->query("SELECT 1 FROM sqlite_master WHERE name='tvs_board_directions'")->fetchColumn());
$details=['entrance'=>str_repeat('А',12),'floor'=>'0','room'=>str_repeat('Б',40)];
$closed=['draftId'=>'7572fb80-cc3e-435e-956a-2ceff164bce0']+$details+$pinned;
$withDetails=$b->handle(['entrance'=>' '.$details['entrance'].' ','room'=>"\u{a0}".$details['room']]+$closed,$token);
check($withDetails['hasDirections']&&$b->handle($closed,$token)===$withDetails);
check(!array_intersect_key($withDetails,$details));
$read=['op'=>'directions','profileId'=>$r['user']['id'],'id'=>$withDetails['id']];
check($b->handle($read,$token)===$details);
foreach (array_keys($details) as $field) {
    $different=$closed;
    unset($different[$field]);
    check($b->handle($different,$token)===($withDetails+['draftConflict'=>true]));
    check($b->handle([$field=>'1']+$closed,$token)===($withDetails+['draftConflict'=>true]));
}
check($b->handle($read,$token)===$details);
check($b->handle($edge,$token)===$result);
$list=$b->handle(['op'=>'list'],'');
check(array_column($list,'hasDirections','id')[$withDetails['id']]===false);
check(!preg_match('/entrance|floor|room|landmark|lat_e6|lng_e6/',json_encode($list)));
$store->exec("CREATE TRIGGER fail BEFORE INSERT ON tvs_board_directions BEGIN SELECT RAISE(ABORT,'test'); END");
try {
    $b->handle(['draftId'=>'8572fb80-cc3e-435e-956a-2ceff164bce0']+$closed,$token);
    throw new RuntimeException('Ожидался откат записи указаний');
} catch (PDOException) {}
$store->exec('DROP TRIGGER fail');
check($b->handle(['op'=>'list'],'')===$list);
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_points')->fetchColumn()===5);
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_directions')->fetchColumn()===1);
// Проверяем весь справочник в одноразовой базе. Разносим группы по времени с учётом лимита.
$schools=array_diff((new ReflectionClass(Accounts::class))->getConstant('COMMUNITIES'),['all']);
check(count($schools)>=33);
foreach (array_chunk($schools,16) as $group=>$names) {
    $store->exec('UPDATE tvs_board_meetings SET created=created-3601');
    foreach ($names as $i=>$name) {
        $request=['draftId'=>sprintf('ac%06x-cc3e-435e-956a-2ceff164bce0',$group*16+$i),
            'community'=>$name,'district'=>null,'theme'=>'study','room'=>'302']+$draft;
        $changed=confirmedEdit($a,$db,$r,$email['email'],['name'=>'Тест','school'=>$name],$editCode);
        check($changed['user']['school']===$name);
        $meeting=$b->handle($request,$token);
        check($b->handle($request,$token)===$meeting);
        $public=$b->handle(['op'=>'get','id'=>$meeting['id']],'');
        check($public['community']===$name&&$public['district']===null&&!array_key_exists('room',$public));
    }
}
check($b->handle(['op'=>'get','id'=>$old['id']],$token)===$old);
check(!array_diff($schools,array_column($b->handle(['op'=>'list'],''),'community')));
// При исключении кода из справочника нельзя незаметно назначить другую учебную ленту.
$store->exec("UPDATE tvs_profile_schools SET school='retired'");
check($a->current($token)['user']['school']===null);
deny(409,fn()=>$b->handle(['draftId'=>'99ab1234-cc3e-435e-956a-2ceff164bce0','community'=>'retired']+$draft,$token));
check($b->handle($request,$token)===$meeting);
check($store->query('SELECT school FROM tvs_profile_schools')->fetchColumn()==='retired');
$a->logout($token);deny(401,fn()=>$b->handle($draft,$token));
echo "Вход, профиль, публикация во всех учебных лентах, прежние районы, координаты, повторы, права, реакции, подпись и сроки проверены\n";
