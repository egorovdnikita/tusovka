<?php
declare(strict_types=1);

// Только подтверждение контакта в уже открытом профиле. Нет операций входа.
final class TelegramBot {
    public const NAME='TusovkaTechVerifyBot';
    private const WEBHOOK='https://__REG_HOST__/board.php';
    public function __construct(private Closure $request,private string $secret,public readonly bool $pilot=false,
        public readonly bool $polling=false,private ?string $base=null) {}
    public function authentic(mixed $header):bool {
        return is_string($header)&&$this->secret!==''&&hash_equals($this->secret,$header);
    }
    private static function privateFile(string $base,string $name):string {
        $path=$base.'/'.$name;
        if (!is_file($path)||is_link($path)||realpath($path)!==$path||(fileperms($path)&0077)!==0||
            stat($path)['nlink']!==1||filesize($path)>256) return '';
        return trim((string)file_get_contents($path));
    }
    public static function load(string $base,bool $setup=false):?self {
        if (!function_exists('curl_exec')||!function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt')) return null;
        if (!$setup&&!is_file($base.'/telegram.enabled')) return null;
        $key=self::privateFile($base,'telegram.token');
        if (!preg_match('/^[1-9][0-9]{5,15}:[A-Za-z0-9_-]{30,64}$/D',$key)) return null;
        $secret=hash_hmac('sha256','webhook:'.self::WEBHOOK,$key);
        $mode=$setup?'':self::privateFile($base,'telegram.enabled');
        $polling=hash_equals(hash_hmac('sha256','poll-pilot:'.self::WEBHOOK,$key),$mode);
        $pilot=$polling||hash_equals(hash_hmac('sha256','pilot:'.self::WEBHOOK,$key),$mode);
        if (!$setup&&!$pilot&&!hash_equals(hash_hmac('sha256','enabled:'.self::WEBHOOK,$key),$mode)) return null;
        return new self(static function(string $method,array $params)use($key){
            $curl=curl_init('https://api.telegram.org/bot'.$key.'/'.$method);
            $bytes='';
            $limit=$method==='getUpdates'?1048576:65536;
            curl_setopt_array($curl,[
                CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,CURLOPT_FOLLOWLOCATION=>false,
                CURLOPT_POST=>true,CURLOPT_HTTPHEADER=>['Content-Type: application/json'],
                CURLOPT_POSTFIELDS=>json_encode((object)$params,JSON_THROW_ON_ERROR),
                CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>6,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
                CURLOPT_WRITEFUNCTION=>static function($c,$chunk)use(&$bytes,$limit){
                    if (strlen($bytes)+strlen($chunk)>$limit) return 0;
                    $bytes.=$chunk;return strlen($chunk);
                }]);
            if (curl_exec($curl)===false||curl_getinfo($curl,CURLINFO_RESPONSE_CODE)!==200) throw new ApiError(503,'telegramUnavailable');
            $response=json_decode($bytes,true,32);
            if (($response['ok']??null)!==true) throw new ApiError(503,'telegramUnavailable');
            return $response['result']??null;
        },$secret,$pilot,$polling,$base);
    }
    // При отказе Telegram не записываем URL с токеном и тело ответа в журнал.
    private function ask(string $method,array $params=[]):mixed {
        try {return ($this->request)($method,$params);}
        catch(Throwable){throw new ApiError(503,'telegramUnavailable');}
    }
    // Не передаём клиенту адрес, IP, описание ошибки или данные других чатов.
    public function webhookStatus():array {
        $info=$this->ask('getWebhookInfo');
        if (!is_array($info)||!is_int($info['pending_update_count']??null)) throw new ApiError(503,'telegramUnavailable');
        $message=$info['last_error_message']??'';
        $error=match(true) {
            $message==='' => null,
            preg_match('/(?:webhook|response)[^0-9]*([345][0-9]{2})\b/i',$message,$status)===1 => 'http'.$status[1],
            preg_match('/ssl|certificate|tls/i',$message)===1 => 'tls',
            preg_match('/timed? ?out/i',$message)===1 => 'timeout',
            preg_match('/connect/i',$message)===1 => 'connection',
            default => 'other'
        };
        return ['configured'=>($info['url']??null)===($this->polling?'':self::WEBHOOK),'polling'=>$this->polling,
            'pending'=>$info['pending_update_count'],'error'=>$error,'errorAt'=>(int)($info['last_error_date']??0)];
    }
    public static function setup(string $base,string $command):void {
        if (PHP_SAPI!=='cli'||!in_array($command,['telegram-check','telegram-pilot','telegram-poll-pilot','telegram-enable'],true)) throw new RuntimeException();
        $enable=$command!=='telegram-check';
        $polling=$command==='telegram-poll-pilot';
        $pilot=$polling||$command==='telegram-pilot';
        $bot=self::load($base,true);
        if (!$bot) throw new RuntimeException();
        $me=$bot->ask('getMe');
        if (($me['is_bot']??null)!==true||strcasecmp($me['username']??'',self::NAME)!==0) throw new RuntimeException();
        $info=$bot->ask('getWebhookInfo');
        if (!in_array($info['url']??null,['',self::WEBHOOK],true)) throw new RuntimeException();
        if ($enable) {
            if ($polling) {
                // Только для уже включённого пилота этого бота. Не сбрасываем очередь при смене транспорта.
                if (!self::load($base)?->pilot) throw new RuntimeException();
                if ($info['url']!==''&&$bot->ask('deleteWebhook',['drop_pending_updates'=>false])!==true)
                    throw new RuntimeException();
                if (($bot->ask('getWebhookInfo')['url']??null)!=='') throw new RuntimeException();
            } elseif ($bot->ask('setWebhook',['url'=>self::WEBHOOK,'secret_token'=>$bot->secret,
                'allowed_updates'=>['message'],'max_connections'=>4])!==true||
                ($bot->ask('getWebhookInfo')['url']??'')!==self::WEBHOOK) throw new RuntimeException();
            $key=self::privateFile($base,'telegram.token');
            if (!hash_equals($bot->secret,hash_hmac('sha256','webhook:'.self::WEBHOOK,$key))) throw new RuntimeException();
            $prefix=$polling?'poll-pilot:':($pilot?'pilot:':'enabled:');
            self::mark($base,'telegram.enabled',hash_hmac('sha256',$prefix.self::WEBHOOK,$key));
        }
        self::mark($base,'telegram.checked',self::NAME.' '.time().' '.$command);
    }
    private static function mark(string $base,string $name,string $text):void {
        $tmp=$base.'/.tg-'.bin2hex(random_bytes(12));
        $f=fopen($tmp,'xb');
        if (!$f) throw new RuntimeException();
        try {
            if (!chmod($tmp,0600)||fwrite($f,$text)!==strlen($text)||!fflush($f)||!rename($tmp,$base.'/'.$name))
                throw new RuntimeException();
        } finally {fclose($f);if(is_file($tmp))unlink($tmp);}
    }
    // Вызывается только из активной проверки. Одновременно очередь читает один процесс.
    public function poll(Closure $receive):void {
        if (!$this->polling||!$this->pilot) throw new ApiError(503,'telegramUnavailable');
        $lock=null;
        if ($this->base!==null) {
            $lock=fopen($this->base.'/telegram.enabled','rb');
            if (!$lock) throw new ApiError(503,'telegramUnavailable');
            if (!flock($lock,LOCK_EX|LOCK_NB)) { fclose($lock);return; }
        }
        try {
            $params=['offset'=>0,'timeout'=>1,'limit'=>5,'allowed_updates'=>['message']];
            $updates=$this->ask('getUpdates',$params);
            if (!is_array($updates)||!array_is_list($updates)) throw new ApiError(503,'telegramUnavailable');
            $offset=0;
            foreach ($updates as $update) {
                $id=$update['update_id']??null;
                if (!is_int($id)||$id<0||$id>=PHP_INT_MAX) throw new ApiError(503,'telegramUnavailable');
                if (isset($update['message'])) $receive($update);
                $offset=max($offset,$id+1);
            }
            // Подтверждаем только разобранную пачку. При потере ответа повтор защищён записью в БД.
            if ($offset) $this->ask('getUpdates',['offset'=>$offset,'timeout'=>0,'limit'=>1]+$params);
        } finally {
            if (is_resource($lock)) fclose($lock);
        }
    }
    public static function validName(mixed $name):bool {
        return is_string($name)&&preg_match('/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/D',$name)===1;
    }
    public function send(int $chat,?string $code):void {
        $text=$code===null?'Для подключения к «Тусовке» задай имя пользователя в настройках Telegram и запусти проверку заново.':
            "Код привязки Telegram к «Тусовке» — $code. Введи его только на tusovka.tech в своём открытом профиле. Никому не сообщай код. Если ты не запрашивал привязку, проигнорируй сообщение.";
        $response=$this->ask('sendMessage',['chat_id'=>$chat,'text'=>$text,'protect_content'=>true,
            'link_preview_options'=>['is_disabled'=>true]]);
        if (!isset($response['message_id'])) throw new ApiError(503,'telegramUnavailable');
    }
    public function matches(int $chat,string $name):bool {
        $current=$this->ask('getChat',['chat_id'=>$chat]);
        if (($current['type']??null)!=='private'||($current['id']??null)!==$chat) throw new ApiError(503,'telegramUnavailable');
        return strcasecmp($current['username']??'',$name)===0;
    }
}
