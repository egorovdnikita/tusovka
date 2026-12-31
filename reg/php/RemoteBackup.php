<?php
declare(strict_types=1);

// Только CLI. Приложение не получает от хранилища права на чтение или удаление.
final class RemoteBackup {
    private const HOST='storage.yandexcloud.net';
    private const CONFIG='/object-storage.json';

    private static function requireOk(bool $ok):void {
        if (!$ok) throw new RuntimeException('Не подтверждена внешняя копия');
    }

    private static function safe(string $path):bool {
        return !is_link($path)&&is_file($path)&&stat($path)['nlink']===1&&(fileperms($path)&0777)===0600;
    }

    // HTTP читает только отметку о приёме. Пропажа настроек после включения тоже считается сбоем.
    public static function ready(string $base,string $record):bool {
        $config=$base.self::CONFIG;
        $receipt=$base.'/backups/uploaded';
        return self::safe($config)&&self::safe($receipt)&&filesize($receipt)<128
            &&file_get_contents($receipt)===$record;
    }

    private static function request(array $cfg,string $path,string $file,int $now):array {
        $date=gmdate('Ymd',$now);
        $time=gmdate('Ymd\THis\Z',$now);
        $hash=hash_file('sha256',$file);
        $md5=md5_file($file,true);
        self::requireOk(is_string($hash)&&is_string($md5));
        $headers=[
            'content-md5'=>base64_encode($md5),
            'content-type'=>'application/octet-stream',
            'host'=>self::HOST,
            'if-none-match'=>'*',
            'x-amz-content-sha256'=>$hash,
            'x-amz-date'=>$time,
        ];
        // S3 Signature V4. Путь состоит только из проверенных ASCII-сегментов.
        $signed=implode(';',array_keys($headers));
        $lines=[];
        foreach ($headers as $key=>$value) $lines[]=$key.':'.$value;
        $canonical="PUT\n$path\n\n".implode("\n",$lines)."\n\n$signed\n$hash";
        $scope=[$date,'ru-central1','s3','aws4_request'];
        $key='AWS4'.$cfg['secret'];
        foreach ($scope as $piece) $key=hash_hmac('sha256',$piece,$key,true);
        $scope=implode('/',$scope);
        $string="AWS4-HMAC-SHA256\n$time\n$scope\n".hash('sha256',$canonical);
        $signature=hash_hmac('sha256',$string,$key);
        $lines[]='Authorization: AWS4-HMAC-SHA256 Credential='.$cfg['accessId'].'/'.$scope.', SignedHeaders='.$signed.', Signature='.$signature;
        return [$lines,bin2hex($md5)];
    }

    private static function put(string $url,array $headers,string $file):array {
        $handle=fopen($file,'rb');
        self::requireOk($handle!==false);
        try {
            $curl=curl_init($url);
            $etag='';
            self::requireOk(curl_setopt_array($curl,[
                CURLOPT_UPLOAD=>true, CURLOPT_INFILE=>$handle, CURLOPT_INFILESIZE=>filesize($file),
                CURLOPT_HTTPHEADER=>$headers, CURLOPT_CONNECTTIMEOUT=>10, CURLOPT_TIMEOUT=>120,
                CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
                CURLOPT_HEADERFUNCTION=>static function($ch,string $line)use(&$etag):int {
                    if (str_starts_with($line,'HTTP/')) $etag='';
                    if (stripos($line,'etag:')===0) $etag=trim(trim(substr($line,5)),'"');
                    return strlen($line);
                },
                CURLOPT_WRITEFUNCTION=>static fn($ch,string $data):int=>strlen($data),
            ]));
            self::requireOk(curl_exec($curl)===true);
            return [curl_getinfo($curl,CURLINFO_RESPONSE_CODE),$etag];
        } finally { fclose($handle); }
    }

    public static function putObject(string $base,string $name,string $archive,?Closure $send=null):void {
        self::requireOk(PHP_SAPI==='cli'&&self::safe($archive)&&preg_match('/^[0-9]{10}(?:\.tvs|-[0-9]{10}\.tvj)$/D',$name));
        $config=$base.self::CONFIG;
        self::requireOk(self::safe($config)&&filesize($config)<=2048);
        $cfg=json_decode(file_get_contents($config),true,3,JSON_THROW_ON_ERROR);
        self::requireOk(is_array($cfg)&&count($cfg)===3
            &&preg_match('/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/D',$cfg['bucket']??'')
            &&preg_match('/^[A-Za-z0-9_-]{12,128}$/D',$cfg['accessId']??'')
            &&preg_match('~^[a-zA-Z0-9/_+=-]{20,128}$~D',$cfg['secret']??''));
        $path='/'.$cfg['bucket'].'/daily/'.$name;
        [$headers,$expected]=self::request($cfg,$path,$archive,time());
        $send??=self::put(...);
        [$status,$etag]=$send('https://'.self::HOST.$path,$headers,$archive);
        self::requireOk($status===200&&is_string($etag)&&hash_equals($expected,strtolower($etag)));
    }

    // Вызывать только под блокировкой Backup после пробного восстановления.
    public static function upload(string $base,string $record,?Closure $send=null):void {
        self::requireOk(PHP_SAPI==='cli');
        if (self::ready($base,$record)) return;
        self::requireOk((bool)preg_match('/^([0-9]{10}) ([1-9][0-9]*)$/D',$record,$parts));
        $dir=$base.'/backups';
        $name=$parts[1].'.tvs';
        $archive=$dir.'/'.$name;
        self::requireOk(self::safe($archive)&&filesize($archive)===(int)$parts[2]);
        self::putObject($base,$name,$archive,$send);
        $temp=$dir.'/uploaded.tmp';
        $out=fopen($temp,'xb');
        self::requireOk($out!==false);
        try {
            self::requireOk(fwrite($out,$record)===strlen($record)&&fflush($out)&&fsync($out));
        } finally { fclose($out); }
        self::requireOk(rename($temp,$dir.'/uploaded'));
    }
}
