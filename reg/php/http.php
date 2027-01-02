<?php
declare(strict_types=1);
ini_set('display_errors','0');
const EXTERNAL_PUSH=false;
const MEETING_NOTIFICATIONS='__MEETING_NOTIFICATIONS__'==='on';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Cross-Origin-Resource-Policy: same-origin');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
if (($_SERVER['HTTPS']??'')==='on') header('Strict-Transport-Security: max-age=86400');
function reject(int $status,string $error,int $retry=0,?array $choices=null):never {
    http_response_code($status);
    if ($retry>0) header('Retry-After: '.$retry);
    $body=['error'=>$error,'retryAfter'=>$retry];
    if ($error==='activeLimit'&&$choices!==null) $body['choices']=$choices;
    echo json_encode($body);
    exit;
}
function privateStorage(string $home):array {
    umask(0077);
    $base=$home.'/tusovka-live-v1';
    if (!is_dir($base)||is_link($base)||realpath($base)!==$base||(fileperms($base)&0077)!==0) throw new RuntimeException();
    if (ini_set('open_basedir',$base)===false || ini_get('open_basedir')!==$base) throw new RuntimeException();
    $file=$base.'/email.key';
    clearstatcache(true,$file);
    if (is_link($file)||!is_file($file)||realpath($file)!==$file||stat($file)['nlink']!==1||
        (fileperms($file)&0077)!==0||filesize($file)!==32) throw new RuntimeException();
    $pepper=file_get_contents($file);
    if (!is_string($pepper)||strlen($pepper)!==32) throw new RuntimeException();
    return [$base,$pepper];
}
function scheduledCleanup(string $base,string $pepper):void {
    try {
        $db=openLive($base,false);
        Retention::run($db,new Accounts($db,$pepper,1,static fn()=>false),time());
        DeletionLog::export($db,$base,$pepper,time());
        RecoveryJournal::publish($base,$pepper,time());
    } catch (Throwable) {
        // Сбой виден в мониторинге по просроченной отметке. Не останавливаем обработку сообщений.
        fwrite(STDERR,"Maintenance failed: retention\n");
    }
}
function runMaintenance(array $args):int {
    try {
        if (__DIR__!==dirname(__DIR__,2).'/www/__REG_HOST__'||count($args)>3) return 1;
        $maintenance=false;
        // Только локальный планировщик и активный выпуск. Обновление страницы
        // проверяет закреплённого владельца и хеш всего файла, не трогает PWA.
        if (PHP_SAPI==='cli'&&count($args)===2&&in_array($args[1],['push','telegram-inbox'],true)
            &&!is_link(__FILE__)&&!is_link(__DIR__.'/index.html')&&is_file(__DIR__.'/index.html')
            &&hash_file('sha256',__DIR__.'/index.html')==='__INDEX_SHA__') {
            $page=__DIR__.'/requisites.html';
            $previous=is_file($page)&&!is_link($page)?(string)file_get_contents($page):'';
            if (Accounts::documentsMatch($previous,true,true)||
                (!str_contains($previous,'href="#age"')&&Accounts::documentsMatch($previous,true))) {
                ReleaseAssets::install(__DIR__,dirname(__DIR__,2).'/tusovka-live-v1','__MODERATOR_PIN__',true);
                clearstatcache(true,$page);
            }
            if (is_file($page)&&!is_link($page)) {
                $installed=(string)file_get_contents($page);
                $maintenance=Accounts::documentsMatch($installed,true)&&Accounts::operator($installed,'__MODERATOR_PIN__')!=='';
            }
        }
        if (count($args)===2&&$args[1]==='monitor') {
            $path=__DIR__.'/requisites.html';
            $html=is_file($path)&&!is_link($path)?(string)file_get_contents($path):'';
            $operator=Accounts::operator($html,'__MODERATOR_PIN__');
            [$base]=privateStorage(dirname(__DIR__,2));
            Watchdog::run($base,$operator,time());
            return 0;
        }
        if (($args[1]??'')==='telegram-inbox') {
            $path=__DIR__.'/requisites.html';
            if (count($args)!==2||PHP_SAPI!=='cli'||is_link(__FILE__)||is_link(__DIR__.'/index.html')||
                !is_file($path)||is_link($path)||hash_file('sha256',__DIR__.'/index.html')!=='__INDEX_SHA__') return 1;
            $html=(string)file_get_contents($path);
            $operator=Accounts::operator($html,'__MODERATOR_PIN__');
            if ($operator===''||!Accounts::documentsMatch($html,true)) return 1;
            [$base,$pepper]=privateStorage(dirname(__DIR__,2));
            if ($maintenance) scheduledCleanup($base,$pepper);
            $bot=TelegramBot::load($base);
            if (!$bot?->polling) return 0;
            $accounts=new Accounts(openLive($base,false),$pepper,1,static fn()=>false,$operator,true,$bot);
            TelegramBot::listen($accounts->telegramInbox(...));
            $accounts->telegramMenu();
            return 0;
        }
        if (str_starts_with($args[1]??'','telegram-')) {
            if (PHP_SAPI!=='cli'||is_link(__FILE__)||hash_file('sha256',__DIR__.'/index.html')!=='__INDEX_SHA__'||
                !Accounts::documentsMatch((string)file_get_contents(__DIR__.'/requisites.html'),true)) return 1;
            [$base]=privateStorage(dirname(__DIR__,2));
            TelegramBot::setup($base,$args[1],$args[2]??null);
            return 0;
        }
        if (count($args)===2&&$args[1]==='app-install') {
            if (PHP_SAPI!=='cli'||is_link(__FILE__)||!is_file(__DIR__.'/index.html')||
                hash_file('sha256',__DIR__.'/index.html')!=='__INDEX_SHA__') return 1;
            ReleaseAssets::install(__DIR__,dirname(__DIR__,2).'/tusovka-live-v1','__MODERATOR_PIN__');
            return 0;
        }
        $deliveryAllowed=false;
        if (count($args)===2&&$args[1]==='push') {
            $page=__DIR__.'/requisites.html';
            $deliveryAllowed=EXTERNAL_PUSH&&MEETING_NOTIFICATIONS&&is_file($page)&&!is_link($page)&&Accounts::documentsMatch((string)file_get_contents($page),true)
                &&is_file(__DIR__.'/index.html')&&hash_file('sha256',__DIR__.'/index.html')==='__INDEX_SHA__';
        }
        [$base,$secret]=privateStorage(dirname(__DIR__,2));
        if (count($args)===2&&in_array($args[1],['push-setup','push'],true)) {
            if ($maintenance) scheduledCleanup($base,$secret);
            return WebPush::maintenance($base,$secret,$args[1],$deliveryAllowed);
        }
        $audit=Backup::run($base,$secret,$args[1]??'',$args[2]??'');
        if ($audit!==null) {
            // Только время и имена таблиц, без строк и идентификаторов пользователей.
            printf("%s %s STALE %s MISSING %s\n",$args[1]==='verify-fresh'?'FRESH':'RESTORE',$audit['stamp'],
                implode(',',$audit['stale'])?:'0',implode(',',$audit['missing'])?:'0');
            if ($audit['stale']||$audit['missing']) return 2;
        }
        return 0;
    } catch (Throwable $e) {
        // Не выводим исключение, пути, содержимое базы или аргументы команды.
        $cause=match(true) {
            !extension_loaded('sodium')=>'sodium',
            !extension_loaded('pdo_sqlite')=>'pdo_sqlite',
            !method_exists('SQLite3','backup')=>'sqlite3',
            $e instanceof PDOException=>'sqlite',
            default=>'storage'
        };
        fwrite(STDERR,"Maintenance failed: $cause\n");
        return 1;
    }
}
function telegramWebhook(array $server):void {
    $web=__DIR__;
    if (($server['REQUEST_METHOD']??'')!=='POST'||($server['REQUEST_URI']??'')!=='/board.php'||
        ($server['HTTPS']??'')!=='on'||($server['HTTP_HOST']??'')!=='__REG_HOST__'||
        ($server['SCRIPT_FILENAME']??'')!==__FILE__||$web!==dirname($web,2).'/www/__REG_HOST__'||
        rtrim($server['DOCUMENT_ROOT']??'','/')!==$web||is_link($web)||is_link(__FILE__)||stat(__FILE__)['nlink']!==1||
        !preg_match('~^application/json(?:;.*)?$~iD',$server['CONTENT_TYPE']??'')||
        isset($server['HTTP_ORIGIN'])||isset($server['HTTP_COOKIE'])) reject(403,'forbidden');
    $path=$web.'/requisites.html';
    $html=is_file($path)&&!is_link($path)?(string)file_get_contents($path):'';
    if (hash_file('sha256',$web.'/index.html')!=='__INDEX_SHA__'||!Accounts::documentsMatch($html,true)) reject(503,'paused');
    [$base,$pepper]=privateStorage(dirname($web,2));
    $bot=TelegramBot::load($base);
    $secret=$server['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN'];
    if (!$bot||$bot->polling||!$bot->authentic($secret)) reject(403,'forbidden');
    $raw=file_get_contents('php://input',false,null,0,32769);
    $update=is_string($raw)&&strlen($raw)<=32768?json_decode($raw,true,12):null;
    if (is_array($update)&&isset($update['message'])) {
        $accounts=new Accounts(openLive($base,false),$pepper,1,static fn()=>false,Accounts::operator($html,'__MODERATOR_PIN__'),true,$bot);
        $accounts->telegramUpdate($secret,$update);
    }
    echo '{}';
}

function runLive():void {
    if (isset($_SERVER['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN'])) {
        telegramWebhook($_SERVER);
        return;
    }
    $route=validateRequest($_SERVER);
    $size=requestLimit($route);
    $raw=file_get_contents('php://input',false,null,0,$size+1);
    if ($raw===false||strlen($raw)>$size) reject(413,'format');
    $data=parseRequest($route,$raw);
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
    // Открытый справочник не читает профиль, закрытые поля встреч или базу.
    if ($route==='/board.php'&&($data===['op'=>'cityCatalog']||$data===['op'=>'cityMap'])) {
        $packed=base64_decode($data['op']==='cityCatalog'?'__CITY_CATALOG__':'__CITY_MAP__',true);
        if ($packed===false) reject(503,'unavailable');
        header('Vary: Accept-Encoding');
        if (preg_match('/(?:^|,)\s*gzip\s*(?:,|$)/i',$_SERVER['HTTP_ACCEPT_ENCODING']??'')) {
            header('Content-Encoding: gzip');
            echo $packed;
        } else echo gzdecode($packed,8388608);
        return;
    }
    $operator='';
    $auth=in_array($route,['/auth-api/session','/auth-api/verify','/auth-api/profile'],true);
    $review=$route==='/board.php' && in_array($data['op']??null,Board::REVIEW_OPS,true);
    $joining=$route==='/board.php'&&($data['op']??null)==='interest'
        &&($data['liked']??null)===true&&($data['participate']??null)===true;
    $boardOp=$route==='/board.php'?($data['op']??null):null;
    $contactFlow=in_array($boardOp,['telegramDelivery','telegramStatus','telegramStart','telegramCheck','telegramCancel','contacts','showContacts','unblockContacts','subscribe','notices','readNotices','arrival','rendezvous','feedback','pendingFeedback'],true);
    $requiresDocuments=$route==='/auth-api/start'||$removal||$joining||$contactFlow||in_array($boardOp,['save','setPublicAvatar','confirmAge','participantAvatar'],true);
    $contacts=false;
    if ($auth||$review||$requiresDocuments||in_array($boardOp,['get','list','publicProfile','interest','participants','directions','restoreHidden','blockContacts','unsubscribe','export','stop','stopAll','hideSignature','revokeContacts','removeOwnPortrait'],true)) {
        $path=$web.'/requisites.html';
        $html=is_file($path)&&!is_link($path)?(string)file_get_contents($path):'';
        $contacts=Accounts::documentsMatch($html,true);
        $documentsReady=$contacts;
        if ($contactFlow&&!$contacts) reject(503,'phonePaused');
        if ($requiresDocuments&&!$documentsReady) reject(503,'paused');
        if ($documentsReady) $operator=Accounts::operator($html,'__MODERATOR_PIN__');
        // Вход и изменение существующих профилей должны работать и во время замены документов.
        if ($auth&&!$documentsReady) unset($data['adult'],$data['agreement'],$data['privacy'],$data['photoPrivacy'],$data['avatarConsent']);
    }
    [$base,$pepper]=privateStorage($home);
    $db=openLive($base,false);
    $a=new Accounts($db,$pepper,DAILY_MAX,static fn(string $address,string $code,bool $deleting,bool $editing)=>deliver($mode,$address,$code,$deleting,$editing),$operator,$contacts,$contacts?TelegramBot::load($base):null);
    $board=new Board($db,$a,WebPush::forRequest($base,$pepper,$contacts&&EXTERNAL_PUSH&&MEETING_NOTIFICATIONS),MEETING_NOTIFICATIONS);
    $out=dispatch($a,$board,$route,$data,$token,$_SERVER['REMOTE_ADDR']??'',$_COOKIE[OwnerEmailCookie::NAME]??null);
    if ($route==='/auth-api/session') {
        if (!empty($out['user']['moderator'])) $out['monitor']=Watchdog::status($base);
        $out+=['mailReady'=>$ready,'moderationReady'=>$operator!=='','documentsReady'=>$documentsReady,'active'=>$active,'revision'=>'__REG_REVISION__'];
        if ($token==='' && $data===['checkBoard'=>true]) {
            // Та же выборка, что при открытии ленты, без выдачи карточек проверке выпуска.
            $out['boardReady']=is_array($board->handle(['op'=>'list'],''));
            $out['recoveryJournalReady']=RecoveryJournal::ready($base,time());
            $out['backupReady']=Backup::ready($base,time())&&$out['recoveryJournalReady'];
            $out['retentionReady']=Retention::ready($db,time());
            $out['mediaCleanupReady']=Retention::mediaReady($db,time());
            $out['contactCleanupReady']=Retention::contactsReady($db,time());
            $out['deletionLogReady']=DeletionLog::ready($db,time());
        }
    }
    foreach (responseCookies($route,$data,$token,$pepper,$out) as [$name,$value,$options])
        setcookie($name,$value,$options);
    echo json_encode($out,JSON_THROW_ON_ERROR);
}
