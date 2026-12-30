<?php
declare(strict_types=1);

// Условный модератор той же одноразовой БД. Права обычных клиентов не меняем.
function withPause(PDO $db,string $secret,array $host,Closure $test):void {
    $admin=new Board($db,new Accounts($db,$secret,1,static fn()=>false,mailbox('host')));
    $run=fn($d)=>$admin->handle($d+['op'=>'incidentAction','profileId'=>$host['user']['id']],$host['token']);
    $incident=$run(['action'=>'register','nonce'=>str_repeat('b',32),'kind'=>'photos','detected'=>time(),'freeze'=>true]);
    $test();
    $run(['action'=>'resume','version'=>1]+$incident);
}
