<?php
declare(strict_types=1);
require __DIR__.'/../../.data/reg/core.php';
function check(bool $ok):void { if (!$ok) throw new RuntimeException('Ошибка проверки выгрузки'); }
function refused(Closure $fn):void {
    try { $fn(); } catch (RuntimeException) { return; }
    throw new RuntimeException('Ожидался отказ');
}
$root=getenv('TEST_PATH');
check(PHP_SAPI==='cli'&&!function_exists('mail')&&!function_exists('curl_exec')&&str_starts_with(basename($root),'tusovka-live.'));
$base=$root.'/remote';
umask(0077);
check(mkdir($base,0700)&&ini_set('open_basedir',$base)!==false);
$db=openLive($base);
$db->exec("INSERT INTO tvs_email_users VALUES ('hash','owner','Участник','test')");
$secret=str_repeat('fixture-',4);
$time=time();
$dir=$base.'/backups';
$cfg=$base.'/object-storage.json';
$archive="$dir/$time.tvs";
refused(fn()=>Backup::run($base,$secret,'backup','',$time));
check(!Backup::ready($base,$time)&&!file_exists("$dir/uploaded"));
$record=file_get_contents("$dir/verified");
$sample=['bucket'=>'example-bucket','accessId'=>'fixture-user-01','secret'=>str_repeat('example-',4)];
file_put_contents($cfg,json_encode($sample));
check(!Backup::ready($base,$time));
$calls=0;
$send=static function($url,$headers,$path)use(&$calls,$time,$archive,$sample):array {
    check($url==="https://storage.yandexcloud.net/example-bucket/daily/$time.tvs"&&$path===$archive);
    check(!str_contains(file_get_contents($path),'Участник'));
    $lines=implode("\n",$headers);
    check(!str_contains($lines,$sample['secret'])&&str_contains($lines,'if-none-match:*'));
    check(str_contains($lines,'content-md5:'.base64_encode(md5_file($path,true))));
    check(str_contains($lines,'x-amz-content-sha256:'.hash_file('sha256',$path)));
    check((bool)preg_match('~/ru-central1/s3/aws4_request, SignedHeaders=content-md5;content-type;host;if-none-match;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$~D',$lines));
    $calls++;
    return [200,md5_file($path)];
};
chmod($cfg,0644);
clearstatcache();
refused(fn()=>RemoteBackup::upload($base,$record,$send));
chmod($cfg,0600);
file_put_contents($cfg,json_encode(['bucket'=>'wrong/../bucket']+$sample));
refused(fn()=>RemoteBackup::upload($base,$record,$send));
file_put_contents($cfg,json_encode($sample));
refused(fn()=>RemoteBackup::upload($base,'../email.key 32',$send));
foreach ([301,403,412,500,200] as $code) {
    refused(fn()=>RemoteBackup::upload($base,$record,fn()=>[$code,'incorrect']));
    check(!Backup::ready($base,$time)&&file_exists($archive));
}
check($calls===0);
RemoteBackup::upload($base,$record,$send);
RemoteBackup::upload($base,$record,$send);
check($calls===1&&Backup::ready($base,$time));
unlink($cfg);
check(!Backup::ready($base,$time));
unlink("$dir/uploaded");
check(!Backup::ready($base,$time));
refused(fn()=>RemoteBackup::upload($base,$record,$send));
check($calls===1);
refused(fn()=>Backup::run($base,$secret,'backup','',$time+1));
check(!Backup::ready($base,$time+1)&&!file_exists("$dir/failed")&&file_exists($archive));
Backup::run($base,$secret,'verify',(string)($time+1));
check(count(glob("$dir/*.tvs"))===2);
echo "Выгрузка без сети: закрытый конфиг, адрес, контрольные суммы, отказ сервиса, повтор и локальное восстановление проверены\n";
