<?php
declare(strict_types=1);
require __DIR__.'/../receiver.php';
function check(bool $ok):void {if(!$ok) throw new RuntimeException('Тест публикации не пройден');}
function blocked(Closure $action):void {
    try { $action(); } catch (RuntimeException $e) {check(in_array($e->getCode(),[403,409,422],true));return;}
    throw new RuntimeException('Ожидался отказ');
}
$base=getenv('TEST_PATH');
check(PHP_SAPI==='cli' && is_dir($base) && str_starts_with(basename($base),'tusovka-live.'));
$web=$base.'/www';$private=$base.'/publisher';
mkdir($web,0700);mkdir($private,0700);
$sha=str_repeat('a',40);
$claims=['sha'=>$sha,'iss'=>ISSUER,'aud'=>'https://'.SITE.ROUTE.':test','repository'=>REPOSITORY,
    'repository_id'=>PROJECT,'repository_owner_id'=>OWNER,'event_name'=>'push','ref'=>'refs/heads/main',
    'workflow_ref'=>REPOSITORY.'/.github/workflows/reg-live.yml@refs/heads/main','runner_environment'=>'github-hosted',
    'exp'=>1100,'nbf'=>950,'iat'=>990,'run_id'=>'123','run_number'=>'2','run_attempt'=>'1'];
checkClaims($claims,'test',1000);
foreach(['ref'=>'refs/heads/other','event_name'=>'pull_request','repository_id'=>'0','workflow_ref'=>'bad','repository_owner_id'=>'0',
         'aud'=>'other','iss'=>'other','exp'=>999,'workflow_sha'=>str_repeat('b',40)] as $key=>$v)
    blocked(fn()=>checkClaims([$key=>$v]+$claims,'test',1000));
blocked(fn()=>authenticate('invalid','test',$private));
$files=snapshotFiles(__DIR__.'/../../.data/reg/web');
switchFiles($web,$private,$files);
file_put_contents($web.'/.htaccess','guard');
$modified=$files;
$modified['credits.html'].="\n";
$bundle=['sha'=>$sha,'action'=>'deploy','files'=>$modified];
blocked(fn()=>filesFor(['../config.php'=>'x']+$files));
blocked(fn()=>filesFor(['index.html'=>'bad']+$files));
blocked(fn()=>filesFor(['live.php'=>'bad']+$files));
$r=applyRelease($web,$private,$claims,$bundle,'test');
check(snapshotFiles($web)===$modified);
check(applyRelease($web,$private,$claims,$bundle,'test')===$r);
blocked(fn()=>applyRelease($web,$private,['run_number'=>'1']+$claims,$bundle,'other'));
$back=['action'=>'rollback','sha'=>$sha,'deployment'=>'test'];
blocked(fn()=>applyRelease($web,$private,$claims,['deployment'=>'bad']+$back,'different'));
applyRelease($web,$private,$claims,$back,'rollback');
check(snapshotFiles($web)===$files&&file_get_contents($web.'/.htaccess')==='guard');
blocked(fn()=>applyRelease($web,$private,$claims,$bundle,'test'));
echo "Проверены ограничения публикации, защита от повтора и откат\n";
