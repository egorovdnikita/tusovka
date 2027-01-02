<?php
declare(strict_types=1);

function validateRequest(array $server):string {
    if (($server['HTTPS']??'')!=='on'||($server['HTTP_HOST']??'')!=='__REG_HOST__'||
        ($server['HTTP_ORIGIN']??'')!=='https://__REG_HOST__'||
        ($server['HTTP_SEC_FETCH_SITE']??'same-origin')!=='same-origin') throw new ApiError(403,'origin');
    if (($server['REQUEST_METHOD']??'')!=='POST') throw new ApiError(405,'method');
    $route=$server['REQUEST_URI']??'';
    if (!in_array($route,['/board.php','/auth-api/start','/auth-api/verify','/auth-api/session','/auth-api/profile','/auth-api/logout'],true))
        throw new ApiError(404,'missing');
    if (!preg_match('~^application/json(?:\s*;\s*charset=utf-8)?$~iD',$server['CONTENT_TYPE']??''))
        throw new ApiError(415,'format');
    return $route;
}

function requestLimit(string $route):int {
    return match ($route) {
        '/board.php'=>4096,
        '/auth-api/profile','/auth-api/verify'=>164096,
        default=>2048
    };
}

function validateMeetingPoint(mixed $point):void {
    if ($point===null) return;
    if (!is_array($point)||count($point)!==2) throw new ApiError(400,'fields');
    foreach (['lat'=>[61.77,62.275],'lng'=>[129.38,129.97]] as $key=>[$min,$max]) {
        $n=$point[$key]??null;
        if ((!is_int($n)&&!is_float($n))||!is_finite($n)||$n<$min||$n>$max) throw new ApiError(400,'fields');
    }
}

function parseRequest(string $route,string $raw):array {
    if (strlen($raw)>requestLimit($route)) throw new ApiError(413,'format');
    $data=json_decode($raw,true,4);
    if (!is_array($data)||!str_starts_with(ltrim($raw),'{')) throw new ApiError(400,'format');
    $portrait=in_array($route,['/auth-api/profile','/auth-api/verify'],true)&&is_string($data['portrait']??null)
        &&strlen($data['portrait'])<=160000&&strlen($raw)-strlen($data['portrait'])<=2048;
    if (!$portrait&&strlen($raw)>2048&&($route!=='/board.php'||($data['op']??null)!=='save')) throw new ApiError(413,'format');
    foreach ($data as $key=>$value) {
        if ($key==='signature'&&$route==='/board.php'&&($data['op']??null)==='save') {
            if (!is_array($value)||count($value)!==4||count(array_filter($value,'is_string'))!==4||
                array_diff(array_keys($value),['name','emoji','avatarColor','statusEmoji'])) throw new ApiError(400,'format');
            continue;
        }
        if ($key==='point'&&$route==='/board.php'&&($data['op']??null)==='save') {
            validateMeetingPoint($value);
            continue;
        }
        if (!is_string($key)||is_array($value)) throw new ApiError(400,'format');
    }
    $remember=count($data)===2&&isset($data['profileId'],$data['rememberEmail'])&&
        is_string($data['profileId'])&&is_string($data['rememberEmail']);
    if (($route==='/auth-api/logout'&&$data!==[])||
        ($route==='/auth-api/session'&&$data!==[]&&$data!==['checkBoard'=>true]&&!$remember)||
        ($route==='/board.php'&&!is_string($data['op']??null))) throw new ApiError(400,'format');
    return $data;
}

trait RequestLimits {
    // Отдельная транзакция учитывает и неуспешные попытки. Сводка обращений к фото не хранит источник запроса.
    public function limitRequests(string $route,array $data,string $token,string $ip):void {
        $action=$route==='/board.php'?($data['op']??null):$route;
        if ($route==='/board.php'&&(!is_string($action)||str_starts_with($action,'/'))) throw new ApiError(400,'fields');
        // Обычная проверка сессии, в том числе фоновая, не расходует лимит.
        if ($route==='/auth-api/session'&&array_key_exists('rememberEmail',$data)) $action='/auth-api/session:remember';
        $max=match ($action) {
            '/auth-api/session:remember'=>5,
            '/auth-api/start'=>12, '/auth-api/verify'=>25,
            '/auth-api/profile'=>12, 'requestRemoval'=>6, 'removeProfile'=>12,
            'confirmAge'=>6, 'setPublicAvatar'=>20, 'interest'=>60, 'directions'=>60, 'report'=>12, 'restoreHidden'=>30, 'export'=>5, 'logoutOthers'=>5,
            'portraits','removeOwnPortrait','removePortrait','queue','caseList','caseHistory','incidents'=>60, 'decide','caseAction','incidentAction'=>30,
            'telegramDelivery'=>30,'telegramStatus'=>5,'telegramStart'=>3,'telegramCancel'=>10,'telegramCheck'=>10,'contacts'=>20,'revokeContacts'=>10,'blockContacts'=>15,'unblockContacts'=>15,'showContacts'=>10,'rendezvous'=>30,'arrival'=>12,'feedback'=>10,'pendingFeedback'=>30,
            'notices'=>30,'readNotices'=>15,'subscribe'=>5,'unsubscribe'=>10,
            default=>0
        };
        if (!$max) return;
        if ($action==='/auth-api/start'||$action==='/auth-api/verify') {
            $source=inet_pton($ip);
            if (!$source) throw new ApiError(503,'unavailable');
        } else {
            $source=$this->session($token)['email_hash']??null;
            if (!$source) throw new ApiError(401,'profile');
        }
        $this->takeLimit($this->digest('rate:'.$action,$source),$max);
    }
    public function observeRequest(string $op,int $status):void {
        try { SafetySignals::record($this->db,$op,$status,time()); }
        catch (Throwable) { error_log('Safety counters unavailable'); }
    }
    private function takeLimit(string $key,int $max,int $seconds=60):void {
        $this->atomic(function()use($key,$max,$seconds){
            $now=time();
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_request_limits (
                bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
            ); CREATE INDEX IF NOT EXISTS request_expiry ON tvs_request_limits(expires)');
            $this->query('DELETE FROM tvs_request_limits WHERE expires<=?',$now);
            $row=$this->query('SELECT hits,expires FROM tvs_request_limits WHERE bucket=?',$key)->fetch(PDO::FETCH_ASSOC);
            if ($row&&$row['hits']>=$max) throw new ApiError(429,'slowDown',max(1,$row['expires']-$now));
            $this->query('INSERT INTO tvs_request_limits VALUES(?,1,?)
                ON CONFLICT(bucket) DO UPDATE SET hits=hits+1',$key,$now+$seconds);
        });
    }
}

// Дополнительная cookie не служит для входа. Она расшифровывается только
// в уже проверенной сессии и перестаёт подходить после смены её токена.
final class OwnerEmailCookie {
    public const NAME='__Host-tusovka_owner_email';

    private static function key(string $secret):string {
        return hash_hkdf('sha256',$secret,SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_KEYBYTES,'tusovka-owner-email-v1');
    }

    public static function seal(string $address,string $token,int $expires,string $secret):string {
        $nonce=random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);
        $cipher=sodium_crypto_aead_xchacha20poly1305_ietf_encrypt(
            $address,$token.':'.$expires,$nonce,self::key($secret));
        return sodium_bin2base64($nonce.$cipher,SODIUM_BASE64_VARIANT_URLSAFE_NO_PADDING);
    }

    public static function read(mixed $cookie,string $token,int $expires,string $secret):?string {
        if (!is_string($cookie)||$cookie===''||strlen($cookie)>400||$expires<=time()||
            !function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_decrypt')) return null;
        try {
            $bytes=sodium_base642bin($cookie,SODIUM_BASE64_VARIANT_URLSAFE_NO_PADDING);
            $n=SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
            if (strlen($bytes)<=$n+SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES) return null;
            $address=sodium_crypto_aead_xchacha20poly1305_ietf_decrypt(
                substr($bytes,$n),$token.':'.$expires,substr($bytes,0,$n),self::key($secret));
            return $address===false?null:$address;
        } catch (SodiumException) {
            return null;
        }
    }
}
