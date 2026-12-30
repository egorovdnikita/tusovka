<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if(PHP_SAPI!=='cli'||function_exists('mail'))exit(20);
function check(bool $ok):void{if(!$ok)throw new RuntimeException('Проверка модерации, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);}
function denied(int $status,Closure $call):void{
    try{$call();}catch(ApiError $e){if($e->getCode()===$status)return;throw $e;}
    throw new RuntimeException('Ожидался отказ');
}
$db=new PDO('sqlite::memory:');
$db->exec('PRAGMA foreign_keys=ON');
foreach(['profile','schema'] as $name)$db->exec(file_get_contents(__DIR__.'/../php/'.$name.'.sql'));
$email=mailbox('review');
$html=str_replace('__EMAIL__',$email,file_get_contents(__DIR__.'/../documents.html'));
$pin=hash('sha256',$email);
check(Accounts::operator($html,$pin)===$email);
check(Accounts::operator($html,'')===''&&Accounts::operator(str_replace($email,'fake@example.com',$html),$pin)==='');
$letter='';
$a=new Accounts($db,str_repeat('test-only',4),60,static function($address,$code)use(&$letter){$letter=$code;},$email);
$b=new Board($db,$a);
$login=function($name)use($a,&$letter){
    $id=$a->start(['email'=>mailbox($name)],'192.0.2.3')['id'];
    return $a->verify(['id'=>$id,'name'=>$name,'code'=>$letter,'school'=>'svfu','adult'=>true,'agreement'=>Accounts::AGREEMENT,'privacy'=>Accounts::PRIVACY],'');
};
$mod=$login('review');$owner=$login('host');$one=$login('first');$two=$login('second');
check($a->current($mod['token'])['user']['moderator']&&!isset($one['user']['moderator']));
$call=fn($data,$user)=>dispatch($a,$b,'/board.php',
    in_array($data['op'],['report','interest'],true)?$data+['profileId'=>$user['user']['id']??null]:$data,$user['token']??'','192.0.2.3');
$save=['op'=>'save','title'=>'Прогулка','place'=>'Парк','room'=>'room-only','community'=>'svfu','district'=>null,'listed'=>true,
    'date'=>gmdate('Y-m-d',time()+36000),'time'=>gmdate('H:i',time()+36000),
    'profileId'=>$owner['user']['id'],'avatar'=>base64_encode(str_repeat('a',96*96*3)),
    'coverConsent'=>Board::COVER_RULES,'pixels'=>base64_encode(str_repeat('p',256*256*3))];
$create=fn($n)=>$call(['draftId'=>sprintf('%08x-1234-4000-8000-123456789abc',$n)]+$save,$owner)['id'];
