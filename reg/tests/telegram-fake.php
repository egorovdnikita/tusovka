<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli'||function_exists('mail')||function_exists('curl_exec')) throw new RuntimeException('Только изолированные тесты');

final class TelegramStub {
    public static array $chats=[];
    public static array $sent=[];
    public static bool $offline=false;
    public static ?Closure $onRead=null;
    public const HEADER='local-fixture-only';
}
function fakeTelegram(bool $pilot=false):TelegramBot {
    return new TelegramBot(static function(string $op,array $data){
        if (TelegramStub::$offline) throw new RuntimeException('offline');
        $id=$data['chat_id'];
        if ($op==='sendMessage') {
            TelegramStub::$sent[]=$data;
            return ['message_id'=>count(TelegramStub::$sent)];
        }
        if ($op==='getChat') {
            if (TelegramStub::$onRead) (TelegramStub::$onRead)();
            return ['id'=>$id,'type'=>'private','username'=>TelegramStub::$chats[$id]??null];
        }
        throw new RuntimeException('Неожиданный запрос');
    },TelegramStub::HEADER,$pilot);
}
function telegramStart(Accounts $accounts,array $who):array {
    return $accounts->telegramAction($who['token'],['profileId'=>$who['user']['id'],'op'=>'telegramStart','contactConsent'=>Accounts::CONTACTS]);
}
function fakeUpdate(string $id,string $username,int $chat):array {
    return ['message'=>['from'=>['id'=>$chat,'username'=>$username,'is_bot'=>false],
        'chat'=>['type'=>'private','id'=>$chat],'text'=>'/start '.$id]];
}
function telegramProof(Accounts $accounts,array $who,string $username,int $id=0):string {
    $id=$id?:crc32($username)+100;
    TelegramStub::$chats[$id]=$username;
    $start=telegramStart($accounts,$who);
    $accounts->telegramUpdate(TelegramStub::HEADER,fakeUpdate($start['challenge'],$username,$id));
    if (!preg_match('/[0-9]{6}/',end(TelegramStub::$sent)['text'],$code)) throw new RuntimeException('Нет кода');
    return $accounts->telegramAction($who['token'],['profileId'=>$who['user']['id'],'op'=>'telegramCheck',
        'challenge'=>$start['challenge'],'code'=>$code[0]])['proof'];
}
