<?php
declare(strict_types=1);
ini_set('display_errors','0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
function reject(int $status,string $error,int $retry=0):never {
    http_response_code($status);
    if ($retry>0) header('Retry-After: '.$retry);
    echo json_encode(['error'=>$error,'retryAfter'=>$retry]);
    exit;
}
function liveStorage(string $home):array {
    umask(0077);
    $base=$home.'/tusovka-live-v1';
    if (!file_exists($base) && !is_link($base) && !@mkdir($base,0700) && !is_dir($base)) throw new RuntimeException();
    if (!is_dir($base)||is_link($base)||realpath($base)!==$base||(fileperms($base)&0077)!==0) throw new RuntimeException();
    if (ini_set('open_basedir',$base)===false || ini_get('open_basedir')!==$base) throw new RuntimeException();
    $file=$base.'/email.key';
    $db=$base.'/tusovka-v1.sqlite';
    if (is_link($file)||is_link($db)) throw new RuntimeException();
    if (!file_exists($file)) {
        if (file_exists($db)) throw new RuntimeException();
        $out=@fopen($file,'xb');
        if (!$out) throw new RuntimeException();
        try {
            if (!flock($out,LOCK_EX)||fwrite($out,random_bytes(32))!==32||!fflush($out)) throw new RuntimeException();
        } finally { fclose($out); }
    }
    clearstatcache(true,$file);
    if (is_link($file)||!is_file($file)||realpath($file)!==$file||stat($file)['nlink']!==1||
        (fileperms($file)&0077)!==0||filesize($file)!==32) throw new RuntimeException();
    $pepper=file_get_contents($file);
    if (!is_string($pepper)||strlen($pepper)!==32) throw new RuntimeException();
    return [openLive($base),$pepper];
}
function runLive():void {
    if (($_SERVER['HTTPS']??'')!=='on'||($_SERVER['HTTP_HOST']??'')!=='__REG_HOST__'||
        ($_SERVER['HTTP_ORIGIN']??'')!=='https://__REG_HOST__') reject(403,'origin');
    if (($_SERVER['REQUEST_METHOD']??'')!=='POST') reject(405,'method');
    $route=$_SERVER['REQUEST_URI']??'';
    if (!in_array($route,['/board.php','/auth-api/start','/auth-api/verify','/auth-api/session','/auth-api/profile','/auth-api/logout'],true)) reject(404,'missing');
    if (!preg_match('~^application/json(?:;|$)~i',$_SERVER['CONTENT_TYPE']??'')) reject(415,'format');
    $size=$route==='/board.php'?310000:2048;
    $raw=file_get_contents('php://input',false,null,0,$size+1);
    if ($raw===false||strlen($raw)>$size) reject(413,'format');
    $data=json_decode($raw,true,8);
    if (!is_array($data)||!str_starts_with(ltrim($raw),'{')) reject(400,'format');
    $home=dirname(__DIR__,2);
    $web=$home.'/www/__REG_HOST__';
    if (__DIR__!==$web||rtrim($_SERVER['DOCUMENT_ROOT']??'','/')!==$web||
        ($_SERVER['SCRIPT_FILENAME']??'')!==__FILE__||__FILE__!==$web.'/live.php'||
        is_link($web)||is_link(__FILE__)||stat(__FILE__)['nlink']!==1) reject(503,'unavailable');
    $token=$_COOKIE[SESSION_NAME]??'';
    if (!is_string($token)) reject(400,'format');
    $active=is_file($web.'/index.html')&&hash_file('sha256',$web.'/index.html')==='__INDEX_SHA__';
    $mode=transport();
    $ready=$mode!=='';
    $removal=$route==='/board.php' && ($data['op']??null)==='requestRemoval';
    if (($route==='/auth-api/start'||$removal) && (!$ready||!$active)) reject(503,'paused');
    if (!$active && !($route==='/auth-api/session'||($route==='/board.php'&&($data['op']??null)==='list'))) reject(503,'paused');
    $operator='';
    $auth=in_array($route,['/auth-api/session','/auth-api/verify','/auth-api/profile'],true);
    $review=$route==='/board.php' && in_array($data['op']??null,['queue','decide'],true);
    if ($auth||$review) {
        $path=$web.'/requisites.html';
        $html=is_file($path)&&!is_link($path)?(string)file_get_contents($path):'';
        $documentsReady=Accounts::documentsMatch($html);
        if ($documentsReady) $operator=Accounts::operator($html,'__MODERATOR_PIN__');
        // Вход и изменение существующих профилей должны работать и во время замены документов.
        if ($auth&&!$documentsReady) unset($data['agreement'],$data['privacy']);
    }
    [$db,$pepper]=liveStorage($home);
    $a=new Accounts($db,$pepper,DAILY_MAX,static fn(string $address,string $code,bool $deleting)=>deliver($mode,$address,$code,$deleting),$operator);
    $board=new Board($db,$a);
    $out=dispatch($a,$board,$route,$data,$token,$_SERVER['REMOTE_ADDR']??'');
    if ($route==='/auth-api/session') {
        $out+=['mailReady'=>$ready,'moderationReady'=>$operator!=='','documentsReady'=>$documentsReady,'active'=>$active,'revision'=>'__REG_REVISION__'];
        if ($token==='' && $data===['checkBoard'=>true]) {
            // Та же выборка, что при открытии ленты, без выдачи карточек проверке выпуска.
            $out['boardReady']=is_array($board->handle(['op'=>'list'],''));
        }
    }
    if (($out['removed']??false)===true||isset($out['token'])||in_array($route,['/auth-api/logout','/auth-api/profile'],true)) {
        $value=$out['token']??(isset($out['expires'])?$token:'');
        setcookie(SESSION_NAME,$value,['path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict',
            'expires'=>isset($out['expires'])?intdiv($out['expires'],1000):1]);
        unset($out['token']);
    }
    echo json_encode($out,JSON_THROW_ON_ERROR);
}
