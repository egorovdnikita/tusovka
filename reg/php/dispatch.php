<?php
declare(strict_types=1);
const SENDER = 'noreply@__REG_HOST__';
const SESSION_NAME = '__Host-tusovka_email';
const DAILY_MAX = 80;
// Способ выбирается до передачи письма. При ошибке повторной отправки другим способом нет.
function transport():string {
    $path=trim((string)ini_get('sendmail_path'));
    if (trim((string)ini_get('mail.force_extra_parameters'))!=='' || !function_exists('mail')) return '';
    if ($path==='/usr/sbin/sendmail -t -i -f '.SENDER) return 'mail';
    if (PHP_SAPI!=='cli' && str_starts_with($path,'/usr/sbin/sendmail -t -i -f ') &&
        function_exists('proc_open') && function_exists('proc_close') && is_executable('/usr/sbin/sendmail')) return 'sendmail';
    return '';
}
function writeMessage($stream,string $message):void {
    while ($message!=='') {
        $n=fwrite($stream,$message);
        if (!$n) throw new RuntimeException();
        $message=substr($message,$n);
    }
}
function sendDirect(string $message):void {
    // Аргументы постоянны. Адрес получателя передаётся только в заголовке To через stdin.
    $proc=proc_open(['/usr/sbin/sendmail','-t','-i','-f',SENDER],
        [0=>['pipe','r'],1=>['pipe','w'],2=>['redirect',1]],$pipes);
    if (!is_resource($proc)) throw new RuntimeException();
    try {
        try { writeMessage($pipes[0],$message); }
        finally { fclose($pipes[0]); }
        while (!feof($pipes[1])) {
            $part=fread($pipes[1],4096);
            if ($part===false || ($part===''&&!feof($pipes[1]))) throw new RuntimeException();
        }
    } finally {
        fclose($pipes[1]);
        $status=proc_close($proc);
    }
    if ($status!==0) throw new RuntimeException();
}
function deliver(string $mode,string $address,string $code,bool $deleting=false,bool $editing=false):void {
    if (!in_array($mode,['mail','sendmail'],true) || Accounts::codeAddress($address)!==$address || !preg_match('/^[0-9]{6}$/D',$code))
        throw new RuntimeException();
    $headers=['From'=>'Tusovka <'.SENDER.'>','MIME-Version'=>'1.0',
        'Content-Type'=>'text/plain; charset=UTF-8','Content-Transfer-Encoding'=>'base64','Auto-Submitted'=>'auto-generated'];
    $title=match(true){$editing=>'Изменение профиля в Тусовке',$deleting=>'Удаление профиля',default=>'Код для входа в Тусовку'};
    $subject='=?UTF-8?B?'.base64_encode($title).'?=';
    $body="Ваш код для входа в Тусовку — $code.\r\nОн действует 5 минут. Никому его не сообщайте.\r\n".
          "Если вы не запрашивали код, проигнорируйте это письмо.";
    if ($deleting) $body="Код удаления профиля в Тусовке — $code. Он действует 5 минут.\r\n".
        "Удаление профиля и ваших встреч необратимо. Если вы не запрашивали удаление, не вводите код и никому не сообщайте его.";
    if ($editing) $body="Код для изменения профиля в Тусовке — $code. Он действует 5 минут.\r\n".
        "Если вы не меняли профиль, не вводите код и никому его не сообщайте.";
    $body=chunk_split(base64_encode($body),76,"\r\n");
    if ($mode==='mail') {
        if (!@mail($address,$subject,$body,$headers)) throw new RuntimeException();
        return;
    }
    $message="To: $address\nSubject: $subject\n";
    foreach ($headers as $name=>$value) $message.=$name.': '.$value."\n";
    sendDirect($message."\n".str_replace("\r\n","\n",$body));
}
function dispatch(Accounts $a,Board $board,string $route,array $data,string $token,string $ip,mixed $ownerCookie=null):array {
    $a->limitRequests($route,$data,$token,$ip);
    if ($route==='/auth-api/verify'&&array_key_exists('editProfileId',$data))
        $a->limitRequests('/auth-api/profile',$data,$token,$ip);
    return match ($route) {
        '/auth-api/start'=>$a->start($data,$ip,$token),
        '/auth-api/verify'=>$a->verify($data,$token),
        '/auth-api/session'=>$a->ownerSession($token,$data,$ownerCookie),
        '/auth-api/profile'=>$a->profile($token,$data,$ownerCookie),
        '/auth-api/logout'=>$a->logout($token),
        '/board.php'=>match ($data['op']??null) {
            'telegramDelivery'=>$a->telegramDelivery($token,$data),
            'telegramStatus'=>$a->telegramStatus($token,$data),
            'telegramStart','telegramCheck','telegramCancel'=>$a->telegramAction($token,$data),
            'logoutOthers'=>$a->logoutOthers($token,$data),
            'requestRemoval'=>$a->requestRemoval($data,$token,$ip),
            'removeProfile'=>$a->remove($data,$token,$board),
            default=>$board->handle($data,$token)
        },
        default=>throw new ApiError(404,'missing')
    };
}

// При смене сеанса предыдущую cookie заменяем привязанной к новому
// токену или удаляем. Фоновый опрос cookie не меняет.
function responseCookies(string $route,array $data,string $token,string $secret,array &$out):array {
    $options=['path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict'];
    $expires=isset($out['expires'])?intdiv($out['expires'],1000):1;
    if (($out['removed']??false)===true||isset($out['token'])||$route==='/auth-api/logout') {
        $value=$out['token']??'';
        $owner=$out['ownerCookie']??'';
        unset($out['token'],$out['ownerCookie']);
        return [
            [SESSION_NAME,$value,$options+['expires'=>$expires]],
            [OwnerEmailCookie::NAME,$owner,$options+['expires'=>$owner!==''?$expires:1]],
        ];
    }
    if ($route==='/auth-api/session'&&isset($data['rememberEmail'],$out['ownerEmail'])&&
        function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt')) {
        $value=OwnerEmailCookie::seal($out['ownerEmail'],$token,$expires,$secret);
        return [[OwnerEmailCookie::NAME,$value,$options+['expires'=>$expires]]];
    }
    return [];
}
