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
$box=[];
$a=new Accounts($db,str_repeat('fixture-only',4),1,static function($addr,$code)use(&$box){$box[]=$code;});
$ip='192.0.2.1';
$email=['email'=>mailbox('person')];
deny(400,fn()=>$a->start(['email'=>'invalid'],$ip));
$id=$a->start($email,$ip)['id'];
check(count($box)===1);
deny(429,fn()=>$a->start(['email'=>mailbox('second')],$ip));
deny(400,fn()=>$a->verify(['id'=>$id,'code'=>$box[0]==='000000'?'111111':'000000'],''));
$verify=['id'=>$id,'code'=>$box[0],'name'=>'Тест','emoji'=>'🐙','agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY];
$r=$a->verify($verify,'');
check($r['created'] && $a->current($r['token'])['user']['name']==='Тест');
deny(410,fn()=>$a->verify($verify,''));
$store=$db;
$b=new Board($store,$a);$token=$r['token'];
$now=time();
$draft=['op'=>'save','profileId'=>$r['user']['id'],'draftId'=>'1572fb80-cc3e-435e-956a-2ceff164bce0','title'=>'Пробная встреча','place'=>'Площадь','community'=>'all','date'=>gmdate('Y-m-d',$now+36000),'time'=>gmdate('H:i',$now+36000),'listed'=>true];
check($b->handle(['op'=>'list'],'')===[]);
deny(401,fn()=>$b->handle($draft,''));
deny(401,fn()=>$b->handle($draft,str_repeat('a',64)));
deny(409,fn()=>$b->handle(['profileId'=>'other']+$draft,$token));
deny(400,fn()=>$b->handle(['listed'=>false]+$draft,$token));
deny(400,fn()=>$b->handle(['author'=>'other']+$draft,$token));
deny(400,fn()=>$b->handle(['date'=>'2001-01-01']+$draft,$token));
deny(400,fn()=>$b->handle(['pixels'=>'fake']+$draft,$token));
$m=$b->handle($draft,$token);
check($m['mine']&&!$m['photo']&&$m['author']['name']==='Тест');
check($m===$b->handle($draft,$token));
$id=$m['id'];
foreach ([['title'=>'Другое название'],['place'=>'Озеро'],['community'=>'svfu'],
    ['date'=>gmdate('Y-m-d',$now+2*86400)],['pixels'=>base64_encode(str_repeat('p',256*256*3))],
    ['avatar'=>base64_encode(str_repeat('a',96*96*3))]] as $change) {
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
$m2=$b->handle(['draftId'=>'2572fb80-cc3e-435e-956a-2ceff164bce0','pixels'=>$p,'avatar'=>$f]+$draft,$token);
check($m2['photo']&&$m2['hasAvatar']&&$b->handle(['op'=>'cover','id'=>$m2['id']],'')['pixels']===$p);
check($b->handle(['op'=>'avatar','id'=>$m2['id']],'')['pixels']===$f);
$store->exec('UPDATE tvs_board_meetings SET starts='.(time()-1770));
check(count($b->handle(['op'=>'list'],''))===2);
$store->exec('UPDATE tvs_board_meetings SET starts='.(time()-1800));
check(count($b->handle(['op'=>'list'],''))===0);
check((int)$store->query('SELECT COUNT(*) FROM tvs_board_meetings')->fetchColumn()===2);
deny(404,fn()=>$b->handle(['op'=>'get','id'=>$id],$token));
$a->logout($token);deny(401,fn()=>$b->handle($draft,$token));
echo "Вход, профиль, публикация, права, реакции, фото и сроки проверены\n";
