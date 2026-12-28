<?php
declare(strict_types=1);
// Единственный PHP-файл в каталоге сайта. Секреты хранятся вне www.
ini_set('display_errors','0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
try {
    $base=dirname(__DIR__,2).'/tusovka-private';
    require $base.'/Service.php';
    $c=require $base.'/config.php';
    if (($c['enable'] ?? false)!==true || !is_string($c['bridge'] ?? null) ||
        !preg_match('/^[A-Za-z0-9_-]{43,128}$/D',$c['bridge']) || $c['pepper']===$c['bridge'])
        throw new ApiError(503,'unavailable');
    if (!preg_match('~^application/json(?:;|$)~i',$_SERVER['CONTENT_TYPE'] ?? '')) throw new ApiError(415,'format');
    $raw=file_get_contents('php://input',false,null,0,2049);
    if (strlen($raw)>2048) throw new ApiError(413,'format');
    $data=json_decode($raw,true,8);
    if (!is_array($data) || !str_starts_with(ltrim($raw),'{')) throw new ApiError(400,'format');
    $accounts=connectAccounts($c,static function(string $phone,string $code) use ($c) {
        $number=substr($phone,1);
        checkReceipt(providerRequest($c,'sms/send',smsMessage($c,$number,$code)),$number);
    });
    $out=dispatch($accounts,$c,$_SERVER,$_COOKIE,$data);
    if (isset($out['token']) || in_array($_SERVER['REQUEST_URI'],['/auth-api/logout','/auth-api/profile'],true)) {
        $key='__Host-tusovka_phone';
        $value=$out['token'] ?? (isset($out['expires']) ? $_COOKIE[$key] : '');
        setcookie($key,$value,['path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict',
            'expires'=>isset($out['expires']) ? intdiv($out['expires'],1000) : 1]);
        unset($out['token']);
    }
    echo json_encode($out,JSON_THROW_ON_ERROR);
} catch (ApiError $e) {
    http_response_code($e->getCode());
    echo json_encode(['error'=>$e->getMessage(),'retryAfter'=>$e->retryAfter]);
} catch (Throwable) {
    http_response_code(503);
    echo '{"error":"unavailable"}';
}
