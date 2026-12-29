<?php
declare(strict_types=1);

// Сервису доставки передаётся только пустой сигнал. Содержание всегда загружается с сайта после входа.
final class WebPush {
    private const HOSTS=['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com'];
    private function __construct(private string $base,private string $secret,private string $public,private bool $enabled){}
    private static function b64(string $s):string {return rtrim(strtr(base64_encode($s),'+/','-_'),'=');}
    private static function privateFile(string $file):bool {
        return is_file($file)&&!is_link($file)&&stat($file)['nlink']===1&&(fileperms($file)&0777)===0600;
    }
    public static function forRequest(string $base,string $secret,bool $active):?self {
        if (!$active||!function_exists('sodium_crypto_secretbox')||!function_exists('openssl_sign')) return new self($base,$secret,'',false);
        $path=$base.'/push.public';
        // Включение отдельно от создания ключа. Владелец разрешает доставку только после правовой проверки.
        $flag=$base.'/push.enabled';
        $public=self::privateFile($path)?(string)file_get_contents($path):'';
        $enabled=preg_match('/^B[A-Za-z0-9_-]{86}$/D',$public)&&self::privateFile($base.'/push.pem')
            &&self::privateFile($flag)&&file_get_contents($flag)==="approved-v1\n"&&function_exists('curl_exec');
        return new self($base,$secret,$public,(bool)$enabled);
    }
    private static function setup(string $base):int {
        if (PHP_SAPI!=='cli'||!function_exists('openssl_pkey_new')||!function_exists('curl_exec')||!function_exists('sodium_crypto_secretbox')) return 1;
        $path=$base.'/push.pem';
        if (!file_exists($path)&&!is_link($path)&&!file_exists($base.'/push.public')) {
            $key=openssl_pkey_new(['private_key_type'=>OPENSSL_KEYTYPE_EC,'curve_name'=>'prime256v1']);
            if (!$key||!openssl_pkey_export($key,$pem)) return 1;
            self::createPrivate($path,$pem);
        }
        if (!self::privateFile($path)) return 1;
        $key=openssl_pkey_get_private(file_get_contents($path));
        if (!$key) return 1;
        $ec=openssl_pkey_get_details($key)['ec']??[];
        if (($ec['curve_name']??'')!=='prime256v1') return 1;
        $public=self::b64("\4".str_pad($ec['x'],32,"\0",STR_PAD_LEFT).str_pad($ec['y'],32,"\0",STR_PAD_LEFT));
        $pub=$base.'/push.public';
        if (!file_exists($pub)&&!is_link($pub)) self::createPrivate($pub,$public);
        if (!self::privateFile($pub)||file_get_contents($pub)!==$public) return 1;
        if (!openssl_sign('webpush-check',$signature,$key,OPENSSL_ALGO_SHA256)
            ||openssl_verify('webpush-check',$signature,openssl_pkey_get_details($key)['key'],OPENSSL_ALGO_SHA256)!==1) return 1;
        return 0;
    }
    private static function createPrivate(string $path,string $data):void {
        $f=fopen($path,'xb');
        if (!$f) throw new RuntimeException();
        try {if (!chmod($path,0600)||fwrite($f,$data)!==strlen($data)||!fflush($f)) throw new RuntimeException();}
        finally {fclose($f);}
    }
    private static function exists(PDO $db):bool {
        return (bool)$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_push_subscriptions'")->fetchColumn();
    }
    private function session(string $token):string {return hash_hmac('sha256',"session\0".$token,$this->secret);}
    public function state(PDO $db,string $owner,string $token):?array {
        $on=false;
        if (self::exists($db)) {
            $q=$db->prepare('SELECT 1 FROM tvs_push_subscriptions WHERE member_id=? AND session_id=?');
            $q->execute([$owner,$this->session($token)]);$on=(bool)$q->fetchColumn();
        }
        return $on||$this->enabled?['key'=>$this->enabled?$this->public:null,'subscribed'=>$on]:null;
    }
    public static function host(mixed $url):string {
        if (!is_string($url)||strlen($url)>1600||!preg_match('~^https://([a-z0-9.-]+)/([a-zA-Z0-9_:/=+.-]{12,})$~D',$url,$m)
            ||!in_array($m[1],self::HOSTS,true)||str_contains($m[2],'..')) throw new ApiError(400,'fields');
        $prefix=match($m[1]) {
            'web.push.apple.com'=>'Q', 'fcm.googleapis.com'=>'fcm/send/',default=>'wpush/'
        };
        if ($m[1]!=='web.push.apple.com'&&!str_starts_with($m[2],$prefix)) throw new ApiError(400,'fields');
        return $m[1];
    }
    private function endpointKey(string $session):string {
        return hash_hkdf('sha256',$this->secret,SODIUM_CRYPTO_SECRETBOX_KEYBYTES,'push-endpoint-v1:'.$session);
    }
    public function change(PDO $db,string $owner,string $token,array $a):array {
        $session=$this->session($token);
        if ($a['op']==='unsubscribe') {
            if (self::exists($db)) $db->prepare('DELETE FROM tvs_push_subscriptions WHERE session_id=? AND member_id=?')->execute([$session,$owner]);
            return ['subscribed'=>false];
        }
        if (!$this->enabled) throw new ApiError(503,'pushPaused');
        if (($a['consent']??'')!==Accounts::CONTACTS) throw new ApiError(422,'consent');
        $endpoint=$a['endpoint']??null;
        self::host($endpoint);
        $db->exec('CREATE TABLE IF NOT EXISTS tvs_push_subscriptions(
            session_id TEXT PRIMARY KEY REFERENCES tvs_email_sessions(digest) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            tag TEXT NOT NULL UNIQUE, endpoint TEXT NOT NULL, since INTEGER NOT NULL, consent TEXT NOT NULL,
            sent INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0)');
        $nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        $sealed=base64_encode($nonce.sodium_crypto_secretbox($endpoint,$nonce,$this->endpointKey($session)));
        $now=time();
        $db->prepare('INSERT OR REPLACE INTO tvs_push_subscriptions(session_id,member_id,tag,endpoint,since,consent,sent)
            VALUES(?,?,?,?,?,?,?)')->execute([$session,$owner,hash_hmac('sha256',$endpoint,$this->secret),$sealed,$now,Accounts::CONTACTS,$now]);
        return ['subscribed'=>true];
    }

    // OpenSSL подписывает ES256 в ASN.1 DER. Для заголовка VAPID нужны два числа по 32 байта.
    private function authorization(string $host,int $now):string {
        $jwt=self::b64('{"typ":"JWT","alg":"ES256"}').'.'.self::b64(json_encode([
            'aud'=>'https://'.$host,'exp'=>$now+3600,'sub'=>'mailto:'.SENDER
        ],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
        $key=file_get_contents($this->base.'/push.pem');
        if (!openssl_sign($jwt,$der,$key,OPENSSL_ALGO_SHA256)||ord($der[0])!==48||ord($der[1])!==strlen($der)-2)
            throw new RuntimeException();
        $pos=2;$raw='';
        for ($i=0;$i<2;$i++) {
            if (ord($der[$pos++])!==2) throw new RuntimeException();
            $len=ord($der[$pos++]);$part=ltrim(substr($der,$pos,$len),"\0");$pos+=$len;
            if (!$len||strlen($part)>32) throw new RuntimeException();
            $raw.=str_pad($part,32,"\0",STR_PAD_LEFT);
        }
        if ($pos!==strlen($der)) throw new RuntimeException();
        return 'Authorization: vapid t='.$jwt.'.'.self::b64($raw).', k='.$this->public;
    }
    private function send(array $row,int $now):int {
        $raw=base64_decode($row['endpoint'],true);$n=SODIUM_CRYPTO_SECRETBOX_NONCEBYTES;
        $endpoint=sodium_crypto_secretbox_open(substr($raw,$n),substr($raw,0,$n),$this->endpointKey($row['session_id']));
        $host=self::host($endpoint);
        $curl=curl_init($endpoint);
        curl_setopt_array($curl,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>'',CURLOPT_FOLLOWLOCATION=>false,
            CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>6,CURLOPT_PROXY=>'',CURLOPT_SSL_VERIFYHOST=>2,CURLOPT_SSL_VERIFYPEER=>true,
            CURLOPT_HTTPHEADER=>[$this->authorization($host,$now),'TTL: 300','Content-Length: 0','Content-Type:','Urgency: normal'],
            CURLOPT_WRITEFUNCTION=>static fn($h,$s)=>strlen($s)]);
        return curl_exec($curl)?(int)curl_getinfo($curl,CURLINFO_RESPONSE_CODE):0;
    }
    private function dispatchDue(PDO $db,int $now):void {
        if (!$this->enabled||!self::exists($db)) return;
        $db->prepare('DELETE FROM tvs_push_subscriptions WHERE consent<>? OR session_id NOT IN
            (SELECT digest FROM tvs_email_sessions WHERE expires>?)')->execute([Accounts::CONTACTS,$now]);
        $board=new Board($db,new Accounts($db,$this->secret,1,static fn()=>false,'',true));
        $q=$db->prepare('SELECT * FROM tvs_push_subscriptions WHERE next_try<=? ORDER BY next_try,session_id LIMIT 100');
        $q->execute([$now]);$rows=$q->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as $r) {
            if (time()-$now>=48) break;
            $latest=(int)$r['sent'];
            foreach ($board->noticeList($r['member_id'],$now) as $notice)
                if ($notice['at']>$now-900) $latest=max($latest,$notice['at']);
            $where=' WHERE session_id=? AND tag=? AND sent=?';
            $bind=[$r['session_id'],$r['tag'],$r['sent']];
            if ($latest<=(int)$r['sent']) {
                $db->prepare('UPDATE tvs_push_subscriptions SET next_try=?'.$where)->execute([$now+45,...$bind]);continue;
            }
            $claim=$db->prepare('UPDATE tvs_push_subscriptions SET next_try=?'.$where.' AND next_try<=? AND consent=?
                AND EXISTS(SELECT 1 FROM tvs_email_sessions s JOIN tvs_email_users u ON u.email_hash=s.email_hash
                    WHERE s.digest=session_id AND u.id=member_id AND s.expires>?)');
            $claim->execute([$now+90,...$bind,$now,Accounts::CONTACTS,time()]);
            if (!$claim->rowCount()) continue;
            $status=$this->send($r,$now);
            if ($status===404||$status===410) $db->prepare('DELETE FROM tvs_push_subscriptions'.$where)->execute($bind);
            else {
                $success=$status>=200&&$status<300;
                $tries=$success?0:min(5,1+(int)$r['attempts']);
                $db->prepare('UPDATE tvs_push_subscriptions SET sent=?,attempts=?,next_try=?'.$where)
                    ->execute([$success?$latest:$r['sent'],$tries,$now+60*(1<<$tries),...$bind]);
            }
        }
    }
    public static function maintenance(string $base,string $secret,string $action):int {
        if (PHP_SAPI!=='cli') return 1;
        if ($action==='push-setup') return self::setup($base);
        if ($action!=='push') return 1;
        $push=self::forRequest($base,$secret,true);
        if (!$push) return 1;
        if ($push->public===''||!self::privateFile($base.'/push.pem')) return 1;
        if ($push->enabled) $push->dispatchDue(openLive($base,false),time());
        // Отметка выполнения не содержит сведений об устройствах или встречах.
        $stamp=$base.'/push.checked';
        if (!file_exists($stamp)&&!is_link($stamp)) self::createPrivate($stamp,'');
        if (!self::privateFile($stamp)||!touch($stamp)) return 1;
        return 0;
    }
}
