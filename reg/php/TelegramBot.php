<?php
declare(strict_types=1);

// Только подтверждение контакта в уже открытом профиле. Нет операций входа.
final class TelegramBot {
    // Общий выключатель перед чтением настроек, в том числе для CLI и webhook.
    public const PAUSED=true;
    public const NAME='TusovkaTechVerifyBot';
    private const WEBHOOK='https://__REG_HOST__/board.php';
    // Новая команда не принимает прежнюю метку общего webhook. Обе метки пилота сохраняются.
    private const MODES=['telegram-pilot'=>'pilot:','telegram-poll-pilot'=>'poll-pilot:','telegram-poll-public'=>'poll-public:'];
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
    private static function configuredMode(string $key,string $marker):?string {
        foreach (self::MODES as $mode=>$prefix) {
            if (hash_equals(hash_hmac('sha256',$prefix.self::WEBHOOK,$key),$marker)) return $mode;
        }
        return null;
    }
    public static function load(string $base,bool $setup=false):?self {
        if (self::PAUSED) return null;
        if (!function_exists('curl_exec')||!function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt')) return null;
        if (!$setup&&!is_file($base.'/telegram.enabled')) return null;
        $key=self::privateFile($base,'telegram.token');
        if (!preg_match('/^[1-9][0-9]{5,15}:[A-Za-z0-9_-]{30,64}$/D',$key)) return null;
        $secret=hash_hmac('sha256','webhook:'.self::WEBHOOK,$key);
        $mode=$setup?null:self::configuredMode($key,self::privateFile($base,'telegram.enabled'));
        if (!$setup&&$mode===null) return null;
        $polling=in_array($mode,['telegram-poll-pilot','telegram-poll-public'],true);
        $pilot=in_array($mode,['telegram-pilot','telegram-poll-pilot'],true)
            ||!hash_equals(hash_hmac('sha256','v30-public:'.self::WEBHOOK,$key),self::privateFile($base,'telegram.public'));
        return new self(static function(string $method,array $params)use($key){
            $curl=curl_init('https://api.telegram.org/bot'.$key.'/'.$method);
            $bytes='';
            $limit=$method==='getUpdates'?1048576:65536;
            curl_setopt_array($curl,[
                CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,CURLOPT_FOLLOWLOCATION=>false,
                CURLOPT_POST=>true,CURLOPT_HTTPHEADER=>['Content-Type: application/json'],
                CURLOPT_POSTFIELDS=>json_encode((object)$params,JSON_THROW_ON_ERROR),
                CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>6+($method==='getUpdates'?($params['timeout']??0):0),CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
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
    // Публичный режим требует явного подтверждения и работающего опроса этого же бота.
    // Не меняем webhook и не очищаем очередь при расширении доступа.
    private function configure(string $command,?string $confirmation,?self $current):void {
        $public=$command==='telegram-poll-public';
        if (($command!=='telegram-check'&&!isset(self::MODES[$command]))||
            $confirmation!==($public?'--confirm-public':null)) throw new RuntimeException();
        if ($public&&(!$current?->polling||!hash_equals($this->secret,$current->secret))) throw new RuntimeException();
        $me=$this->ask('getMe');
        if (($me['is_bot']??null)!==true||strcasecmp($me['username']??'',self::NAME)!==0) throw new RuntimeException();
        $info=$this->ask('getWebhookInfo');
        if (!in_array($info['url']??null,['',self::WEBHOOK],true)||($public&&$info['url']!=='')) throw new RuntimeException();
        if ($command==='telegram-poll-pilot') {
            // Переход с пилота webhook либо возврат из общего режима в пилот.
            if (!$current||!hash_equals($this->secret,$current->secret)) throw new RuntimeException();
            if ($info['url']!==''&&$this->ask('deleteWebhook',['drop_pending_updates'=>false])!==true)
                throw new RuntimeException();
            if (($this->ask('getWebhookInfo')['url']??null)!=='') throw new RuntimeException();
        }
        if ($command==='telegram-pilot'&&($this->ask('setWebhook',['url'=>self::WEBHOOK,'secret_token'=>$this->secret,
            'allowed_updates'=>['message'],'max_connections'=>4])!==true||
            ($this->ask('getWebhookInfo')['url']??'')!==self::WEBHOOK)) throw new RuntimeException();
    }
    public static function setup(string $base,string $command,?string $confirmation=null):void {
        if (PHP_SAPI!=='cli') throw new RuntimeException();
        $bot=self::load($base,true);
        if (!$bot) throw new RuntimeException();
        $bot->configure($command,$confirmation,self::load($base));
        if ($command!=='telegram-check') {
            $key=self::privateFile($base,'telegram.token');
            if (!hash_equals($bot->secret,hash_hmac('sha256','webhook:'.self::WEBHOOK,$key))) throw new RuntimeException();
            self::mark($base,'telegram.enabled',hash_hmac('sha256',self::MODES[$command].self::WEBHOOK,$key));
            if ($command==='telegram-poll-public') self::mark($base,'telegram.public',hash_hmac('sha256','v30-public:'.self::WEBHOOK,$key));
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
    // Один запуск планировщика обслуживает минуту. Telegram возвращает команду сразу,
    // даже если до конца ожидания ещё несколько секунд.
    public static function listen(Closure $poll,?Closure $clock=null):void {
        if (PHP_SAPI!=='cli') return;
        $clock??=static fn()=>hrtime(true)/1e9;
        $end=$clock()+60;
        // Ограничиваем и время, и число запросов при мгновенных пустых ответах прокси.
        for ($i=0;$i<120;$i++) {
            $remaining=(int)($end-$clock());
            if ($remaining<1) break;
            if (!$poll(min(20,$remaining))) usleep(250000);
        }
    }
    // У вкладки проверки и планировщика общая блокировка. Очередь читает один процесс.
    public function poll(Closure $receive,?int $backgroundWait=null):bool {
        $background=$backgroundWait!==null;
        if ($background&&(PHP_SAPI!=='cli'||$backgroundWait<0||$backgroundWait>20)) throw new InvalidArgumentException();
        if (!$this->polling) throw new ApiError(503,'telegramUnavailable');
        $lock=null;
        if ($this->base!==null) {
            $lock=fopen($this->base.'/telegram.enabled','rb');
            if (!$lock) throw new ApiError(503,'telegramUnavailable');
            if (!flock($lock,LOCK_EX|LOCK_NB)) { fclose($lock);return false; }
        }
        try {
            $params=['offset'=>0,'timeout'=>$backgroundWait??1,'limit'=>$background?20:5,'allowed_updates'=>['message']];
            $updates=$this->ask('getUpdates',$params);
            if (!is_array($updates)||!array_is_list($updates)) throw new ApiError(503,'telegramUnavailable');
            // За время ожидания оператор мог выключить бота или вернуть проверку только для себя.
            if ($this->base!==null) {
                clearstatcache(true);
                $current=self::load($this->base);
                if (!$current?->polling||$current->pilot!==$this->pilot||!hash_equals($this->secret,$current->secret))
                    throw new ApiError(503,'telegramUnavailable');
            }
            $offset=0;
            foreach ($updates as $update) {
                $id=$update['update_id']??null;
                if (!is_int($id)||$id<0||$id>=PHP_INT_MAX) throw new ApiError(503,'telegramUnavailable');
                if (isset($update['message'])) $receive($update);
                $offset=max($offset,$id+1);
            }
            // Подтверждаем только разобранную пачку. При потере ответа повтор защищён записью в БД.
            if ($offset) $this->ask('getUpdates',['offset'=>$offset,'timeout'=>0,'limit'=>1]+$params);
            // Только время успешной фоновой проверки. Без идентификаторов чатов, команд и кодов.
            if ($background&&$this->base!==null) self::mark($this->base,'telegram-inbox.checked',(string)time());
            return true;
        } finally {
            if (is_resource($lock)) fclose($lock);
        }
    }
    public static function validName(mixed $name):bool {
        return is_string($name)&&preg_match('/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/D',$name)===1;
    }
    // Только фиксированные шаблоны и цифры. Не включаем данные профиля, встречи и ссылку проверки.
    private function message(int $chat,string $text,array $buttons=[]):void {
        $params=['chat_id'=>$chat,'text'=>$text,'parse_mode'=>'HTML','protect_content'=>true,
            'link_preview_options'=>['is_disabled'=>true]];
        if ($buttons) $params['reply_markup']=['inline_keyboard'=>$buttons];
        $response=$this->ask('sendMessage',$params);
        if (!isset($response['message_id'])) throw new ApiError(503,'telegramUnavailable');
    }
    public function send(int $chat,?string $code,int $expires):void {
        if ($expires<=time()) throw new ApiError(410,'telegramExpired');
        if ($code===null) {
            $this->message($chat,"<b>Нужно имя пользователя</b>\n\nЗадай @username в настройках Telegram. Затем вернись в «Тусовку» и начни проверку заново.");
            return;
        }
        if (!preg_match('/^[0-9]{6}$/D',$code)) throw new ApiError(400,'telegramCode');
        $until=(new DateTimeImmutable('@'.$expires))->setTimezone(new DateTimeZone('Asia/Yakutsk'))->format('H:i:s');
        $this->message($chat,"<b>Код подтверждения</b>\n\n<code>$code</code>\n\n".
            "Введи на __REG_HOST__ до $until по Якутску. Код действует 5 минут с начала проверки.\n\n".
            'Никому не сообщай код, даже поддержке. Если ты не начинал проверку, просто пропусти это сообщение.',
            [[['text'=>'Скопировать код','copy_text'=>['text'=>$code]]]]);
    }
    public function connected(int $chat,bool $saved):void {
        $this->message($chat,"<b>Telegram подключён</b>\n\n".($saved?
            'Контакт сохранён в профиле. Ты выбираешь, на каких встречах его показывать.':
            'Контакт доступен только участникам этой встречи. В профиле он не сохранён.'));
    }
    public function guide(int $chat,string $command):void {
        $text=match ($command) {
            'start'=>"<b>Подключение Telegram</b>\n\nОткрой «Изменить профиль» на __REG_HOST__ или начни создавать встречу. В блоке «Связь с участниками» нажми «Подключить» и открой бота с сайта.\n\nКод приходит только по ссылке из «Тусовки». Если кнопки нет, подключение пока недоступно.\n\n/help — помощь с кодом\n/privacy — конфиденциальность",
            'help'=>"<b>Как получить код</b>\n\n1. Задай имя пользователя в настройках Telegram.\n2. Открой бота из «Тусовки» и нажми «Старт».\n3. Вернись в ту же вкладку сайта. Скопируй код из чата и введи его на сайте.\n\nЕсли прошло 5 минут, нажми «Начать заново» на сайте. Никому не сообщай код.",
            'privacy'=>"<b>Конфиденциальность</b>\n\nДля ответа бот использует идентификатор чата. При привязке «Тусовка» проверяет твой ID и имя пользователя Telegram. Данные могут обрабатываться за рубежом.\n\nДля каждой встречи ты решаешь, показывать ли контакт её участникам. Подтверждение само по себе не открывает контакт.",
            default=>throw new InvalidArgumentException()
        };
        $this->message($chat,$text,$command==='privacy'?[
            [['text'=>'Политика конфиденциальности','url'=>'https://__REG_HOST__/requisites.html#privacy']],
            [['text'=>'Условия проверки','url'=>'https://__REG_HOST__/requisites.html#telegram-check']]
        ]:[[['text'=>'Открыть «Тусовку»','url'=>'https://__REG_HOST__/']]]);
    }
    // В пилоте не показываем неработающие команды другим пользователям.
    // Только задание CLI. При неизменном меню повторных запросов в Telegram нет.
    public function syncMenu(?int $ownerChat):void {
        if (PHP_SAPI!=='cli'||!$this->polling||($this->pilot&&($ownerChat??0)<1)) return;
        $scope=$this->pilot?['type'=>'chat','chat_id'=>$ownerChat]:['type'=>'all_private_chats'];
        $commands=[
            ['command'=>'start','description'=>'Как подключить Telegram'],
            ['command'=>'help','description'=>'Что делать, если код не пришёл'],
            ['command'=>'privacy','description'=>'Конфиденциальность и условия проверки']
        ];
        $stamp=hash_hmac('sha256',json_encode([$scope,$commands],JSON_THROW_ON_ERROR),$this->secret);
        if ($this->base!==null&&hash_equals($stamp,self::privateFile($this->base,'telegram-menu.checked'))) return;
        $me=$this->ask('getMe');
        if (($me['is_bot']??null)!==true||strcasecmp($me['username']??'',self::NAME)!==0||
            ($me['can_join_groups']??null)!==false) throw new ApiError(503,'telegramUnavailable');
        $params=['scope'=>$scope];
        $current=$this->ask('getMyCommands',$params);
        if (!is_array($current)) throw new ApiError(503,'telegramUnavailable');
        // Бережём команды, которые владелец мог добавить вручную.
        $others=array_values(array_filter($current,static fn($c)=>!in_array($c['command'],array_column($commands,'command'),true)));
        $expected=array_merge($commands,$others);
        if ($current!=$expected&&($this->ask('setMyCommands',$params+['commands'=>$expected])!==true||
            $this->ask('getMyCommands',$params)!=$expected)) throw new ApiError(503,'telegramUnavailable');
        if ($this->base!==null) self::mark($this->base,'telegram-menu.checked',$stamp);
    }
    public function matches(int $chat,string $name):bool {
        $current=$this->ask('getChat',['chat_id'=>$chat]);
        if (($current['type']??null)!=='private'||($current['id']??null)!==$chat) throw new ApiError(503,'telegramUnavailable');
        return strcasecmp($current['username']??'',$name)===0;
    }
}
