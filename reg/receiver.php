<?php
declare(strict_types=1);
// Устанавливается отдельно. Выпуск сайта не может заменить этот файл через список пакета.
const SITE = '__REG_HOST__';
const REPOSITORY = '__REPOSITORY__';
const PROJECT = '__REPOSITORY_ID__';
const OWNER = '__OWNER_ID__';
const ISSUER = 'https://token.actions.githubusercontent.com';
const ROUTE = '/publish.php';
const LIMIT = 4194304;

function requireRelease(bool $ok, int $status=403):void {
    if (!$ok) throw new RuntimeException('release', $status);
}
function fromUrl64(string $encoded):string {
    requireRelease((bool)preg_match('/^[A-Za-z0-9_-]+$/D',$encoded));
    $raw=base64_decode(strtr($encoded,'-_','+/'),true);
    requireRelease($raw!==false);
    return $raw;
}
// PEM-представление открытого RSA-ключа из n и e официального JWKS.
function publicPem(array $key):string {
    $der=static function(int $tag,string $value):string{
        $len=strlen($value);
        return chr($tag).($len<128?chr($len):($len<256?"\x81".chr($len):"\x82".pack('n',$len))).$value;
    };
    $integer=static function(string $n)use($der):string{
        return $der(2,ord($n[0])>127?"\0".$n:$n);
    };
    $n=fromUrl64($key['n']); $e=fromUrl64($key['e']);
    requireRelease(strlen($n)>=256&&strlen($n)<=1024&&strlen($e)<=8);
    $rsa=$der(48,$integer($n).$integer($e));
    $spki=$der(48,hex2bin('300d06092a864886f70d0101010500').$der(3,"\0".$rsa));
    return "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($spki),64,"\n")."-----END PUBLIC KEY-----\n";
}
function atomicFile(string $dir,string $target,string $bytes,int $permissions=0600):void {
    requireRelease(!is_link($target)&&(!file_exists($target)||is_file($target)),500);
    $tmp=tempnam($dir,'update-');
    requireRelease(is_string($tmp)&&dirname($tmp)===$dir,500);
    try {
        requireRelease(file_put_contents($tmp,$bytes)===strlen($bytes)&&chmod($tmp,$permissions),500);
        requireRelease(hash_file('sha256',$tmp)===hash('sha256',$bytes)&&rename($tmp,$target),500);
    } finally { if(is_file($tmp)) unlink($tmp); }
}
function trustedKey(string $private,string $kid):string {
    $path=$private.'/github.json';
    requireRelease(!is_link($path),500);
    $age=is_file($path)?time()-filemtime($path):PHP_INT_MAX;
    if ($age>=3600) {
        $curl=curl_init(ISSUER.'/.well-known/jwks');
        curl_setopt_array($curl,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,
            CURLOPT_CONNECTTIMEOUT=>4,CURLOPT_TIMEOUT=>10,CURLOPT_SSL_VERIFYHOST=>2,CURLOPT_SSL_VERIFYPEER=>true]);
        $json=curl_exec($curl);
        requireRelease(is_string($json)&&strlen($json)<200000&&curl_getinfo($curl,CURLINFO_RESPONSE_CODE)===200,503);
        requireRelease(!empty(json_decode($json,true,8)['keys']),503);
        atomicFile($private,$path,$json);
    }
    $keys=json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR)['keys'];
    foreach ($keys as $key) {
        if (($key['kid']??'')===$kid && ($key['kty']??'')==='RSA' && ($key['use']??'')==='sig'
            && ($key['alg']??'')==='RS256') return publicPem($key);
    }
    if ($age>=90 && $age<3600) touch($path,1);
    throw new RuntimeException('key',403);
}
function checkClaims(array $claims,string $digest,int $now):void {
    $ref='refs/heads/main';
    $workflow=REPOSITORY.'/.github/workflows/reg-live.yml@'.$ref;
    foreach (['iss'=>ISSUER,'aud'=>'https://'.SITE.ROUTE.':'.$digest,'repository'=>REPOSITORY,
              'repository_id'=>PROJECT,'repository_owner_id'=>OWNER,'event_name'=>'push','ref'=>$ref,
              'workflow_ref'=>$workflow,'runner_environment'=>'github-hosted'] as $key=>$value) {
        requireRelease(($claims[$key]??null)===$value);
    }
    requireRelease(($claims['job_workflow_ref']??$workflow)===$workflow);
    requireRelease((bool)preg_match('/^[0-9a-f]{40}$/D',$claims['sha']??''));
    requireRelease(($claims['workflow_sha']??$claims['sha'])===$claims['sha']);
    foreach (['exp','nbf','iat'] as $key) requireRelease(is_int($claims[$key]??null));
    requireRelease($claims['exp']>$now && $claims['nbf']<=$now+10 && $claims['iat']<=$now+10 && $claims['iat']>=$now-300);
    foreach (['run_id','run_number','run_attempt'] as $key)
        requireRelease((bool)preg_match('/^[1-9][0-9]{0,17}$/D',(string)($claims[$key]??'')));
}
function authenticate(string $jwt,string $digest,string $private):array {
    $pieces=explode('.',$jwt);
    requireRelease(count($pieces)===3);
    [$h,$c,$s]=$pieces;
    $header=json_decode(fromUrl64($h),true,6);
    $claims=json_decode(fromUrl64($c),true,8);
    requireRelease(is_array($claims)&&($header['alg']??'')==='RS256'&&is_string($header['kid']??null)&&!isset($header['crit']));
    checkClaims($claims,$digest,time());
    $key=trustedKey($private,$header['kid']);
    requireRelease(openssl_verify($h.'.'.$c,fromUrl64($s),$key,OPENSSL_ALGO_SHA256)===1);
    checkClaims($claims,$digest,time());
    return $claims;
}
function filesFor(array $files):array {
    $html=$files['index.html']??'';
    requireRelease(is_string($html)&&preg_match('/src="(tusovka-[a-f0-9]{12})\.js"/',$html,$m)===1,422);
    $prefix=$m[1];
    $names=[$prefix.'.js',$prefix.'.css','credits.html','live.php','index.html'];
    requireRelease(count($files)===count($names),422);
    $result=[];
    foreach($names as $name){
        requireRelease(is_string($files[$name]??null)&&$files[$name]!=='',422);
        $result[$name]=$files[$name];
    }
    requireRelease(str_contains($html,'href="'.$prefix.'.css"')&&str_contains($html,'data-auth="email"')
        &&$prefix==='tusovka-'.substr(hash('sha256',$result[$prefix.'.js'].$result[$prefix.'.css']),0,12)
        &&str_starts_with($files['live.php'],'<?php')&&str_contains($files['live.php'],hash('sha256',$html)),422);
    return $result;
}
function switchFiles(string $dir,string $private,array $files):void {
    foreach(filesFor($files) as $name=>$bytes) {
        $dest=$dir.'/'.$name;
        requireRelease(!is_link($dest),409);
        if(is_file($dest)&&hash_file('sha256',$dest)===hash('sha256',$bytes))continue;
        if(str_starts_with($name,'tusovka-'))requireRelease(!file_exists($dest),409);
        atomicFile($private,$dest,$bytes,0644);
        if ($name==='live.php'&&function_exists('opcache_invalidate')) @opcache_invalidate($dest,true);
    }
}
function snapshotFiles(string $dir):array {
    $html=file_get_contents($dir.'/index.html');
    requireRelease(preg_match('/src="(tusovka-[a-f0-9]{12})\.js"/',$html,$match)===1,409);
    $files=[];
    foreach([$match[1].'.js',$match[1].'.css','credits.html','live.php','index.html'] as $name) {
        $path=$dir.'/'.$name;
        requireRelease(is_file($path)&&!is_link($path),409);
        $files[$name]=file_get_contents($path);
    }
    return filesFor($files);
}
function applyRelease(string $dir,string $private,array $claims,array $packet,string $digest):array {
    $run=[(int)$claims['run_number'],(int)$claims['run_attempt']];
    $sha=$claims['sha'];
    requireRelease(($packet['sha']??'')===$sha);
    $state=$private.'/current.json';
    $backup=$private.'/previous.json';
    $last=is_file($state)?json_decode(file_get_contents($state),true,6,JSON_THROW_ON_ERROR):null;
    $action=$packet['action']??'';
    if($last&&$last['digest']===$digest&&$last['run']===$run)return $last;
    if($action==='rollback'){
        requireRelease($last && $last['run']===$run && $last['sha']===$sha && $last['action']==='deploy'&&
            $last['digest']===($packet['deployment']??null),409);
        $files=filesFor(json_decode(file_get_contents($backup),true,6,JSON_THROW_ON_ERROR));
    }else{
        requireRelease($action==='deploy'&&(!$last||$run>$last['run']),409);
        $files=filesFor($packet['files']??[]);
    }
    $old=snapshotFiles($dir);
    if($action==='deploy')atomicFile($private,$backup,json_encode($old,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
    $next=compact('run','sha','digest','action');
    try {
        switchFiles($dir,$private,$files);
        requireRelease(snapshotFiles($dir)===$files,500);
        atomicFile($private,$state,json_encode($next,JSON_THROW_ON_ERROR));
    }catch(Throwable $error){
        switchFiles($dir,$private,$old);
        throw $error;
    }
    return $next;
}
function receive():void {
    ini_set('display_errors','0');
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    umask(0077);
    try {
        requireRelease(($_SERVER['HTTPS']??'')==='on'&&($_SERVER['HTTP_HOST']??'')===SITE&&
            ($_SERVER['REQUEST_METHOD']??'')==='POST'&&($_SERVER['REQUEST_URI']??'')===ROUTE&&
            ($_SERVER['CONTENT_TYPE']??'')==='application/octet-stream'&&empty($_SERVER['HTTP_ORIGIN']));
        $raw=file_get_contents('php://input',false,null,0,LIMIT+1);
        $offset=strpos($raw,"\n");
        requireRelease(strlen($raw)<=LIMIT&&$offset>0&&$offset<=16384);
        $dir=__DIR__;
        $home=dirname($dir,2);
        requireRelease($dir===$home.'/www/'.SITE&&__FILE__===$dir.ROUTE&&!is_link($dir)&&!is_link(__FILE__));
        $private=$home.'/tusovka-publisher';
        requireRelease((is_dir($private)||mkdir($private,0700))&&!is_link($private)&&realpath($private)===$private&&
            (fileperms($private)&0077)===0,500);
        $lock=fopen($private.'/lock','c');
        requireRelease($lock&&flock($lock,LOCK_EX|LOCK_NB),429);
        $compressed=substr($raw,$offset+1);
        $digest=hash('sha256',$compressed);
        $claims=authenticate(substr($raw,0,$offset),$digest,$private);
        $packet=json_decode(gzdecode($compressed,8388608),true,8,JSON_THROW_ON_ERROR);
        echo json_encode(applyRelease($dir,$private,$claims,$packet,$digest),JSON_THROW_ON_ERROR);
    } catch(Throwable $error) {
        $code=$error->getCode();
        http_response_code(in_array($code,[403,409,422,429,500,503],true)?$code:403);
        echo '{"ok":false}';
    }
}
if(PHP_SAPI!=='cli')receive();
