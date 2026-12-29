<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
require __DIR__.'/mailbox.php';
if(PHP_SAPI!=='cli'||function_exists('mail')) exit(20);
function expectStatus(int $status,Closure $f):void{
    try { $f(); } catch(ApiError $e){ if ($e->getCode()===$status) return;throw $e; }
    throw new RuntimeException('Должен быть отказ');
}
$db=new PDO('sqlite::memory:');
$db->exec(file_get_contents(__DIR__.'/../php/profile.sql'));
$letters=0;
$box='';
$a=new Accounts($db,str_repeat('only-test',5),80,static function($email,$code)use(&$letters,&$box){$letters++;$box=$code;});
$send=fn($n,$ip='192.0.2.1')=>$a->start(['email'=>mailbox('example'.$n)],$ip);
$r=$send(0);
expectStatus(429,fn()=>$send(0));
for($k=1;$k<=5;$k++)expectStatus($k===5?410:400,fn()=>$a->verify(['id'=>$r['id'],'code'=>$box==='999999'?'000000':'999999'],''));
expectStatus(410,fn()=>$a->verify(['id'=>$r['id'],'code'=>$box],''));
for($k=1;$k<10;$k++)$send($k);
expectStatus(429,fn()=>$send(10));
for($k=10;$k<20;$k++)$send($k,'192.0.2.2');
expectStatus(429,fn()=>$send(20,'192.0.2.3'));
if ($letters!==20) exit(2);
$db->exec('UPDATE tvs_email_sends SET sent=sent-3601');
$r=$send(21);
$db->exec('UPDATE tvs_email_challenges SET expires=expires-301');
expectStatus(410,fn()=>$a->verify(['id'=>$r['id'],'code'=>$box],''));
echo "Повтор, 5 ошибок, лимит IP, общий лимит, истечение срока — OK\n";
