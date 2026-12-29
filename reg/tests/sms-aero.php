<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';

function check(bool $ok):void {
    if (!$ok) throw new RuntimeException('Проверка SMS Aero, строка '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
function refused(Closure $fn):void {
    try { $fn(); } catch (RuntimeException $e) {
        check(!$e->getPrevious()&&in_array($e->getMessage(),[
            'Проверьте номер и код привязки.','SMS Aero не подтвердил запрос.'
        ],true));
        return;
    }
    throw new RuntimeException('Ожидался отказ SMS Aero');
}

$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('curl_exec')&&
    is_string($root)&&str_starts_with(basename($root),'tusovka-live.')&&realpath($root)===$root);
umask(0077);
$base=$root.'/sms-aero';
check(mkdir($base,0700)&&ini_set('open_basedir',$base)!==false);
$file=$base.'/sms.json';
$cfg=['enabled'=>true,'email'=>'fixture@example.com','apiKey'=>'fixture-only','sender'=>'TestSchool','dailyMax'=>1];
$write=static fn(array $data)=>file_put_contents($file,json_encode($data,JSON_THROW_ON_ERROR));
$calls=[];
$reply=null;
$fake=static function(array $options)use(&$calls,&$reply):array {
    $calls[]=$options;
    if ($reply===null) throw new RuntimeException('Сбой с конфиденциальными параметрами запроса');
    return $reply;
};
// curl_exec запрещён при старте процесса. Тест заменяет только сетевой вызов,
// сохраняя чтение файла, подготовку POST и проверку квитанции.
$factory=new ReflectionMethod(SmsAero::class,'configured');
$load=static fn()=>$factory->invoke(null,$base,$fake);
check($load()===null);
foreach (['', 'null', '{', '[]', str_repeat(' ',4097)] as $bad) {
    file_put_contents($file,$bad);
    check($load()===null);
}
foreach (array_keys($cfg) as $key) {
    $missing=$cfg;
    unset($missing[$key]);
    $write($missing);
    check($load()===null);
}
foreach (['enabled'=>[false,1,'true'],'dailyMax'=>[0,51,'2',true],
    'email'=>['invalid','name:secret@example.com',"a@example.com\n"],
    'sender'=>['',true,' ',['a'],"SMS\rAero"],'apiKey'=>['',null,123,'a b',"key\n"],
    'url'=>['https://example.com/']] as $key=>$values) {
    foreach ($values as $bad) {
        $write([$key=>$bad]+$cfg);
        check($load()===null);
    }
}
$write($cfg);
check(SmsAero::load($base)===null); // На хостинге без curl_exec функция выключена.
check(chmod($file,0644)&&$load()===null&&chmod($file,0600));
check(chmod($base,0755)&&$load()===null&&chmod($base,0700));
check(link($file,$base.'/second')&&$load()===null&&unlink($base.'/second'));
check(rename($file,$base.'/copy')&&symlink($base.'/copy',$file)&&$load()===null);
check(unlink($file)&&rename($base.'/copy',$file));
check($load()?->dailyMax===1);
$write(['dailyMax'=>50]+$cfg);
$sms=$load();
check($sms?->dailyMax===50&&json_encode($sms)==='{"dailyMax":50}');
$number='+79990000000';
$code='012345';
foreach (['79990000000','+78990000000','+7999000000','+799900000000',"+79990000000\n"] as $bad)
    refused(fn()=>$sms->send($bad,$code));
foreach (['','12345','1234567','00012a',"123456\n"] as $bad) refused(fn()=>$sms->send($number,$bad));
check(!$calls);

$good=['number'=>substr($number,1),'id'=>1,'status'=>0];
$json=static fn($data,$ok=true)=>json_encode(['success'=>$ok,'data'=>$data],JSON_THROW_ON_ERROR);
foreach ([0,1,3,4] as $status) {
    $receipt=['status'=>$status]+$good;
    $reply=[200,$json($status%2?[$receipt]:$receipt)];
    $sms->send($number,$code);
}
check(count($calls)===4);
$opts=$calls[0];
check($opts[CURLOPT_URL]==='https://gate.smsaero.ru/v2/sms/send'&&$opts[CURLOPT_POST]===true&&
    $opts[CURLOPT_USERPWD]===$cfg['email'].':'.$cfg['apiKey']&&$opts[CURLOPT_HTTPAUTH]===CURLAUTH_BASIC&&
    $opts[CURLOPT_FOLLOWLOCATION]===false&&$opts[CURLOPT_SSL_VERIFYPEER]===true&&$opts[CURLOPT_SSL_VERIFYHOST]===2&&
    $opts[CURLOPT_CONNECTTIMEOUT]===3&&$opts[CURLOPT_TIMEOUT]===8);
check(defined('CURLOPT_PROTOCOLS_STR')?$opts[CURLOPT_PROTOCOLS_STR]==='https':$opts[CURLOPT_PROTOCOLS]===CURLPROTO_HTTPS);
parse_str($opts[CURLOPT_POSTFIELDS],$fields);
check($fields===['number'=>$good['number'],'sign'=>$cfg['sender'],
    'text'=>"Тусовка. Код привязки телефона $code. Никому не сообщайте код."]);
$badReplies=[null,[301,$json($good)],[429,$json($good)],[500,$json($good)],[200,'{'],[200,$json($good,false)],
    [200,$json($good,1)],[200,$json($good).str_repeat(' ',16384)]];
foreach ([null,[],[$good,$good],['number'=>'79990000001']+$good,['number'=>[]]+$good,
    ['id'=>true]+$good,['id'=>0]+$good,['id'=>'1x']+$good] as $bad) $badReplies[]=[200,$json($bad)];
foreach ([2,6,8,9,null,'1',true] as $bad) $badReplies[]=[200,$json(['status'=>$bad]+$good)];
foreach ($badReplies as $reply) {
    $before=count($calls);
    refused(fn()=>$sms->send($number,$code));
    check(count($calls)===$before+1);
}
check($factory->invoke(null,$base,$fake,false)===null);
$write(['enabled'=>false]+$cfg);
check($load()===null);
$test=$factory->invoke(null,$base,$fake,false);
$reply=[200,$json(['status'=>1]+$good)];
$count=count($calls);
(new ReflectionMethod(SmsAero::class,'probe'))->invoke($test);
check(count($calls)===$count+1&&$calls[$count][CURLOPT_URL]==='https://gate.smsaero.ru/v2/sms/testsend');
parse_str($calls[$count][CURLOPT_POSTFIELDS],$testFields);
check($testFields['number']===$good['number']&&str_contains($testFields['text'],'000000'));
echo "SMS Aero без сети: закрытый конфиг, запрос привязки, статусы и отказ без повтора проверены\n";
