<?php
declare(strict_types=1);

// Только для подтверждения номера. Лимит резервируется вызывающим кодом до запроса.
final class SmsAero {
    private function __construct(
        public readonly int $dailyMax,
        private readonly string $sender,
        #[SensitiveParameter] private readonly string $credentials,
        private readonly Closure $post
    ) {}

    public static function load(string $base):?self {
        if (!extension_loaded('curl')||!function_exists('curl_exec')||!function_exists('curl_init')||
            !function_exists('curl_setopt_array')||!function_exists('curl_getinfo')) return null;
        return self::configured($base,self::request(...));
    }

    // В CLI проверяем выключенную конфигурацию тестовым методом провайдера.
    public static function check(string $base):void {
        if (PHP_SAPI!=='cli'||!function_exists('curl_exec')) throw new RuntimeException();
        $test=self::configured($base,self::request(...),false);
        if (!$test) throw new RuntimeException();
        $test->probe();
    }

    private static function configured(string $base,Closure $post,bool $enabled=true):?self {
        try {
            $path=$base.'/sms.json';
            clearstatcache(true,$path);
            if (realpath($base)!==$base||!is_dir($base)||(fileperms($base)&0777)!==0700) return null;
            $stat=@lstat($path);
            if (!$stat||($stat['mode']&0177777)!==0100600||$stat['nlink']!==1||$stat['size']>4096) return null;
            $file=@fopen($path,'rb');
            if (!$file) return null;
            try {
                $open=fstat($file);
                if (!$open||$open['dev']!==$stat['dev']||$open['ino']!==$stat['ino']||
                    $open['nlink']!==1||$open['mode']!==$stat['mode']) return null;
                $raw=fread($file,4097);
            } finally { fclose($file); }
            if (!is_string($raw)||strlen($raw)>4096) return null;
            $data=json_decode($raw,true,3,JSON_THROW_ON_ERROR);
            if (!is_array($data)||count($data)!==5||($data['enabled']??null)!==$enabled||
                !is_int($data['dailyMax']??null)||$data['dailyMax']<1||$data['dailyMax']>50) return null;
            foreach (['email','apiKey','sender'] as $field) {
                $value=$data[$field]??null;
                if (!is_string($value)||$value===''||trim($value)!==$value||preg_match('/\p{C}/u',$value)) return null;
            }
            if (!filter_var($data['email'],FILTER_VALIDATE_EMAIL)||str_contains($data['email'],':')||
                !preg_match('/^[!-~]{1,256}$/D',$data['apiKey'])||strlen($data['sender'])>64||
                !preg_match('/\S/u',$data['sender'])) return null;
            return new self($data['dailyMax'],$data['sender'],$data['email'].':'.$data['apiKey'],$post);
        } catch (Throwable) { return null; }
    }

    private static function request(#[SensitiveParameter] array $options):array {
        $curl=curl_init();
        $raw='';
        $options[CURLOPT_WRITEFUNCTION]=static function($handle,string $part)use(&$raw):int {
            if (strlen($raw)+strlen($part)>16384) return 0;
            $raw.=$part;
            return strlen($part);
        };
        if (!$curl||!curl_setopt_array($curl,$options)||curl_exec($curl)!==true) throw new RuntimeException();
        return [curl_getinfo($curl,CURLINFO_RESPONSE_CODE),$raw];
    }

    public function send(#[SensitiveParameter] string $number,#[SensitiveParameter] string $code):void {
        if (!preg_match('/^\+79[0-9]{9}$/D',$number)||!preg_match('/^[0-9]{6}$/D',$code))
            throw new RuntimeException('Проверьте номер и код привязки.');
        $this->submit(substr($number,1),$code,false);
    }

    private function probe():void {
        // Номер из документации SMS Aero. Получатель и текст не меняются извне.
        $this->submit('79990000000','000000',true);
    }

    private function submit(#[SensitiveParameter] string $phone,#[SensitiveParameter] string $code,bool $test):void {
        try {
            $options=[
                CURLOPT_URL=>$test?'https://gate.smsaero.ru/v2/sms/testsend':'https://gate.smsaero.ru/v2/sms/send',
                CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>http_build_query([
                    'number'=>$phone,'sign'=>$this->sender,
                    'text'=>"Тусовка. Код привязки телефона $code. Никому не сообщайте код."
                ],'','&',PHP_QUERY_RFC3986),
                CURLOPT_HTTPAUTH=>CURLAUTH_BASIC, CURLOPT_USERPWD=>$this->credentials,
                CURLOPT_HTTPHEADER=>['Accept: application/json'], CURLOPT_FOLLOWLOCATION=>false,
                CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2, CURLOPT_PROXY=>'',
                CURLOPT_CONNECTTIMEOUT=>3, CURLOPT_TIMEOUT=>8
            ];
            if (defined('CURLOPT_PROTOCOLS_STR')) $options[CURLOPT_PROTOCOLS_STR]='https';
            else $options[CURLOPT_PROTOCOLS]=CURLPROTO_HTTPS;
            [$status,$raw]=($this->post)($options);
            if ($status===200&&is_string($raw)&&strlen($raw)<=16384) {
                $body=json_decode($raw,false,8,JSON_THROW_ON_ERROR|JSON_BIGINT_AS_STRING);
                $receipt=$body->data??null;
                if (is_array($receipt)&&count($receipt)===1) $receipt=$receipt[0];
                // Очередь или передача оператору ещё не означают доставку.
                if (($body->success??null)===true&&is_object($receipt)&&
                    ($receipt->number??null)!==null&&(is_string($receipt->number)||is_int($receipt->number))&&
                    (string)$receipt->number===$phone&&(is_int($receipt->id??null)||is_string($receipt->id??null))&&
                    preg_match('/^[1-9][0-9]*$/D',(string)$receipt->id)&&
                    in_array($receipt->status??null,[0,1,3,4],true)) return;
            }
        } catch (Throwable) {
            // Ответ, код, телефон и учётные данные не попадают в ошибки приложения.
        }
        throw new RuntimeException('SMS Aero не подтвердил запрос.');
    }
}
