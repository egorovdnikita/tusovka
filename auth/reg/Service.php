<?php
declare(strict_types=1);
require_once __DIR__.'/Accounts.php';

function connectAccounts(array $c, Closure $send): Accounts {
    $db = new PDO($c['dsn'],$c['user'],$c['password'],[
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES=>false,
        PDO::MYSQL_ATTR_MULTI_STATEMENTS=>false
    ]);
    return new Accounts($db,$c['pepper'],$c['dailyLimit'],$send);
}

function providerRequest(array $c,string $action,array $fields=[]): array {
    if (!in_array($action,['auth','balance','sms/testsend','sms/send'],true) ||
        ($action==='sms/send' && ($c['enable'] ?? false)!==true) ||
        empty($c['email']) || empty($c['apiKey']) || empty($c['sender'])) throw new RuntimeException();
    $curl = curl_init('https://gate.smsaero.ru/v2/'.$action);
    curl_setopt_array($curl,[
        CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>http_build_query($fields),
        CURLOPT_USERPWD=>$c['email'].':'.$c['apiKey'], CURLOPT_HTTPAUTH=>CURLAUTH_BASIC,
        CURLOPT_RETURNTRANSFER=>true, CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_CONNECTTIMEOUT=>3, CURLOPT_TIMEOUT=>8, CURLOPT_HTTPHEADER=>['Accept: application/json']
    ]);
    $raw = curl_exec($curl);
    $status = curl_getinfo($curl,CURLINFO_HTTP_CODE);
    if ($status!==200 || !is_string($raw)) throw new RuntimeException();
    $body = json_decode($raw,true,16,JSON_THROW_ON_ERROR);
    if (($body['success'] ?? false)!==true) throw new RuntimeException();
    return $body['data'] ?? [];
}

function smsMessage(array $c,string $number,string $code): array {
    return ['number'=>$number,'sign'=>$c['sender'],'text'=>'Тусовка. Код входа '.$code.'. Никому не сообщайте код.'];
}

function checkReceipt(array $data,string $number): void {
    if (array_is_list($data) && count($data)===1) $data=$data[0];
    if ((string)($data['number'] ?? '')!==$number ||
        !preg_match('/^[1-9][0-9]*$/D',(string)($data['id'] ?? '')) ||
        !in_array($data['status'] ?? null,[0,1,3,4],true)) throw new RuntimeException();
}

function dispatch(Accounts $accounts,array $c,array $server,array $cookies,array $data): array {
    $origin=$c['origin'];
    if (!preg_match('~^https://(?:[a-z0-9-]+\.)+[a-z]{2,}$~D',$origin) ||
        ($server['HTTPS'] ?? '')!=='on' || 'https://'.($server['HTTP_HOST'] ?? '')!==$origin)
        throw new ApiError(403,'origin');
    if (($server['REQUEST_METHOD'] ?? '')!=='POST') throw new ApiError(405,'method');
    $route=$server['REQUEST_URI'] ?? '';
    if ($route==='/internal/redeem') {
        $auth=$server['HTTP_AUTHORIZATION'] ?? $server['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if (isset($server['HTTP_ORIGIN']) || !empty($server['HTTP_COOKIE']) ||
            !preg_match('/^[A-Za-z0-9_-]{43,128}$/D',$c['bridge'] ?? '') || $c['bridge']===$c['pepper'] ||
            !hash_equals('Bearer '.$c['bridge'],$auth)) throw new ApiError(403,'origin');
        return $accounts->redeem(is_string($data['ticket'] ?? null)?$data['ticket']:'');
    }
    if (($server['HTTP_ORIGIN'] ?? '')!==$origin) throw new ApiError(403,'origin');
    $token=$cookies['__Host-tusovka_phone'] ?? '';
    if (!is_string($token)) throw new ApiError(400,'format');
    return match($route) {
        '/auth-api/start'=>$accounts->start($data,$server['REMOTE_ADDR'] ?? ''),
        '/auth-api/verify'=>$accounts->verify($data,$token),
        '/auth-api/profile'=>$accounts->profile($token,$data),
        '/auth-api/session'=>$accounts->current($token),
        '/auth-api/logout'=>$accounts->logout($token),
        '/auth-api/publication'=>$accounts->permit($token,$data),
        default=>throw new ApiError(404,'missing')
    };
}
